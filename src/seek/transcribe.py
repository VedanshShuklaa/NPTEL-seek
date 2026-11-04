"""Local AI transcription, the last rungs of the ladder, for lectures nothing else could serve.

Downloading and decoding run on a background thread so the GPU stays busy. Audio and video are
scratch files: each is deleted as soon as it is decoded, and never published.
"""

import contextlib
import logging
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx

from seek.client import USER_AGENT
from seek.goal1 import (
    BLOCK_PAUSE_S,
    MAX_BLOCK_PAUSE_S,
    OFFLINE_POLL_S,
    LaneResult,
    defer_blocked,
    settle_failure,
    write_transcript,
)
from seek.state import NPTEL_MP4, YOUTUBE_AUDIO, Lecture, LectureStore
from seek.vtt import Cue
from seek.youtube import VideoUnavailable, YouTubeBlocked, YouTubeClient, YouTubeError

log = logging.getLogger(__name__)

MODEL = "distil-large-v3"
COMPUTE_TYPE = "int8_float16"
BATCH_SIZE = 16
SAMPLE_RATE = 16_000
MIN_FREE_BYTES = 10 * 1024**3
LOW_DISK_PAUSE_S = 600.0
HOTWORD_CHARS = 200
GPU_FAILURE_LIMIT = 3
DECODE_TIMEOUT_S = 900
MP4_RETRIES = 3
MP4_BACKOFF_S = 5.0
_TITLE_PREFIX = re.compile(
    r"^(?:NOC:\s*|Mod(?:ule)?[-\s]*\d+\s*|Lec(?:ture)?(?=[-\s.:\d])[-\s.:]*\d*\s*[-:.]*\s*)+",
    re.IGNORECASE,
)


def library_path_with(current: str, dirs: list[Path]) -> str | None:
    """The ``LD_LIBRARY_PATH`` that includes ``dirs``, or None when it already does."""
    present = current.split(":") if current else []
    missing = [str(path) for path in dirs if str(path) not in present]
    return ":".join([*missing, *present]) if missing else None


def ensure_gpu_libraries() -> None:
    """Restart this process with NVIDIA's pip-installed libraries on the loader's path.

    The loader reads ``LD_LIBRARY_PATH`` once, at process start, so setting it later has no effect.
    """
    import nvidia.cublas.lib
    import nvidia.cudnn.lib

    dirs = [Path(nvidia.cublas.lib.__path__[0]), Path(nvidia.cudnn.lib.__path__[0])]
    updated = library_path_with(os.environ.get("LD_LIBRARY_PATH", ""), dirs)
    if updated is not None:
        environment = {**os.environ, "LD_LIBRARY_PATH": updated}
        os.execve(sys.executable, [sys.executable, *sys.argv], environment)


def decode_audio(path: Path) -> Any:
    """16 kHz mono floats, through ``ffmpeg``. Passing a path failed with the installed PyAV."""
    import numpy

    command = ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path)]
    command += ["-f", "f32le", "-ac", "1", "-ar", str(SAMPLE_RATE), "-"]
    done = subprocess.run(command, capture_output=True, check=False, timeout=DECODE_TIMEOUT_S)
    if done.returncode != 0 or not done.stdout:
        raise RuntimeError(f"ffmpeg failed: {done.stderr.decode(errors='replace')[:200]}")
    return numpy.frombuffer(done.stdout, dtype=numpy.float32)


def hotwords_for(lecture: Lecture) -> str:
    """Course and lecture names, which hold the terms a general model is likeliest to miss."""
    names = (lecture.course_title, lecture.title)
    cleaned = [_TITLE_PREFIX.sub("", name or "").strip() for name in names]
    return ", ".join(name for name in cleaned if name)[:HOTWORD_CHARS]


class Transcriber:
    def __init__(self, pipeline: Any = None):
        self._pipeline = pipeline

    def ensure_loaded(self) -> None:
        """Load the model now, so one that cannot load stops the run before any lecture."""
        self._loaded()

    def _loaded(self) -> Any:
        if self._pipeline is None:
            from faster_whisper import BatchedInferencePipeline, WhisperModel

            model = WhisperModel(MODEL, device="cuda", compute_type=COMPUTE_TYPE)
            self._pipeline = BatchedInferencePipeline(model)
        return self._pipeline

    def transcribe(self, audio: Any, hotwords: str) -> list[Cue]:
        segments, _ = self._loaded().transcribe(
            audio,
            language="en",
            batch_size=BATCH_SIZE,
            beam_size=1,
            condition_on_previous_text=False,
            without_timestamps=False,
            hotwords=hotwords or None,
        )
        cues = []
        for segment in segments:
            text = segment.text.strip()
            start, end = round(segment.start * 1000), round(segment.end * 1000)
            if text and start < end:
                cues.append(Cue(start, end, text))
        return cues


