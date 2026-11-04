import json
import signal
import sqlite3
import threading
import time
from pathlib import Path

import httpx
import pytest

from seek.client import PoliteClient
from seek.goal1 import (
    OFFLINE_POLL_S,
    PROBE_HOSTS,
    LaneResult,
    fetch_captions_lane,
    fill_pilot,
    internet_reachable,
    main_courses,
    pick_pilot,
    plan_lectures,
    read_transcript,
    record_run,
    run_lanes,
    settle_failure,
    status_summary,
    transcript_path,
    word_error_rate,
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
    assert store.stage_counts() == {"official_captions": 1, "youtube_human_captions": 2}
    first = store.next_jobs("nptel", 1, now=0)[0]
    assert first.lesson_id == "1"
    assert first.tier == "core"
    assert first.course_title == "Course 1"
    assert first.week == "Week 1"
    assert first.vtt_url.startswith("https://drive.google.com/uc?")
    second, third = store.next_jobs("youtube", 2, now=0)
    assert second.pdf_label == "english-Verified"
    assert third.mp4_url == "https://m/3.mp4"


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
    assert "http_500" in store.courses()["1"]["error"]
    assert store.courses()["1"]["status"] == "ok"


def repeated_lesson_pages(extra_title: str) -> dict:
    return {
        course_url("1"): page(
            devalue_course(
                "1",
                [lesson(1, "yt1"), lesson(1, "yt-extra", name=extra_title), lesson(2, "yt2")],
            )
        ),
        downloads_url("1"): page(
            downloads({"1": "https://d/1", "2": "https://d/2"}, {"1": "https://m/1.mp4"})
        ),
    }


def test_plan_gives_no_shared_pdf_to_other_repeated_lesson_ids(tmp_path):
    """The listing cannot say which video a reused ID means, so neither gets its PDF."""
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, repeated_lesson_pages("Lecture 1 retake")) as client:
        plan_lectures(store, client, {"1": "core"})

    jobs = {job.youtube_id: job for job in store.next_jobs("youtube", 10, now=0)}
    assert jobs["yt2"].pdf_url == "https://d/2"
    assert all(jobs[v].pdf_url is None and jobs[v].mp4_url is None for v in ("yt1", "yt-extra"))


def test_plan_leaves_out_live_sessions_that_reuse_a_lesson_id(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, repeated_lesson_pages("Live Session 10-02-2024")) as client:
        summary = plan_lectures(store, client, {"1": "core"})

    jobs = {job.youtube_id: job for job in store.next_jobs("youtube", 10, now=0)}
    assert set(jobs) == {"yt1", "yt2"}
    assert jobs["yt1"].pdf_url == "https://d/1"
    assert jobs["yt1"].mp4_url == "https://m/1.mp4"
    assert summary["live_sessions_left_out"] == 1


def test_plan_keeps_a_lecture_about_live_sessions_with_its_own_lesson_id(tmp_path):
    pages = {
        course_url("1"): page(devalue_course("1", [lesson(1, "yt1", name="Live Session Basics")])),
        downloads_url("1"): page(downloads({})),
    }
    store = LectureStore(tmp_path / "state.sqlite")
    with client_for(tmp_path, pages) as client:
        summary = plan_lectures(store, client, {"1": "core"})
    assert summary["lectures"] == 1
    assert summary["live_sessions_left_out"] == 0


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
    assert lecture.stage == "youtube_human_captions"
    assert lecture.error == "http_404"
    assert not transcript_path(tmp_path, lecture).exists()


def test_500_retries_three_times_then_waits_and_finally_moves_on(tmp_path):
    store = caption_store(tmp_path)
    with counting_client(tmp_path, [(500, b"")], retries=3) as client:
        first = fetch_captions_lane(store, client, tmp_path, limit=10, now=lambda: 1000.0)
        assert len(client.calls) == 4  # first try plus three retries
        assert first.retried == 1
        for _ in range(2):
            due = store.get(caption_lecture().key).retry_at
            last = fetch_captions_lane(store, client, tmp_path, limit=10, now=lambda d=due: d)

    assert last.failed == 1
    assert store.get(caption_lecture().key).stage == "youtube_human_captions"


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
    assert lecture.stage == "youtube_human_captions"
    assert lecture.error == "not_vtt"


