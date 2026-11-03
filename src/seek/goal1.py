"""Goal 1 scrape: collect a timed English transcript for every mapped NPTEL lecture."""

import json
import logging
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from seek.client import PoliteClient
from seek.nptel import Downloads, course_url, downloads_url, parse_course, parse_downloads
from seek.pipeline import subtitle_status
from seek.state import OFFICIAL_CAPTIONS, OFFICIAL_PDF, Lecture, LectureStore
from seek.vtt import Cue, parse_vtt

log = logging.getLogger(__name__)

_BAD_PAYLOAD = (ValueError, KeyError, TypeError, AttributeError)
RETRY_LATER = {"not_vtt", "not_pdf", "network", "http_429", "http_403"}
RETRY_DELAYS = (900.0, 3600.0)  # seconds before the second and third attempts


@dataclass
class LaneResult:
    done: int = 0
    failed: int = 0
    retried: int = 0
    blocked: bool = False


def main_courses(config: Mapping[str, Any]) -> dict[str, str]:
    """NPTEL course ID to tier. A course that is core for any programme counts as core."""
    tiers: dict[str, str] = {}
    for entry in config["courses"]:
        course_id = entry.get("main")
        if course_id and tiers.get(course_id) != "core":
            tiers[course_id] = entry["tier"]
    return tiers


def _fetch_downloads(client: PoliteClient, course_id: str) -> tuple[Downloads, str | None]:
    url = downloads_url(course_id)
    result = client.get(url)
    if result.status != 200:
        return Downloads(), f"http_{result.status}"
    try:
        return parse_downloads(json.loads(result.body)), None
    except _BAD_PAYLOAD as error:
        client.forget(url)
        return Downloads(), repr(error)


def _lectures(
    course_id: str, tier: str, meta: dict, lessons: list[dict], listing: Downloads
) -> list[Lecture]:
    videos: dict[str, set[str | None]] = {}
    for lesson in lessons:
        videos.setdefault(str(lesson["lesson_id"]), set()).add(lesson.get("youtube_id"))

    rows = []
    for lesson in lessons:
        lesson_id = str(lesson["lesson_id"])
        # A reused lesson ID covers several videos; the listing cannot say which one it means.
        shared = len(videos[lesson_id]) > 1
        pdf_label, pdf_url = (None, None)
        if not shared:
            pdf_label, pdf_url = listing.transcripts.get(lesson_id, (None, None))
        rows.append(
            Lecture(
                course_id=course_id,
                lesson_id=lesson_id,
                youtube_id=lesson.get("youtube_id") or None,
                title=lesson.get("title"),
                tier=tier,
                week=lesson.get("week"),
                course_title=meta.get("title"),
                vtt_url=lesson["subs"].get("English"),
                pdf_url=pdf_url,
                pdf_label=pdf_label,
                mp4_url=None if shared else listing.mp4.get(lesson_id),
            )
        )
    return rows


def plan_lectures(
    store: LectureStore, client: PoliteClient, courses: Mapping[str, str]
) -> dict[str, Any]:
    """Fill the store from course data and download listings. One bad course never stops it."""
    course_errors: dict[str, str] = {}
    listing_errors: dict[str, str] = {}
    for position, (course_id, tier) in enumerate(sorted(courses.items()), 1):
        url = course_url(course_id)
        result = client.get(url)
        error = None if result.status == 200 else f"http_{result.status}"
        meta: dict[str, Any] = {}
        lessons: list[dict[str, Any]] = []
        if error is None:
            try:
                meta, lessons = parse_course(course_id, json.loads(result.body))
            except _BAD_PAYLOAD as parse_error:
                client.forget(url)
                error = repr(parse_error)
        if error is not None:
            course_errors[course_id] = error
            store.record_course(course_id, "error", tier=tier, error=error)
            log.warning("[%d/%d] %s: %s", position, len(courses), course_id, error)
            continue

        listing, listing_error = _fetch_downloads(client, course_id)
        if listing_error:
            listing_errors[course_id] = listing_error
        for lecture in _lectures(course_id, tier, meta, lessons, listing):
            store.add(lecture)
        store.record_course(
            course_id, "ok", title=meta.get("title"), tier=tier, lessons=len(lessons)
        )
        log.info("[%d/%d] %s: %d lessons", position, len(courses), course_id, len(lessons))

    return {
        "courses_ok": len(courses) - len(course_errors),
        "course_errors": course_errors,
        "listing_errors": listing_errors,
        "lectures": store.counts()["lectures"],
        "stages": store.stage_counts(),
    }


def transcript_path(root: Path, lecture: Lecture) -> Path:
    video = lecture.youtube_id or "no-video"
    return Path(root) / "transcripts" / lecture.course_id / f"{lecture.lesson_id}-{video}.json"


def write_transcript(
    root: Path, lecture: Lecture, cues: list[Cue], source: str, timing: str
) -> Path:
    """Save one lecture's text. Written whole, so a crash never leaves half a transcript."""
    path = transcript_path(root, lecture)
    path.parent.mkdir(parents=True, exist_ok=True)
    document = {
        "course_id": lecture.course_id,
        "lesson_id": lecture.lesson_id,
        "youtube_id": lecture.youtube_id,
        "title": lecture.title,
        "source": source,
        "timing": timing,
        "label": lecture.pdf_label if source == OFFICIAL_PDF else None,
        "cues": [list(cue) for cue in cues],
    }
    partial = path.with_suffix(".tmp")
    partial.write_text(json.dumps(document, ensure_ascii=False), encoding="utf-8")
    partial.replace(path)
    return path


def read_transcript(path: Path) -> dict[str, Any]:
    document = json.loads(Path(path).read_text(encoding="utf-8"))
    document["cues"] = [Cue(*cue) for cue in document["cues"]]
    return document


def settle_failure(
    store: LectureStore,
    lecture: Lecture,
    source: str,
    status: str,
    result: LaneResult,
    now: float,
) -> None:
    """Rate limits and outages say nothing about the file, so those wait; the rest move on."""
    if status in RETRY_LATER and lecture.attempts < len(RETRY_DELAYS):
        delay = RETRY_DELAYS[lecture.attempts]
        store.record(lecture.key, source, "retry", error=status, retry_at=now + delay)
        result.retried += 1
    else:
        store.record(lecture.key, source, "failed", error=status)
        result.failed += 1


def fetch_captions_lane(
    store: LectureStore,
    client: PoliteClient,
    root: Path,
    limit: int,
    now: Callable[[], float] = time.time,
) -> LaneResult:
    """Official captions, the top of the ladder. The cache means held files cost no request."""
    result = LaneResult()
    for lecture in store.next_jobs("nptel", limit, now()):
        status = subtitle_status(client, lecture.vtt_url)
        if status != "ok":
            settle_failure(store, lecture, OFFICIAL_CAPTIONS, status, result, now())
            continue
        body = client.get(lecture.vtt_url).body
        cues = parse_vtt(body.decode("utf-8", errors="replace"))
        write_transcript(root, lecture, cues, OFFICIAL_CAPTIONS, "precise")
        store.record(lecture.key, OFFICIAL_CAPTIONS, "done")
        result.done += 1
    return result
