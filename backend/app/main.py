"""HTTP API for Resguardo.

Run locally:  uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import hmac
import json
import logging
import math
import os
import time
from datetime import datetime, timezone
from functools import lru_cache

import boto3
from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from starlette.formparsers import MultiPartParser

from .faces import InvalidImage, detect_faces

MAX_UPLOAD_BYTES = 15 * 1024 * 1024
# Whole request: one photo plus up to 10 references. Checked before the body is read.
MAX_REQUEST_BYTES = 40 * 1024 * 1024
# Keep the whole accepted request in memory instead of spilling any part of it to a
# temporary file on disk: the project promises that no image is ever stored, not even
# transiently. Spooling at request size (not per-file size) also covers oversized
# abusive bodies up to the 413 rejection.
MultiPartParser.spool_max_size = MAX_REQUEST_BYTES

MAX_REFERENCES = 10
MAX_REANALYZE_FRAMES = 17
MAX_REANALYZE_BYTES = 5 * 1024 * 1024
CREDENTIAL_ERRORS = {"ExpiredTokenException", "ExpiredToken", "UnrecognizedClientException", "InvalidSignatureException", "InvalidClientTokenId"}

log = logging.getLogger("resguardo")

# Optional regex, e.g. every Amplify URL of the app: https://([a-z0-9-]+--)?resguardo\.amplify\.app
ALLOWED_ORIGIN_REGEX = os.getenv("ALLOWED_ORIGIN_REGEX") or None

# CORS defaults to local development only: a wildcard must be an explicit decision.
DEFAULT_ALLOWED_ORIGINS = "http://localhost:8765,http://127.0.0.1:8765"
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", DEFAULT_ALLOWED_ORIGINS).split(",") if o.strip()]
if "*" in ALLOWED_ORIGINS:
    log.warning("ALLOWED_ORIGINS includes '*': any web page may call this API. Set the real origins in production.")


def _env_float(name: str, default: float, lo: float, hi: float) -> float:
    """Read a float from the environment, clamped to [lo, hi]; bad values fall back."""
    try:
        value = float(os.getenv(name, default))
    except ValueError:
        log.warning("invalid %s value, using %s", name, default)
        return default
    return min(hi, max(lo, value))


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        log.warning("invalid %s value, using %s", name, default)
        return default


def _finite_number(value) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


SIMILARITY_THRESHOLD = _env_float("SIMILARITY_THRESHOLD", 90.0, 0.0, 100.0)

# Shared secret between CloudFront and the API: when set, only requests carrying the
# matching x-resguardo-origin header are served. CloudFront adds the header at the origin;
# anyone hitting the Lambda URL (or the Function URL) directly is refused with 403.
# Several comma-separated values are accepted, so a rotation can keep the old secret
# valid until CloudFront has deployed the new one (deploy-cloudfront-waf.sh does this).
CF_SECRET = os.getenv("CF_SECRET")


def _origin_secret_ok(received: str | None, configured: str) -> bool:
    """Constant-time check of the header against every configured secret."""
    got = (received or "").encode()
    valid = [s.strip().encode() for s in configured.split(",") if s.strip()]
    # Compare against all of them (no early exit) so timing does not reveal which matched.
    return any([hmac.compare_digest(got, s) for s in valid])

# Interactive docs (/docs, /redoc, /openapi.json) only when ENABLE_DOCS=1, never by default in production.
_docs = os.getenv("ENABLE_DOCS") == "1"
api = FastAPI(
    title="Resguardo API", version="0.1.0",
    docs_url="/docs" if _docs else None, redoc_url="/redoc" if _docs else None,
    openapi_url="/openapi.json" if _docs else None,
    # Library-owned body limit: rejects oversized Content-Length headers and also caps
    # the bytes actually streamed (chunked bodies without a Content-Length header).
    # Returns 413 in both cases, before anything past the limit is buffered.
    max_body_size=MAX_REQUEST_BYTES,
)

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",  # responses describe faces in someone's photo: never cache them
    "X-Frame-Options": "DENY",
    # The API only ever returns JSON: nothing may be framed, fetched or executed from it.
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Strict-Transport-Security": "max-age=31536000",
}


class SecurityHeadersMiddleware:
    """ASGI wrapper: add SECURITY_HEADERS to every response, error paths included.

    Pure ASGI on purpose: BaseHTTPMiddleware-style decorators keep pumping the request
    stream even after a 413, which would buffer an abusive body we already rejected.
    It wraps the whole FastAPI app from the outside, so even the framework's own
    413 (body too large) replies carry the headers.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                message.setdefault("headers", []).extend(
                    (k.lower().encode(), v.encode()) for k, v in SECURITY_HEADERS.items()
                )
            await send(message)

        await self.app(scope, receive, send_with_headers)


