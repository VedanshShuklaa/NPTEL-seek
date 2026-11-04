from pathlib import Path

from seek.state import Lecture, LectureStore


def lecture(lesson_id="1", youtube_id="yt1", **fields) -> Lecture:
    values = {
        "course_id": "106106001",
        "lesson_id": lesson_id,
        "youtube_id": youtube_id,
        "title": f"Lecture {lesson_id}",
        "tier": "core",
        "week": "Week 1",
        "course_title": "Algorithms",
        "vtt_url": "https://drive.google.com/uc?export=download&id=abc",
        "pdf_url": "https://drive.google.com/file/d/abc/view",
        "pdf_label": "english-Verified",
        "mp4_url": "https://media.dev.nptel.ac.in/a.mp4",
    }
    return Lecture(**{**values, **fields})


def store(tmp_path: Path) -> LectureStore:
    return LectureStore(tmp_path / "state.sqlite")


def test_add_is_idempotent(tmp_path):
    db = store(tmp_path)
    db.add(lecture())
    db.record(lecture().key, "official_captions", "done")
    db.add(lecture())
    assert db.counts()["lectures"] == 1
    assert db.counts()["done"] == 1


def test_repeated_lesson_ids_with_different_videos_stay_separate(tmp_path):
    db = store(tmp_path)
    db.add(lecture(youtube_id="yt1"))
    db.add(lecture(youtube_id="yt2", title="Live Session"))
    assert db.counts()["lectures"] == 2
    titles = {job.title for job in db.next_jobs("nptel", 10, now=0)}
    assert titles == {"Lecture 1", "Live Session"}


def test_next_jobs_skips_done_and_future_retries(tmp_path):
    db = store(tmp_path)
    for n in ("1", "2", "3"):
        db.add(lecture(n, f"yt{n}"))
    db.record(lecture("1", "yt1").key, "official_captions", "done")
    db.record(lecture("2", "yt2").key, "official_captions", "retry", error="not_vtt", retry_at=100)

    assert [j.lesson_id for j in db.next_jobs("nptel", 10, now=50)] == ["3"]
    assert {j.lesson_id for j in db.next_jobs("nptel", 10, now=100)} == {"2", "3"}
    assert db.next_retry_at("nptel") == 100


def test_each_lane_reads_only_rows_its_source_can_serve(tmp_path):
    db = store(tmp_path)
    db.add(lecture("1", "yt1"))
    db.add(lecture("2", "yt2", vtt_url=None))
    db.add(lecture("3", "yt3", vtt_url=None, pdf_url=None, pdf_label=None))
    db.add(lecture("4", None, vtt_url=None))
    assert [j.lesson_id for j in db.next_jobs("nptel", 10, now=0)] == ["1"]
    assert [j.lesson_id for j in db.next_jobs("youtube", 10, now=0)] == ["2", "3"]
    assert [j.lesson_id for j in db.next_jobs("storage", 10, now=0)] == ["4"]


def test_failed_source_moves_down_the_ladder_and_skips_missing_sources(tmp_path):
    db = store(tmp_path)
    db.add(lecture(pdf_url=None, pdf_label=None))
    db.record(lecture().key, "official_captions", "failed", error="http_404")
    assert db.next_jobs("nptel", 10, now=0) == []
    assert db.next_jobs("storage", 10, now=0) == []
    job = db.next_jobs("youtube", 10, now=0)[0]
    assert job.status == "pending"
    assert job.stage == "youtube_human_captions"
    assert job.error == "http_404"


def test_ladder_tries_a_human_track_before_the_pdf(tmp_path):
    db = store(tmp_path)
    db.add(lecture())
    key = lecture().key
    stages = []
    for source in ("official_captions", "youtube_human_captions", "official_pdf"):
        db.record(key, source, "failed", error="x")
        stages.append(db.get(key).stage)
    assert stages == ["youtube_human_captions", "official_pdf", "youtube_captions"]


