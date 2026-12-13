"""Tests with a fake Rekognition client: no AWS calls, no credentials needed."""

import io

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient
from PIL import Image

from app import main
from app.faces import REKOGNITION_MAX_BYTES, prepare_image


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
        self.refs_seen = []

    def detect_faces(self, Image, Attributes):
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


def test_oversized_request_is_413(client, monkeypatch):
    use(monkeypatch, FakeRekognition([]))
    r = client.post("/detect-faces", content=b"x", headers={"content-length": str(main.MAX_REQUEST_BYTES + 1), "content-type": "multipart/form-data; boundary=x"})
    assert r.status_code == 413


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
        self.n = None

    def get_item(self, TableName, Key):
        return {"Item": {"pk": Key["pk"], "n": {"N": str(self.n)}}} if self.n is not None else {}

    def update_item(self, TableName, Key, UpdateExpression, ExpressionAttributeValues, **kw):
        if Key["pk"]["S"].startswith("calls#"):  # daily budget
            used = self.calls if hasattr(self, "calls") else 0
            room = int(ExpressionAttributeValues[":room"]["N"])
            if used > room:
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
            self.calls = used + int(ExpressionAttributeValues[":k"]["N"])
            return
        self.n = (self.n or 0) + int(ExpressionAttributeValues[":k"]["N"])


def test_counter_adds_and_reads(client, monkeypatch):
    fake = FakeDynamo()
    monkeypatch.setattr(main, "STATS_TABLE", "t")
    monkeypatch.setattr(main, "dynamodb", lambda: fake)
    assert client.get("/stats").json() == {"protected": 0}
    assert client.post("/stats/protected", json={"count": 3}).status_code == 204
    assert client.post("/stats/protected", json={"count": 2}).status_code == 204
    assert client.get("/stats").json() == {"protected": 5}


def test_counter_rejects_bad_counts(client, monkeypatch):
    monkeypatch.setattr(main, "STATS_TABLE", "t")
    monkeypatch.setattr(main, "dynamodb", lambda: FakeDynamo())
    for bad in (0, -1, 51, "x"):
        assert client.post("/stats/protected", json={"count": bad}).status_code == 422


def test_counter_off_without_table(client, monkeypatch):
    monkeypatch.setattr(main, "STATS_TABLE", None)
    assert client.get("/stats").json() == {"protected": None}
    assert client.post("/stats/protected", json={"count": 1}).status_code == 204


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