api.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=ALLOWED_ORIGIN_REGEX,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],  # the frontend only uploads multipart forms
)

class OriginSecretMiddleware:
    """ASGI middleware: require the shared origin secret when CF_SECRET is configured."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        secret = CF_SECRET
        if scope["type"] != "http" or not secret:
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope.get("headers", [])}
        if not _origin_secret_ok(headers.get("x-resguardo-origin"), secret):
            body = json.dumps({"detail": "Origen no autorizado."}).encode()
            # SECURITY_HEADERS are added by SecurityHeadersMiddleware, which wraps this one.
            out = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode())]
            await send({"type": "http.response.start", "status": 403, "headers": out})
            await send({"type": "http.response.body", "body": body})
            return
        await self.app(scope, receive, send)


# Outermost wrapper: `app` is what uvicorn and Mangum receive. Every response,
# including the framework's own 413 for oversized bodies, leaves with the headers.
app = SecurityHeadersMiddleware(OriginSecretMiddleware(api))


@lru_cache
def rekognition():
    return boto3.client("rekognition", region_name=os.getenv("AWS_REGION", "us-east-1"))


async def _read(upload: UploadFile, label: str) -> bytes:
    data = await upload.read(MAX_UPLOAD_BYTES + 1)
    await upload.close()
    if not data:
        raise HTTPException(400, f"{label} está vacía.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"{label} pesa más de {MAX_UPLOAD_BYTES // (1024 * 1024)} MB.")
    return data


@api.get("/health")
def health():
    return {"ok": True}


# Table that holds the daily count of Rekognition calls. Without STATS_TABLE there is no daily limit.
STATS_TABLE = os.getenv("STATS_TABLE")


@lru_cache
def dynamodb():
    return boto3.client("dynamodb", region_name=os.getenv("AWS_REGION", "us-east-1"))


# ---------- Daily limit of Rekognition calls ----------
# The URL is public, so a daily cap bounds what abuse can cost. Only a number per day is stored
# (no IPs, no images); the day's item deletes itself after 2 days (DynamoDB TTL on "ttl").
DAILY_LIMIT = _env_int("DAILY_LIMIT", 5000)


def spend_daily_budget(calls: int) -> bool:
    """Count `calls` towards today's total. False when that would go over DAILY_LIMIT."""
    if not STATS_TABLE or DAILY_LIMIT <= 0:
        return True
    day = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    try:
        dynamodb().update_item(
            TableName=STATS_TABLE, Key={"pk": {"S": f"calls#{day}"}},
            UpdateExpression="ADD n :k SET #ttl = if_not_exists(#ttl, :ttl)",
            ConditionExpression="attribute_not_exists(n) OR n <= :room",
            ExpressionAttributeNames={"#ttl": "ttl"},
            ExpressionAttributeValues={":k": {"N": str(calls)}, ":room": {"N": str(DAILY_LIMIT - calls)},
                                       ":ttl": {"N": str(int(time.time()) + 2 * 86400)}},
        )
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return False
        log.warning("daily budget check failed: %s", exc.response["Error"]["Code"])  # fail open
    except BotoCoreError as exc:
        log.warning("daily budget check failed: %s", type(exc).__name__)
    return True


