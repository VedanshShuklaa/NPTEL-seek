import json
from pathlib import Path

import httpx

from seek.client import PoliteClient
from seek.goal1 import (
    fetch_captions_lane,
    main_courses,
    plan_lectures,
    read_transcript,
    transcript_path,
    write_transcript,
)
from seek.nptel import course_url, downloads_url
from seek.state import Lecture, LectureStore
from seek.vtt import Cue


def devalue_course(course_id: str, lessons: list[dict]) -> dict:
    """Encode a tiny course outline in devalue form, one entry per value."""
    flat: list = []

    def put(value) -> int:
        flat.append(None)
        at = len(flat) - 1
        if isinstance(value, dict):
            flat[at] = {k: put(v) for k, v in value.items()}
        elif isinstance(value, list):
            flat[at] = [put(v) for v in value]
        else:
            flat[at] = value
        return at

    put(
        {
            "courseOutline": {
                "title": f"Course {course_id}",
                "units": [{"name": "Week 1", "lessons": lessons}],
            }
        }
    )
    return {"type": "data", "nodes": [None, {"type": "data", "data": flat}]}


def lesson(lesson_id: int, youtube_id: str | None, vtt: str | None = None, name: str = "") -> dict:
    return {
        "id": lesson_id,
        "name": name or f"Lecture {lesson_id}",
        "youtube_id": youtube_id,
        "vtt_url": {"English": vtt} if vtt else {},
    }


def downloads(transcripts: dict[str, str], mp4: dict[str, str] | None = None) -> dict:
    return {
        "message": "Success",
        "data": {
            "transcripts": [
                {
                    "lesson_id": lesson_id,
                    "downloads": [{"language": "english-Verified", "url": url}],
                }
                for lesson_id, url in transcripts.items()
            ],
            "course_downloads": [
                {"lesson_id": lesson_id, "url": url} for lesson_id, url in (mp4 or {}).items()
            ],
        },
    }


def client_for(tmp_path: Path, pages: dict[str, tuple[int, bytes]]) -> PoliteClient:
    def handler(request: httpx.Request) -> httpx.Response:
        status, body = pages.get(str(request.url), (404, b""))
        return httpx.Response(status, content=body)

    return PoliteClient(
        tmp_path / "raw",
        min_interval=0,
        retries=0,
        transport=httpx.MockTransport(handler),
        sleep=lambda _: None,
    )


def page(payload: dict) -> tuple[int, bytes]:
    return 200, json.dumps(payload).encode()


def test_main_courses_core_wins_over_elective():
    config = {
        "courses": [
            {"code": "A", "tier": "elective", "main": "1", "backups": ["9"]},
            {"code": "B", "tier": "core", "main": "1", "backups": []},
            {"code": "C", "tier": "elective", "main": "2", "backups": []},
        ]
    }
    assert main_courses(config) == {"1": "core", "2": "elective"}


def test_plan_fills_store_from_course_and_downloads(tmp_path):
    pages = {
        course_url("1"): page(
            devalue_course("1", [lesson(1, "yt1", "driveid1"), lesson(2, "yt2"), lesson(3, "yt3")])
        ),
        downloads_url("1"): page(
            downloads({"1": "https://d/1", "2": "https://d/2"}, {"3": "https://m/3.mp4"})
        ),
    }
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, pages) as client:
        summary = plan_lectures(store, client, {"1": "core"})

    assert summary["courses_ok"] == 1
    assert summary["lectures"] == 3
    assert store.stage_counts() == {
        "official_captions": 1,
        "official_pdf": 1,
        "youtube_captions": 1,
    }
    first = store.next_jobs("nptel", 1, now=0)[0]
    assert first.lesson_id == "1"
    assert first.tier == "core"
    assert first.course_title == "Course 1"
    assert first.week == "Week 1"
    assert first.vtt_url.startswith("https://drive.google.com/uc?")
    assert store.next_jobs("storage", 1, now=0)[0].pdf_label == "english-Verified"
    assert store.next_jobs("youtube", 1, now=0)[0].mp4_url == "https://m/3.mp4"


