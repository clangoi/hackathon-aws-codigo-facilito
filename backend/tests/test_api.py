"""Tests with a fake Rekognition client: no AWS calls, no credentials needed."""

import io
import json

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from PIL import Image

from app import main
from app.faces import REKOGNITION_MAX_BYTES, prepare_image

# The decompression-bomb test intentionally opens an oversized image; Pillow only warns at
# that size (the code rejects it), so silence the expected warning to keep output clean.
pytestmark = pytest.mark.filterwarnings("ignore:Image size")


def jpeg(w=400, h=200, noise=False) -> bytes:
    im = Image.effect_noise((w, h), 120).convert("RGB") if noise else Image.new("RGB", (w, h), (200, 180, 160))
    buf = io.BytesIO()
    im.save(buf, format="JPEG", quality=95)
    return buf.getvalue()


def box(left, top, width, height):
    return {"Left": left, "Top": top, "Width": width, "Height": height}


class FakeRekognition:
    def __init__(self, faces, matches_by_ref=None, ref_without_face=()):
        self.faces = faces
        self.matches_by_ref = matches_by_ref or {}
        self.ref_without_face = set(ref_without_face)
        self.compare_calls = 0
        self.detect_calls = 0
        self.refs_seen = []

    def detect_faces(self, Image, Attributes):
        self.detect_calls += 1
        return {"FaceDetails": [{"BoundingBox": b, "Confidence": 99.87} for b in self.faces]}

    def compare_faces(self, SourceImage, TargetImage, SimilarityThreshold):
        self.compare_calls += 1
        idx = self.refs_seen.index(SourceImage["Bytes"]) if SourceImage["Bytes"] in self.refs_seen else None
        if idx is None:
            self.refs_seen.append(SourceImage["Bytes"])
            idx = len(self.refs_seen) - 1
        if idx in self.ref_without_face:
            raise ClientError({"Error": {"Code": "InvalidParameterException", "Message": "no face"}}, "CompareFaces")
        return {"FaceMatches": [{"Similarity": s, "Face": {"BoundingBox": b}} for b, s in self.matches_by_ref.get(idx, [])]}


@pytest.fixture
def client():
    return TestClient(main.app)


def use(monkeypatch, fake):
    monkeypatch.setattr(main, "rekognition", lambda: fake)


def test_health(client):
    assert client.get("/health").json() == {"ok": True}


def test_detects_all_faces_in_pixels(client, monkeypatch):
    use(monkeypatch, FakeRekognition([box(0.1, 0.2, 0.25, 0.5), box(0.6, 0.1, 0.2, 0.4)]))
    r = client.post("/detect-faces", files={"file": ("a.jpg", jpeg(400, 200), "image/jpeg")})
    assert r.status_code == 200
    assert r.json() == {
        "faces": [
            {"x": 40, "y": 40, "width": 100, "height": 100, "match": False, "confidence": 99.9},
            {"x": 240, "y": 20, "width": 80, "height": 80, "match": False, "confidence": 99.9},
        ],
        "references_without_face": [],
    }


def test_reanalyzes_only_submitted_window_frames(client, monkeypatch):
    fake = FakeRekognition([box(0.1, 0.2, 0.25, 0.5)])
    use(monkeypatch, fake)
    files = [("frames", (f"{i}.jpg", jpeg(), "image/jpeg")) for i in range(3)]
    response = client.post(
        "/reanalyze-window",
        files=files,
        data={
            "frame_times": json.dumps([1.0, 1.25, 1.5]),
            "seed_bbox": json.dumps({"x": 40, "y": 40, "width": 100, "height": 100}),
            "seed_index": "1",
        },
    )
    assert response.status_code == 200
    assert response.json()["seed_index"] == 1
    assert [frame["t"] for frame in response.json()["frames"]] == [1.0, 1.25, 1.5]
    assert len(response.json()["frames"]) == 3
    assert fake.detect_calls == 3