def download_mp4(
    url: str,
    path: Path,
    *,
    transport: httpx.BaseTransport | None = None,
    sleep: Callable[[float], None] = time.sleep,
) -> None:
    """Stream one video to disk. A file appears only when complete, and never enters the cache."""
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".part")
    last_error = "no attempt"
    with httpx.Client(
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
        timeout=120,
        transport=transport,
    ) as http:
        for attempt in range(MP4_RETRIES + 1):
            if attempt:
                sleep(MP4_BACKOFF_S * 2 ** (attempt - 1))
            try:
                with http.stream("GET", url) as response:
                    if response.status_code >= 500:
                        last_error = f"HTTP {response.status_code}"
                        continue
                    if response.status_code != 200:
                        raise RuntimeError(f"HTTP {response.status_code}")
                    if "html" in response.headers.get("Content-Type", ""):
                        raise RuntimeError("response is not a video")
                    with partial.open("wb") as out:
                        for block in response.iter_bytes(1024 * 1024):
                            out.write(block)
                partial.replace(path)
                return
            except httpx.TransportError as error:
                last_error = repr(error)
                partial.unlink(missing_ok=True)
    raise RuntimeError(f"download failed: {last_error}")


def _clear_scratch(audio_dir: Path) -> None:
    """Remove what a killed run left behind, so scratch files can never pile up."""
    if audio_dir.exists():
        for path in audio_dir.iterdir():
            if path.is_file():
                path.unlink()


class _Batch:
    """One pass over the audio queue: a background thread prepares, the caller transcribes."""

    def __init__(
        self,
        store: LectureStore,
        youtube: YouTubeClient,
        audio_dir: Path,
        free_bytes: Callable[[], int],
        download: Callable[[str, Path], None],
        decode: Callable[[Path], Any],
        now: Callable[[], float],
    ):
        self.store = store
        self.youtube = youtube
        self.audio_dir = audio_dir
        self.free_bytes = free_bytes
        self.download = download
        self.decode = decode
        self.now = now
        self.result = LaneResult()
        self.ready: queue.Queue = queue.Queue(maxsize=1)
        self.stop = threading.Event()
        self._count_lock = threading.Lock()

    def count_failed(self) -> None:
        with self._count_lock:
            self.result.failed += 1

    def _fetch_youtube(self, lecture: Lecture) -> tuple[Path | None, str | None]:
        """Audio path, or the source to try instead, or (None, None) once the lecture is settled."""
        assert lecture.youtube_id  # this stage is only reached with one
        try:
            return self.youtube.audio(lecture.youtube_id, self.audio_dir), None
        except YouTubeBlocked as error:
            if not lecture.mp4_url:
                defer_blocked(
                    self.store, lecture, YOUTUBE_AUDIO, self.result, str(error), self.now()
                )
                return None, None
            self.store.record(lecture.key, YOUTUBE_AUDIO, "failed", error="youtube_blocked")
            return None, NPTEL_MP4
        except VideoUnavailable as error:
            self.store.record(lecture.key, YOUTUBE_AUDIO, "unavailable", error=str(error)[:200])
            if lecture.mp4_url:
                return None, NPTEL_MP4
            self.count_failed()
            return None, None
        except YouTubeError:
            with self._count_lock:
                settle_failure(
                    self.store, lecture, YOUTUBE_AUDIO, "youtube_error", self.result, self.now()
                )
            return None, None

    def _prepare(self, lecture: Lecture) -> None:
        source = lecture.stage
        assert source  # pending lectures always have one
        path = None
        if source == YOUTUBE_AUDIO:
            path, instead = self._fetch_youtube(lecture)
            if path is None and instead is None:
                return
            source = instead or YOUTUBE_AUDIO
        if source == NPTEL_MP4:
            assert lecture.mp4_url  # the ladder only reaches this stage with one
            path = self.audio_dir / f"{lecture.course_id}-{lecture.lesson_id}.mp4"
            try:
                self.download(lecture.mp4_url, path)
            except OSError:
                raise
            except Exception as error:
                self.store.record(lecture.key, NPTEL_MP4, "failed", error=repr(error)[:200])
                self.count_failed()
                return
        assert path is not None  # the YouTube branch returned early without one
        try:
            audio = self.decode(path)
        except OSError:
            raise
        except Exception as error:
            self.store.record(lecture.key, source, "failed", error=repr(error)[:200])
            self.count_failed()
            return
        finally:
            path.unlink(missing_ok=True)
        self.ready.put((lecture, source, audio))

    def prepare_all(self, jobs: list[Lecture]) -> None:
        try:
            for lecture in jobs:
                if self.stop.is_set() or self.result.blocked:
                    return
                if self.free_bytes() < MIN_FREE_BYTES:
                    self.result.low_disk = True
                    return
                try:
                    self._prepare(lecture)
                except OSError as error:  # a full disk or missing tool fails every lecture alike
                    log.exception("audio: stopped on %s", lecture.key)
                    self.result.crashed = repr(error)[:200]
                    return
                except Exception as error:  # one bad lecture must not end the run
                    log.exception("audio: crashed on %s", lecture.key)
                    assert lecture.stage  # pending lectures always have one
                    self.store.record(
                        lecture.key, lecture.stage, "failed", error=f"crash: {error!r}"[:200]
                    )
                    self.count_failed()
        finally:
            self.ready.put(None)

    def transcribe_ready(self, transcriber: Transcriber, root: Path) -> None:
        """A GPU that keeps failing stops the batch; those lectures only lose a retry."""
        failures = 0
        while (item := self.ready.get()) is not None:
            lecture, source, audio = item
            try:
                cues = transcriber.transcribe(audio, hotwords_for(lecture))
            except Exception as error:
                log.exception("audio: transcription failed on %s", lecture.key)
                with self._count_lock:
                    settle_failure(
                        self.store, lecture, source, "gpu_error", self.result, self.now()
                    )
                failures += 1
                if failures >= GPU_FAILURE_LIMIT:
                    self.result.crashed = f"gpu: {error!r}"[:200]
                    return
                continue
            failures = 0
            if not cues:
                self.store.record(lecture.key, source, "failed", error="no_speech")
                self.count_failed()
                continue
            try:
                write_transcript(root, lecture, cues, source, "segment")
            except OSError as error:
                self.result.crashed = repr(error)[:200]
                return
            self.store.record(lecture.key, source, "done")
            with self._count_lock:
                self.result.done += 1


