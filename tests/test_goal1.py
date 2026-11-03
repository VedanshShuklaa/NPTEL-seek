import json
from pathlib import Path

import httpx

from seek.client import PoliteClient
from seek.goal1 import main_courses, plan_lectures
from seek.nptel import course_url, downloads_url
from seek.state import LectureStore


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
