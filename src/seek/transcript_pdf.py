"""Official transcript PDFs: official text with coarse timing from the markers inside it.

NPTEL's PDFs mark time as ``(Refer Slide Time: 00:46)`` on its own line and as
``(Refer Time: 10:35)`` inside a sentence where a word was inaudible. Both become anchors. Text
between two anchors spreads across that interval by word count, so timing is approximate, and a
PDF whose timing cannot be estimated returns nothing rather than an invented time.
"""

import math
import random
import re
import statistics
import subprocess
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from seek.client import PoliteClient
from seek.goal1 import LaneResult, settle_failure, write_transcript
from seek.nptel import DRIVE_DOWNLOAD
from seek.pipeline import subtitle_status
from seek.state import OFFICIAL_PDF, Lecture, LectureStore
from seek.vtt import Cue, parse_vtt

_MARKER = re.compile(
    r"\(+\s*refer\s+(?:slide\s+)?time\s*:\s*(\d+)\s*:\s*(\d+)(?:\s*:\s*(\d+))?\s*\)+",
    re.IGNORECASE,
)
_DRIVE_VIEW = re.compile(r"^https://drive\.google\.com/file/d/([^/]+)/")
_LECTURE_LINE = re.compile(r"^\s*lecture\b.*\d\s*$", re.IGNORECASE)
_WORD = re.compile(r"[a-z0-9]+")

CUE_SECONDS = 15
PDFTOTEXT_TIMEOUT_S = 120
HEADER_INDENT = 8
MIN_SPEED_SAMPLE_S = 30
MIN_SPEED_SAMPLE_WORDS = 30
SPEED_LIMITS = (1.0, 4.0)  # words per second; outside this the measured speed is not believable
SHINGLE = 5
MIN_MATCHES = 20


def drive_download_url(url: str) -> str:
    match = _DRIVE_VIEW.match(url)
    return DRIVE_DOWNLOAD.format(match[1]) if match else url


def extract_text(pdf: bytes) -> str:
    """Text with layout kept, so centred header lines can be told from the body."""
    try:
        done = subprocess.run(
            ["pdftotext", "-layout", "-", "-"],
            input=pdf,
            capture_output=True,
            check=False,
            timeout=PDFTOTEXT_TIMEOUT_S,
        )
    except subprocess.TimeoutExpired:
        return ""
    return done.stdout.decode("utf-8", errors="replace") if done.returncode == 0 else ""


def _body(text: str) -> str:
    """Drop the centred title block at the top, page breaks and lone page numbers."""
    lines = text.replace("\f", "\n").splitlines()
    first_body = None
    for position, line in enumerate(lines):
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip())
        if indent < HEADER_INDENT and not _LECTURE_LINE.match(line):
            first_body = position
            break
    if first_body is None:
        return ""
    return "\n".join(line for line in lines[first_body:] if not line.strip().isdigit())


def _seconds(match: re.Match) -> int:
    total = 0
    for part in match.groups():
        if part is not None:
            total = total * 60 + int(part)
    return total


def _intervals(body: str) -> tuple[list[tuple[int, int, list[str]]], int, list[str]]:
    """Closed intervals as (start_s, end_s, words), then the last anchor and the words after it.

    An anchor that does not move time forward is ignored; its text stays where it is.
    """
    closed: list[tuple[int, int, list[str]]] = []
    start = 0
    words: list[str] = []
    position = 0
    for match in _MARKER.finditer(body):
        words.extend(body[position : match.start()].split())
        position = match.end()
        at = _seconds(match)
        if at > start:
            closed.append((start, at, words))
            start, words = at, []
    words.extend(body[position:].split())
    return closed, start, words