def transcribe_batch(
    store: LectureStore,
    youtube: YouTubeClient,
    transcriber: Transcriber,
    root: Path,
    limit: int,
    *,
    free_bytes: Callable[[], int] | None = None,
    download: Callable[[str, Path], None] = download_mp4,
    decode: Callable[[Path], Any] = decode_audio,
    now: Callable[[], float] = time.time,
) -> LaneResult:
    """Work through up to ``limit`` waiting lectures, keeping the GPU fed."""
    audio_dir = Path(root) / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    _clear_scratch(audio_dir)
    batch = _Batch(
        store,
        youtube,
        audio_dir,
        free_bytes or (lambda: shutil.disk_usage(audio_dir).free),
        download,
        decode,
        now,
    )
    jobs = store.next_jobs("audio", limit, now())
    worker = threading.Thread(target=batch.prepare_all, args=(jobs,), daemon=True)
    worker.start()
    try:
        batch.transcribe_ready(transcriber, root)
    finally:
        batch.stop.set()
        while worker.is_alive():
            with contextlib.suppress(queue.Empty):
                batch.ready.get(timeout=0.1)
        _clear_scratch(audio_dir)
    return batch.result


def transcribe_all(
    store: LectureStore,
    youtube: YouTubeClient,
    transcriber: Transcriber,
    root: Path,
    limit: int | None = None,
    *,
    sleep: Callable[[float], None] = time.sleep,
    free_bytes: Callable[[], int] | None = None,
    download: Callable[[str, Path], None] = download_mp4,
    decode: Callable[[Path], Any] = decode_audio,
    now: Callable[[], float] = time.time,
    online: Callable[[], bool] = lambda: True,
) -> LaneResult:
    """Run until nothing is left: back off on a block, wait while the disk or internet is out."""
    transcriber.ensure_loaded()
    total = LaneResult()
    pause = BLOCK_PAUSE_S
    batch_size = 25
    while limit is None or total.handled < limit:
        wanted = batch_size if limit is None else min(batch_size, limit - total.handled)
        if not store.next_jobs("audio", 1, now()):
            retry_at = store.next_retry_at("audio")
            if retry_at is None:
                break
            sleep(max(retry_at - now(), 0.0))
            continue
        if not online():
            log.warning("audio: no internet, waiting")
            sleep(OFFLINE_POLL_S)
            continue
        started = now()
        step = transcribe_batch(
            store,
            youtube,
            transcriber,
            root,
            wanted,
            free_bytes=free_bytes,
            download=download,
            decode=decode,
            now=now,
        )
        total.done += step.done
        total.failed += step.failed
        total.retried += step.retried
        total.seconds += now() - started
        if step.crashed:
            total.crashed = step.crashed
            break
        if step.blocked:
            total.blocks += 1
            total.block_reason = step.block_reason
            log.warning("audio: blocked (%s), pausing for %.0f s", step.block_reason, pause)
            sleep(pause)
            pause = min(pause * 2, MAX_BLOCK_PAUSE_S)
        elif step.low_disk:
            log.warning("audio: under 10 GB free, pausing")
            sleep(LOW_DISK_PAUSE_S)
        elif step.done:
            pause = BLOCK_PAUSE_S
    return total
