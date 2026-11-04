"""Find official text filed under the wrong lecture by comparing it with the video's own captions.

NPTEL has attached whole transcripts to the wrong lesson in several courses. Auto-captions come
from the video itself, so a lecture whose official text shares little with them is suspect. This
produces candidates for a person to review; nothing is excluded automatically.
"""

import json
import random
import re
import statistics
from collections import Counter
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Protocol

from seek.client import PoliteClient
from seek.goal1 import read_transcript, transcript_path
from seek.nptel import course_url, parse_course
from seek.pipeline import subtitle_status
from seek.state import OFFICIAL_CAPTIONS, OFFICIAL_PDF, Lecture, LectureStore
from seek.vtt import Cue, parse_vtt
from seek.youtube import NotEnglish, VideoUnavailable, YouTubeBlocked, YouTubeError

_WORD = re.compile(r"[a-z0-9]+")
SHINGLE = 3
SAMPLE_FLOOR = 0.1  # lower tail of the sample may itself hold bad lectures
# Lessons with another lesson's captions, from docs/research/2026-11-03-label-audit.md.
KNOWN_SHIFTED: tuple[tuple[str, int], ...] = (
    ("106106931", 14),
    ("106106931", 15),
    ("106106931", 16),
    ("106106931", 24),
    ("106106211", 73),
    ("106106211", 75),
    ("106106212", 18),
    ("106106212", 20),
)


class CaptionSource(Protocol):
    def captions(self, video_id: str) -> list[Cue]: ...


def _shingles(text: str) -> set[tuple[str, ...]]:
    words = _WORD.findall(text.lower())
    return {tuple(words[i : i + SHINGLE]) for i in range(len(words) - SHINGLE + 1)}


def overlap(official: str, captions: str) -> float:
    """Share of the shorter text's three-word runs that also appear in the other."""
    first, second = _shingles(official), _shingles(captions)
    if not first or not second:
        return 0.0
    return len(first & second) / min(len(first), len(second))


def choose_threshold(sample: Iterable[float], known_bad: Iterable[float]) -> tuple[float, bool]:
    """Midway between the known bad lessons and the sample's lower end, and whether a gap exists.

    With no gap, the threshold is the highest known bad score: it still catches those lessons,
    and the report says the score alone cannot separate them.
    """
    ordered = sorted(sample)
    worst_bad = max(known_bad)
    if not ordered:
        return worst_bad, False
    floor = ordered[int(len(ordered) * SAMPLE_FLOOR)]
    if floor <= worst_bad:
        return worst_bad, False
    return (floor + worst_bad) / 2, True


def _text(cues: list[Cue]) -> str:
    return " ".join(cue.text for cue in cues)


def _known_shifted_rows(
    client: PoliteClient, known: Iterable[tuple[str, int]]
) -> tuple[list[dict[str, Any]], int]:
    """These lessons sit outside the course map, so their captions come from the shared cache.

    Returns the lessons found and how many could not be read.
    """
    rows = []
    missing = 0
    for course_id, lesson_id in known:
        fetched = client.get(course_url(course_id))
        if fetched.status != 200:
            missing += 1
            continue
        try:
            _, lessons = parse_course(course_id, json.loads(fetched.body))
        except ValueError:
            missing += 1
            continue
        lesson = next((row for row in lessons if row["lesson_id"] == lesson_id), None)
        url = lesson["subs"].get("English") if lesson else None
        if (
            lesson is None
            or not url
            or not lesson.get("youtube_id")
            or subtitle_status(client, url) != "ok"
        ):
            missing += 1
            continue
        body = client.get(url).body.decode("utf-8", errors="replace")
        rows.append(
            {
                "course_id": course_id,
                "lesson_id": str(lesson_id),
                "youtube_id": lesson["youtube_id"],
                "official": _text(parse_vtt(body)),
            }
        )
    return rows, missing


def _load_done_rows(path: Path) -> dict[tuple[str, str], dict[str, Any]]:
    if not path.exists():
        return {}
    rows = [json.loads(line) for line in path.read_text().splitlines() if line]
    return {(row["kind"], row["youtube_id"]): row for row in rows}