def test_reanalyze_window_rejects_mismatched_times_without_detection(client, monkeypatch):
    fake = FakeRekognition([])
    use(monkeypatch, fake)
    response = client.post(
        "/reanalyze-window",
        files=[("frames", ("a.jpg", jpeg(), "image/jpeg"))],
        data={
            "frame_times": json.dumps([1.0, 1.25]),
            "seed_bbox": json.dumps({"x": 40, "y": 40, "width": 100, "height": 100}),
            "seed_index": "0",
        },
    )
    assert response.status_code == 400
    assert fake.detect_calls == 0


@pytest.mark.parametrize(
    ("seed_index", "bbox"),
    [
        ("3", {"x": 40, "y": 40, "width": 100, "height": 100}),
        ("0", {"x": 40, "y": 40, "width": 0, "height": 100}),
    ],
)
def test_reanalyze_window_rejects_invalid_seed(client, monkeypatch, seed_index, bbox):
    fake = FakeRekognition([])
    use(monkeypatch, fake)
    response = client.post(
        "/reanalyze-window",
        files=[("frames", ("a.jpg", jpeg(), "image/jpeg"))],
        data={"frame_times": json.dumps([1.0]), "seed_bbox": json.dumps(bbox), "seed_index": seed_index},
    )
    assert response.status_code == 400
    assert fake.detect_calls == 0


def test_reanalyze_window_counts_each_frame_against_daily_limit(client, monkeypatch):
    fake = FakeRekognition([])
    use(monkeypatch, fake)
    monkeypatch.setattr(main, "STATS_TABLE", "t")
    monkeypatch.setattr(main, "DAILY_LIMIT", 2)
    monkeypatch.setattr(main, "dynamodb", lambda: FakeDynamo())
    response = client.post(
        "/reanalyze-window",
        files=[("frames", (f"{i}.jpg", jpeg(), "image/jpeg")) for i in range(3)],
        data={
            "frame_times": json.dumps([1.0, 1.25, 1.5]),
            "seed_bbox": json.dumps({"x": 40, "y": 40, "width": 100, "height": 100}),
            "seed_index": "1",
        },
    )
    assert response.status_code == 429
    assert response.json()["detail"]["limit"] == "daily"
    assert fake.detect_calls == 0


def test_reanalyze_window_rejects_oversized_batch(client, monkeypatch):
    fake = FakeRekognition([])
    use(monkeypatch, fake)
    monkeypatch.setattr(main, "MAX_REANALYZE_BYTES", 10)
    response = client.post(
        "/reanalyze-window",
        files=[("frames", ("a.jpg", jpeg(), "image/jpeg"))],
        data={
            "frame_times": json.dumps([1.0]),
            "seed_bbox": json.dumps({"x": 40, "y": 40, "width": 100, "height": 100}),
            "seed_index": "0",
        },
    )
    assert response.status_code == 413
    assert fake.detect_calls == 0


def test_reference_marks_matching_face_visible(client, monkeypatch):
    teacher = box(0.6, 0.1, 0.2, 0.4)
    fake = FakeRekognition(
        [box(0.1, 0.2, 0.25, 0.5), teacher],
        # CompareFaces box is slightly different from DetectFaces: matched by overlap
        matches_by_ref={0: [(box(0.61, 0.11, 0.19, 0.39), 98.76)]},
    )
    use(monkeypatch, fake)
    r = client.post(
        "/detect-faces",
        files=[("file", ("a.jpg", jpeg(400, 200), "image/jpeg")), ("references", ("ref.jpg", jpeg(100, 100), "image/jpeg"))],
    )
    faces = r.json()["faces"]
    assert [f["match"] for f in faces] == [False, True]
    assert faces[1]["similarity"] == 98.8


def test_several_references_and_one_without_face(client, monkeypatch):
    fake = FakeRekognition(
        [box(0.0, 0.0, 0.2, 0.4), box(0.4, 0.0, 0.2, 0.4), box(0.7, 0.0, 0.2, 0.4)],
        matches_by_ref={0: [(box(0.0, 0.0, 0.2, 0.4), 95.0)], 2: [(box(0.7, 0.0, 0.2, 0.4), 93.0)]},
        ref_without_face={1},
    )
    use(monkeypatch, fake)
    files = [("file", ("a.jpg", jpeg(), "image/jpeg"))] + [
        ("references", (f"r{i}.jpg", jpeg(50 + i, 50), "image/jpeg")) for i in range(3)
    ]
    body = client.post("/detect-faces", files=files).json()
    assert [f["match"] for f in body["faces"]] == [True, False, True]
    assert body["references_without_face"] == [1]