def test_plan_continues_after_bad_course(tmp_path):
    pages = {
        course_url("1"): (200, b'{"type": "data", "nodes": []}'),
        course_url("2"): (200, b"not json"),
        course_url("3"): (500, b""),
        course_url("4"): page(devalue_course("4", [lesson(1, "yt1")])),
        downloads_url("4"): page(downloads({})),
    }
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, pages) as client:
        summary = plan_lectures(store, client, dict.fromkeys(["1", "2", "3", "4"], "core"))

    assert summary["courses_ok"] == 1
    assert summary["lectures"] == 1
    assert set(summary["course_errors"]) == {"1", "2", "3"}
    assert summary["course_errors"]["3"] == "http_500"
    assert store.courses()["1"]["status"] == "error"
    assert store.courses()["4"]["status"] == "ok"


def test_plan_keeps_course_when_downloads_listing_fails(tmp_path):
    pages = {
        course_url("1"): page(devalue_course("1", [lesson(1, "yt1", "driveid1")])),
        downloads_url("1"): (500, b""),
    }
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, pages) as client:
        summary = plan_lectures(store, client, {"1": "core"})
    assert summary["lectures"] == 1
    assert summary["listing_errors"] == {"1": "http_500"}


def test_plan_gives_no_shared_pdf_to_repeated_lesson_ids(tmp_path):
    """NPTEL reuses a lesson ID for extras such as a live session; the PDF belongs to only one."""
    pages = {
        course_url("1"): page(
            devalue_course(
                "1",
                [lesson(1, "yt1"), lesson(1, "yt-live", name="Live Session"), lesson(2, "yt2")],
            )
        ),
        downloads_url("1"): page(
            downloads({"1": "https://d/1", "2": "https://d/2"}, {"1": "https://m/1.mp4"})
        ),
    }
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, pages) as client:
        plan_lectures(store, client, {"1": "core"})

    assert [job.lesson_id for job in store.next_jobs("storage", 10, now=0)] == ["2"]
    repeated = store.next_jobs("youtube", 10, now=0)
    assert {job.youtube_id for job in repeated} == {"yt1", "yt-live"}
    assert all(job.pdf_url is None and job.mp4_url is None for job in repeated)


def test_plan_is_rerunnable_without_losing_progress(tmp_path):
    pages = {
        course_url("1"): page(devalue_course("1", [lesson(1, "yt1", "driveid1")])),
        downloads_url("1"): page(downloads({})),
    }
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, pages) as client:
        plan_lectures(store, client, {"1": "core"})
        key = store.next_jobs("nptel", 1, now=0)[0].key
        store.record(key, "official_captions", "done")
        plan_lectures(store, client, {"1": "core"})
    assert store.counts()["done"] == 1
    assert store.counts()["lectures"] == 1


FIXTURES = Path(__file__).parent / "fixtures"
VTT_URL = "https://drive.google.com/uc?export=download&id=caption1"
PDF_URL = "https://drive.google.com/file/d/pdf1/view"


def caption_lecture(**fields) -> Lecture:
    values = {
        "course_id": "106106145",
        "lesson_id": "1",
        "youtube_id": "yt1",
        "title": "Lecture 1",
        "tier": "core",
        "vtt_url": VTT_URL,
        "pdf_url": PDF_URL,
        "pdf_label": "english-Verified",
    }
    return Lecture(**{**values, **fields})


def counting_client(tmp_path: Path, responses: list[tuple[int, bytes]], **options) -> PoliteClient:
    """Answer requests from a list; the last answer repeats. ``client.calls`` counts them."""
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        status, body = responses[min(len(calls) - 1, len(responses) - 1)]
        return httpx.Response(status, content=body)

    client = PoliteClient(
        tmp_path / "raw",
        min_interval=0,
        transport=httpx.MockTransport(handler),
        sleep=lambda _: None,
        **options,
    )
    client.calls = calls
    return client


def caption_store(tmp_path: Path, **fields) -> LectureStore:
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(caption_lecture(**fields))
    return store


def real_vtt() -> bytes:
    return (FIXTURES / "en_lec01.vtt").read_bytes()


def test_vtt_ok_marks_done_with_source_official_captions(tmp_path):
    store = caption_store(tmp_path)
    with counting_client(tmp_path, [(200, real_vtt())]) as client:
        result = fetch_captions_lane(store, client, tmp_path, limit=10)

    assert (result.done, result.failed, result.blocked) == (1, 0, False)
    lecture = store.get(caption_lecture().key)
    assert lecture.status == "done"
    assert lecture.source == "official_captions"
    saved = read_transcript(transcript_path(tmp_path, lecture))
    assert saved["source"] == "official_captions"
    assert saved["timing"] == "precise"
    assert saved["lesson_id"] == "1"
    assert saved["cues"][0].start_ms >= 0
    assert saved["cues"][0].text


