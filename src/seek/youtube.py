"""YouTube auto-captions and audio through ``yt-dlp``, with no accounts, cookies or proxies.

A block pauses the lane and is never worked around. Hindi lectures are refused outright: YouTube
offers an auto-translated ``en`` track for almost any video, and the local AI model only writes
English, so either route would store text the lecturer never said.
"""

import json
import random
import re
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import yt_dlp
from yt_dlp.utils import DownloadError

from seek.goal1 import LaneResult, settle_failure, write_transcript
from seek.state import YOUTUBE_CAPTIONS, LectureStore
from seek.vtt import Cue

WATCH_URL = "https://www.youtube.com/watch?v={}"
ENGLISH_TRACKS = ("en-orig", "en")
SLEEP_RANGE = (5, 10)
_NON_SPEECH = re.compile(r"^\[.*\]$")
_BLOCKED = re.compile(
    r"\b429\b|too many requests|content isn.t available|not a bot|rate.?limit", re.IGNORECASE
)
_UNAVAILABLE = re.compile(
    r"private video|video unavailable|video is not available|been removed|members-only"
    r"|age-restricted|confirm your age|account associated|been terminated",
    re.IGNORECASE,
)

_BASE_OPTIONS: dict[str, Any] = {
    "js_runtimes": {"node": {}},  # deno is not installed here
    "quiet": True,
    "no_warnings": True,
    "noprogress": True,
    "noplaylist": True,
    "socket_timeout": 60,
}


class YouTubeError(RuntimeError):
    """A failure that may pass: a timeout, a parse problem."""


class YouTubeBlocked(YouTubeError):
    """YouTube is refusing this client. Pause the lane."""


class VideoUnavailable(YouTubeError):
    """Private, removed or otherwise gone for good. Says nothing about being blocked."""


class NotEnglish(YouTubeError):
    """The lecture is spoken in another language."""


def parse_json3(body: bytes) -> list[Cue]:
    """Word-level cues from a ``json3`` file. A word lasts until the next one starts."""
    try:
        events = json.loads(body).get("events") or []
    except ValueError:
        return []

    words: list[tuple[int, int, str]] = []
    for event in events:
        start = event.get("tStartMs", 0)
        end = start + event.get("dDurationMs", 0)
        for seg in event.get("segs") or []:
            text = " ".join(seg.get("utf8", "").split())
            if text and not _NON_SPEECH.match(text):
                words.append((start + seg.get("tOffsetMs", 0), end, text))
    words.sort(key=lambda word: word[0])

    cues = []
    for position, (start, end, text) in enumerate(words):
        if position + 1 < len(words):
            end = words[position + 1][0]
        cues.append(Cue(start, max(end, start + 1), text))
    return cues


def _translate_error(error: Exception) -> YouTubeError:
    message = str(error)
    if _BLOCKED.search(message):
        return YouTubeBlocked(message)
    if _UNAVAILABLE.search(message):
        return VideoUnavailable(message)
    return YouTubeError(message)


def _is_english(language: str | None) -> bool:
    return bool(language) and language.lower().split("-")[0] == "en"


def _other_original_track(info: dict[str, Any]) -> bool:
    """An ``xx-orig`` track names the language YouTube heard, even when ``language`` is unset."""
    tracks = info.get("automatic_captions") or {}
    return any(name.endswith("-orig") and name != "en-orig" for name in tracks)


class YouTubeClient:
    def __init__(
        self,
        factory: Callable[[dict[str, Any]], Any] = yt_dlp.YoutubeDL,
        sleep: Callable[[float], None] = time.sleep,
        rng: Callable[[float, float], float] = random.uniform,
    ):
        self._factory = factory
        self._sleep = sleep
        self._rng = rng
        self._captions_ydl: Any = None
        self._asked_before = False

    def _pause(self) -> None:
        """``sleep_interval`` only covers downloads, and captions never start one."""
        if self._asked_before:
            self._sleep(self._rng(*SLEEP_RANGE))
        self._asked_before = True

    def _caption_client(self) -> Any:
        if self._captions_ydl is None:
            self._captions_ydl = self._factory(
                {
                    **_BASE_OPTIONS,
                    "skip_download": True,
                    "writeautomaticsub": True,
                    "subtitleslangs": list(ENGLISH_TRACKS),
                    "subtitlesformat": "json3",
                    # Captions must not depend on an audio format being on offer.
                    "ignore_no_formats_error": True,
                }
            )
        return self._captions_ydl

    def captions(self, video_id: str) -> list[Cue]:
        """English auto-captions, or nothing. Raises for blocks, gone videos and other languages."""
        self._pause()
        ydl = self._caption_client()
        try:
            info = ydl.extract_info(WATCH_URL.format(video_id), download=False)
        except DownloadError as error:
            raise _translate_error(error) from error

        language = info.get("language")
        if language and not _is_english(language):
            raise NotEnglish(f"{video_id}: language {language}")
        requested = info.get("requested_subtitles") or {}
        track = next((name for name in ENGLISH_TRACKS if name in requested), None)
        if track is None:
            return []
        if track != "en-orig" and not _is_english(language) and _other_original_track(info):
            raise NotEnglish(f"{video_id}: only a translated English track")

        try:
            body = ydl.urlopen(requested[track]["url"]).read()
        except Exception as error:  # yt-dlp's network layer has no single error type
            raise _translate_error(error) from error
        return parse_json3(body)

    def audio(self, video_id: str, out_dir: Path) -> Path:
        """Download the smallest audio stream. The caller deletes the file after use."""
        out_dir = Path(out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        ydl = self._factory(
            {
                **_BASE_OPTIONS,
                "skip_download": False,
                "format": "139/140/251/bestaudio",  # smallest first
                "outtmpl": str(out_dir / "%(id)s.%(ext)s"),
                "sleep_interval": SLEEP_RANGE[0],
                "max_sleep_interval": SLEEP_RANGE[1],
            }
        )
        try:
            info = ydl.extract_info(WATCH_URL.format(video_id), download=True)
        except DownloadError as error:
            raise _translate_error(error) from error
        return Path(info["requested_downloads"][0]["filepath"])


def fetch_youtube_lane(
    store: LectureStore,
    youtube: YouTubeClient,
    root: Path,
    limit: int,
    now: Callable[[], float] = time.time,
) -> LaneResult:
    result = LaneResult()
    for lecture in store.next_jobs("youtube", limit, now()):
        try:
            cues = youtube.captions(lecture.youtube_id)
        except YouTubeBlocked:
            result.blocked = True
            break
        except VideoUnavailable as error:
            store.record(lecture.key, YOUTUBE_CAPTIONS, "unavailable", error=str(error)[:200])
            result.failed += 1
            continue
        except NotEnglish:
            store.record(lecture.key, YOUTUBE_CAPTIONS, "rejected", error="not_english")
            result.failed += 1
            continue
        except YouTubeError:
            settle_failure(store, lecture, YOUTUBE_CAPTIONS, "network", result, now())
            continue
        if not cues:
            store.record(lecture.key, YOUTUBE_CAPTIONS, "failed", error="no_english_captions")
            result.failed += 1
            continue
        write_transcript(root, lecture, cues, YOUTUBE_CAPTIONS, "word")
        store.record(lecture.key, YOUTUBE_CAPTIONS, "done")
        result.done += 1
    return result