@api.post("/detect-faces")
async def detect_faces_endpoint(
    file: UploadFile = File(...),
    references: list[UploadFile] | None = File(None),
):
    references = references or []
    if len(references) > MAX_REFERENCES:
        raise HTTPException(400, f"Máximo {MAX_REFERENCES} fotos de referencia.")

    image = await _read(file, "La foto")
    refs = [await _read(r, f"La referencia {i + 1}") for i, r in enumerate(references)]
    # Rekognition calls this request may make: DetectFaces + one CompareFaces per reference
    if not await run_in_threadpool(spend_daily_budget, 1 + len(refs)):
        raise HTTPException(429, {"message": "Se alcanzó el límite diario de detecciones. Vuelve a intentarlo mañana.", "limit": "daily"})

    try:
        # boto3 is blocking: run it in a worker thread so the server keeps serving other photos.
        result = await run_in_threadpool(detect_faces, rekognition(), image, refs, SIMILARITY_THRESHOLD)
    except InvalidImage:
        raise HTTPException(400, "No pudimos leer la imagen.")
    except NoCredentialsError:
        log.error("AWS credentials not found")
        raise HTTPException(503, "El servidor no tiene credenciales de AWS configuradas.")
    except (ClientError, BotoCoreError) as exc:
        # Log only the error code: never the image or its contents.
        code = exc.response.get("Error", {}).get("Code") if isinstance(exc, ClientError) else type(exc).__name__
        log.error("Rekognition error: %s", code)
        if code in CREDENTIAL_ERRORS:
            raise HTTPException(503, "Las credenciales de AWS del servidor vencieron o no son válidas.")
        if code == "AccessDeniedException":
            raise HTTPException(503, "Las credenciales de AWS no tienen permiso para usar Rekognition.")
        raise HTTPException(502, "Falló la detección de rostros en AWS.")
    finally:
        del image, refs

    return result.as_dict()


@api.post("/reanalyze-window")
async def reanalyze_window_endpoint(
    frames: list[UploadFile] = File(...),
    frame_times: str = Form(...),
    seed_bbox: str = Form(...),
    seed_index: int = Form(...),
):
    if not frames or len(frames) > MAX_REANALYZE_FRAMES:
        raise HTTPException(400, f"La ventana debe incluir entre 1 y {MAX_REANALYZE_FRAMES} cuadros.")
    try:
        times = json.loads(frame_times)
        bbox = json.loads(seed_bbox)
    except (json.JSONDecodeError, TypeError):
        raise HTTPException(400, "Los tiempos o la caja semilla no son válidos.")
    if (not isinstance(times, list) or len(times) != len(frames)
            or any(not _finite_number(t) or t < 0 for t in times)
            or any(a >= b for a, b in zip(times, times[1:]))):
        raise HTTPException(400, "Debe haber un tiempo creciente por cada cuadro.")
    if not 0 <= seed_index < len(frames):
        raise HTTPException(400, "El índice del cuadro semilla está fuera de la ventana.")
    if (not isinstance(bbox, dict)
            or any(not _finite_number(bbox.get(k)) for k in ("x", "y", "width", "height"))
            or bbox["x"] < 0 or bbox["y"] < 0 or bbox["width"] <= 0 or bbox["height"] <= 0):
        raise HTTPException(400, "La caja semilla no es válida.")

    images = []
    total_bytes = 0
    try:
        for i, frame in enumerate(frames):
            images.append(await _read(frame, f"El cuadro {i + 1}"))
            total_bytes += len(images[-1])
            if total_bytes > MAX_REANALYZE_BYTES:
                raise HTTPException(413, "La ventana de reanálisis pesa más de 5 MB.")
        if not await run_in_threadpool(spend_daily_budget, len(images)):
            raise HTTPException(429, {"message": "Se alcanzó el límite diario de detecciones. Vuelve a intentarlo mañana.", "limit": "daily"})

        results = []
        for image, timestamp in zip(images, times):
            try:
                result = await run_in_threadpool(detect_faces, rekognition(), image, [], SIMILARITY_THRESHOLD)
            except InvalidImage:
                raise HTTPException(400, "No pudimos leer uno de los cuadros.")
            except NoCredentialsError:
                log.error("AWS credentials not found")
                raise HTTPException(503, "El servidor no tiene credenciales de AWS configuradas.")
            except (ClientError, BotoCoreError) as exc:
                code = exc.response.get("Error", {}).get("Code") if isinstance(exc, ClientError) else type(exc).__name__
                log.error("Rekognition error: %s", code)
                if code in CREDENTIAL_ERRORS:
                    raise HTTPException(503, "Las credenciales de AWS del servidor vencieron o no son válidas.")
                if code == "AccessDeniedException":
                    raise HTTPException(503, "Las credenciales de AWS no tienen permiso para usar Rekognition.")
                raise HTTPException(502, "Falló la detección de rostros en AWS.")
            results.append({"t": timestamp, "faces": [face.as_dict() for face in result.faces]})
        return {"seed_index": seed_index, "frames": results}
    finally:
        for frame in frames:
            await frame.close()
        images.clear()