def test_no_faces_skips_compare(client, monkeypatch):
    fake = FakeRekognition([])
    use(monkeypatch, fake)
    files = [("file", ("a.jpg", jpeg(), "image/jpeg")), ("references", ("r.jpg", jpeg(60, 60), "image/jpeg"))]
    assert client.post("/detect-faces", files=files).json() == {"faces": [], "references_without_face": []}
    assert fake.compare_calls == 0


def test_rejects_non_image(client, monkeypatch):
    use(monkeypatch, FakeRekognition([]))
    r = client.post("/detect-faces", files={"file": ("a.txt", b"hola", "text/plain")})
    assert r.status_code == 400


def test_rejects_empty_file(client, monkeypatch):
    use(monkeypatch, FakeRekognition([]))
    r = client.post("/detect-faces", files={"file": ("a.jpg", b"", "image/jpeg")})
    assert r.status_code == 400


def test_rejects_too_many_references(client, monkeypatch):
    use(monkeypatch, FakeRekognition([]))
    files = [("file", ("a.jpg", jpeg(), "image/jpeg"))] + [
        ("references", (f"r{i}.jpg", jpeg(50, 50), "image/jpeg"))
        for i in range(main.MAX_REFERENCES + 1)
    ]
    r = client.post("/detect-faces", files=files)
    assert r.status_code == 400


def test_rejects_single_file_over_upload_limit(client, monkeypatch):
    use(monkeypatch, FakeRekognition([]))
    monkeypatch.setattr(main, "MAX_UPLOAD_BYTES", 10)  # tiny limit: no big fixture needed
    r = client.post("/detect-faces", files={"file": ("a.jpg", jpeg(), "image/jpeg")})
    assert r.status_code == 413


def test_invalid_similarity_threshold_falls_back_to_default():
    import importlib

    import os as _os
    old = _os.environ.get("SIMILARITY_THRESHOLD")
    _os.environ["SIMILARITY_THRESHOLD"] = "no-es-numero"
    m = importlib.reload(main)
    try:
        assert m.SIMILARITY_THRESHOLD == 90.0
    finally:
        if old is None:
            _os.environ.pop("SIMILARITY_THRESHOLD", None)
        else:
            _os.environ["SIMILARITY_THRESHOLD"] = old
        importlib.reload(main)


def test_aws_error_is_502(client, monkeypatch):
    class Broken(FakeRekognition):
        def detect_faces(self, **kw):
            raise ClientError({"Error": {"Code": "InternalServerError"}}, "DetectFaces")

    use(monkeypatch, Broken([]))
    r = client.post("/detect-faces", files={"file": ("a.jpg", jpeg(), "image/jpeg")})
    assert r.status_code == 502


@pytest.mark.parametrize("code", ["ExpiredTokenException", "AccessDeniedException"])
def test_credential_problems_are_503(client, monkeypatch, code):
    class Broken(FakeRekognition):
        def detect_faces(self, **kw):
            raise ClientError({"Error": {"Code": code}}, "DetectFaces")

    use(monkeypatch, Broken([]))
    r = client.post("/detect-faces", files={"file": ("a.jpg", jpeg(), "image/jpeg")})
    assert r.status_code == 503


def test_cors_allows_browser(client, monkeypatch):
    r = client.options(
        "/detect-faces",
        headers={"Origin": "http://localhost:8765", "Access-Control-Request-Method": "POST"},
    )
    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] in ("*", "http://localhost:8765")


