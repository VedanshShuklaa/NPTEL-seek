import json
from pathlib import Path

import httpx
import pytest
from test_nptel import catalogue_payload, course

from seek import pipeline
from seek.client import PoliteClient
from seek.nptel import CATALOGUE_URL, course_url

FIXTURES = Path(__file__).parent / "fixtures"
COURSE = "106106145"


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines()]


def handler(request: httpx.Request) -> httpx.Response:
    url = str(request.url)
    if url == CATALOGUE_URL:
        return httpx.Response(200, json=catalogue_payload([course(COURSE), course(106000001)]))
    if url == course_url(COURSE):
        return httpx.Response(200, content=(FIXTURES / "course_106106145.json").read_bytes())
    if url == course_url("106000001"):
        return httpx.Response(404)
    if "1PxjPehoFljFE4Pjv0PDf_dvsQDPrjwXS" in url:
        return httpx.Response(200, content=(FIXTURES / "en_lec01.vtt").read_bytes())
    if url.endswith("/Hindi/Lec-01.vtt"):
        return httpx.Response(200, content=(FIXTURES / "hi_lec01.vtt").read_bytes())
    if "drive.google.com" in url:
        return httpx.Response(200, content=b"<html>Virus scan warning</html>")
    return httpx.Response(404)


def test_end_to_end_on_mocked_http(tmp_path):
    paths = pipeline.Paths(tmp_path)
    client = PoliteClient(
        paths.raw, transport=httpx.MockTransport(handler), min_interval=0, sleep=lambda s: None
    )

    picked = pipeline.discover(client, paths, n=5, seed=1)
    assert [c["course_id"] for c in picked] == ["106000001", COURSE]

    pipeline.fetch(client, paths, [c["course_id"] for c in picked], langs=("English", "Hindi"))
    courses = {c["course_id"]: c for c in read_jsonl(paths.processed / "courses.jsonl")}
    assert courses["106000001"]["status"] == "http_404"
    assert courses[COURSE]["status"] == "ok"

    lessons = read_jsonl(paths.processed / "lessons.jsonl")
    assert len(lessons) == 45
    assert lessons[0]["fetch"] == {"English": "ok", "Hindi": "ok"}
    assert lessons[1]["fetch"]["English"] == "not_vtt"
    # An HTML interstitial is not kept, so the next run asks again.
    assert client.cached(lessons[1]["subs"]["English"]) is None

    count = pipeline.chunk(client, paths, lang="English")
    chunks = read_jsonl(paths.processed / "chunks_en.jsonl")
    assert count == len(chunks) > 0
    first = chunks[0]
    assert first["id"] == f"en-{COURSE}-1-1270"
    assert first["course_title"].startswith("Programming, Data Structures")
    assert first["start_s"] == 1.27
    assert all(c["end_s"] - c["start_s"] <= 60 for c in chunks)

    report = pipeline.coverage(paths)
    row = next(r for r in report["courses"] if r["course_id"] == COURSE)
    assert row["lessons"] == 45
    assert row["english_ok"] == 1
    assert row["hindi_ok"] == 1
    assert row["english_listed"] == 18  # the fixture course lists English for 18 of 45 lectures
    assert row["avg_minutes"] > 10
    assert report["totals"]["lectures_chunked"] == 1
    md = (paths.reports / "coverage.md").read_text()
    assert COURSE in md and "| Total" in md


def test_spent_budget_keeps_finished_courses(tmp_path):
    paths = pipeline.Paths(tmp_path)
    client = PoliteClient(
        paths.raw,
        transport=httpx.MockTransport(handler),
        min_interval=0,
        sleep=lambda s: None,
        max_requests=3,
    )
    pipeline.fetch(client, paths, ["106000001", COURSE], langs=("English",))
    courses = read_jsonl(paths.processed / "courses.jsonl")
    assert [c["course_id"] for c in courses] == ["106000001"]
    assert read_jsonl(paths.processed / "lessons.jsonl") == []


def chunk_downloaded_subtitle(tmp_path, text):
    paths = pipeline.Paths(tmp_path)
    paths.processed.mkdir(parents=True)
    (paths.processed / "courses.jsonl").write_text(
        json.dumps({"course_id": COURSE, "title": "Example course"}) + "\n"
    )
    (paths.processed / "lessons.jsonl").write_text(
        json.dumps(
            {
                "course_id": COURSE,
                "lesson_id": 1,
                "title": "Lecture",
                "week": "Week 1",
                "youtube_id": "example",
                "subs": {"English": "https://example.org/subtitle.vtt"},
                "fetch": {"English": "ok"},
            }
        )
        + "\n"
    )
    with PoliteClient(
        paths.raw,
        min_interval=0,
        transport=httpx.MockTransport(lambda r: httpx.Response(200, text=text)),
    ) as client:
        client.get("https://example.org/subtitle.vtt")
        pipeline.chunk(client, paths)
    return paths


def test_chunk_quarantines_backwards_timestamps_without_reordering_speech(tmp_path):
    paths = chunk_downloaded_subtitle(
        tmp_path,
        "WEBVTT\n\n00:30.000 --> 00:40.000\nlater\n\n00:10.000 --> 00:20.000\nearlier\n",
    )
    assert read_jsonl(paths.processed / "chunks_en.jsonl") == []
    quality = json.loads((paths.reports / "chunk-quality-en.json").read_text())
    assert quality["excluded_subtitles"] == [
        {"course_id": COURSE, "lesson_id": 1, "reason": "non_monotonic_timestamps"}
    ]


def test_chunk_excludes_coarse_timing_but_keeps_valid_passages(tmp_path):
    paths = chunk_downloaded_subtitle(
        tmp_path,
        "WEBVTT\n\n00:00.000 --> 00:30.000\nfirst\n\n"
        "00:30.000 --> 02:00.000\ncoarsely timed\n\n"
        "02:00.000 --> 02:30.000\nlast\n",
    )
    chunks = read_jsonl(paths.processed / "chunks_en.jsonl")
    assert [(c["start_s"], c["end_s"], c["text"]) for c in chunks] == [
        (0, 30, "first"),
        (120, 150, "last"),
    ]
    quality = json.loads((paths.reports / "chunk-quality-en.json").read_text())
    assert quality["excluded_windows"] == [
        {
            "course_id": COURSE,
            "lesson_id": 1,
            "start_s": 30,
            "end_s": 120,
            "reason": "over_60_seconds",
        }
    ]


@pytest.mark.parametrize("body", [b"WEBVTT\n\n", b"<html>Download quota</html>"])
def test_subtitle_status_rejects_unusable_content_and_does_not_cache_it(tmp_path, body):
    with PoliteClient(
        tmp_path,
        transport=httpx.MockTransport(lambda r: httpx.Response(200, content=body)),
    ) as client:
        assert pipeline.subtitle_status(client, "https://example.org/subtitle.vtt") != "ok"
        assert client.cached("https://example.org/subtitle.vtt") is None
