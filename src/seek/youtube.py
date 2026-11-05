"""YouTube captions and audio through ``yt-dlp``, with no accounts, cookies or proxies.

A block pauses the lane and is never worked around. Many NPTEL videos carry a human-uploaded
English track, which comes first. Without one, a lecture YouTube tags as another language is
refused: an auto-translated ``en`` track exists for almost any video, and the local AI model only
writes English, so either route would store text the lecturer never said.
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

from seek.goal1 import LaneResult, defer_blocked, settle_failure, write_transcript
from seek.state import YOUTUBE_CAPTIONS, YOUTUBE_HUMAN, LectureStore
from seek.vtt import Cue, parse_vtt

WATCH_URL = "https://www.youtube.com/watch?v={}"
ENGLISH_TRACKS = ("en-orig", "en")
SLEEP_RANGE = (5, 10)
VIDEO_SPACING_S = (12.0, 14.0)  # start to start: about 277 videos an hour; guests get about 300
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
    "noprogress": True,
    "noplaylist": True,
    "socket_timeout": 60,
}


class _WarningLog:
    """Keeps yt-dlp's warnings: with no-formats errors ignored, blocks arrive only as warnings."""

    def __init__(self) -> None:
        self.warnings: list[str] = []

    def debug(self, message: str) -> None:
        pass

    def info(self, message: str) -> None:
        pass

    def warning(self, message: str) -> None:
        self.warnings.append(message)

    def error(self, message: str) -> None:
        self.warnings.append(message)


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
            text = " ".join(seg.get("utf8", "").replace("\ufeff", "").split())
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
    return language is not None and language.lower().split("-")[0] == "en"


def _readable_format(formats: list[dict[str, Any]] | None) -> dict[str, Any] | None:
    by_ext = {entry.get("ext"): entry for entry in formats or []}
    return by_ext.get("json3") or by_ext.get("vtt")


def _parse_track(body: bytes, ext: str) -> list[Cue]:
    if ext == "vtt":
        return parse_vtt(body.decode("utf-8", errors="replace"))
    return parse_json3(body)


def _mostly_non_latin(cues: list[Cue]) -> bool:
    """Across the 6,995 Goal 1 lectures this share is over 50% or under 20%, nothing between."""
    letters = [char for cue in cues for char in cue.text if char.isalpha()]
    return sum(ord(char) > 0x2FF for char in letters) > 0.2 * len(letters)


def _human_track(info: dict[str, Any]) -> dict[str, Any] | None:
    """An English track someone uploaded, named ``en``, ``en-IN`` or ``en-<id>``."""
    tracks = info.get("subtitles") or {}
    for name in sorted(tracks):
        if name == "en" or name.startswith("en-"):
            chosen = _readable_format(tracks[name])
            if chosen:
                return chosen
    return None


def _auto_track(info: dict[str, Any], video_id: str) -> dict[str, Any] | None:
    """Speech recognition's English, refusing tracks machine-translated from another language."""
    tracks = info.get("automatic_captions") or {}
    original = _readable_format(tracks.get("en-orig"))
    if original:
        return original
    language = info.get("language")
    if language and not _is_english(language):
        raise NotEnglish(f"{video_id}: language {language}")
    if not _is_english(language) and _other_original_track(info):
        raise NotEnglish(f"{video_id}: only a translated English track")
    return _readable_format(tracks.get("en"))


def _other_original_track(info: dict[str, Any]) -> bool:
    """An ``xx-orig`` track names the language YouTube heard, even when ``language`` is unset."""
    tracks = info.get("automatic_captions") or {}
    return any(name.endswith("-orig") and name != "en-orig" for name in tracks)


class VideoTracks:
    """One video's caption tracks, from a single request. Only the chosen track is fetched."""

    def __init__(self, ydl: Any, info: dict[str, Any], video_id: str):
        self._ydl = ydl
        self._info = info
        self._video_id = video_id

    def _read(self, chosen: dict[str, Any] | None) -> list[Cue]:
        if chosen is None:
            return []
        try:
            body = self._ydl.urlopen(chosen["url"]).read()
        except Exception as error:  # yt-dlp's network layer has no single error type
            raise _translate_error(error) from error
        cues = _parse_track(body, chosen["ext"])
        if not cues:
            raise YouTubeError(f"{self._video_id}: {chosen['ext']} track has no readable text")
        return cues

    def human(self) -> list[Cue]:
        """A human-uploaded English track. Empty when there is none, or when it is not in English.

        Some tracks named ``en`` hold Gujarati, Hindi, Tamil, Kannada or Telugu translations.
        """
        cues = self._read(_human_track(self._info))
        return [] if _mostly_non_latin(cues) else cues

    def auto(self) -> list[Cue]:
        """Speech recognition's English. Raises ``NotEnglish`` rather than store a translation."""
        return self._read(_auto_track(self._info, self._video_id))


