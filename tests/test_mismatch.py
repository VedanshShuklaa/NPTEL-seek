import json
from pathlib import Path

import httpx
import pytest

from seek.client import PoliteClient
from seek.goal1 import (
    build_status_report,
    read_quarantine,
    write_chunks,
    write_transcript,
)
from seek.mismatch import choose_threshold, mismatch_check, overlap
from seek.nptel import course_url
from seek.state import Lecture, LectureStore
from seek.vtt import Cue
from seek.youtube import NotEnglish, VideoUnavailable, YouTubeBlocked, YouTubeError

FIXTURES = Path(__file__).parent / "fixtures"


def fixture(name: str) -> str:
    return (FIXTURES / f"mismatch_{name}.txt").read_text()


def test_same_lecture_overlaps_high():
    assert overlap(fixture("same_official"), fixture("same_youtube")) > 0.25


def test_different_lecture_overlaps_low():
    assert overlap(fixture("same_official"), fixture("shifted_youtube")) < 0.05


def test_known_shifted_haskell_lesson_is_flagged():
    """Course 106106931: the official captions under "Folds" teach sorting."""
    shifted = overlap(fixture("shifted_official"), fixture("shifted_youtube"))
    same = overlap(fixture("same_official"), fixture("same_youtube"))
    threshold, _ = choose_threshold([same], [shifted])
    assert shifted < threshold < same


def test_overlap_of_nothing_is_zero():
    assert overlap("", "some words here today") == 0.0
    assert overlap("one two", "one two") == 0.0


def test_threshold_sits_in_the_gap():
    threshold, gap = choose_threshold([0.5, 0.6, 0.7, 0.8] * 5, [0.01, 0.02])
    assert 0.02 < threshold < 0.5
    assert gap is True


def test_threshold_reports_when_no_gap_exists():
    threshold, gap = choose_threshold([0.01, 0.05, 0.3, 0.3, 0.3], [0.2])
    assert gap is False
    assert threshold == pytest.approx(0.2)


def test_threshold_ignores_outliers_in_the_sample():
    """The sample may itself hold mismatched lectures; those must not close the gap."""
    sample = [0.01] + [0.5] * 19
    threshold, gap = choose_threshold(sample, [0.02])
    assert gap is True
    assert 0.02 < threshold < 0.5


# --- mismatch check ---


class ScriptedCaptions:
    def __init__(self, outcomes):
        self.outcomes = outcomes
        self.asked = []

    def captions(self, video_id):
        self.asked.append(video_id)
        outcome = self.outcomes[video_id]
        if isinstance(outcome, Exception):
            raise outcome
        return [Cue(0, 1000, outcome)] if outcome else []


def done_lecture(tmp_path, store, video, lesson, text, source="official_captions", course="1"):
    lecture = Lecture(
        course_id=course,
        lesson_id=lesson,
        youtube_id=video,
        title=f"Lecture {lesson}",
        tier="core",
        week="Week 1",
        course_title="Course",
        vtt_url="https://d/x",
    )
    store.add(lecture)
    if source == "official_captions":
        store.record(lecture.key, "official_captions", "done")
    else:
        store.record(lecture.key, "official_captions", "failed", error="http_404")
        store.record(lecture.key, source, "done")
    write_transcript(tmp_path, lecture, [Cue(0, 1000, text)], source, "precise")
    return lecture


def offline_client(tmp_path) -> PoliteClient:
    def handler(request):
        raise AssertionError(f"unexpected request {request.url}")

    return PoliteClient(
        tmp_path / "raw", min_interval=0, retries=0, transport=httpx.MockTransport(handler)
    )


SPOKEN = "the quick brown fox jumps over the lazy dog near the river bank today " * 4
OTHER = "binary search trees keep every key in sorted order for fast lookup always " * 4


