"""Week 1 pipeline: discover courses, fetch metadata and subtitles, chunk, report coverage.

Every stage reads and writes JSONL under ``data/processed``; raw responses live in the
client's cache under ``data/raw``, so each stage can be rerun on its own.
"""

import json
import logging
from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from pathlib import Path
from statistics import mean
from typing import Any

from seek.chunk import windows
from seek.client import BudgetExhausted, PoliteClient
from seek.nptel import (
    CATALOGUE_URL,
    course_url,
    looks_like_vtt,
    parse_catalogue,
    parse_course,
    select_slice,
)
from seek.vtt import parse_vtt

log = logging.getLogger(__name__)

LANG_CODES = {"English": "en", "Hindi": "hi"}


class Paths:
    def __init__(self, root: Path, reports: Path | None = None):
        self.root = Path(root)
        self.raw = self.root / "raw"
        self.processed = self.root / "processed"
        self.reports = Path(reports) if reports else self.root / "reports"


def _write_jsonl(path: Path, rows: Iterable[dict[str, Any]]) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with path.open("w", encoding="utf-8") as out:
        for row in rows:
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
            count += 1
    return count


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line]


def discover(client: PoliteClient, paths: Paths, *, n: int, seed: int) -> list[dict[str, Any]]:
    result = client.get(CATALOGUE_URL)
    if result.status != 200:
        raise RuntimeError(f"catalogue fetch failed with status {result.status}")
    courses = parse_catalogue(json.loads(result.body))
    _write_jsonl(paths.processed / "catalogue.jsonl", courses)
    picked = select_slice(courses, n=n, seed=seed)
    _write_jsonl(paths.processed / "slice.jsonl", picked)
    log.info("catalogue: %d courses; slice: %d (seed %d)", len(courses), len(picked), seed)
    return picked


def subtitle_status(client: PoliteClient, url: str) -> str:
    result = client.get(url)
    if result.status == 0:
        return "network"
    if result.status != 200:
        return f"http_{result.status}"
    if not result.body.strip():
        return (
            "empty_vtt"  # kept in the cache: the file itself is empty, so asking again won't help
        )
    if not looks_like_vtt(result.body):
        client.forget(url)
        return "not_vtt"
    if not parse_vtt(result.body.decode("utf-8", errors="replace")):
        client.forget(url)
        return "empty_vtt"
    return "ok"


def fetch(
    client: PoliteClient,
    paths: Paths,
    course_ids: Sequence[str],
    *,
    langs: Sequence[str] = ("English", "Hindi"),
) -> None:
    """Fetch course JSON and subtitles; on a spent request budget, keep finished courses only."""
    course_rows: list[dict[str, Any]] = []
    lesson_rows: list[dict[str, Any]] = []
    try:
        _fetch_courses(client, course_ids, langs, course_rows, lesson_rows)
    except BudgetExhausted:
        log.warning("request budget spent after %d courses; rerun to resume", len(course_rows))
    _write_jsonl(paths.processed / "courses.jsonl", course_rows)
    _write_jsonl(paths.processed / "lessons.jsonl", lesson_rows)


def _fetch_courses(
    client: PoliteClient,
    course_ids: Sequence[str],
    langs: Sequence[str],
    course_rows: list[dict[str, Any]],
    lesson_rows: list[dict[str, Any]],
) -> None:
    for position, course_id in enumerate(course_ids, 1):
        result = client.get(course_url(course_id))
        if result.status != 200:
            course_rows.append({"course_id": course_id, "status": f"http_{result.status}"})
            log.warning(
                "[%d/%d] %s: course JSON status %s",
                position,
                len(course_ids),
                course_id,
                result.status,
            )
            continue
        meta, lessons = parse_course(course_id, json.loads(result.body))
        for lesson in lessons:
            lesson["fetch"] = {
                lang: subtitle_status(client, lesson["subs"][lang])
                for lang in langs
                if lang in lesson["subs"]
            }
        course_rows.append({**meta, "status": "ok", "lessons": len(lessons)})
        lesson_rows.extend(lessons)
        ok = sum(lesson["fetch"].get("English") == "ok" for lesson in lessons)
        log.info(
            "[%d/%d] %s: %d lessons, %d English subtitles",
            position,
            len(course_ids),
            course_id,
            len(lessons),
            ok,
        )


