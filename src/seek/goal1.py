"""Goal 1 scrape: collect a timed English transcript for every mapped NPTEL lecture."""

import json
import logging
import random
import re
import socket
import threading
import time
from collections import Counter
from collections.abc import Callable, Collection, Mapping
from dataclasses import asdict, dataclass, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from seek.chunk import windows
from seek.client import PoliteClient
from seek.nptel import Downloads, course_url, downloads_url, parse_course, parse_downloads
from seek.pipeline import subtitle_status
from seek.state import (
    OFFICIAL_CAPTIONS,
    OFFICIAL_PDF,
    YOUTUBE_CAPTIONS,
    YOUTUBE_HUMAN,
    Key,
    Lecture,
    LectureStore,
)
from seek.vtt import Cue, parse_vtt

log = logging.getLogger(__name__)

_WORD = re.compile(r"[a-z0-9]+")
_LIVE_SESSION = re.compile(r"\blive session\b", re.IGNORECASE)
_BAD_PAYLOAD = (ValueError, KeyError, TypeError, AttributeError)
RETRY_LATER = {
    "not_vtt",
    "not_pdf",
    "network",
    "youtube_error",
    "gpu_error",
    "http_429",
    "http_403",
}
RETRY_DELAYS = (900.0, 3600.0)  # seconds before the second and third attempts


BLOCK_PAUSE_S = 3600.0
MAX_BLOCK_PAUSE_S = 12 * 3600.0
BLOCKS_PER_LECTURE = 3
IDLE_POLL_S = 30.0
TEMPORARY_STREAK = 5  # temporary failures in a row, across courses, mean the host is down
OFFLINE_POLL_S = 60.0
PROBE_HOSTS = ("www.youtube.com", "drive.google.com")
PROGRESS_EVERY = 50
MAX_WINDOW_MS = 60_000


@dataclass
class LaneResult:
    done: int = 0
    failed: int = 0
    retried: int = 0
    blocked: bool = False
    transient: int = 0
    blocks: int = 0
    block_reason: str | None = None
    seconds: float = 0.0
    interrupted: bool = False
    low_disk: bool = False
    crashed: str | None = None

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