def _split(start_s: float, end_s: float, words: list[str]) -> list[Cue]:
    if not words:
        return []
    count = min(len(words), max(1, math.ceil((end_s - start_s) / CUE_SECONDS)))
    edges = [round((start_s + (end_s - start_s) * i / count) * 1000) for i in range(count + 1)]
    return [
        Cue(
            edges[i],
            edges[i + 1],
            " ".join(words[i * len(words) // count : (i + 1) * len(words) // count]),
        )
        for i in range(count)
    ]


def parse_transcript(text: str, duration_s: float | None = None) -> list[Cue]:
    """Timed cues from a PDF's text, or an empty list when no honest timing is possible."""
    closed, last_anchor, tail = _intervals(_body(text))
    if not closed:
        return []

    if duration_s and duration_s > last_anchor:
        end = float(duration_s)
    elif tail:
        spoken = sum(len(words) for _, _, words in closed)
        if last_anchor < MIN_SPEED_SAMPLE_S or spoken < MIN_SPEED_SAMPLE_WORDS:
            return []
        speed = min(max(spoken / last_anchor, SPEED_LIMITS[0]), SPEED_LIMITS[1])
        end = last_anchor + len(tail) / speed
    else:
        end = float(last_anchor)

    cues: list[Cue] = []
    for start_s, end_s, words in closed:
        cues.extend(_split(start_s, end_s, words))
    cues.extend(_split(last_anchor, end, tail))
    return cues


def _fetch_pdf(client: PoliteClient, lecture: Lecture) -> tuple[bytes, str]:
    """PDF bytes and ``ok``, or empty bytes and the failure. Drive's HTML pages leave the cache."""
    assert lecture.pdf_url  # only called for lectures with one
    url = drive_download_url(lecture.pdf_url)
    fetched = client.get(url)
    if fetched.status == 0:
        return b"", "network"
    if fetched.status != 200:
        return b"", f"http_{fetched.status}"
    if not fetched.body.strip():
        return b"", "empty_pdf"
    if not fetched.body.lstrip().startswith(b"%PDF"):
        client.forget(url)
        return b"", "not_pdf"
    return fetched.body, "ok"


def fetch_pdf_lane(
    store: LectureStore,
    client: PoliteClient,
    root: Path,
    limit: int,
    now: Callable[[], float] = time.time,
    extract: Callable[[bytes], str] = extract_text,
) -> LaneResult:
    result = LaneResult()
    for lecture in store.next_jobs("storage", limit, now()):
        pdf, status = _fetch_pdf(client, lecture)
        if status != "ok":
            settle_failure(store, lecture, OFFICIAL_PDF, status, result, now())
            continue
        cues = parse_transcript(extract(pdf))
        if not cues:
            settle_failure(store, lecture, OFFICIAL_PDF, "no_timing", result, now())
            continue
        write_transcript(root, lecture, cues, OFFICIAL_PDF, "markers")
        store.record(lecture.key, OFFICIAL_PDF, "done")
        result.done += 1
    return result


def _timed_shingles(cues: list[Cue]) -> dict[tuple[str, ...], float | None]:
    """Each run of words to the second it starts; a run seen twice maps to None."""
    timed: list[tuple[str, float]] = []
    for cue in cues:
        words = _WORD.findall(cue.text.lower())
        step = (cue.end_ms - cue.start_ms) / 1000 / max(len(words), 1)
        timed.extend((word, cue.start_ms / 1000 + i * step) for i, word in enumerate(words))
    shingles: dict[tuple[str, ...], float | None] = {}
    for i in range(len(timed) - SHINGLE + 1):
        key = tuple(word for word, _ in timed[i : i + SHINGLE])
        shingles[key] = None if key in shingles else timed[i][1]
    return shingles


def timing_errors(pdf_cues: list[Cue], caption_cues: list[Cue]) -> list[float]:
    """Seconds between a PDF's estimate and the captions, for word runs unique to both."""
    captions = _timed_shingles(caption_cues)
    errors = []
    for key, at in _timed_shingles(pdf_cues).items():
        truth = captions.get(key)
        if at is not None and truth is not None:
            errors.append(abs(at - truth))
    return errors


def _percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int(len(ordered) * fraction))], 1)


def pdf_timing_check(
    store: LectureStore,
    client: PoliteClient,
    *,
    sample: int = 50,
    seed: int = 20261104,
    extract: Callable[[bytes], str] = extract_text,
) -> dict[str, Any]:
    """Compare PDF timing against official captions on lectures that have both."""
    both = sorted(
        (lecture for lecture in store.lectures() if lecture.vtt_url and lecture.pdf_url),
        key=lambda lecture: (lecture.course_id, lecture.lesson_id, lecture.youtube_id or ""),
    )
    picked = random.Random(seed).sample(both, min(sample, len(both)))
    rows: list[dict[str, Any]] = []
    skipped: dict[str, int] = {}
    pooled: list[float] = []

    def skip(reason: str) -> None:
        skipped[reason] = skipped.get(reason, 0) + 1

    for lecture in picked:
        assert lecture.vtt_url  # sampled only from lectures with one
        if subtitle_status(client, lecture.vtt_url) != "ok":
            skip("caption_failed")
            continue
        pdf, status = _fetch_pdf(client, lecture)
        if status != "ok":
            skip(status)
            continue
        cues = parse_transcript(extract(pdf))
        if not cues:
            skip("no_timing")
            continue
        caption = parse_vtt(client.get(lecture.vtt_url).body.decode("utf-8", errors="replace"))
        errors = timing_errors(cues, caption)
        if len(errors) < MIN_MATCHES:
            skip("no_overlap")
            continue
        pooled.extend(errors)
        rows.append(
            {
                "course_id": lecture.course_id,
                "lesson_id": lecture.lesson_id,
                "matches": len(errors),
                "median_error_s": round(statistics.median(errors), 1),
                "p90_error_s": _percentile(errors, 0.9),
            }
        )

    medians = [row["median_error_s"] for row in rows]
    return {
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "sampled": len(picked),
        "measured": len(rows),
        "skipped": skipped,
        "seed": seed,
        "median_of_lecture_medians_s": round(statistics.median(medians), 1) if medians else None,
        "p90_of_lecture_medians_s": _percentile(medians, 0.9) if medians else None,
        "pooled_median_error_s": round(statistics.median(pooled), 1) if pooled else None,
        "pooled_p90_error_s": _percentile(pooled, 0.9) if pooled else None,
        "lectures": rows,
    }