def chunk(client: PoliteClient, paths: Paths, *, lang: str = "English") -> int:
    code = LANG_CODES[lang]
    titles = {c["course_id"]: c.get("title") for c in read_jsonl(paths.processed / "courses.jsonl")}
    excluded_subtitles: list[dict[str, Any]] = []
    excluded_windows: list[dict[str, Any]] = []

    def rows() -> Iterable[dict[str, Any]]:
        for lesson in read_jsonl(paths.processed / "lessons.jsonl"):
            if lesson.get("fetch", {}).get(lang) != "ok":
                continue
            cached = client.cached(lesson["subs"][lang])
            if cached is None:
                continue
            cues = parse_vtt(cached.body.decode("utf-8", errors="replace"))
            key = {"course_id": lesson["course_id"], "lesson_id": lesson["lesson_id"]}
            if any(b.start_ms < a.start_ms for a, b in zip(cues, cues[1:], strict=False)):
                excluded_subtitles.append({**key, "reason": "non_monotonic_timestamps"})
                continue
            for window in windows(cues):
                if window.end_ms - window.start_ms > 60_000:
                    excluded_windows.append(
                        {
                            **key,
                            "start_s": window.start_ms / 1000,
                            "end_s": window.end_ms / 1000,
                            "reason": "over_60_seconds",
                        }
                    )
                    continue
                yield {
                    "id": f"{code}-{lesson['course_id']}-{lesson['lesson_id']}-{window.start_ms}",
                    "lang": code,
                    "course_id": lesson["course_id"],
                    "lesson_id": lesson["lesson_id"],
                    "start_s": window.start_ms / 1000,
                    "end_s": window.end_ms / 1000,
                    "text": window.text,
                    "youtube_id": lesson["youtube_id"],
                    "title": lesson["title"],
                    "week": lesson["week"],
                    "course_title": titles.get(lesson["course_id"]),
                }

    count = _write_jsonl(paths.processed / f"chunks_{code}.jsonl", rows())
    paths.reports.mkdir(parents=True, exist_ok=True)
    (paths.reports / f"chunk-quality-{code}.json").write_text(
        json.dumps(
            {
                "generated": datetime.now(UTC).isoformat(timespec="seconds"),
                "lang": code,
                "chunks": count,
                "excluded_subtitles": excluded_subtitles,
                "excluded_windows": excluded_windows,
            },
            indent=1,
        )
    )
    log.info("%s: %d chunks", lang, count)
    return count


def coverage(paths: Paths) -> dict[str, Any]:
    courses = read_jsonl(paths.processed / "courses.jsonl")
    lessons = read_jsonl(paths.processed / "lessons.jsonl")
    lecture_end: dict[tuple[str, int], float] = {}
    chunk_count: dict[str, int] = defaultdict(int)
    for row in read_jsonl(paths.processed / "chunks_en.jsonl"):
        key = (row["course_id"], row["lesson_id"])
        lecture_end[key] = max(lecture_end.get(key, 0.0), row["end_s"])
        chunk_count[row["course_id"]] += 1

    by_course: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for lesson in lessons:
        by_course[lesson["course_id"]].append(lesson)

    def fetched(items: list[dict], lang: str, status: str = "ok") -> int:
        return sum(item.get("fetch", {}).get(lang) == status for item in items)

    rows = []
    for course in courses:
        if course["status"] != "ok":
            continue
        items = by_course[course["course_id"]]
        minutes = [end / 60 for (cid, _), end in lecture_end.items() if cid == course["course_id"]]
        rows.append(
            {
                "course_id": course["course_id"],
                "title": course.get("title"),
                "lessons": len(items),
                "with_youtube": sum(bool(item.get("youtube_id")) for item in items),
                "english_listed": sum("English" in item["subs"] for item in items),
                "english_ok": fetched(items, "English"),
                "hindi_listed": sum("Hindi" in item["subs"] for item in items),
                "hindi_ok": fetched(items, "Hindi"),
                "failed": sum(
                    status != "ok" for item in items for status in item.get("fetch", {}).values()
                ),
                "chunks": chunk_count[course["course_id"]],
                "avg_minutes": round(mean(minutes), 1) if minutes else None,
            }
        )

    total_lessons = sum(r["lessons"] for r in rows)
    totals = {
        "courses": len(rows),
        "lessons": total_lessons,
        "english_ok": sum(r["english_ok"] for r in rows),
        "hindi_ok": sum(r["hindi_ok"] for r in rows),
        "failed": sum(r["failed"] for r in rows),
        "lectures_chunked": len(lecture_end),
        "chunks": sum(chunk_count.values()),
        "hours": round(sum(lecture_end.values()) / 3600, 1),
        "avg_minutes": round(mean(lecture_end.values()) / 60, 1) if lecture_end else None,
    }
    report = {
        "generated": datetime.now(UTC).date().isoformat(),
        "totals": totals,
        "courses": rows,
        "failed_courses": [c for c in courses if c["status"] != "ok"],
    }
    paths.reports.mkdir(parents=True, exist_ok=True)
    (paths.reports / "coverage.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))
    (paths.reports / "coverage.md").write_text(_coverage_markdown(report), encoding="utf-8")
    return report


def _pct(part: int, whole: int) -> str:
    return f"{part} ({part / whole:.0%})" if whole else "0"


def _coverage_markdown(report: dict[str, Any]) -> str:
    t = report["totals"]
    lines = [
        "# Subtitle coverage",
        "",
        f"Generated {report['generated']}. {t['courses']} courses, {t['lessons']} lectures; "
        f"{t['lectures_chunked']} lectures ({t['hours']} h) chunked into {t['chunks']} windows.",
        "",
        "| Course | Title | Lectures | English subtitles | Hindi subtitles | Failed | Avg min |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for r in report["courses"]:
        link = f"[{r['course_id']}](https://nptel.ac.in/courses/{r['course_id']})"
        lines.append(
            f"| {link} | {r['title']} | {r['lessons']} | {_pct(r['english_ok'], r['lessons'])} "
            f"| {_pct(r['hindi_ok'], r['lessons'])} | {r['failed']} | {r['avg_minutes'] or '–'} |"
        )
    lines.append(
        f"| Total | | {t['lessons']} | {_pct(t['english_ok'], t['lessons'])} "
        f"| {_pct(t['hindi_ok'], t['lessons'])} | {t['failed']} | {t['avg_minutes'] or '–'} |"
    )
    if report["failed_courses"]:
        lines += ["", "Courses whose metadata could not be fetched:", ""]
        lines += [f"- {c['course_id']}: {c['status']}" for c in report["failed_courses"]]
    return "\n".join(lines) + "\n"
