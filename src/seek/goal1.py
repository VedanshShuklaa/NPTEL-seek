"""Goal 1 scrape: collect a timed English transcript for every mapped NPTEL lecture."""

import json
import logging
import threading
import time
from collections import Counter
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


BLOCK_PAUSE_S = 3600.0
MAX_BLOCK_PAUSE_S = 12 * 3600.0
IDLE_POLL_S = 30.0
PROGRESS_EVERY = 50


@dataclass
class LaneResult:
    done: int = 0
    failed: int = 0
    retried: int = 0
    blocked: bool = False
    blocks: int = 0
    seconds: float = 0.0
    interrupted: bool = False
    low_disk: bool = False

    @property
    def handled(self) -> int:
        return self.done + self.failed + self.retried


Lane = Callable[[int], LaneResult]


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


class _SharedLimit:
    """Lectures left in this run, across every lane. ``None`` means no limit."""

    def __init__(self, limit: int | None):
        self._left = limit
        self._lock = threading.Lock()

    def take(self) -> bool:
        with self._lock:
            if self._left is None:
                return True
            if self._left <= 0:
                return False
            self._left -= 1
            return True

    def give_back(self) -> None:
        with self._lock:
            if self._left is not None:
                self._left += 1


def _run_lane(
    store: LectureStore,
    name: str,
    lane: Lane,
    result: LaneResult,
    limit: _SharedLimit,
    upstream_done: Callable[[], bool],
    stop: threading.Event,
    clock: Callable[[], float],
    nap: Callable[[float], None],
) -> None:
    """One lecture at a time. Only this lane pauses on a block; the store keeps all progress."""
    pause = BLOCK_PAUSE_S
    while not stop.is_set():
        jobs = store.next_jobs(name, 1, clock())
        if not jobs:
            retry_at = store.next_retry_at(name)
            if retry_at is not None:
                nap(max(retry_at - clock(), 0.0))
            elif upstream_done():
                return
            else:
                nap(IDLE_POLL_S)
            continue
        if not limit.take():
            return

        started = clock()
        try:
            step = lane(1)
        except Exception as error:  # one bad lecture must not end a long unattended run
            log.exception("%s: crashed on %s", name, jobs[0].key)
            store.record(jobs[0].key, jobs[0].stage, "failed", error=f"crash: {error!r}"[:200])
            result.failed += 1
            continue
        finally:
            result.seconds += clock() - started

        result.done += step.done
        result.failed += step.failed
        result.retried += step.retried
        if step.blocked:
            limit.give_back()
            result.blocks += 1
            log.warning("%s: blocked, pausing this lane for %.0f s", name, pause)
            nap(pause)
            pause = min(pause * 2, MAX_BLOCK_PAUSE_S)
            continue
        if step.done:
            pause = BLOCK_PAUSE_S
        if result.handled and result.handled % PROGRESS_EVERY == 0:
            log.info("%s: %d done, %d failed", name, result.done, result.failed)


def run_lanes(
    store: LectureStore,
    lanes: Mapping[str, Lane],
    *,
    limit: int | None = None,
    clock: Callable[[], float] = time.time,
    sleep: Callable[[float], None] | None = None,
) -> dict[str, LaneResult]:
    """Run each lane on its own thread, in ladder order, until nothing is left.

    Lectures a lane gives up on move down the ladder, so a lane with no work stays alive until
    the lanes above it finish. Ctrl-C stops new work; every finished lecture is already saved.
    """
    stop = threading.Event()
    nap = sleep or stop.wait
    results = {name: LaneResult() for name in lanes}
    shared_limit = _SharedLimit(limit)
    threads: list[threading.Thread] = []

    for name, lane in lanes.items():
        earlier = list(threads)

        def upstream_done(earlier: list[threading.Thread] = earlier) -> bool:
            return not any(thread.is_alive() for thread in earlier)

        thread = threading.Thread(
            target=_run_lane,
            args=(store, name, lane, results[name], shared_limit, upstream_done, stop, clock, nap),
            name=f"lane-{name}",
            daemon=True,
        )
        threads.append(thread)
        thread.start()

    try:
        for thread in threads:
            while thread.is_alive():
                thread.join(0.2)
    except KeyboardInterrupt:
        log.warning("interrupted; saved work stays, and the next run resumes from it")
        stop.set()
        for thread in threads:
            thread.join(30)
        for result in results.values():
            result.interrupted = True
    return results


def status_summary(store: LectureStore) -> dict[str, Any]:
    """Where the scrape stands. Failure reasons count every attempt that did not succeed."""
    sources: Counter[str] = Counter()
    reasons: Counter[str] = Counter()
    for lecture in store.lectures():
        if lecture.source:
            sources[lecture.source] += 1
        for attempt in lecture.history:
            if attempt["status"] != "done":
                reasons[f"{attempt['source']}: {attempt['error']}"] += 1
    return {
        "counts": store.counts(),
        "stages": store.stage_counts(),
        "sources": dict(sources),
        "failure_reasons": dict(reasons.most_common()),
    }