def test_empty_caption_file_moves_on_at_once(tmp_path):
    """Seen on course 106105165: Drive answers 200, text/vtt, zero bytes, for every lesson."""
    store = caption_store(tmp_path)
    with counting_client(tmp_path, [(200, b"")]) as client:
        result = fetch_captions_lane(store, client, tmp_path, limit=10, now=lambda: 1000.0)

    assert (result.failed, result.retried, result.transient) == (1, 0, 0)
    lecture = store.get(caption_lecture().key)
    assert lecture.stage == "youtube_human_captions"
    assert lecture.error == "empty_vtt"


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


# --- lane runner ---


class FakeClock:
    """Time moves only when a lane sleeps. ``hold`` lets a test keep one long sleep waiting."""

    def __init__(self, hold=None):
        self.now = 1000.0
        self.sleeps: list[float] = []
        self.hold = hold
        self._lock = threading.Lock()

    def __call__(self) -> float:
        with self._lock:
            return self.now

    def sleep(self, seconds: float) -> None:
        if self.hold:
            self.hold(seconds)
        with self._lock:
            self.sleeps.append(seconds)
            self.now += seconds
        time.sleep(0.001)


def lane_lecture(video: str, *, stage_urls: bool = True, **fields) -> Lecture:
    values = {
        "course_id": "1",
        "lesson_id": video.removeprefix("v"),
        "youtube_id": video,
        "title": video,
        "tier": "core",
        "vtt_url": "https://d/v" if stage_urls else None,
    }
    return Lecture(**{**values, **fields})


def scripted_lane(store, name, source, outcomes=None, clock=None):
    """A lane doing one lecture per call: scripted outcomes by video, then ``done``."""
    outcomes = {key: list(value) for key, value in (outcomes or {}).items()}
    asked: list[str] = []

    def lane(limit: int) -> LaneResult:
        result = LaneResult()
        for job in store.next_jobs(name, limit, clock() if clock else 0):
            asked.append(job.youtube_id)
            queue = outcomes.get(job.youtube_id)
            outcome = queue.pop(0) if queue else "done"
            if outcome == "blocked":
                result.blocked = True
                return result
            if outcome == "crash":
                raise ValueError("bad lecture")
            if outcome == "disk_full":
                raise OSError(28, "No space left on device")
            if outcome == "temporary":
                result.retried += 1
                result.transient += 1
                store.record(job.key, job.stage, "retry", error="network", retry_at=clock() + 1)
                return result
            if outcome == "failed":
                store.record(job.key, job.stage, "failed", error="http_404")
                result.failed += 1
            else:
                store.record(job.key, job.stage, "done")
                result.done += 1
        return result

    lane.asked = asked
    return lane