def test_cors_preflight_only_allows_safe_upload_headers(client):
    ok = client.options(
        "/detect-faces",
        headers={"Origin": "http://localhost:8765", "Access-Control-Request-Method": "POST",
                 "Access-Control-Request-Headers": "content-type"},
    )
    assert ok.status_code == 200
    bad = client.options(
        "/detect-faces",
        headers={"Origin": "http://localhost:8765", "Access-Control-Request-Method": "POST",
                 "Access-Control-Request-Headers": "x-tracking"},
    )
    assert bad.status_code == 400


def test_large_image_is_shrunk_for_rekognition_but_keeps_size():
    big = jpeg(3000, 2400, noise=True)
    assert len(big) > REKOGNITION_MAX_BYTES
    data, w, h = prepare_image(big)
    assert len(data) <= REKOGNITION_MAX_BYTES
    assert (w, h) == (3000, 2400)


def test_lambda_handler_serves_health():
    from app.lambda_handler import handler

    event = {
        "version": "2.0", "routeKey": "$default", "rawPath": "/health", "rawQueryString": "",
        "headers": {"host": "x.lambda-url.us-east-2.on.aws"}, "isBase64Encoded": False,
        "requestContext": {"http": {"method": "GET", "path": "/health", "protocol": "HTTP/1.1", "sourceIp": "1.2.3.4", "userAgent": "t"},
                           "domainName": "x.lambda-url.us-east-2.on.aws", "requestId": "r", "stage": "$default"},
    }
    resp = handler(event, None)
    assert resp["statusCode"] == 200 and '"ok":true' in resp["body"]


