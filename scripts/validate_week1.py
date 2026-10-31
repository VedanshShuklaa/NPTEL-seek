"""Audit the saved week-one corpus without network access or regenerating its chunks.

Run from the repository root: uv run python scripts/validate_week1.py
Raises on a broken invariant; writes reports/week1-validation.json only after all checks pass.
"""

import json
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path

from seek.client import PoliteClient
from seek.nptel import select_slice
from seek.pipeline import read_jsonl
from seek.vtt import parse_vtt


def main() -> None:
    processed = Path("data/processed")
    reports = Path("reports")
    lessons = {
        (row["course_id"], row["lesson_id"], row["youtube_id"]): row
        for row in read_jsonl(processed / "lessons.jsonl")
    }
    sample = read_jsonl(processed / "slice.jsonl")
    assert sample == select_slice(
        read_jsonl(processed / "catalogue.jsonl"), n=120, seed=20261031
    ), "course sample is not reproducible"
    report = {
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "sample": {"courses": 120, "seed": 20261031, "discipline": "CS", "type": "Video"},
        "checks": [
            "seeded sample reproduces exactly",
            "unique chunk IDs and correct lecture/video metadata",
            "nonempty text and positive intervals no longer than 60 seconds",
            "chronological, non-overlapping windows within each lecture",
            "each window's text and endpoints match its original subtitle cues",
            "at least 1000 distinct English lectures remain after quality exclusions",
            "coverage totals match the English corpus",
        ],
        "languages": {},
    }
    with PoliteClient(Path("data/raw"), max_requests=0) as client:
        for code, lang in (("en", "English"), ("hi", "Hindi")):
            chunks = read_jsonl(processed / f"chunks_{code}.jsonl")
            assert len({row["id"] for row in chunks}) == len(chunks), "duplicate chunk IDs"
            groups = defaultdict(list)
            for row in chunks:
                assert row["text"].strip() and row["youtube_id"], row["id"]
                assert 0 <= row["start_s"] < row["end_s"], row["id"]
                assert row["end_s"] - row["start_s"] <= 60.000001, row["id"]
                assert row["lang"] == code, row["id"]
                groups[row["course_id"], row["lesson_id"], row["youtube_id"]].append(row)
            for key, windows in groups.items():
                lesson = lessons[key]
                cached = client.cached(lesson["subs"][lang])
                assert cached is not None, key
                cues = parse_vtt(cached.body.decode("utf-8", errors="replace"))
                for a, b in zip(windows, windows[1:], strict=False):
                    assert a["end_s"] <= b["start_s"], (a["id"], b["id"])
                for window in windows:
                    start, end = round(window["start_s"] * 1000), round(window["end_s"] * 1000)
                    source = [cue for cue in cues if start <= cue.start_ms < end]
                    assert source, window["id"]
                    assert source[0].start_ms == start, window["id"]
                    assert max(cue.end_ms for cue in source) == end, window["id"]
                    assert " ".join(cue.text for cue in source) == window["text"], window["id"]
                    assert window["youtube_id"] == lesson["youtube_id"], window["id"]
            quality = json.loads((reports / f"chunk-quality-{code}.json").read_text())
            assert quality["chunks"] == len(chunks), "stale quality report"
            report["languages"][code] = {
                "lectures": len(groups),
                "chunks": len(chunks),
                "excluded_subtitle_tracks": len(quality["excluded_subtitles"]),
                "excluded_windows": len(quality["excluded_windows"]),
                "passed": True,
            }
    english = report["languages"]["en"]
    assert english["lectures"] >= 1000, "week-one lecture target not reached"
    coverage = json.loads((reports / "coverage.json").read_text())["totals"]
    assert coverage["lectures_chunked"] == english["lectures"], "stale coverage report"
    assert coverage["chunks"] == english["chunks"], "stale coverage report"
    report["passed"] = True
    (reports / "week1-validation.json").write_text(json.dumps(report, indent=1) + "\n")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
