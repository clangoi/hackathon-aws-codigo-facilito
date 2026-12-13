"""HTTP API for Resguardo.

Run locally:  uvicorn app.main:app --reload --port 8000
"""

from __future__ import annotations

import logging
import os
import time
from datetime import datetime, timezone
from functools import lru_cache

import boto3
from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError
from fastapi import Body, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from starlette.formparsers import MultiPartParser

from .faces import InvalidImage, detect_faces

# Keep uploads in memory instead of spilling them to a temporary file on disk:
# the project promises that no image is ever stored.
MAX_UPLOAD_BYTES = 15 * 1024 * 1024
MultiPartParser.spool_max_size = MAX_UPLOAD_BYTES

MAX_REFERENCES = 10
CREDENTIAL_ERRORS = {"ExpiredTokenException", "ExpiredToken", "UnrecognizedClientException", "InvalidSignatureException", "InvalidClientTokenId"}
SIMILARITY_THRESHOLD = float(os.getenv("SIMILARITY_THRESHOLD", "90"))
ALLOWED_ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "*").split(",") if o.strip()]
# Optional regex, e.g. every Amplify URL of the app: https://([a-z0-9-]+--)?resguardo\.amplify\.app
ALLOWED_ORIGIN_REGEX = os.getenv("ALLOWED_ORIGIN_REGEX") or None

log = logging.getLogger("resguardo")

# Interactive docs (/docs, /redoc, /openapi.json) only when ENABLE_DOCS=1, never by default in production.
_docs = os.getenv("ENABLE_DOCS") == "1"
app = FastAPI(
    title="Resguardo API", version="0.1.0",
    docs_url="/docs" if _docs else None, redoc_url="/redoc" if _docs else None,
    openapi_url="/openapi.json" if _docs else None,
)

# Whole request: one photo plus up to 10 references. Checked before the body is read.
MAX_REQUEST_BYTES = 40 * 1024 * 1024
SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",  # responses describe faces in someone's photo: never cache them
}


@app.middleware("http")
async def limits_and_headers(request: Request, call_next):
    length = request.headers.get("content-length")
    if length and length.isdigit() and int(length) > MAX_REQUEST_BYTES:
        response = JSONResponse({"detail": "La petición es demasiado grande."}, status_code=413)
    else:
        response = await call_next(request)
    response.headers.update(SECURITY_HEADERS)
    return response
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=ALLOWED_ORIGIN_REGEX,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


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


@app.get("/health")
def health():
    return {"ok": True}


# ---------- Impact counter ----------
# Only one number is stored: how many files were protected in total. Nothing about the files,
# their content or who protected them. Without STATS_TABLE the counter is off.
STATS_TABLE = os.getenv("STATS_TABLE")
STATS_KEY = {"pk": {"S": "protected"}}
MAX_COUNT_PER_CALL = 50  # same as the page's file limit


@lru_cache
def dynamodb():
    return boto3.client("dynamodb", region_name=os.getenv("AWS_REGION", "us-east-1"))


@app.get("/stats")
async def stats():
    if not STATS_TABLE:
        return {"protected": None}
    try:
        item = (await run_in_threadpool(dynamodb().get_item, TableName=STATS_TABLE, Key=STATS_KEY)).get("Item")
    except (ClientError, BotoCoreError) as exc:
        log.warning("stats read failed: %s", exc.response["Error"]["Code"] if isinstance(exc, ClientError) else type(exc).__name__)
        return {"protected": None}
    return {"protected": int(item["n"]["N"]) if item else 0}


# ---------- Daily limit of Rekognition calls ----------
# The URL is public, so a daily cap bounds what abuse can cost. Only a number per day is stored
# (no IPs, no images); the day's item deletes itself after 2 days (DynamoDB TTL on "ttl").
DAILY_LIMIT = int(os.getenv("DAILY_LIMIT", "20000"))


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


@app.post("/stats/protected", status_code=204)
async def add_protected(count: int = Body(..., embed=True, ge=1, le=MAX_COUNT_PER_CALL)):
    if not STATS_TABLE:
        return None
    try:
        await run_in_threadpool(
            dynamodb().update_item, TableName=STATS_TABLE, Key=STATS_KEY,
            UpdateExpression="ADD n :k", ExpressionAttributeValues={":k": {"N": str(count)}},
        )
    except (ClientError, BotoCoreError) as exc:  # the counter must never break the page
        log.warning("stats update failed: %s", exc.response["Error"]["Code"] if isinstance(exc, ClientError) else type(exc).__name__)
    return None


@app.post("/detect-faces")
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
