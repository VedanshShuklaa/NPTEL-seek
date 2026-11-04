import os
import re
import subprocess
import wave
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from seek.goal1 import OFFLINE_POLL_S, read_transcript, transcript_path
from seek.state import Lecture, LectureStore
from seek.transcribe import (
    MIN_FREE_BYTES,
    Transcriber,
    decode_audio,
    download_mp4,
    hotwords_for,
    library_path_with,
    transcribe_all,
    transcribe_batch,
)
from seek.vtt import Cue
from seek.youtube import VideoUnavailable, YouTubeBlocked, YouTubeError

PLENTY = MIN_FREE_BYTES * 2


def segment(start: float, end: float, text: str):
    return SimpleNamespace(start=start, end=end, text=text)


class FakePipeline:
    def __init__(self, segments=None, error=None):
        self.segments = segments if segments is not None else [segment(0.0, 1.5, " hello there ")]
        self.error = error
        self.calls: list[dict] = []

    def transcribe(self, audio, **options):
        self.calls.append({"audio": audio, **options})
        if self.error:
            raise self.error
        return iter(self.segments), SimpleNamespace(duration=10.0)


class FakeYouTube:
    def __init__(self, outcome="audio"):
        self.outcome = outcome
        self.asked: list[str] = []

    def audio(self, video_id: str, out_dir: Path) -> Path:
        self.asked.append(video_id)
        if isinstance(self.outcome, Exception):
            raise self.outcome
        out_dir.mkdir(parents=True, exist_ok=True)
        path = out_dir / f"{video_id}.webm"
        path.write_bytes(b"audio")
        return path


def audio_lecture(video="v1", lesson="1", **fields) -> Lecture:
    values = {
        "course_id": "106106145",
        "lesson_id": lesson,
        "youtube_id": video,
        "title": "Lecture 42: Travelling Salesman Problem",
        "course_title": "NOC:Algorithm Design",
        "tier": "core",
        "mp4_url": "https://media.dev.nptel.ac.in/a.mp4",
    }
    return Lecture(**{**values, **fields})


def audio_store(tmp_path, *lectures) -> LectureStore:
    """Lectures already moved past captions, so their next stage is audio."""
    store = LectureStore(tmp_path / "state.sqlite")
    for lecture in lectures:
        store.add(lecture)
        store.record(lecture.key, "youtube_human_captions", "failed", error="no_human_track")
        store.record(lecture.key, "youtube_captions", "failed", error="no_english_captions")
    return store


def write_fake_video(url, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"video")


def run_batch(store, tmp_path, youtube=None, pipeline=None, **options):
    return transcribe_batch(
        store,
        youtube or FakeYouTube(),
        Transcriber(pipeline=pipeline or FakePipeline()),
        tmp_path,
        options.pop("limit", 10),
        free_bytes=options.pop("free_bytes", lambda: PLENTY),
        download=options.pop("download", write_fake_video),
        decode=options.pop("decode", lambda path: [0.0, 0.1]),
        **options,
    )


def test_segments_become_cues():
    pipeline = FakePipeline(
        [segment(0.5, 2.0, " first part "), segment(2.0, 2.0, "   "), segment(2.5, 4.25, "second")]
    )
    cues = Transcriber(pipeline=pipeline).transcribe([0.0], "Algorithms")
    assert cues == [Cue(500, 2000, "first part"), Cue(2500, 4250, "second")]


def test_transcriber_uses_benchmarked_settings():
    pipeline = FakePipeline()
    Transcriber(pipeline=pipeline).transcribe([0.0], "Algorithms")
    call = pipeline.calls[0]
    assert call["batch_size"] == 16
    assert call["beam_size"] == 1
    assert call["condition_on_previous_text"] is False
    assert call["without_timestamps"] is False
    assert call["language"] == "en"
    assert call["hotwords"] == "Algorithms"


def test_hotwords_from_course_and_lecture_title():
    assert hotwords_for(audio_lecture()) == "Algorithm Design, Travelling Salesman Problem"
    assert (
        hotwords_for(audio_lecture(title="Mod-01 Lec-02 Heaps", course_title="DS")) == "DS, Heaps"
    )
    assert hotwords_for(audio_lecture(title=None, course_title=None)) == ""
    assert len(hotwords_for(audio_lecture(title="x" * 500))) <= 200