def _without_live_sessions(lessons: list[dict]) -> list[dict]:
    """Drop live sessions filed under a lecture's lesson ID, which are often off-syllabus Q&A."""
    videos = Counter(str(lesson["lesson_id"]) for lesson in lessons)
    return [
        lesson
        for lesson in lessons
        if videos[str(lesson["lesson_id"])] == 1
        or not _LIVE_SESSION.search(lesson.get("title") or "")
    ]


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
    live_sessions_left_out = 0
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

        kept = _without_live_sessions(lessons)
        live_sessions_left_out += len(lessons) - len(kept)
        lessons = kept
        listing, listing_error = _fetch_downloads(client, course_id)
        if listing_error:
            listing_errors[course_id] = listing_error
        for lecture in _lectures(course_id, tier, meta, lessons, listing):
            store.add(lecture)
        store.record_course(
            course_id,
            "ok",
            title=meta.get("title"),
            tier=tier,
            lessons=len(lessons),
            error=listing_error,
        )
        log.info("[%d/%d] %s: %d lessons", position, len(courses), course_id, len(lessons))

    return {
        "courses_ok": len(courses) - len(course_errors),
        "course_errors": course_errors,
        "listing_errors": listing_errors,
        "live_sessions_left_out": live_sessions_left_out,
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
    temporary = status in RETRY_LATER or status.startswith("http_5")
    if temporary:
        result.transient += 1
    if temporary and lecture.attempts < len(RETRY_DELAYS):
        delay = RETRY_DELAYS[lecture.attempts]
        store.record(lecture.key, source, "retry", error=status, retry_at=now + delay)
        result.retried += 1
    else:
        store.record(lecture.key, source, "failed", error=status)
        result.failed += 1


def defer_blocked(
    store: LectureStore,
    lecture: Lecture,
    source: str,
    result: LaneResult,
    reason: str,
    now: float,
) -> None:
    """Report a block and move this lecture aside until after the lane's pause.

    The next lecture then shows whether the block lifted. A video that keeps matching on its own
    gives up on YouTube, so one false match cannot stall the lane for good.
    """
    result.blocked = True
    result.block_reason = reason[:200]
    if lecture.attempts < BLOCKS_PER_LECTURE - 1:
        delay = BLOCK_PAUSE_S * 2 ** (lecture.attempts + 1)
        store.record(lecture.key, source, "retry", error="blocked", retry_at=now + delay)
    else:
        store.record(lecture.key, source, "unavailable", error="repeated_block")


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
        assert lecture.vtt_url  # this lane only sees lectures with one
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

    def exhausted(self) -> bool:
        with self._lock:
            return self._left is not None and self._left <= 0

    def give_back(self) -> None:
        with self._lock:
            if self._left is not None:
                self._left += 1


def internet_reachable(connect: Callable[..., Any] = socket.create_connection) -> bool:
    """Whether a host the lanes use accepts a connection. Sends no request, so costs no quota."""
    for host in PROBE_HOSTS:
        try:
            connect((host, 443), timeout=5).close()
        except OSError:
            continue
        return True
    return False


def _run_lane(
    store: LectureStore,
    name: str,
    lane: Lane,
    result: LaneResult,
    limit: _SharedLimit,
    live_lanes: set[str],
    stop: threading.Event,
    clock: Callable[[], float],
    nap: Callable[[float], None],
    online: Callable[[], bool],
) -> None:
    """One lecture at a time. Only this lane pauses on a block; the store keeps all progress.

    Lanes feed each other, so one with no work waits until no running lane has any.
    """
    pause = BLOCK_PAUSE_S
    temporary_streak = 0
    streak_courses: set[str] = set()
    offline = False
    while not stop.is_set():
        jobs = store.next_jobs(name, 1, clock())
        if not jobs:
            if limit.exhausted() or store.pending_count(list(live_lanes)) == 0:
                return
            nap(IDLE_POLL_S)
            continue
        if not online():  # says nothing about the lecture, so it must not cost an attempt
            if not offline:
                log.warning("%s: no internet, waiting", name)
            offline = True
            nap(OFFLINE_POLL_S)
            continue
        if offline:
            log.info("%s: internet back", name)
            offline = False
        if not limit.take():
            return

        started = clock()
        try:
            step = lane(1)
        except OSError:
            raise  # a full disk or a missing tool would fail every lecture alike
        except Exception as error:  # one bad lecture must not end a long unattended run
            log.exception("%s: crashed on %s", name, jobs[0].key)
            assert jobs[0].stage  # pending lectures always have one
            store.record(jobs[0].key, jobs[0].stage, "failed", error=f"crash: {error!r}"[:200])
            result.failed += 1
            continue
        finally:
            result.seconds += clock() - started

        result.done += step.done
        result.failed += step.failed
        result.retried += step.retried
        result.transient += step.transient
        if step.transient:
            temporary_streak += 1
            streak_courses.add(jobs[0].course_id)
        elif step.handled:
            temporary_streak = 0
            streak_courses.clear()

        # Bad files cluster by course, so an outage has to show up in more than one.
        outage = temporary_streak >= TEMPORARY_STREAK and len(streak_courses) > 1
        if step.blocked or outage:
            if step.blocked:
                limit.give_back()
            reason = step.block_reason or f"{temporary_streak} temporary failures in a row"
            result.blocks += 1
            result.block_reason = reason
            log.warning("%s: blocked (%s), pausing this lane for %.0f s", name, reason, pause)
            nap(pause)
            pause = min(pause * 2, MAX_BLOCK_PAUSE_S)
            temporary_streak = 0
            streak_courses.clear()
            continue
        if step.done:
            pause = BLOCK_PAUSE_S
        if result.handled and result.handled % PROGRESS_EVERY == 0:
            log.info("%s: %d done, %d failed", name, result.done, result.failed)


def _run_guarded(
    store: LectureStore,
    name: str,
    lane: Lane,
    result: LaneResult,
    limit: _SharedLimit,
    live_lanes: set[str],
    stop: threading.Event,
    clock: Callable[[], float],
    nap: Callable[[float], None],
    online: Callable[[], bool],
) -> None:
    """Report whatever ends a lane early, so a thread never dies without a trace."""
    try:
        _run_lane(store, name, lane, result, limit, live_lanes, stop, clock, nap, online)
    except Exception as error:
        log.exception("%s: lane stopped", name)
        result.crashed = repr(error)[:200]
    finally:
        live_lanes.discard(name)


def run_lanes(
    store: LectureStore,
    lanes: Mapping[str, Lane],
    *,
    limit: int | None = None,
    clock: Callable[[], float] = time.time,
    sleep: Callable[[float], None] | None = None,
    online: Callable[[], bool] = lambda: True,
) -> dict[str, LaneResult]:
    """Run each lane on its own thread until no running lane has work left.

    Ctrl-C stops new work; every finished lecture is already saved. A lane that stops early says
    why in ``crashed``, and its lectures stay pending for the next run.
    """
    stop = threading.Event()
    nap = sleep or stop.wait
    results = {name: LaneResult() for name in lanes}
    shared_limit = _SharedLimit(limit)
    live_lanes = set(lanes)
    threads = [
        threading.Thread(
            target=_run_guarded,
            args=(
                store,
                name,
                lane,
                results[name],
                shared_limit,
                live_lanes,
                stop,
                clock,
                nap,
                online,
            ),
            name=f"lane-{name}",
            daemon=True,
        )
        for name, lane in lanes.items()
    ]
    for thread in threads:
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


def _chunk_lesson_ids(lectures: list[Lecture]) -> dict[Key, int | str]:
    """Lesson IDs for the web index, which keys a lecture by course and lesson.

    NPTEL reuses an ID for extras such as live sessions; those get a video suffix so that two
    videos never merge into one lecture. Every other ID stays a number, as earlier scrapes wrote.
    """
    videos: Counter[tuple[str, str]] = Counter()
    for lecture in lectures:
        videos[(lecture.course_id, lecture.lesson_id)] += 1
    ids: dict[Key, int | str] = {}
    for lecture in lectures:
        lesson = lecture.lesson_id
        if videos[(lecture.course_id, lesson)] > 1:
            ids[lecture.key] = f"{lesson}-{lecture.youtube_id}"
        else:
            ids[lecture.key] = int(lesson) if lesson.isdigit() else lesson
    return ids


def _concepts(client: PoliteClient, course_id: str) -> dict[str, str | None]:
    """NPTEL's concept notes, read only from the cache. A missing note is not worth a request."""
    cached = client.cached(course_url(course_id))
    if cached is None or cached.status != 200:
        return {}
    try:
        _, lessons = parse_course(course_id, json.loads(cached.body))
    except _BAD_PAYLOAD:
        return {}
    return {str(lesson["lesson_id"]): lesson.get("concepts_covered") for lesson in lessons}


def read_quarantine(path: Path, store: LectureStore) -> set[Key]:
    """Lectures a person has reviewed and excluded, by lesson or by whole course."""
    if not Path(path).exists():
        return set()
    listed = json.loads(Path(path).read_text())
    courses = {row["course_id"] for row in listed.get("courses", [])}
    lessons = {(row["course_id"], str(row["lesson_id"])) for row in listed.get("lessons", [])}
    return {
        lecture.key
        for lecture in store.lectures()
        if lecture.course_id in courses or (lecture.course_id, lecture.lesson_id) in lessons
    }


def write_chunks(
    store: LectureStore,
    client: PoliteClient,
    root: Path,
    *,
    quarantine: Collection[Key] = frozenset(),
) -> dict[str, Any]:
    """Cut every finished transcript into 30-60 s windows, in the format the web build reads."""
    lectures = sorted(
        store.lectures(),
        key=lambda row: (
            row.course_id,
            int(row.lesson_id) if row.lesson_id.isdigit() else 0,
            row.youtube_id or "",
        ),
    )
    lesson_ids = _chunk_lesson_ids(lectures)
    processed = Path(root) / "processed"
    processed.mkdir(parents=True, exist_ok=True)
    excluded: list[dict[str, Any]] = []
    unusable = set(quarantine)
    windows_over_limit = 0
    chunks = 0
    quarantined = 0

    with (processed / "chunks_en.jsonl").open("w", encoding="utf-8") as out:
        for lecture in lectures:
            if lecture.status != "done":
                continue
            if lecture.key in quarantine:
                quarantined += 1
                continue
            document = read_transcript(transcript_path(root, lecture))
            cues = document["cues"]
            reference = {"course_id": lecture.course_id, "lesson_id": lecture.lesson_id}
            if any(b.start_ms < a.start_ms for a, b in zip(cues, cues[1:], strict=False)):
                excluded.append({**reference, "reason": "non_monotonic_timestamps"})
                unusable.add(lecture.key)
                continue
            lesson_id = lesson_ids[lecture.key]
            for window in windows(cues):
                if window.end_ms - window.start_ms > MAX_WINDOW_MS:
                    windows_over_limit += 1
                    continue
                row = {
                    "id": f"en-{lecture.course_id}-{lesson_id}-{window.start_ms}",
                    "lang": "en",
                    "course_id": lecture.course_id,
                    "lesson_id": lesson_id,
                    "start_s": window.start_ms / 1000,
                    "end_s": window.end_ms / 1000,
                    "text": window.text,
                    "youtube_id": lecture.youtube_id,
                    "title": lecture.title,
                    "week": lecture.week,
                    "course_title": lecture.course_title,
                    "source": document["source"],
                    "timing": document["timing"],
                    "tier": lecture.tier,
                }
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
                chunks += 1

    _write_listing_files(store, client, processed, lectures, lesson_ids, unusable)
    return {
        "chunks": chunks,
        "quarantined": quarantined,
        "windows_over_60_s": windows_over_limit,
        "excluded_lectures": excluded,
    }


def _write_listing_files(
    store: LectureStore,
    client: PoliteClient,
    processed: Path,
    lectures: list[Lecture],
    lesson_ids: dict[Key, int | str],
    unusable: Collection[Key],
) -> None:
    """``slice``, ``courses`` and ``lessons``: what the web build reads beside the chunks."""
    courses = sorted(store.courses().values(), key=lambda row: row["course_id"])
    with (processed / "slice.jsonl").open("w", encoding="utf-8") as out:
        for course in courses:
            if course["status"] == "ok":
                row = {"course_id": course["course_id"], "title": course["title"]}
                out.write(json.dumps({**row, "tier": course["tier"]}, ensure_ascii=False) + "\n")
    with (processed / "courses.jsonl").open("w", encoding="utf-8") as out:
        for course in courses:
            out.write(json.dumps(course, ensure_ascii=False) + "\n")

    concepts = {course["course_id"]: _concepts(client, course["course_id"]) for course in courses}
    with (processed / "lessons.jsonl").open("w", encoding="utf-8") as out:
        for lecture in lectures:
            usable = lecture.status == "done" and lecture.key not in unusable
            row = {
                "course_id": lecture.course_id,
                "lesson_id": lesson_ids[lecture.key],
                "week": lecture.week,
                "title": lecture.title,
                "youtube_id": lecture.youtube_id,
                "concepts_covered": concepts.get(lecture.course_id, {}).get(lecture.lesson_id),
                "subs": {"English": lecture.vtt_url} if lecture.vtt_url else {},
                "fetch": {"English": "ok"} if usable else {},
            }
            out.write(json.dumps(row, ensure_ascii=False) + "\n")


def build_status_report(store: LectureStore) -> dict[str, Any]:
    """Lecture status per course and every lecture that ended without text, with its reason."""
    per_course: dict[str, Counter[str]] = {}
    sources: dict[str, Counter[str]] = {}
    failed: list[dict[str, Any]] = []
    for lecture in store.lectures():
        tally = per_course.setdefault(lecture.course_id, Counter())
        tally["lectures"] += 1
        tally[lecture.status] += 1
        if lecture.source:
            sources.setdefault(lecture.course_id, Counter())[lecture.source] += 1
        if lecture.status == "failed":
            failed.append(
                {
                    "course_id": lecture.course_id,
                    "lesson_id": lecture.lesson_id,
                    "youtube_id": lecture.youtube_id,
                    "title": lecture.title,
                    "error": lecture.error,
                }
            )

    courses = store.courses()
    rows = [
        {
            "course_id": course_id,
            "title": courses.get(course_id, {}).get("title"),
            "tier": courses.get(course_id, {}).get("tier"),
            "lectures": tally["lectures"],
            "done": tally["done"],
            "pending": tally["pending"],
            "failed": tally["failed"],
            "sources": dict(sources.get(course_id, {})),
        }
        for course_id, tally in sorted(per_course.items())
    ]
    summary = status_summary(store)
    total = summary["counts"]["lectures"]
    return {
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        **summary,
        "coverage": round(summary["counts"]["done"] / total, 4) if total else 0.0,
        "course_errors": {
            course_id: row["error"] for course_id, row in courses.items() if row["status"] != "ok"
        },
        "listing_errors": {
            course_id: row["error"]
            for course_id, row in courses.items()
            if row["status"] == "ok" and row["error"]
        },
        "courses": rows,
        "failed_lectures": failed,
    }


PILOT_SIZES = {
    "captions": 15,
    "pdf": 10,
    "youtube": 20,
    "known_failing_captions": 5,
    "gpu_check": 5,
}


def pick_pilot(
    lectures: list[Lecture],
    captions_fail: Callable[[Lecture], bool],
    has_official_text: Callable[[Lecture], bool],
    *,
    seed: int = 20261104,
) -> dict[str, list[Lecture]]:
    """A seeded mix covering every route, plus lectures with official text to score the GPU."""
    ordered = sorted(lectures, key=lambda row: (row.course_id, row.lesson_id, row.youtube_id or ""))
    captioned = [row for row in ordered if row.vtt_url]
    pools = {
        "captions": [
            row for row in captioned if not captions_fail(row) and not has_official_text(row)
        ],
        "pdf": [row for row in ordered if row.pdf_url and not row.vtt_url],
        "youtube": [row for row in ordered if not row.vtt_url and not row.pdf_url],
        "known_failing_captions": [row for row in captioned if captions_fail(row)],
        "gpu_check": [row for row in captioned if has_official_text(row) and row.youtube_id],
    }
    rng = random.Random(seed)
    return {
        name: rng.sample(pool, min(PILOT_SIZES[name], len(pool))) for name, pool in pools.items()
    }


def fill_pilot(target: LectureStore, picks: Mapping[str, list[Lecture]]) -> None:
    """Copy the picks into their own store. GPU-check rows go straight to the audio queue."""
    for name, rows in picks.items():
        for row in rows:
            if name == "gpu_check":
                row = replace(row, vtt_url=None, pdf_url=None, pdf_label=None)
                target.add(row)
                for stage in (YOUTUBE_HUMAN, YOUTUBE_CAPTIONS):
                    target.record(row.key, stage, "failed", error="pilot_forced_to_audio")
            else:
                target.add(row)


def word_error_rate(reference: str, hypothesis: str) -> float:
    """Word-level edit distance over the reference length, ignoring case and punctuation."""
    ref = _WORD.findall(reference.lower())
    hyp = _WORD.findall(hypothesis.lower())
    if not ref:
        return 0.0 if not hyp else 1.0
    previous = list(range(len(hyp) + 1))
    for i, word in enumerate(ref, 1):
        current = [i]
        for j, other in enumerate(hyp, 1):
            current.append(
                min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (word != other))
            )
        previous = current
    return previous[-1] / len(ref)


def record_run(root: Path, command: str, lanes: Mapping[str, LaneResult], wall_s: float) -> None:
    """Append one run's numbers to ``runs.jsonl``, the record behind time estimates."""
    Path(root).mkdir(parents=True, exist_ok=True)
    row = {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "command": command,
        "wall_s": round(wall_s, 1),
        "lanes": {name: asdict(result) for name, result in lanes.items()},
    }
    with (Path(root) / "runs.jsonl").open("a", encoding="utf-8") as out:
        out.write(json.dumps(row) + "\n")