class YouTubeClient:
    def __init__(
        self,
        factory: Callable[[dict[str, Any]], Any] = yt_dlp.YoutubeDL,
        sleep: Callable[[float], None] = time.sleep,
        rng: Callable[[float, float], float] = random.uniform,
        clock: Callable[[], float] = time.monotonic,
    ):
        self._factory = factory
        self._sleep = sleep
        self._rng = rng
        self._clock = clock
        self._captions_ydl: Any = None
        self._audio_ydl: dict[Path, Any] = {}
        self._log = _WarningLog()
        self._last_start: float | None = None

    def _pause(self) -> None:
        """Hold the rate under the guest limit, because going over costs up to an hour blocked.

        ``sleep_interval`` only covers downloads, and captions never start one.
        """
        if self._last_start is not None:
            wait = self._rng(*VIDEO_SPACING_S) - (self._clock() - self._last_start)
            if wait > 0:
                self._sleep(wait)
        self._last_start = self._clock()

    def _caption_client(self) -> Any:
        if self._captions_ydl is None:
            self._captions_ydl = self._factory(
                {
                    **_BASE_OPTIONS,
                    "logger": self._log,
                    "skip_download": True,
                    "writeautomaticsub": True,
                    "subtitleslangs": list(ENGLISH_TRACKS),
                    "subtitlesformat": "json3",
                    # Captions must not depend on an audio format being on offer.
                    "ignore_no_formats_error": True,
                }
            )
        return self._captions_ydl

    def tracks(self, video_id: str) -> VideoTracks:
        """Ask YouTube about one video. Raises for blocks and videos that are gone."""
        self._pause()
        ydl = self._caption_client()
        self._log.warnings.clear()
        try:
            info = ydl.extract_info(WATCH_URL.format(video_id), download=False)
        except DownloadError as error:
            raise _translate_error(error) from error
        if not info.get("formats"):
            for warning in self._log.warnings:
                failure = _translate_error(RuntimeError(warning))
                if type(failure) is not YouTubeError:
                    raise failure
        return VideoTracks(ydl, info, video_id)

    def captions(self, video_id: str) -> list[Cue]:
        """Text from the video's own speech when there is any, for checking official text.

        A human track may be a copy of the file under test, so it is only the fallback.
        """
        tracks = self.tracks(video_id)
        try:
            return tracks.auto() or tracks.human()
        except NotEnglish:
            human = tracks.human()
            if human:
                return human
            raise

    def audio(self, video_id: str, out_dir: Path) -> Path:
        """Download the smallest audio stream. The caller deletes the file after use."""
        out_dir = Path(out_dir)
        out_dir.mkdir(parents=True, exist_ok=True)
        if out_dir not in self._audio_ydl:
            self._audio_ydl[out_dir] = self._factory(
                {
                    **_BASE_OPTIONS,
                    "logger": _WarningLog(),
                    "skip_download": False,
                    "format": "139/140/251/bestaudio",  # smallest first
                    "outtmpl": str(out_dir / "%(id)s.%(ext)s"),
                    "sleep_interval": SLEEP_RANGE[0],
                    "max_sleep_interval": SLEEP_RANGE[1],
                }
            )
        try:
            info = self._audio_ydl[out_dir].extract_info(WATCH_URL.format(video_id), download=True)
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
    """Human tracks first, for every lecture that reaches this lane.

    With no human track, a lecture with a PDF goes there next; one without uses auto-captions from
    the same request, so it never costs a second call.
    """
    result = LaneResult()
    for lecture in store.next_jobs("youtube", limit, now()):
        stage = lecture.stage
        assert stage and lecture.youtube_id  # this lane only sees lectures with both
        try:
            tracks = youtube.tracks(lecture.youtube_id)
            if stage == YOUTUBE_HUMAN:
                cues = tracks.human()
                if cues:
                    write_transcript(root, lecture, cues, YOUTUBE_HUMAN, "precise")
                    store.record(lecture.key, YOUTUBE_HUMAN, "done")
                    result.done += 1
                    continue
                store.record(lecture.key, YOUTUBE_HUMAN, "failed", error="no_human_track")
                if lecture.pdf_url:
                    result.failed += 1
                    continue
                stage = YOUTUBE_CAPTIONS
            cues = tracks.auto()
        except YouTubeBlocked as error:
            defer_blocked(store, lecture, stage, result, str(error), now())
            break
        except VideoUnavailable as error:
            store.record(lecture.key, stage, "unavailable", error=str(error)[:200])
            result.failed += 1
            continue
        except NotEnglish:
            store.record(lecture.key, stage, "rejected", error="not_english")
            result.failed += 1
            continue
        except YouTubeError:
            settle_failure(store, lecture, stage, "youtube_error", result, now())
            continue
        if not cues:
            store.record(lecture.key, stage, "failed", error="no_english_captions")
            result.failed += 1
            continue
        write_transcript(root, lecture, cues, YOUTUBE_CAPTIONS, "word")
        store.record(lecture.key, YOUTUBE_CAPTIONS, "done")
        result.done += 1
    return result