def test_block_pauses_only_that_lane(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    store.add(lane_lecture("v2", stage_urls=False))
    nptel_finished = threading.Event()

    def hold_long_sleeps(seconds):
        if seconds >= 3600:
            assert nptel_finished.wait(5), "the other lane did not keep working during the pause"

    clock = FakeClock(hold=hold_long_sleeps)
    youtube = scripted_lane(store, "youtube", "youtube_captions", {"v2": ["blocked"]}, clock)
    plain = scripted_lane(store, "nptel", "official_captions", clock=clock)

    def nptel(limit):
        result = plain(limit)
        if result.done:
            nptel_finished.set()
        return result

    results = run_lanes(
        store, {"nptel": nptel, "youtube": youtube}, limit=None, clock=clock, sleep=clock.sleep
    )

    assert plain.asked == ["v1"]
    assert youtube.asked == ["v2", "v2"]
    assert 3600 in clock.sleeps
    assert results["youtube"].blocks == 1
    assert results["youtube"].done == 1
    assert store.counts()["done"] == 2


def test_backoff_doubles_to_twelve_hours(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1", stage_urls=False))
    clock = FakeClock()
    lane = scripted_lane(store, "youtube", "youtube_captions", {"v1": ["blocked"] * 6}, clock)

    run_lanes(store, {"youtube": lane}, limit=None, clock=clock, sleep=clock.sleep)

    assert [s for s in clock.sleeps if s >= 3600] == [3600, 7200, 14400, 28800, 43200, 43200]
    assert store.counts()["done"] == 1


def test_backoff_resets_after_success(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    for video in ("v1", "v2"):
        store.add(lane_lecture(video, stage_urls=False))
    clock = FakeClock()
    outcomes = {"v1": ["blocked", "blocked"], "v2": ["blocked"]}
    lane = scripted_lane(store, "youtube", "youtube_captions", outcomes, clock)

    run_lanes(store, {"youtube": lane}, limit=None, clock=clock, sleep=clock.sleep)

    assert [s for s in clock.sleeps if s >= 3600] == [3600, 7200, 3600]


def test_resume_after_block_skips_finished_lectures(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    for video in ("v1", "v2", "v3"):
        store.add(lane_lecture(video, stage_urls=False))
    clock = FakeClock()
    lane = scripted_lane(store, "youtube", "youtube_captions", {"v2": ["blocked"]}, clock)
    run_lanes(store, {"youtube": lane}, limit=None, clock=clock, sleep=clock.sleep)
    assert lane.asked == ["v1", "v2", "v2", "v3"]

    again = scripted_lane(store, "youtube", "youtube_captions", clock=clock)
    run_lanes(store, {"youtube": again}, limit=None, clock=clock, sleep=clock.sleep)
    assert again.asked == []


def test_crash_in_one_lecture_is_recorded_and_run_continues(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    for video in ("v1", "v2"):
        store.add(lane_lecture(video))
    clock = FakeClock()
    lane = scripted_lane(store, "nptel", "official_captions", {"v1": ["crash"]}, clock)

    results = run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)

    assert results["nptel"].done == 1
    assert results["nptel"].failed == 1
    crashed = store.get(lane_lecture("v1").key)
    assert crashed.stage == "youtube_human_captions"
    assert "bad lecture" in crashed.error


def test_limit_is_shared_across_lanes(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    for video in ("v1", "v2", "v3"):
        store.add(lane_lecture(video))
    for video in ("v4", "v5", "v6"):
        store.add(lane_lecture(video, stage_urls=False))
    clock = FakeClock()
    first = scripted_lane(store, "nptel", "official_captions", clock=clock)
    second = scripted_lane(store, "youtube", "youtube_captions", clock=clock)

    results = run_lanes(
        store, {"nptel": first, "youtube": second}, limit=4, clock=clock, sleep=clock.sleep
    )

    assert results["nptel"].done + results["youtube"].done == 4
    assert store.counts()["done"] == 4


def test_ctrl_c_saves_state(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    for video in ("v1", "v2", "v3"):
        store.add(lane_lecture(video))
    plain = scripted_lane(store, "nptel", "official_captions")

    def lane(limit):
        result = plain(limit)
        signal.raise_signal(signal.SIGINT)
        time.sleep(0.5)
        return result

    results = run_lanes(store, {"nptel": lane}, limit=None)

    assert results["nptel"].interrupted is True
    done = store.counts()["done"]
    assert 1 <= done < 3
    reopened = LectureStore(tmp_path / "state.sqlite")
    assert reopened.counts()["done"] == done


def test_lane_picks_up_lectures_an_earlier_lane_passes_down(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    clock = FakeClock()
    nptel = scripted_lane(store, "nptel", "official_captions", {"v1": ["failed"]}, clock)
    youtube = scripted_lane(store, "youtube", "youtube_captions", clock=clock)

    results = run_lanes(
        store, {"nptel": nptel, "youtube": youtube}, limit=None, clock=clock, sleep=clock.sleep
    )

    assert youtube.asked == ["v1"]
    assert results["nptel"].failed == 1
    assert results["youtube"].done == 1


def test_lane_waits_for_a_retry_that_is_due_later(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    store.record(lane_lecture("v1").key, "official_captions", "retry", error="x", retry_at=1900.0)
    clock = FakeClock()
    lane = scripted_lane(store, "nptel", "official_captions", clock=clock)

    results = run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)

    assert results["nptel"].done == 1
    assert clock() >= 1900.0


def test_lanes_that_feed_each_other_both_finish(tmp_path):
    """Human track, then PDF, then auto-captions: YouTube feeds the PDF lane and back."""
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1", stage_urls=False, pdf_url="https://d/p"))
    clock = FakeClock()
    youtube = scripted_lane(store, "youtube", "", {"v1": ["failed"]}, clock)
    storage = scripted_lane(store, "storage", "", {"v1": ["failed"]}, clock)

    results = run_lanes(
        store, {"youtube": youtube, "storage": storage}, limit=None, clock=clock, sleep=clock.sleep
    )

    assert storage.asked == ["v1"]
    assert youtube.asked == ["v1", "v1"]
    assert results["youtube"].done == 1
    assert store.get(lane_lecture("v1").key).source == "youtube_captions"


def test_idle_lane_stops_when_the_limit_is_spent(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    store.add(lane_lecture("v2"))
    clock = FakeClock()
    nptel = scripted_lane(store, "nptel", "", clock=clock)
    idle = scripted_lane(store, "storage", "", clock=clock)
    results = run_lanes(
        store, {"nptel": nptel, "storage": idle}, limit=1, clock=clock, sleep=clock.sleep
    )
    assert results["nptel"].done == 1


def test_disk_error_stops_the_lane_and_burns_no_lectures(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    for video in ("v1", "v2"):
        store.add(lane_lecture(video))
    clock = FakeClock()
    lane = scripted_lane(store, "nptel", "", {"v1": ["disk_full"]}, clock)

    results = run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)

    assert "No space left" in results["nptel"].crashed
    assert lane.asked == ["v1"]
    assert store.counts()["pending"] == 2
    assert store.get(lane_lecture("v1").key).stage == "official_captions"


def test_a_stopped_lane_does_not_leave_the_others_waiting_forever(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    store.add(lane_lecture("v2", stage_urls=False))
    clock = FakeClock()
    nptel = scripted_lane(store, "nptel", "", {"v1": ["disk_full"]}, clock)
    youtube = scripted_lane(store, "youtube", "", clock=clock)

    results = run_lanes(
        store, {"nptel": nptel, "youtube": youtube}, limit=None, clock=clock, sleep=clock.sleep
    )

    assert results["nptel"].crashed
    assert results["youtube"].done == 1


def test_error_outside_a_lecture_is_reported_not_swallowed(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    clock = FakeClock()
    lane = scripted_lane(store, "nptel", "", clock=clock)

    def failing_jobs(*args, **kwargs):
        raise sqlite3.OperationalError("database is locked")

    store.next_jobs = failing_jobs
    results = run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)
    assert "database is locked" in results["nptel"].crashed


def test_a_run_of_temporary_failures_pauses_the_lane(tmp_path):
    """A long Drive outage must not use up every lecture's retries."""
    store = LectureStore(tmp_path / "state.sqlite")
    videos = [f"v{n}" for n in range(1, 8)]
    for number, video in enumerate(videos):
        store.add(lane_lecture(video, course_id=f"{number % 2}"))
    clock = FakeClock()
    first_five = [job.youtube_id for job in store.next_jobs("nptel", 5, now=clock())]
    outcomes = {video: ["temporary"] for video in first_five}
    lane = scripted_lane(store, "nptel", "", outcomes, clock)

    results = run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)

    assert results["nptel"].blocks == 1
    assert "temporary" in results["nptel"].block_reason
    assert 3600 in clock.sleeps
    assert store.counts()["done"] == 7


def test_bad_files_in_one_course_do_not_pause_the_lane(tmp_path):
    """Bad files cluster by course, so a run of them says nothing about the host."""
    store = LectureStore(tmp_path / "state.sqlite")
    videos = [f"v{n}" for n in range(1, 9)]
    for video in videos:
        store.add(lane_lecture(video))
    clock = FakeClock()
    lane = scripted_lane(store, "nptel", "", {v: ["temporary"] for v in videos}, clock)

    results = run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)

    assert results["nptel"].blocks == 0
    assert store.counts()["done"] == 8


def test_scattered_temporary_failures_do_not_pause_the_lane(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    videos = [f"v{n}" for n in range(1, 9)]
    for video in videos:
        store.add(lane_lecture(video))
    clock = FakeClock()
    lane = scripted_lane(store, "nptel", "", {"v1": ["temporary"], "v3": ["temporary"]}, clock)
    results = run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)
    assert results["nptel"].blocks == 0


def test_settle_failure_counts_only_temporary_faults(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    store.add(lane_lecture("v2"))
    result = LaneResult()
    settle_failure(store, lane_lecture("v1"), "official_captions", "http_503", result, 0.0)
    assert (result.retried, result.transient) == (1, 1)
    settle_failure(store, lane_lecture("v2"), "official_captions", "http_404", result, 0.0)
    assert (result.failed, result.transient) == (1, 1)


def test_empty_store_finishes_at_once(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    clock = FakeClock()
    lane = scripted_lane(store, "nptel", "official_captions", clock=clock)
    assert (
        run_lanes(store, {"nptel": lane}, limit=None, clock=clock, sleep=clock.sleep)["nptel"].done
        == 0
    )


def test_status_summary_counts_sources_and_failure_reasons(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1"))
    store.add(lane_lecture("v2"))
    store.record(lane_lecture("v1").key, "official_captions", "done")
    store.record(lane_lecture("v2").key, "official_captions", "failed", error="http_404")
    summary = status_summary(store)
    assert summary["counts"]["done"] == 1
    assert summary["sources"] == {"official_captions": 1}
    assert summary["stages"] == {"youtube_human_captions": 1}
    assert summary["failure_reasons"] == {"official_captions: http_404": 1}


# --- pilot ---


def pilot_lectures() -> list[Lecture]:
    rows = []
    for n in range(40):
        rows.append(lane_lecture(f"c{n}", lesson_id=str(n)))
    for n in range(40):
        rows.append(
            lane_lecture(f"p{n}", lesson_id=str(100 + n), vtt_url=None, pdf_url="https://d/p")
        )
    for n in range(40):
        rows.append(lane_lecture(f"y{n}", lesson_id=str(200 + n), vtt_url=None))
    return rows


def pilot_store(tmp_path, name="state.sqlite") -> LectureStore:
    store = LectureStore(tmp_path / name)
    for row in pilot_lectures():
        store.add(row)
    return store


def known_fail(lecture: Lecture) -> bool:
    return lecture.vtt_url is not None and int(lecture.lesson_id) < 10


def has_official(lecture: Lecture) -> bool:
    return lecture.vtt_url is not None and 10 <= int(lecture.lesson_id) < 20


def test_pilot_pick_takes_the_planned_mix(tmp_path):
    store = pilot_store(tmp_path)
    picks = pick_pilot(store.lectures(), known_fail, has_official, seed=7)
    assert {name: len(rows) for name, rows in picks.items()} == {
        "captions": 15,
        "pdf": 10,
        "youtube": 20,
        "known_failing_captions": 5,
        "gpu_check": 5,
    }
    assert all(known_fail(row) for row in picks["known_failing_captions"])
    assert all(has_official(row) for row in picks["gpu_check"])
    assert not any(known_fail(row) or has_official(row) for row in picks["captions"])
    assert all(row.pdf_url and not row.vtt_url for row in picks["pdf"])
    assert all(not row.vtt_url and not row.pdf_url for row in picks["youtube"])


def test_pilot_pick_is_seeded(tmp_path):
    store = pilot_store(tmp_path)
    first = pick_pilot(store.lectures(), known_fail, has_official, seed=7)
    again = pick_pilot(list(reversed(store.lectures())), known_fail, has_official, seed=7)
    other = pick_pilot(store.lectures(), known_fail, has_official, seed=8)
    keys = lambda picks: {name: [r.key for r in rows] for name, rows in picks.items()}  # noqa: E731
    assert keys(first) == keys(again)
    assert keys(first) != keys(other)


def test_fill_pilot_sends_gpu_check_lectures_to_the_audio_queue(tmp_path):
    store = pilot_store(tmp_path)
    picks = pick_pilot(store.lectures(), known_fail, has_official, seed=7)
    target = LectureStore(tmp_path / "pilot.sqlite")
    fill_pilot(target, picks)

    assert target.counts()["lectures"] == 55
    assert len(target.next_jobs("audio", 10, now=0)) == 5
    assert len(target.next_jobs("nptel", 100, now=0)) == 20
    assert len(target.next_jobs("youtube", 100, now=0)) == 30


def test_word_error_rate():
    assert word_error_rate("the cat sat", "the cat sat") == 0.0
    assert word_error_rate("the cat sat", "the dog sat") == pytest.approx(1 / 3)
    assert word_error_rate("the cat sat", "The, CAT sat!") == 0.0
    assert word_error_rate("the cat sat down", "the sat") == pytest.approx(2 / 4)
    assert word_error_rate("a b", "a b c d") == pytest.approx(1.0)
    assert word_error_rate("", "") == 0.0


def test_record_run_appends_a_line(tmp_path):
    record_run(tmp_path, "run", {"nptel": LaneResult(done=2)}, 12.5)
    record_run(tmp_path, "transcribe", {"audio": LaneResult(done=1)}, 3.0)
    rows = [json.loads(line) for line in (tmp_path / "runs.jsonl").read_text().splitlines()]
    assert [row["command"] for row in rows] == ["run", "transcribe"]
    assert rows[0]["wall_s"] == 12.5
    assert rows[0]["lanes"]["nptel"]["done"] == 2


def test_lane_waits_out_lost_internet_without_trying_a_lecture(tmp_path):
    """An outage says nothing about a lecture, so it must not use up that lecture's attempts."""
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1", stage_urls=False))
    clock = FakeClock()
    lane = scripted_lane(store, "youtube", "", clock=clock)
    answers = iter([False, False, False])
    seen_offline: list[list[str]] = []

    def online() -> bool:
        answer = next(answers, True)
        if not answer:
            seen_offline.append(list(lane.asked))
        return answer

    results = run_lanes(
        store, {"youtube": lane}, limit=None, clock=clock, sleep=clock.sleep, online=online
    )

    assert seen_offline == [[], [], []]
    assert clock.sleeps == [OFFLINE_POLL_S] * 3
    assert lane.asked == ["v1"]
    assert results["youtube"].blocks == 0
    assert store.counts()["done"] == 1


def test_lost_internet_outlasts_every_retry_delay_and_keeps_the_stage(tmp_path):
    """Without the wait, each try would fail and the lecture would lose its human track."""
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(lane_lecture("v1", stage_urls=False))
    first_stage = store.next_jobs("youtube", 1, 0)[0].stage
    clock = FakeClock()
    polls_left = [500]  # far longer than every retry delay added together

    def online() -> bool:
        polls_left[0] -= 1
        return polls_left[0] < 0

    def lane(limit: int) -> LaneResult:
        result = LaneResult()
        for job in store.next_jobs("youtube", limit, clock()):
            if polls_left[0] > 0:
                settle_failure(store, job, job.stage, "youtube_error", result, clock())
            else:
                store.record(job.key, job.stage, "done")
                result.done += 1
        return result

    run_lanes(store, {"youtube": lane}, limit=None, clock=clock, sleep=clock.sleep, online=online)

    lecture = store.lectures()[0]
    assert lecture.source == first_stage
    assert [entry["status"] for entry in lecture.history] == ["done"]


def test_internet_reachable_needs_only_one_host():
    closed: list[str] = []

    class Socket:
        def close(self) -> None:
            closed.append("closed")

    def second_answers(address, timeout):
        if address[0] == PROBE_HOSTS[0]:
            raise OSError("unreachable")
        return Socket()

    assert internet_reachable(second_answers) is True
    assert closed == ["closed"]


def test_internet_unreachable_when_no_host_answers():
    def refuse(address, timeout):
        raise OSError("Temporary failure in name resolution")

    assert internet_reachable(refuse) is False
