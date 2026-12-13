"""Face detection with Amazon Rekognition.

Everything happens in memory: images arrive as bytes, are sent to Rekognition
and discarded. No collections (IndexFaces) are used, so AWS keeps nothing.
"""

from __future__ import annotations

import io
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

from botocore.exceptions import ClientError
from PIL import Image, UnidentifiedImageError

# Rekognition accepts at most 5 MB of raw image bytes per call.
REKOGNITION_MAX_BYTES = 5 * 1024 * 1024
# Two boxes are the same face when they overlap more than this (intersection over union).
IOU_MATCH = 0.5
# Largest image accepted, in pixels (about 8000 x 6000). Stops "decompression bombs":
# small files that expand to huge images in memory.
MAX_PIXELS = 50_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS


class InvalidImage(ValueError):
    """The uploaded file is not an image Pillow can open."""


@dataclass
class Face:
    x: int
    y: int
    width: int
    height: int
    match: bool = False
    similarity: float | None = None
    confidence: float | None = None  # how sure DetectFaces is that this is a face (0-100)

    def as_dict(self) -> dict:
        d = {"x": self.x, "y": self.y, "width": self.width, "height": self.height, "match": self.match}
        if self.confidence is not None:
            d["confidence"] = round(self.confidence, 1)
        if self.similarity is not None:
            d["similarity"] = round(self.similarity, 1)
        return d


@dataclass
class DetectionResult:
    faces: list[Face] = field(default_factory=list)
    references_without_face: list[int] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "faces": [f.as_dict() for f in self.faces],
            "references_without_face": self.references_without_face,
        }


def prepare_image(data: bytes) -> tuple[bytes, int, int]:
    """Return (bytes for Rekognition, width, height of the image as received).

    Rekognition boxes are ratios (0..1), so shrinking the image to fit the
    5 MB limit does not change them: they are converted with the original size.
    """
    try:
        with Image.open(io.BytesIO(data)) as im:
            width, height = im.size
            if width * height > MAX_PIXELS:  # checked from the header, before decoding
                raise InvalidImage("image too large")
            im.load()
            if len(data) <= REKOGNITION_MAX_BYTES and im.format in ("JPEG", "PNG"):
                return data, width, height
            rgb = im.convert("RGB")
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise InvalidImage(str(exc)) from exc

    scale = 1.0
    while True:
        resized = rgb if scale == 1.0 else rgb.resize((max(1, int(width * scale)), max(1, int(height * scale))))
        buf = io.BytesIO()
        resized.save(buf, format="JPEG", quality=90)
        if buf.tell() <= REKOGNITION_MAX_BYTES or scale < 0.2:
            return buf.getvalue(), width, height
        scale *= 0.8


def _to_pixels(box: dict, width: int, height: int) -> tuple[int, int, int, int]:
    """Convert a Rekognition BoundingBox (ratios) to clamped pixel coordinates."""
    left = max(0.0, box.get("Left", 0.0))
    top = max(0.0, box.get("Top", 0.0))
    right = min(1.0, box.get("Left", 0.0) + box.get("Width", 0.0))
    bottom = min(1.0, box.get("Top", 0.0) + box.get("Height", 0.0))
    return (
        round(left * width),
        round(top * height),
        max(1, round((right - left) * width)),
        max(1, round((bottom - top) * height)),
    )


def _iou(a: dict, b: dict) -> float:
    ax2, ay2 = a["Left"] + a["Width"], a["Top"] + a["Height"]
    bx2, by2 = b["Left"] + b["Width"], b["Top"] + b["Height"]
    iw = max(0.0, min(ax2, bx2) - max(a["Left"], b["Left"]))
    ih = max(0.0, min(ay2, by2) - max(a["Top"], b["Top"]))
    inter = iw * ih
    union = a["Width"] * a["Height"] + b["Width"] * b["Height"] - inter
    return inter / union if union > 0 else 0.0


def _is_no_face_error(exc: ClientError) -> bool:
    return exc.response.get("Error", {}).get("Code") == "InvalidParameterException"


def detect_faces(client, image: bytes, references: list[bytes] | None = None, similarity_threshold: float = 90.0) -> DetectionResult:
    """Find every face in `image`; mark as `match` the ones that belong to any reference person.

    `client` is a boto3 Rekognition client (or anything with the same methods).
    """
    references = references or []
    target, width, height = prepare_image(image)
    prepared_refs = [prepare_image(r)[0] for r in references]

    detected = client.detect_faces(Image={"Bytes": target}, Attributes=["DEFAULT"])["FaceDetails"]
    boxes = [d["BoundingBox"] for d in detected]
    best: list[float | None] = [None] * len(boxes)
    without_face: list[int] = []

    def compare(ref: bytes):
        return client.compare_faces(
            SourceImage={"Bytes": ref},
            TargetImage={"Bytes": target},
            SimilarityThreshold=similarity_threshold,
        )

    # CompareFaces fails when the target has no faces, so only call it if DetectFaces found some.
    if prepared_refs and boxes:
        with ThreadPoolExecutor(max_workers=min(4, len(prepared_refs))) as pool:
            futures = [pool.submit(compare, r) for r in prepared_refs]
            for i, fut in enumerate(futures):
                try:
                    resp = fut.result()
                except ClientError as exc:
                    # The target has faces, so this means the reference photo has none.
                    if _is_no_face_error(exc):
                        without_face.append(i)
                        continue
                    raise
                for m in resp.get("FaceMatches", []):
                    mbox, sim = m["Face"]["BoundingBox"], m.get("Similarity", 0.0)
                    j = max(range(len(boxes)), key=lambda k: _iou(boxes[k], mbox))
                    if _iou(boxes[j], mbox) > IOU_MATCH and (best[j] is None or sim > best[j]):
                        best[j] = sim

    result = DetectionResult(references_without_face=without_face)
    for det, box, sim in zip(detected, boxes, best):
        x, y, w, h = _to_pixels(box, width, height)
        result.faces.append(Face(x, y, w, h, match=sim is not None, similarity=sim, confidence=det.get("Confidence")))
    return result