def test_http_404_moves_to_next_source(tmp_path):
    store = caption_store(tmp_path)
    with counting_client(tmp_path, [(404, b"")]) as client:
        result = fetch_captions_lane(store, client, tmp_path, limit=10)

    assert result.failed == 1
    lecture = store.get(caption_lecture().key)
    assert lecture.stage == "official_pdf"
    assert lecture.error == "http_404"
    assert not transcript_path(tmp_path, lecture).exists()


def test_500_retries_three_times_then_moves_on(tmp_path):
    store = caption_store(tmp_path)
    with counting_client(tmp_path, [(500, b"")], retries=3) as client:
        result = fetch_captions_lane(store, client, tmp_path, limit=10)
        assert len(client.calls) == 4  # first try plus three retries

    assert result.failed == 1
    assert store.get(caption_lecture().key).stage == "official_pdf"


def test_existing_all_cs_caption_is_reused_from_cache(tmp_path):
    with counting_client(tmp_path, [(200, real_vtt())]) as earlier:
        earlier.get(VTT_URL)

    store = caption_store(tmp_path)
    with counting_client(tmp_path, [(500, b"")]) as client:
        result = fetch_captions_lane(store, client, tmp_path, limit=10)
        assert client.calls == []
    assert result.done == 1


def test_drive_html_with_status_200_retries_later_then_moves_on(tmp_path):
    store = caption_store(tmp_path)
    html = b"<!DOCTYPE html><html>Google Drive - Virus scan warning</html>"
    with counting_client(tmp_path, [(200, html)]) as client:
        first = fetch_captions_lane(store, client, tmp_path, limit=10, now=lambda: 1000.0)
        lecture = store.get(caption_lecture().key)
        assert (first.done, first.failed, first.retried) == (0, 0, 1)
        assert lecture.stage == "official_captions"
        assert lecture.retry_at > 1000.0
        assert client.cached(VTT_URL) is None

        waiting = fetch_captions_lane(store, client, tmp_path, limit=10, now=lambda: 1000.0)
        assert (waiting.done, waiting.failed, waiting.retried) == (0, 0, 0)

        for _ in range(2):
            due = store.get(caption_lecture().key).retry_at
            last = fetch_captions_lane(store, client, tmp_path, limit=10, now=lambda d=due: d)

    assert last.failed == 1
    lecture = store.get(caption_lecture().key)
    assert lecture.stage == "official_pdf"
    assert lecture.error == "not_vtt"


def test_network_failure_retries_later_instead_of_leaving_official_text(tmp_path):
    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline")

    store = caption_store(tmp_path)
    client = PoliteClient(
        tmp_path / "raw",
        min_interval=0,
        retries=0,
        transport=httpx.MockTransport(down),
        sleep=lambda _: None,
    )
    with client:
        result = fetch_captions_lane(store, client, tmp_path, limit=10, now=lambda: 5.0)
    assert result.retried == 1
    assert store.get(caption_lecture().key).stage == "official_captions"


def test_lane_stops_at_limit(tmp_path):
    store = caption_store(tmp_path)
    store.add(caption_lecture(lesson_id="2", youtube_id="yt2"))
    with counting_client(tmp_path, [(200, real_vtt())]) as client:
        result = fetch_captions_lane(store, client, tmp_path, limit=1)
    assert result.done == 1
    assert store.counts()["pending"] == 1


def test_transcript_paths_stay_separate_for_repeated_lesson_ids(tmp_path):
    first = transcript_path(tmp_path, caption_lecture(youtube_id="yt1"))
    second = transcript_path(tmp_path, caption_lecture(youtube_id="yt2"))
    none = transcript_path(tmp_path, caption_lecture(youtube_id=None))
    assert len({first, second, none}) == 3
    assert first.parent == tmp_path / "transcripts" / "106106145"


def test_write_transcript_leaves_no_partial_file(tmp_path):
    lecture = caption_lecture()
    cues = [Cue(0, 1000, "hello")]
    path = write_transcript(tmp_path, lecture, cues, "official_captions", "precise")
    assert read_transcript(path)["cues"] == cues
    assert [p.name for p in path.parent.iterdir()] == [path.name]