def test_pending_count_covers_only_the_lanes_asked(tmp_path):
    db = store(tmp_path)
    db.add(lecture("1", "yt1"))
    db.add(lecture("2", "yt2", vtt_url=None))
    assert db.pending_count(["nptel"]) == 1
    assert db.pending_count(["nptel", "youtube"]) == 2
    assert db.pending_count(["storage"]) == 0
    assert db.pending_count([]) == 0


def test_rerunning_add_fills_in_urls_without_touching_progress(tmp_path):
    db = store(tmp_path)
    db.add(lecture(pdf_url=None, pdf_label=None))
    db.record(lecture().key, "official_captions", "failed", error="http_404")
    db.add(lecture())
    row = db.get(lecture().key)
    assert row.pdf_url == "https://drive.google.com/file/d/abc/view"
    assert row.stage == "youtube_human_captions"
    assert row.history[0]["error"] == "http_404"


def test_exhausted_ladder_marks_failed(tmp_path):
    db = store(tmp_path)
    only_vtt = lecture(youtube_id=None, pdf_url=None, pdf_label=None, mp4_url=None)
    db.add(only_vtt)
    db.record(only_vtt.key, "official_captions", "failed", error="http_404")
    assert db.counts()["failed"] == 1
    assert db.next_jobs("nptel", 10, now=0) == []


def test_lecture_with_no_source_is_counted_as_failed(tmp_path):
    db = store(tmp_path)
    db.add(lecture(youtube_id=None, vtt_url=None, pdf_url=None, pdf_label=None, mp4_url=None))
    assert db.counts()["failed"] == 1


def test_unavailable_video_skips_both_youtube_sources(tmp_path):
    db = store(tmp_path)
    db.add(lecture(vtt_url=None, pdf_url=None, pdf_label=None))
    db.record(lecture().key, "youtube_human_captions", "unavailable", error="private")
    assert db.next_jobs("youtube", 10, now=0) == []
    assert db.next_jobs("audio", 10, now=0)[0].stage == "nptel_mp4"


def test_rejected_lecture_ends_the_ladder_even_with_sources_left(tmp_path):
    db = store(tmp_path)
    db.add(lecture(vtt_url=None, pdf_url=None, pdf_label=None))
    db.record(lecture().key, "youtube_human_captions", "rejected", error="not_english")
    assert db.counts()["failed"] == 1
    assert db.next_jobs("audio", 10, now=0) == []
    assert db.get(lecture().key).error == "not_english"


def test_stale_record_cannot_move_a_lecture_it_no_longer_owns(tmp_path):
    db = store(tmp_path)
    db.add(lecture())
    db.record(lecture().key, "official_captions", "done")
    db.record(lecture().key, "youtube_captions", "failed", error="late")
    assert db.counts()["done"] == 1


def test_store_survives_reopen(tmp_path):
    db = store(tmp_path)
    db.add(lecture())
    db.record(lecture().key, "official_captions", "done")
    db.close()
    again = store(tmp_path)
    assert again.counts() == {"lectures": 1, "done": 1, "pending": 0, "failed": 0}
    assert again.get(lecture().key).source == "official_captions"


def test_attempt_history_is_kept_per_lecture(tmp_path):
    db = store(tmp_path)
    db.add(lecture())
    db.record(lecture().key, "official_captions", "failed", error="http_404")
    db.record(lecture().key, "youtube_human_captions", "done")
    history = db.get(lecture().key).history
    assert [(h["source"], h["status"]) for h in history] == [
        ("official_captions", "failed"),
        ("youtube_human_captions", "done"),
    ]


def test_core_lectures_come_first(tmp_path):
    db = store(tmp_path)
    db.add(lecture("1", "yt1", tier="elective"))
    db.add(lecture("2", "yt2", tier="core"))
    assert [j.lesson_id for j in db.next_jobs("nptel", 1, now=0)] == ["2"]


def test_counts_by_stage(tmp_path):
    db = store(tmp_path)
    db.add(lecture("1", "yt1"))
    db.add(lecture("2", "yt2", vtt_url=None))
    assert db.stage_counts() == {"official_captions": 1, "youtube_human_captions": 1}