def test_batch_saves_segment_level_transcript(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    result = run_batch(store, tmp_path)

    assert result.done == 1
    lecture = store.get(audio_lecture().key)
    assert (lecture.status, lecture.source) == ("done", "youtube_audio")
    saved = read_transcript(transcript_path(tmp_path, lecture))
    assert saved["timing"] == "segment"
    assert saved["cues"] == [Cue(0, 1500, "hello there")]


def test_batch_passes_course_vocabulary_to_the_model(tmp_path):
    pipeline = FakePipeline()
    run_batch(audio_store(tmp_path, audio_lecture()), tmp_path, pipeline=pipeline)
    assert pipeline.calls[0]["hotwords"] == "Algorithm Design, Travelling Salesman Problem"


def test_audio_deleted_after_success_and_failure(tmp_path):
    store = audio_store(tmp_path, audio_lecture("v1", "1"), audio_lecture("v2", "2"))
    outcomes = iter([FakePipeline(), FakePipeline(error=RuntimeError("out of memory"))])

    class Switching:
        def transcribe(self, audio, **options):
            return next(outcomes).transcribe(audio, **options)

    result = run_batch(store, tmp_path, pipeline=Switching())

    assert result.done == 1
    assert result.retried == 1
    assert list((tmp_path / "audio").iterdir()) == []
    failed = store.get(audio_lecture("v2", "2").key)
    assert failed.stage == "youtube_audio"
    assert failed.error == "gpu_error"


def test_repeated_gpu_failures_stop_the_batch_and_burn_nothing(tmp_path):
    lectures = [audio_lecture(f"v{n}", str(n)) for n in range(1, 7)]
    store = audio_store(tmp_path, *lectures)
    pipeline = FakePipeline(error=RuntimeError("CUDA failed"))
    result = run_batch(store, tmp_path, pipeline=pipeline)

    assert "CUDA failed" in result.crashed
    assert len(pipeline.calls) == 3
    assert store.counts()["failed"] == 0
    assert store.stage_counts() == {"youtube_audio": 6}


def test_transcribe_all_stops_on_a_crash(tmp_path):
    store = audio_store(tmp_path, *[audio_lecture(f"v{n}", str(n)) for n in range(1, 5)])
    naps: list[float] = []
    result = transcribe_all(
        store,
        FakeYouTube(),
        Transcriber(pipeline=FakePipeline(error=RuntimeError("CUDA failed"))),
        tmp_path,
        limit=None,
        sleep=naps.append,
        free_bytes=lambda: PLENTY,
        download=write_fake_video,
        decode=lambda path: [0.0],
    )
    assert result.crashed
    assert naps == []


def test_disk_error_while_downloading_stops_the_batch(tmp_path):
    store = audio_store(tmp_path, audio_lecture("v1", "1"), audio_lecture("v2", "2"))
    store.record(audio_lecture("v1", "1").key, "youtube_audio", "failed", error="x")

    def full(url, path):
        raise OSError(28, "No space left on device")

    result = run_batch(store, tmp_path, download=full)
    assert "No space left" in result.crashed
    assert store.get(audio_lecture("v1", "1").key).stage == "nptel_mp4"
    assert store.get(audio_lecture("v1", "1").key).status == "pending"


def test_model_that_will_not_load_stops_before_any_lecture(tmp_path):
    store = audio_store(tmp_path, audio_lecture())

    class Broken(Transcriber):
        def ensure_loaded(self):
            raise RuntimeError("no CUDA")

    with pytest.raises(RuntimeError, match="no CUDA"):
        transcribe_all(store, FakeYouTube(), Broken(), tmp_path, sleep=lambda _: None)
    assert store.get(audio_lecture().key).stage == "youtube_audio"
    assert store.counts()["failed"] == 0


def test_audio_deleted_when_decode_fails(tmp_path):
    store = audio_store(tmp_path, audio_lecture(mp4_url=None))

    def bad_decode(path):
        raise RuntimeError("ffmpeg failed")

    result = run_batch(store, tmp_path, decode=bad_decode)
    assert result.failed == 1
    assert list((tmp_path / "audio").iterdir()) == []


def test_low_disk_pauses_before_download(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    youtube = FakeYouTube()
    result = run_batch(store, tmp_path, youtube=youtube, free_bytes=lambda: MIN_FREE_BYTES - 1)

    assert result.low_disk is True
    assert youtube.asked == []
    assert store.get(audio_lecture().key).stage == "youtube_audio"
    assert store.get(audio_lecture().key).history[-1]["source"] == "youtube_captions"


def test_mp4_used_when_youtube_blocked(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    fetched = []

    def download(url, path):
        fetched.append(url)
        write_fake_video(url, path)

    result = run_batch(
        store, tmp_path, youtube=FakeYouTube(YouTubeBlocked("429")), download=download
    )

    assert fetched == ["https://media.dev.nptel.ac.in/a.mp4"]
    assert result.done == 1
    assert result.blocked is False
    lecture = store.get(audio_lecture().key)
    assert lecture.source == "nptel_mp4"
    assert list((tmp_path / "audio").iterdir()) == []


def test_block_without_mp4_pauses_and_leaves_the_lecture(tmp_path):
    store = audio_store(tmp_path, audio_lecture(mp4_url=None))
    result = run_batch(store, tmp_path, youtube=FakeYouTube(YouTubeBlocked("429")))
    assert result.blocked is True
    lecture = store.get(audio_lecture().key)
    assert lecture.stage == "youtube_audio"
    assert lecture.status == "pending"


def test_unavailable_video_falls_to_mp4_without_blocking(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    result = run_batch(store, tmp_path, youtube=FakeYouTube(VideoUnavailable("private")))
    assert result.blocked is False
    assert store.get(audio_lecture().key).source == "nptel_mp4"


def test_unavailable_video_without_mp4_ends_the_ladder(tmp_path):
    store = audio_store(tmp_path, audio_lecture(mp4_url=None))
    result = run_batch(store, tmp_path, youtube=FakeYouTube(VideoUnavailable("private")))
    assert result.failed == 1
    assert store.get(audio_lecture().key).status == "failed"


def test_passing_youtube_error_retries_later(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    result = run_batch(store, tmp_path, youtube=FakeYouTube(YouTubeError("timed out")))
    assert result.retried == 1
    assert store.get(audio_lecture().key).stage == "youtube_audio"


def test_no_speech_moves_on_and_writes_nothing(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    result = run_batch(store, tmp_path, pipeline=FakePipeline(segments=[]))
    assert result.failed == 1
    lecture = store.get(audio_lecture().key)
    assert lecture.error == "no_speech"
    assert not transcript_path(tmp_path, lecture).exists()


def test_failed_mp4_download_ends_the_ladder(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    store.record(audio_lecture().key, "youtube_audio", "failed", error="x")

    def broken(url, path):
        raise RuntimeError("HTTP 404")

    result = run_batch(store, tmp_path, download=broken)
    assert result.failed == 1
    assert store.get(audio_lecture().key).status == "failed"


def test_transcribe_all_backs_off_on_a_block_and_resumes(tmp_path):
    store = audio_store(tmp_path, audio_lecture(mp4_url=None))
    clock = [1000.0]
    naps: list[float] = []
    youtube = FakeYouTube(YouTubeBlocked("429"))

    def nap(seconds):
        naps.append(seconds)
        clock[0] += seconds
        if len(naps) == 2:
            youtube.outcome = "audio"

    results = transcribe_all(
        store,
        youtube,
        Transcriber(pipeline=FakePipeline()),
        tmp_path,
        limit=None,
        sleep=nap,
        free_bytes=lambda: PLENTY,
        download=write_fake_video,
        decode=lambda path: [0.0],
        now=lambda: clock[0],
    )
    assert naps[0] == 3600.0
    assert results.done == 1
    assert results.blocks == 1


def test_transcribe_all_stops_at_the_limit(tmp_path):
    store = audio_store(tmp_path, audio_lecture("v1", "1"), audio_lecture("v2", "2"))
    results = transcribe_all(
        store,
        FakeYouTube(),
        Transcriber(pipeline=FakePipeline()),
        tmp_path,
        limit=1,
        sleep=lambda _: None,
        free_bytes=lambda: PLENTY,
        download=write_fake_video,
        decode=lambda path: [0.0],
    )
    assert results.done == 1
    assert store.counts()["pending"] == 1


def test_transcribe_all_waits_while_disk_is_low(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    free = [MIN_FREE_BYTES - 1, PLENTY]
    naps: list[float] = []
    results = transcribe_all(
        store,
        FakeYouTube(),
        Transcriber(pipeline=FakePipeline()),
        tmp_path,
        limit=None,
        sleep=naps.append,
        free_bytes=lambda: free.pop(0) if len(free) > 1 else free[0],
        download=write_fake_video,
        decode=lambda path: [0.0],
    )
    assert naps == [600.0]
    assert results.done == 1


def test_library_path_is_added_once():
    dirs = [Path("/a/cublas"), Path("/a/cudnn")]
    assert library_path_with("", dirs) == "/a/cublas:/a/cudnn"
    assert library_path_with("/old", dirs) == "/a/cublas:/a/cudnn:/old"
    assert library_path_with("/a/cublas:/a/cudnn", dirs) is None


def test_download_mp4_streams_to_file(tmp_path):
    path = tmp_path / "audio" / "a.mp4"
    transport = httpx.MockTransport(
        lambda request: httpx.Response(
            200, headers={"Content-Type": "video/mp4"}, content=b"video-bytes"
        )
    )
    download_mp4("https://m/a.mp4", path, transport=transport, sleep=lambda _: None)
    assert path.read_bytes() == b"video-bytes"
    assert [p.name for p in path.parent.iterdir()] == ["a.mp4"]


def test_download_mp4_refuses_html_and_leaves_no_file(tmp_path):
    path = tmp_path / "a.mp4"
    transport = httpx.MockTransport(
        lambda request: httpx.Response(
            200, headers={"Content-Type": "text/html"}, content=b"<html>"
        )
    )
    with pytest.raises(RuntimeError, match="not a video"):
        download_mp4("https://m/a.mp4", path, transport=transport, sleep=lambda _: None)
    assert list(tmp_path.iterdir()) == []


def test_download_mp4_retries_server_errors_with_growing_delay(tmp_path):
    answers = [500, 500, 200]
    naps: list[float] = []

    def handler(request):
        status = answers.pop(0)
        return httpx.Response(status, headers={"Content-Type": "video/mp4"}, content=b"v")

    path = tmp_path / "a.mp4"
    download_mp4("https://m/a.mp4", path, transport=httpx.MockTransport(handler), sleep=naps.append)
    assert path.read_bytes() == b"v"
    assert naps == [5.0, 10.0]


def test_decode_audio_gives_16khz_mono_floats(tmp_path):
    numpy = pytest.importorskip("numpy")
    path = tmp_path / "tone.wav"
    with wave.open(str(path), "wb") as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(48_000)
        out.writeframes(b"\x00\x10" * 2 * 48_000)
    audio = decode_audio(path)
    assert audio.dtype == numpy.float32
    assert audio.ndim == 1
    assert abs(len(audio) - 16_000) < 200


def test_decode_audio_gives_up_on_a_hung_tool(tmp_path, monkeypatch):
    pytest.importorskip("numpy")

    def hang(*args, **kwargs):
        raise subprocess.TimeoutExpired("ffmpeg", kwargs["timeout"])

    monkeypatch.setattr(subprocess, "run", hang)
    with pytest.raises(subprocess.TimeoutExpired):
        decode_audio(tmp_path / "a.webm")


def test_decode_audio_failure_raises(tmp_path):
    pytest.importorskip("numpy")
    bad = tmp_path / "bad.webm"
    bad.write_bytes(b"not audio")
    with pytest.raises(RuntimeError):
        decode_audio(bad)


@pytest.mark.skipif(os.environ.get("SEEK_MODEL_TEST") != "1", reason="needs the GPU and the model")
def test_real_model():
    """Set SEEK_MODEL_AUDIO to an English lecture's audio file."""
    audio = decode_audio(Path(os.environ["SEEK_MODEL_AUDIO"]))[: 16_000 * 120]
    cues = Transcriber().transcribe(audio, "Function Approximation")
    assert cues
    assert all(cue.start_ms < cue.end_ms for cue in cues)
    words = re.findall(r"[a-z]+", " ".join(cue.text for cue in cues).lower())
    assert len(words) > 50
    assert {"the", "of", "a"} & set(words)


def test_transcribe_all_waits_out_lost_internet(tmp_path):
    store = audio_store(tmp_path, audio_lecture())
    naps: list[float] = []
    answers = iter([False, False])
    youtube = FakeYouTube()

    result = transcribe_all(
        store,
        youtube,
        Transcriber(pipeline=FakePipeline()),
        tmp_path,
        sleep=naps.append,
        free_bytes=lambda: PLENTY,
        download=write_fake_video,
        decode=lambda path: [0.0, 0.1],
        online=lambda: next(answers, True),
    )

    assert naps == [OFFLINE_POLL_S, OFFLINE_POLL_S]
    assert result.done == 1