def test_check_flags_a_mismatch_and_reports_threshold(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    for n in range(1, 21):
        done_lecture(tmp_path, store, f"v{n}", str(n), SPOKEN)
    done_lecture(tmp_path, store, "bad", "21", OTHER)
    done_lecture(tmp_path, store, "yt", "22", SPOKEN, source="youtube_human_captions")
    outcomes = {f"v{n}": SPOKEN for n in range(1, 21)}
    outcomes.update({"bad": SPOKEN})
    youtube = ScriptedCaptions(outcomes)

    with offline_client(tmp_path) as client:
        report = mismatch_check(store, client, youtube, tmp_path, sample=30, known_shifted=())

    assert "yt" not in youtube.asked  # its text came from YouTube, so comparing proves nothing
    assert report["compared"] == 21
    assert [row["youtube_id"] for row in report["flagged"]] == ["bad"]
    assert report["threshold"] > 0
    assert report["blocked"] is False


def test_check_resumes_without_asking_again(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    done_lecture(tmp_path, store, "v1", "1", SPOKEN)
    done_lecture(tmp_path, store, "v2", "2", SPOKEN)
    blocked = ScriptedCaptions({"v1": SPOKEN, "v2": YouTubeBlocked("429")})
    with offline_client(tmp_path) as client:
        first = mismatch_check(store, client, blocked, tmp_path, sample=5, known_shifted=())
    assert first["blocked"] is True
    assert first["compared"] == 1

    again = ScriptedCaptions({"v1": SPOKEN, "v2": SPOKEN})
    with offline_client(tmp_path) as client:
        second = mismatch_check(store, client, again, tmp_path, sample=5, known_shifted=())
    assert again.asked == ["v2"]
    assert second["compared"] == 2


def test_check_skips_gone_and_foreign_videos(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    done_lecture(tmp_path, store, "gone", "1", SPOKEN)
    done_lecture(tmp_path, store, "hindi", "2", SPOKEN)
    done_lecture(tmp_path, store, "quiet", "3", SPOKEN)
    youtube = ScriptedCaptions(
        {"gone": VideoUnavailable("private"), "hindi": NotEnglish("hi"), "quiet": ""}
    )
    with offline_client(tmp_path) as client:
        report = mismatch_check(store, client, youtube, tmp_path, sample=5, known_shifted=())
    assert report["compared"] == 0
    assert report["skipped"] == {"unavailable": 1, "not_english": 1, "no_captions": 1}


def test_check_counts_temporary_errors_and_missing_known_lessons(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    done_lecture(tmp_path, store, "flaky", "1", SPOKEN)
    youtube = ScriptedCaptions({"flaky": YouTubeError("timed out")})
    client = PoliteClient(
        tmp_path / "raw",
        min_interval=0,
        retries=0,
        transport=httpx.MockTransport(lambda r: httpx.Response(404)),
    )
    with client:
        report = mismatch_check(
            store, client, youtube, tmp_path, sample=5, known_shifted=(("404", 1),)
        )
    assert report["temporary_errors"] == 1
    assert report["known_missing"] == 1


def test_check_compares_known_shifted_lessons_from_cached_course_data(tmp_path):
    from test_goal1 import devalue_course, lesson

    vtt = b"WEBVTT\n\n00:00.000 --> 00:05.000\n" + OTHER.encode() + b"\n"
    pages = {
        course_url("9"): json.dumps(devalue_course("9", [lesson(5, "shift", "driveid")])).encode(),
        "https://drive.google.com/uc?export=download&id=driveid": vtt,
    }
    client = PoliteClient(
        tmp_path / "raw",
        min_interval=0,
        retries=0,
        transport=httpx.MockTransport(lambda r: httpx.Response(200, content=pages[str(r.url)])),
    )
    store = LectureStore(tmp_path / "state.sqlite")
    for n in range(1, 11):
        done_lecture(tmp_path, store, f"v{n}", str(n), SPOKEN)
    outcomes = {f"v{n}": SPOKEN for n in range(1, 11)}
    outcomes["shift"] = SPOKEN
    with client:
        report = mismatch_check(
            store,
            client,
            ScriptedCaptions(outcomes),
            tmp_path,
            sample=10,
            known_shifted=(("9", 5),),
        )
    assert len(report["known_shifted"]) == 1
    assert report["known_shifted"][0]["overlap"] == 0.0
    assert report["known_gap"] is True


# --- chunks ---


def timed_cues(seconds: int = 300, step: int = 5) -> list[Cue]:
    return [Cue(s * 1000, (s + step) * 1000, f"words at {s}") for s in range(0, seconds, step)]


def chunk_lecture(tmp_path, store, lesson="1", video="vvvvvvvvvv1", source="official_captions"):
    lecture = Lecture(
        course_id="106106145",
        lesson_id=lesson,
        youtube_id=video,
        title=f"Lecture {lesson}",
        tier="elective",
        week="Week 2",
        course_title="Algorithms",
        vtt_url="https://d/x" if source == "official_captions" else None,
        pdf_url="https://d/p" if source == "official_pdf" else None,
    )
    store.add(lecture)
    store.record(lecture.key, source, "done")
    write_transcript(tmp_path, lecture, timed_cues(), source, "precise")
    store.record_course("106106145", "ok", title="Algorithms", tier="elective", lessons=1)
    return lecture


def read_rows(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines()]


def test_chunk_rows_keep_existing_fields(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    chunk_lecture(tmp_path, store)
    with offline_client(tmp_path) as client:
        summary = write_chunks(store, client, tmp_path)

    rows = read_rows(tmp_path / "processed" / "chunks_en.jsonl")
    assert summary["chunks"] == len(rows) > 3
    first = rows[0]
    assert first["id"] == "en-106106145-1-0"
    assert first["lang"] == "en"
    assert first["course_id"] == "106106145"
    assert first["lesson_id"] == 1  # a number, as the earlier scrape wrote it
    assert first["start_s"] == 0.0
    assert first["end_s"] > 0
    assert first["text"].startswith("words at 0")
    assert first["youtube_id"] == "vvvvvvvvvv1"
    assert first["title"] == "Lecture 1"
    assert first["week"] == "Week 2"
    assert first["course_title"] == "Algorithms"
    assert first["source"] == "official_captions"
    assert first["timing"] == "precise"
    assert first["tier"] == "elective"


def test_chunk_ids_unique_with_repeated_lesson_ids(tmp_path):
    """The web index keys a lecture by course and lesson, so a shared ID must not merge videos."""
    store = LectureStore(tmp_path / "state.sqlite")
    chunk_lecture(tmp_path, store, "1", "aaaaaaaaaaa")
    chunk_lecture(tmp_path, store, "1", "bbbbbbbbbbb")
    chunk_lecture(tmp_path, store, "2", "ccccccccccc")
    with offline_client(tmp_path) as client:
        write_chunks(store, client, tmp_path)

    rows = read_rows(tmp_path / "processed" / "chunks_en.jsonl")
    assert len({row["id"] for row in rows}) == len(rows)
    lessons = {row["youtube_id"]: row["lesson_id"] for row in rows}
    assert lessons["aaaaaaaaaaa"] != lessons["bbbbbbbbbbb"]
    assert lessons["ccccccccccc"] == 2


def test_quarantined_lectures_not_chunked(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    chunk_lecture(tmp_path, store, "1", "aaaaaaaaaaa")
    chunk_lecture(tmp_path, store, "2", "bbbbbbbbbbb")
    quarantine = {("106106145", "1", "aaaaaaaaaaa")}
    with offline_client(tmp_path) as client:
        summary = write_chunks(store, client, tmp_path, quarantine=quarantine)

    rows = read_rows(tmp_path / "processed" / "chunks_en.jsonl")
    assert {row["youtube_id"] for row in rows} == {"bbbbbbbbbbb"}
    assert summary["quarantined"] == 1


def test_read_quarantine_handles_lessons_and_whole_courses(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    chunk_lecture(tmp_path, store, "1", "aaaaaaaaaaa")
    chunk_lecture(tmp_path, store, "2", "bbbbbbbbbbb")
    path = tmp_path / "quarantine.json"
    path.write_text(
        json.dumps({"lessons": [{"course_id": "106106145", "lesson_id": "2", "reason": "shift"}]})
    )
    assert read_quarantine(path, store) == {("106106145", "2", "bbbbbbbbbbb")}
    path.write_text(json.dumps({"courses": [{"course_id": "106106145", "reason": "shift"}]}))
    assert len(read_quarantine(path, store)) == 2
    assert read_quarantine(tmp_path / "missing.json", store) == set()


def test_non_monotonic_transcript_is_excluded_and_reported(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    lecture = chunk_lecture(tmp_path, store)
    write_transcript(
        tmp_path,
        lecture,
        [Cue(5000, 6000, "later"), Cue(1000, 2000, "earlier")],
        "official_captions",
        "precise",
    )
    with offline_client(tmp_path) as client:
        summary = write_chunks(store, client, tmp_path)
    assert summary["chunks"] == 0
    assert summary["excluded_lectures"][0]["reason"] == "non_monotonic_timestamps"
    lessons = read_rows(tmp_path / "processed" / "lessons.jsonl")
    assert lessons[0]["fetch"] == {}


def test_chunk_writes_the_files_the_web_build_reads(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    chunk_lecture(tmp_path, store)
    pending = Lecture(course_id="106106145", lesson_id="7", youtube_id="ppppppppppp", title="Later")
    store.add(pending)
    with offline_client(tmp_path) as client:
        write_chunks(store, client, tmp_path)

    processed = tmp_path / "processed"
    assert read_rows(processed / "slice.jsonl")[0]["course_id"] == "106106145"
    course = read_rows(processed / "courses.jsonl")[0]
    assert course["title"] == "Algorithms"
    assert course["status"] == "ok"
    lessons = {row["lesson_id"]: row for row in read_rows(processed / "lessons.jsonl")}
    assert lessons[1]["fetch"] == {"English": "ok"}
    assert lessons[7]["fetch"] == {}
    assert lessons[7]["title"] == "Later"
    assert lessons[7]["concepts_covered"] is None


def test_status_report_lists_each_course_and_what_failed(tmp_path):
    store = LectureStore(tmp_path / "state.sqlite")
    chunk_lecture(tmp_path, store)
    failed = Lecture(
        course_id="106106145", lesson_id="9", youtube_id=None, title="Gone", vtt_url="https://d/x"
    )
    store.add(failed)
    store.record(failed.key, "official_captions", "failed", error="http_404")

    report = build_status_report(store)
    assert report["counts"]["done"] == 1
    assert report["counts"]["failed"] == 1
    course = report["courses"][0]
    assert course["course_id"] == "106106145"
    assert course["title"] == "Algorithms"
    assert course["lectures"] == 2
    assert course["done"] == 1
    assert course["sources"] == {"official_captions": 1}
    assert report["failed_lectures"][0]["error"] == "http_404"
    store.record_course("106106145", "ok", title="Algorithms", error="http_500")
    assert build_status_report(store)["listing_errors"] == {"106106145": "http_500"}
    assert report["coverage"] == 0.5