def test_cors_origin_regex(monkeypatch):
    import importlib

    monkeypatch.setenv("ALLOWED_ORIGINS", "http://localhost:8765")
    monkeypatch.setenv("ALLOWED_ORIGIN_REGEX", r"https://([a-z0-9-]+--)?resguardo\.amplify\.app")
    m = importlib.reload(main)
    try:
        c = TestClient(m.app)
        ok = c.options("/detect-faces", headers={"Origin": "https://preview-dsyk--resguardo.amplify.app", "Access-Control-Request-Method": "POST"})
        bad = c.options("/detect-faces", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
        assert ok.headers.get("access-control-allow-origin") == "https://preview-dsyk--resguardo.amplify.app"
        assert "access-control-allow-origin" not in bad.headers
    finally:
        monkeypatch.delenv("ALLOWED_ORIGINS"); monkeypatch.delenv("ALLOWED_ORIGIN_REGEX")
        importlib.reload(main)


def test_docs_are_hidden_by_default(client):
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404


def test_security_headers(client):
    r = client.get("/health")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["cache-control"] == "no-store"
    assert r.headers["referrer-policy"] == "no-referrer"
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
    assert r.headers["strict-transport-security"] == "max-age=31536000"


def test_oversized_request_is_413(client, monkeypatch):
    use(monkeypatch, FakeRekognition([]))
    r = client.post("/detect-faces", content=b"x", headers={"content-length": str(main.MAX_REQUEST_BYTES + 1), "content-type": "multipart/form-data; boundary=x"})
    assert r.status_code == 413
    assert r.headers["cache-control"] == "no-store"  # the reject path also carries them


def test_origin_secret_locks_direct_calls(client, monkeypatch):
    import importlib

    m = importlib.reload(main)
    try:
        m.CF_SECRET = "s3creto"
        ok = client.get("/health", headers={"x-resguardo-origin": "s3creto"})
        assert ok.status_code == 200 and ok.json() == {"ok": True}
        no = client.get("/health")
        assert no.status_code == 403
        bad = client.get("/health", headers={"x-resguardo-origin": "otro"})
        assert bad.status_code == 403
        # The 403 carries each security header exactly once.
        names = [k.lower() for k, _ in bad.headers.multi_items()]
        for h in main.SECURITY_HEADERS:
            assert names.count(h.lower()) == 1, h
        # Rotation: "new,old" accepts both, nothing else.
        m.CF_SECRET = "nuevo,viejo"
        for value, code in (("nuevo", 200), ("viejo", 200), ("nuevo,viejo", 403), ("", 403)):
            assert client.get("/health", headers={"x-resguardo-origin": value}).status_code == code, value
        m.CF_SECRET = None
        plain = client.get("/health")
        assert plain.status_code == 200
    finally:
        m.CF_SECRET = None
        importlib.reload(main)


def test_default_cors_is_local_only():
    import importlib

    import os as _os
    saved = {k: _os.environ.get(k) for k in ("ALLOWED_ORIGINS", "ALLOWED_ORIGIN_REGEX")}
    _os.environ.pop("ALLOWED_ORIGINS", None)
    _os.environ.pop("ALLOWED_ORIGIN_REGEX", None)
    m = importlib.reload(main)
    try:
        assert "*" not in m.ALLOWED_ORIGINS
        assert all(o.startswith("http://localhost") or o.startswith("http://127.0.0.1") for o in m.ALLOWED_ORIGINS)
    finally:
        for k, v in saved.items():
            if v is None:
                _os.environ.pop(k, None)
            else:
                _os.environ[k] = v
        importlib.reload(main)


def test_streamed_body_without_content_length_is_capped(monkeypatch):
    import asyncio

    use(monkeypatch, FakeRekognition([]))
    monkeypatch.setattr(main, "MAX_REQUEST_BYTES", 2048)
    scope = {
        "type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST",
        "scheme": "https", "path": "/detect-faces", "raw_path": b"/detect-faces",
        "query_string": b"", "root_path": "", "headers": [(b"content-type", b"multipart/form-data; boundary=x")],
        "client": ("127.0.0.1", 12345), "server": ("host", 443),
    }
    sent = []
    head = (b"--x\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.jpg\"\r\n"
            b"Content-Type: application/octet-stream\r\n\r\n")
    calls = {"n": 0}

    async def receive():
        calls["n"] += 1
        body = head + b"a" * 1024 if calls["n"] == 1 else b"a" * 1024  # never ends: no closing boundary
        return {"type": "http.request", "body": body, "more_body": True}

    async def send(message):
        sent.append(message)

    asyncio.run(main.app(scope, receive, send))
    assert sent[0]["type"] == "http.response.start"
    assert sent[0]["status"] == 413  # the library body limit answers 413, header or not
    assert calls["n"] < 100_000  # the framework drains the leftover chunks once and discards them
    names = {k.decode().lower() for k, _ in sent[0]["headers"]}
    assert "cache-control" in names
    assert "content-security-policy" in names


def test_decompression_bomb_is_rejected(client, monkeypatch):
    fake = FakeRekognition([])
    use(monkeypatch, fake)
    buf = io.BytesIO()
    Image.new("1", (8000, 7000)).save(buf, format="PNG")  # 56 MP in a tiny file
    r = client.post("/detect-faces", files={"file": ("bomb.png", buf.getvalue(), "image/png")})
    assert r.status_code == 400


def test_faces_include_confidence(client, monkeypatch):
    use(monkeypatch, FakeRekognition([{"Left": 0.1, "Top": 0.1, "Width": 0.2, "Height": 0.2}]))
    r = client.post("/detect-faces", files={"file": ("a.jpg", jpeg(), "image/jpeg")})
    assert r.status_code == 200
    assert r.json()["faces"][0]["confidence"] == 99.9


class FakeDynamo:
    def __init__(self):
        self.calls = 0

    def update_item(self, TableName, Key, UpdateExpression, ExpressionAttributeValues, **kw):
        if self.calls > int(ExpressionAttributeValues[":room"]["N"]):
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        self.calls += int(ExpressionAttributeValues[":k"]["N"])



def test_daily_limit_blocks_detection(client, monkeypatch):
    fake = FakeDynamo()
    monkeypatch.setattr(main, "STATS_TABLE", "t")
    monkeypatch.setattr(main, "DAILY_LIMIT", 2)
    monkeypatch.setattr(main, "dynamodb", lambda: fake)
    use(monkeypatch, FakeRekognition([]))
    send = lambda: client.post("/detect-faces", files={"file": ("a.jpg", jpeg(), "image/jpeg")})
    assert send().status_code == 200
    assert send().status_code == 200
    r = send()
    assert r.status_code == 429 and r.json()["detail"]["limit"] == "daily"