def mismatch_check(
    store: LectureStore,
    client: PoliteClient,
    youtube: CaptionSource,
    root: Path,
    *,
    sample: int = 200,
    seed: int = 20261104,
    known_shifted: Iterable[tuple[str, int]] = KNOWN_SHIFTED,
) -> dict[str, Any]:
    """Compare official text with auto-captions. Resumes from saved rows after a block."""
    population = sorted(
        (
            lecture
            for lecture in store.lectures()
            if lecture.status == "done"
            and lecture.youtube_id
            and lecture.source in (OFFICIAL_CAPTIONS, OFFICIAL_PDF)
        ),
        key=lambda row: (row.course_id, row.lesson_id, row.youtube_id or ""),
    )
    picked: list[Lecture] = random.Random(seed).sample(population, min(sample, len(population)))
    rows_path = Path(root) / "mismatch-rows.jsonl"
    saved = _load_done_rows(rows_path)
    blocked = False

    temporary_errors = 0
    known_rows, known_missing = _known_shifted_rows(client, known_shifted)
    work: list[tuple[str, dict[str, Any]]] = [("known", known) for known in known_rows]
    for lecture in picked:
        work.append(
            (
                "sample",
                {
                    "course_id": lecture.course_id,
                    "lesson_id": lecture.lesson_id,
                    "youtube_id": lecture.youtube_id,
                    "source": lecture.source,
                    "path": transcript_path(root, lecture),
                },
            )
        )

    with rows_path.open("a", encoding="utf-8") as out:
        for kind, item in work:
            if (kind, item["youtube_id"]) in saved:
                continue
            row = {key: item[key] for key in ("course_id", "lesson_id", "youtube_id")}
            row["kind"] = kind
            row["source"] = item.get("source", OFFICIAL_CAPTIONS)
            try:
                captions = youtube.captions(item["youtube_id"])
            except YouTubeBlocked:
                blocked = True
                break
            except VideoUnavailable:
                row["skipped"] = "unavailable"
            except NotEnglish:
                row["skipped"] = "not_english"
            except YouTubeError:
                temporary_errors += 1  # may pass, so it stays unsaved for the next run
                continue
            else:
                if not captions:
                    row["skipped"] = "no_captions"
                else:
                    official = item.get("official")
                    if official is None:
                        official = _text(read_transcript(item["path"])["cues"])
                    row["overlap"] = round(overlap(official, _text(captions)), 4)
            saved[(kind, row["youtube_id"])] = row
            out.write(json.dumps(row) + "\n")
            out.flush()

    report = _report(saved.values(), blocked, sample, seed)
    return {**report, "temporary_errors": temporary_errors, "known_missing": known_missing}


def _report(
    rows: Iterable[dict[str, Any]], blocked: bool, sample: int, seed: int
) -> dict[str, Any]:
    rows = list(rows)
    measured = [row for row in rows if "overlap" in row]
    sampled = [row for row in measured if row["kind"] == "sample"]
    known = [row for row in measured if row["kind"] == "known"]
    scores = [row["overlap"] for row in sampled]

    if known:
        threshold, known_gap = choose_threshold(scores, [row["overlap"] for row in known])
    else:
        # No reference lessons: flag only far below the sample's own typical score.
        threshold, known_gap = (statistics.median(scores) / 4 if scores else 0.0), False
    return {
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "requested_sample": sample,
        "seed": seed,
        "compared": len(sampled),
        "blocked": blocked,
        "skipped": dict(Counter(row["skipped"] for row in rows if "skipped" in row)),
        "threshold": round(threshold, 4),
        "known_gap": known_gap,
        "median_overlap": round(statistics.median(scores), 4) if scores else None,
        "known_shifted": sorted(known, key=lambda row: row["overlap"]),
        "flagged": sorted(
            (row for row in sampled if row["overlap"] < threshold),
            key=lambda row: row["overlap"],
        ),
        "rows": sorted(sampled, key=lambda row: row["overlap"]),
    }
