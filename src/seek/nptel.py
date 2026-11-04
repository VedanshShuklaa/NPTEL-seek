"""NPTEL endpoints and the pure parsing of what they return. No network here."""

import random
from dataclasses import dataclass, field
from typing import Any

from seek.devalue import page_data

CATALOGUE_URL = "https://nptel.ac.in/courses/__data.json"
DRIVE_DOWNLOAD = "https://drive.google.com/uc?export=download&id={}"
GCS_PUBLIC = "https://storage.googleapis.com/"
ENGLISH_LABELS = ("english-Verified", "english", "english-Unverified")  # best first


@dataclass(frozen=True)
class Downloads:
    """A course's downloads tab: English transcript PDFs and MP4s by lesson ID."""

    transcripts: dict[str, tuple[str, str]] = field(default_factory=dict)
    mp4: dict[str, str] = field(default_factory=dict)


def course_url(course_id: str) -> str:
    return f"https://nptel.ac.in/courses/{course_id}/__data.json"


def downloads_url(course_id: str) -> str:
    return f"https://nptel.ac.in/api/downloads/{course_id}"


def parse_downloads(payload: dict[str, Any]) -> Downloads:
    """Read ``/api/downloads``; a course with no downloads answers with no ``data`` at all."""
    data = payload.get("data") or {}
    transcripts: dict[str, tuple[str, str]] = {}
    for row in data.get("transcripts") or []:
        lesson_id = str(row["lesson_id"])
        offered = {d["language"]: d["url"] for d in row.get("downloads") or [] if d.get("url")}
        label = next((name for name in ENGLISH_LABELS if name in offered), None)
        if label and lesson_id not in transcripts:
            transcripts[lesson_id] = (label, offered[label])
    mp4: dict[str, str] = {}
    for row in data.get("course_downloads") or []:
        if row.get("url"):
            mp4.setdefault(str(row["lesson_id"]), row["url"])
    return Downloads(transcripts, mp4)


def parse_catalogue(payload: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "course_id": str(c["id"]),
            "title": c.get("title"),
            "professor": c.get("professor"),
            "institute": c.get("instituteName"),
            "discipline_id": str(c.get("disciplineId")),
            "content_type": c.get("contentType"),
            "noc": bool(c.get("noccourse")),
        }
        for c in page_data(payload)["courses"]
    ]


def select_slice(
    courses: list[dict[str, Any]],
    *,
    discipline_id: str = "106",
    content_type: str = "Video",
    n: int = 50,
    seed: int = 20261031,
) -> list[dict[str, Any]]:
    """Seeded random sample, so coverage numbers are not biased by hand-picking."""
    pool = sorted(
        (
            c
            for c in courses
            if c["discipline_id"] == discipline_id and c["content_type"] == content_type
        ),
        key=lambda c: c["course_id"],
    )
    picked = random.Random(seed).sample(pool, min(n, len(pool)))
    return sorted(picked, key=lambda c: c["course_id"])


def subtitle_url(ref: str | None) -> str | None:
    """NPTEL gives English as a bare Drive file ID and other languages as ``gs://`` paths."""
    if not ref:
        return None
    if ref.startswith("gs://"):
        return GCS_PUBLIC + ref.removeprefix("gs://")
    if ref.startswith(("http://", "https://")):
        return ref
    return DRIVE_DOWNLOAD.format(ref)


def parse_course(course_id: str, payload: dict[str, Any]) -> tuple[dict, list[dict[str, Any]]]:
    outline = page_data(payload)["courseOutline"]
    meta = {
        "course_id": course_id,
        "title": outline.get("title"),
        "professor": outline.get("professor"),
        "institute": outline.get("instituteName"),
        "content_type": outline.get("contentType"),
    }
    lessons = []
    for unit in outline.get("units") or []:
        for lesson in unit.get("lessons") or []:
            subs = {
                lang: url
                for lang, ref in (lesson.get("vtt_url") or {}).items()
                if (url := subtitle_url(ref))
            }
            lessons.append(
                {
                    "course_id": course_id,
                    "lesson_id": lesson["id"],
                    "week": unit.get("name"),
                    "title": lesson.get("name"),
                    "youtube_id": lesson.get("youtube_id"),
                    "concepts_covered": lesson.get("concepts_covered"),
                    "subs": subs,
                }
            )
    return meta, lessons


def looks_like_vtt(body: bytes) -> bool:
    """Drive answers quota and virus-scan problems with an HTML page and status 200."""
    return body.removeprefix(b"\xef\xbb\xbf").lstrip().startswith(b"WEBVTT")
