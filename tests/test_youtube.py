import json
from pathlib import Path

import pytest
from yt_dlp.utils import DownloadError

from seek.goal1 import read_transcript, transcript_path
from seek.state import Lecture, LectureStore
from seek.vtt import Cue
from seek.youtube import (
    VIDEO_SPACING_S,
    NotEnglish,
    VideoUnavailable,
    YouTubeBlocked,
    YouTubeClient,
    YouTubeError,
    fetch_youtube_lane,
    parse_json3,
)

FIXTURES = Path(__file__).parent / "fixtures"


def json3(events: list[dict]) -> bytes:
    return json.dumps({"events": events}).encode()


# --- parser ---


def test_json3_uses_word_offsets():
    body = json3(
        [
            {
                "tStartMs": 1000,
                "dDurationMs": 5000,
                "segs": [
                    {"utf8": "in"},
                    {"utf8": " the", "tOffsetMs": 900},
                    {"utf8": " last", "tOffsetMs": 1290},
                ],
            }
        ]
    )
    assert parse_json3(body) == [
        Cue(1000, 1900, "in"),
        Cue(1900, 2290, "the"),
        Cue(2290, 6000, "last"),
    ]


def test_json3_skips_newline_only_segments():
    body = json3(
        [
            {"tStartMs": 0, "dDurationMs": 100000, "id": 1, "wpWinPosId": 1},
            {"tStartMs": 100, "dDurationMs": 4000, "segs": [{"utf8": "hello"}]},
            {"tStartMs": 4280, "aAppend": 1, "segs": [{"utf8": "\n"}]},
            {"tStartMs": 4290, "dDurationMs": 8000, "segs": [{"utf8": "world"}]},
        ]
    )
    assert [cue.text for cue in parse_json3(body)] == ["hello", "world"]


def test_json3_word_ends_at_next_word_across_events():
    body = json3(
        [
            {"tStartMs": 0, "dDurationMs": 9000, "segs": [{"utf8": "first"}]},
            {"tStartMs": 3000, "dDurationMs": 2000, "segs": [{"utf8": "second"}]},
        ]
    )
    assert parse_json3(body) == [Cue(0, 3000, "first"), Cue(3000, 5000, "second")]


def test_json3_drops_non_speech_labels():
    body = json3(
        [
            {
                "tStartMs": 0,
                "dDurationMs": 1000,
                "segs": [{"utf8": "[Music]"}, {"utf8": " okay", "tOffsetMs": 500}],
            }
        ]
    )
    assert [cue.text for cue in parse_json3(body)] == ["okay"]


def test_json3_real_file_is_ordered_speech():
    cues = parse_json3((FIXTURES / "youtube_auto.json3").read_bytes())
    assert len(cues) > 50
    assert all(cue.start_ms < cue.end_ms for cue in cues)
    assert all(a.start_ms <= b.start_ms for a, b in zip(cues, cues[1:], strict=False))
    assert not any("\n" in cue.text or not cue.text.strip() for cue in cues)


def test_json3_empty_or_invalid_gives_no_cues():
    assert parse_json3(b"{}") == []
    assert parse_json3(b"<html>not json</html>") == []


# --- client ---


class FakeYdl:
    """Plays the part of ``YoutubeDL``; a test scripts what it answers."""

    def __init__(self, options, info=None, error=None, body=b"{}", on_download=None, warnings=()):
        self.options = options
        self.warnings = warnings
        self.info = info
        self.error = error
        self.body = body
        self.on_download = on_download
        self.calls = []
        self.opened = []

    def extract_info(self, url, download=True):
        self.calls.append((url, download))
        for message in self.warnings:
            self.options["logger"].warning(message)
        if self.error:
            raise DownloadError(self.error)
        if download and self.on_download:
            return self.on_download(self.options)
        return self.info

    def urlopen(self, url):
        self.opened.append(url)
        return _Response(self.body)


class _Response:
    def __init__(self, body):
        self.body = body

    def read(self):
        return self.body


def track(name: str, ext: str = "json3") -> list[dict]:
    return [{"ext": ext, "url": f"https://yt/{name}.{ext}"}]


def english_info(tracks=("en-orig", "en"), language="en", human=(), **extra) -> dict:
    return {
        "id": "abc",
        "language": language,
        "automatic_captions": {name: track(name) for name in [*tracks, "hi", "fr"]},
        "subtitles": {name: track(name) for name in human},
        **extra,
    }


def youtube(**script) -> tuple[YouTubeClient, list]:
    made: list[FakeYdl] = []

    def factory(options):
        fake = FakeYdl(options, **script)
        made.append(fake)
        return fake

    return YouTubeClient(factory=factory, sleep=lambda _: None, rng=lambda a, b: a), made


CAPTION_BODY = json3([{"tStartMs": 0, "dDurationMs": 1000, "segs": [{"utf8": "hello"}]}])


def test_only_english_tracks_requested():
    client, made = youtube(info=english_info(), body=CAPTION_BODY)
    client.captions("abc")
    options = made[0].options
    assert options["subtitleslangs"] == ["en-orig", "en"]
    assert options["subtitlesformat"] == "json3"
    assert options["writeautomaticsub"] is True
    assert options["js_runtimes"] == {"node": {}}
    assert options["noprogress"] is True


def test_no_accounts_cookies_or_proxies():
    client, made = youtube(info=english_info(), body=CAPTION_BODY)
    client.captions("abc")
    for banned in ("cookiefile", "cookiesfrombrowser", "proxy", "username", "password"):
        assert banned not in made[0].options


def test_captions_prefer_the_original_track():
    client, made = youtube(info=english_info(), body=CAPTION_BODY)
    assert client.captions("abc") == [Cue(0, 1000, "hello")]
    assert made[0].opened == ["https://yt/en-orig.json3"]
    assert made[0].calls == [("https://www.youtube.com/watch?v=abc", False)]


def test_captions_accept_plain_en_on_an_english_video():
    client, made = youtube(info=english_info(tracks=("en",)), body=CAPTION_BODY)
    assert client.captions("abc") == [Cue(0, 1000, "hello")]
    assert made[0].opened == ["https://yt/en.json3"]


def paced_client(pauses: list[float], clock: list[float]) -> YouTubeClient:
    return YouTubeClient(
        factory=lambda options: FakeYdl(options, info=english_info(), body=CAPTION_BODY),
        sleep=lambda seconds: (pauses.append(seconds), clock.__setitem__(0, clock[0] + seconds)),
        rng=lambda low, high: (low + high) / 2,
        clock=lambda: clock[0],
    )


def test_videos_start_far_enough_apart_for_the_guest_limit():
    """Guests get about 300 videos an hour, so the gap counts from one start to the next."""
    pauses: list[float] = []
    clock = [100.0]
    client = paced_client(pauses, clock)
    client.tracks("a")
    assert pauses == []
    clock[0] += 3.0  # the request itself took 3 s
    client.tracks("b")
    assert pauses == [10.0]


def test_slow_request_needs_no_extra_pause():
    pauses: list[float] = []
    clock = [100.0]
    client = paced_client(pauses, clock)
    client.tracks("a")
    clock[0] += 30.0
    client.tracks("b")
    assert pauses == []


def test_pacing_stays_under_the_guest_limit():
    low, high = VIDEO_SPACING_S
    assert 3600 / ((low + high) / 2) < 300
    assert 3600 / low < 310


VTT_BODY = b"WEBVTT\n\n00:01.000 --> 00:02.500\nhuman words\n"


def test_human_track_is_taken():
    client, made = youtube(info=english_info(human=("en-6UJrWS5jR_I",)), body=CAPTION_BODY)
    assert client.tracks("abc").human() == [Cue(0, 1000, "hello")]
    assert made[0].opened == ["https://yt/en-6UJrWS5jR_I.json3"]


@pytest.mark.parametrize("name", ["en", "en-IN", "en-GB", "en-LUU0EuDKgKo", "en-IN-6UJrWS5jR_I"])
def test_human_english_track_names(name):
    client, _ = youtube(info=english_info(tracks=(), human=(name,)), body=CAPTION_BODY)
    assert client.tracks("abc").human()


def test_other_human_tracks_are_ignored():
    info = english_info(human=("live_chat", "hi", "fr-abcdefghijk"))
    client, made = youtube(info=info, body=CAPTION_BODY)
    assert client.tracks("abc").human() == []
    assert made[0].opened == []


def test_human_track_ignores_the_language_tag():
    """Seen on TroBN_9WzsQ: English speech tagged Hindi, with English human captions."""
    info = english_info(tracks=(), language="hi", human=("en-6UJrWS5jR_I",))
    info["automatic_captions"]["hi-orig"] = track("hi-orig")
    client, _ = youtube(info=info, body=CAPTION_BODY)
    assert client.tracks("abc").human()


def test_human_track_named_en_but_written_in_another_script_is_ignored():
    """Seen on SbwYmk18tJo: a track named ``en`` holding a Gujarati translation."""
    body = "WEBVTT\n\n00:01.000 --> 00:02.500\nઆપણે સ્યુડોરેન્ડમ સિક્વન્સ (Pseudorandom)\n".encode()
    info = english_info(tracks=(), human=("en",))
    info["subtitles"]["en"] = [{"ext": "vtt", "url": "https://yt/en.vtt"}]
    client, _ = youtube(info=info, body=body)
    assert client.tracks("abc").human() == []


def test_one_request_serves_both_human_and_auto():
    client, made = youtube(info=english_info(), body=CAPTION_BODY)
    tracks = client.tracks("abc")
    assert tracks.human() == []
    assert tracks.auto() == [Cue(0, 1000, "hello")]
    assert len(made[0].calls) == 1


def test_captions_prefer_speech_recognition_for_the_mismatch_check():
    """A human track may be the same misfiled file, so the check wants the video's own speech."""
    client, made = youtube(info=english_info(human=("en-6UJrWS5jR_I",)), body=CAPTION_BODY)
    client.captions("abc")
    assert made[0].opened == ["https://yt/en-orig.json3"]


def test_captions_fall_back_to_a_human_track_without_speech_recognition():
    info = english_info(tracks=(), language=None, human=("en-6UJrWS5jR_I",))
    client, made = youtube(info=info, body=CAPTION_BODY)
    assert client.captions("abc") == [Cue(0, 1000, "hello")]
    assert made[0].opened == ["https://yt/en-6UJrWS5jR_I.json3"]


def test_captions_use_a_human_track_on_a_video_tagged_another_language():
    info = english_info(tracks=(), language="hi", human=("en-6UJrWS5jR_I",))
    client, _ = youtube(info=info, body=CAPTION_BODY)
    assert client.captions("abc")


def test_vtt_only_track_is_read_as_vtt():
    """yt-dlp offered no json3 here, and the old parser silently read this as no captions."""
    info = english_info(tracks=())
    info["automatic_captions"]["en"] = track("en", "vtt")
    client, made = youtube(info=info, body=VTT_BODY)
    assert client.tracks("abc").auto() == [Cue(1000, 2500, "human words")]
    assert made[0].opened == ["https://yt/en.vtt"]


def test_track_that_reads_as_empty_is_an_error_not_missing_captions():
    client, _ = youtube(info=english_info(), body=b"<html>not captions</html>")
    with pytest.raises(YouTubeError):
        client.tracks("abc").auto()


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("This content isn't available, try again later. The current session", YouTubeBlocked),
        ("Sign in to confirm you're not a bot. Use --cookies", YouTubeBlocked),
        ("Private video. Sign in if you've been granted access", VideoUnavailable),
        ("Video unavailable. This video has been removed", VideoUnavailable),
    ],
)
def test_warning_hiding_a_failure_is_raised(message, expected):
    """``ignore_no_formats_error`` turns these into warnings, with an empty result."""
    client, _ = youtube(info={"id": "abc", "formats": []}, warnings=[message])
    with pytest.raises(expected):
        client.tracks("abc")


def test_warnings_are_harmless_when_the_video_plays():
    info = english_info(human=("en-6UJrWS5jR_I",), formats=[{"format_id": "139"}])
    client, _ = youtube(info=info, body=CAPTION_BODY, warnings=["some rate-limit note"])
    assert client.tracks("abc").human()


def test_warnings_do_not_carry_over_to_the_next_video():
    outcomes = iter([(["Private video"], {"id": "a"}), ([], english_info())])

    class Sequenced(FakeYdl):
        def extract_info(self, url, download=True):
            self.warnings, self.info = next(outcomes)
            return super().extract_info(url, download)

    client = YouTubeClient(
        factory=lambda options: Sequenced(options, body=CAPTION_BODY),
        sleep=lambda _: None,
        rng=lambda a, b: a,
    )
    with pytest.raises(VideoUnavailable):
        client.tracks("a")
    assert client.tracks("b").auto()


def test_translated_english_on_hindi_lecture_is_refused():
    """YouTube offers auto-translated ``en`` for any video, so Hindi speech must not pass."""
    info = english_info(tracks=("en",), language="hi")
    info["automatic_captions"]["hi-orig"] = track("hi-orig")
    client, made = youtube(info=info, body=CAPTION_BODY)
    with pytest.raises(NotEnglish):
        client.captions("abc")
    assert made[0].opened == []


def test_translated_english_with_unknown_language_is_refused():
    info = english_info(tracks=("en",), language=None)
    info["automatic_captions"]["hi-orig"] = track("hi-orig")
    client, _ = youtube(info=info, body=CAPTION_BODY)
    with pytest.raises(NotEnglish):
        client.captions("abc")


def test_regional_english_counts_as_english():
    client, _ = youtube(info=english_info(tracks=("en",), language="en-IN"), body=CAPTION_BODY)
    assert client.captions("abc")


def test_missing_track_formats_count_as_missing():
    info = english_info(tracks=(), human=())
    info["automatic_captions"]["en"] = []
    client, _ = youtube(info=info)
    assert client.tracks("abc").auto() == []


def test_missing_english_captions_returns_nothing():
    info = {"id": "abc", "language": "en", "automatic_captions": {}, "subtitles": {}}
    client, _ = youtube(info=info)
    assert client.captions("abc") == []


@pytest.mark.parametrize(
    "message",
    [
        "ERROR: [youtube] abc: Private video. Sign in if you've been granted access",
        "ERROR: [youtube] abc: Video unavailable",
        "ERROR: [youtube] abc: This video has been removed by the uploader",
        "ERROR: [youtube] abc: This video is not available",
        "ERROR: [youtube] abc: Join this channel to get access to members-only content",
        "ERROR: [youtube] abc: This video is age-restricted and YouTube is requiring sign in",
    ],
)
def test_private_video_raises_unavailable_not_blocked(message):
    client, _ = youtube(error=message)
    with pytest.raises(VideoUnavailable):
        client.captions("abc")


@pytest.mark.parametrize(
    "message",
    [
        "ERROR: [youtube] abc: HTTP Error 429: Too Many Requests",
        "ERROR: [youtube] abc: This content isn't available, try again later",
        "ERROR: [youtube] abc: Video unavailable. This content isn't available, try again later",
        "ERROR: [youtube] abc: Sign in to confirm you're not a bot",
        "ERROR: Unable to download video subtitles for 'en-orig': HTTP Error 429",
    ],
)
def test_429_and_content_not_available_raise_blocked(message):
    client, _ = youtube(error=message)
    with pytest.raises(YouTubeBlocked):
        client.captions("abc")


def test_other_failures_stay_general():
    client, _ = youtube(error="ERROR: Unable to download webpage: timed out")
    with pytest.raises(YouTubeError) as caught:
        client.captions("abc")
    assert not isinstance(caught.value, YouTubeBlocked | VideoUnavailable)


def test_429_while_fetching_the_track_raises_blocked():
    class Limited(FakeYdl):
        def urlopen(self, url):
            raise DownloadError("HTTP Error 429: Too Many Requests")

    client = YouTubeClient(
        factory=lambda options: Limited(options, info=english_info()),
        sleep=lambda _: None,
        rng=lambda a, b: a,
    )
    with pytest.raises(YouTubeBlocked):
        client.captions("abc")


def test_audio_prefers_139_then_140_then_251(tmp_path):
    saved = tmp_path / "abc.m4a"

    def download(options):
        saved.write_bytes(b"audio")
        return {"id": "abc", "language": "en", "requested_downloads": [{"filepath": str(saved)}]}

    client, made = youtube(on_download=download)
    assert client.audio("abc", tmp_path) == saved
    options = made[0].options
    assert options["format"] == "139/140/251/bestaudio"
    assert options["skip_download"] is False
    assert options["sleep_interval"] == 5
    assert options["max_sleep_interval"] == 10
    assert str(tmp_path) in options["outtmpl"]
    assert made[0].calls == [("https://www.youtube.com/watch?v=abc", True)]


def test_audio_reuses_one_client(tmp_path):
    saved = tmp_path / "abc.m4a"

    def download(options):
        saved.write_bytes(b"audio")
        return {"id": "abc", "requested_downloads": [{"filepath": str(saved)}]}

    client, made = youtube(on_download=download)
    client.audio("abc", tmp_path)
    client.audio("def", tmp_path)
    assert len(made) == 1


def test_audio_block_is_reported(tmp_path):
    client, _ = youtube(error="ERROR: HTTP Error 429: Too Many Requests")
    with pytest.raises(YouTubeBlocked):
        client.audio("abc", tmp_path)


# --- lane ---


class ScriptedTracks:
    def __init__(self, human, auto):
        self._human = human
        self._auto = auto

    def human(self):
        return self._human

    def auto(self):
        if isinstance(self._auto, Exception):
            raise self._auto
        return self._auto


class ScriptedYouTube:
    """Outcomes by video: an exception, a list of auto cues, or ``("human", cues)``."""

    def __init__(self, outcomes: dict):
        self.outcomes = outcomes
        self.asked: list[str] = []

    def tracks(self, video_id: str):
        self.asked.append(video_id)
        outcome = self.outcomes[video_id]
        if isinstance(outcome, NotEnglish):
            return ScriptedTracks([], outcome)
        if isinstance(outcome, Exception):
            raise outcome
        if isinstance(outcome, tuple):
            return ScriptedTracks(outcome[1], [])
        return ScriptedTracks([], outcome)


def yt_lecture(video: str = "v1", lesson: str = "1", **fields) -> Lecture:
    values = {
        "course_id": "106106145",
        "lesson_id": lesson,
        "youtube_id": video,
        "title": "Lecture",
        "tier": "core",
        "mp4_url": "https://media.dev.nptel.ac.in/a.mp4",
    }
    return Lecture(**{**values, **fields})


def yt_store(tmp_path, *lectures) -> LectureStore:
    store = LectureStore(tmp_path / "state.sqlite")
    for lecture in lectures:
        store.add(lecture)
    return store


def test_lane_saves_word_level_transcript(tmp_path):
    store = yt_store(tmp_path, yt_lecture())
    yt = ScriptedYouTube({"v1": [Cue(0, 500, "hello"), Cue(500, 900, "world")]})
    result = fetch_youtube_lane(store, yt, tmp_path, 10)

    assert result.done == 1
    lecture = store.get(yt_lecture().key)
    assert (lecture.status, lecture.source) == ("done", "youtube_captions")
    saved = read_transcript(transcript_path(tmp_path, lecture))
    assert saved["timing"] == "word"
    assert saved["source"] == "youtube_captions"
    assert len(saved["cues"]) == 2


def test_lane_marks_human_tracks_as_precise(tmp_path):
    store = yt_store(tmp_path, yt_lecture())
    yt = ScriptedYouTube({"v1": ("human", [Cue(0, 5000, "hello world")])})
    result = fetch_youtube_lane(store, yt, tmp_path, 10)

    assert result.done == 1
    lecture = store.get(yt_lecture().key)
    assert lecture.source == "youtube_human_captions"
    saved = read_transcript(transcript_path(tmp_path, lecture))
    assert saved["source"] == "youtube_human_captions"
    assert saved["timing"] == "precise"


def test_lane_takes_a_human_track_over_the_pdf(tmp_path):
    store = yt_store(tmp_path, yt_lecture(pdf_url="https://d/p", pdf_label="english-Verified"))
    yt = ScriptedYouTube({"v1": ("human", [Cue(0, 5000, "hello")])})
    fetch_youtube_lane(store, yt, tmp_path, 10)
    assert store.get(yt_lecture().key).source == "youtube_human_captions"


def test_no_human_track_sends_a_lecture_with_a_pdf_to_the_pdf(tmp_path):
    store = yt_store(tmp_path, yt_lecture(pdf_url="https://d/p", pdf_label="english-Verified"))
    yt = ScriptedYouTube({"v1": [Cue(0, 500, "auto words")]})
    result = fetch_youtube_lane(store, yt, tmp_path, 10)

    lecture = store.get(yt_lecture().key)
    assert result.done == 0
    assert lecture.stage == "official_pdf"
    assert lecture.error == "no_human_track"


def test_no_human_track_and_no_pdf_uses_auto_captions_in_one_request(tmp_path):
    store = yt_store(tmp_path, yt_lecture())
    yt = ScriptedYouTube({"v1": [Cue(0, 500, "auto words")]})
    result = fetch_youtube_lane(store, yt, tmp_path, 10)

    assert yt.asked == ["v1"]
    assert result.done == 1
    assert store.get(yt_lecture().key).source == "youtube_captions"


def test_failed_pdf_comes_back_for_auto_captions(tmp_path):
    store = yt_store(tmp_path, yt_lecture(pdf_url="https://d/p", pdf_label="english-Verified"))
    key = yt_lecture().key
    store.record(key, "youtube_human_captions", "failed", error="no_human_track")
    store.record(key, "official_pdf", "failed", error="no_timing")
    yt = ScriptedYouTube({"v1": [Cue(0, 500, "auto words")]})
    fetch_youtube_lane(store, yt, tmp_path, 10)
    assert store.get(key).source == "youtube_captions"


def test_block_reason_is_kept(tmp_path):
    store = yt_store(tmp_path, yt_lecture())
    yt = ScriptedYouTube({"v1": YouTubeBlocked("HTTP Error 429: Too Many Requests")})
    result = fetch_youtube_lane(store, yt, tmp_path, 10)
    assert "429" in result.block_reason


def test_missing_english_captions_goes_to_audio_queue(tmp_path):
    store = yt_store(tmp_path, yt_lecture())
    result = fetch_youtube_lane(store, ScriptedYouTube({"v1": []}), tmp_path, 10)
    assert result.failed == 1
    lecture = store.get(yt_lecture().key)
    assert lecture.stage == "youtube_audio"
    assert lecture.error == "no_english_captions"


def test_unavailable_video_is_permanent_and_never_blocks_the_lane(tmp_path):
    store = yt_store(tmp_path, yt_lecture("gone", "1"), yt_lecture("v2", "2"))
    yt = ScriptedYouTube({"gone": VideoUnavailable("private"), "v2": [Cue(0, 500, "hi")]})
    result = fetch_youtube_lane(store, yt, tmp_path, 10)

    assert result.blocked is False
    assert result.done == 1
    gone = store.get(yt_lecture("gone", "1").key)
    assert gone.stage == "nptel_mp4"
    assert yt.asked == ["gone", "v2"]


def test_hindi_lecture_is_never_stored_and_never_transcribed(tmp_path):
    store = yt_store(tmp_path, yt_lecture())
    result = fetch_youtube_lane(store, ScriptedYouTube({"v1": NotEnglish("hi")}), tmp_path, 10)

    assert result.failed == 1
    lecture = store.get(yt_lecture().key)
    assert lecture.status == "failed"
    assert lecture.error == "not_english"
    assert store.next_jobs("audio", 10, now=0) == []
    assert not transcript_path(tmp_path, lecture).exists()


def test_block_stops_the_lane_and_leaves_the_lecture_untouched(tmp_path):
    store = yt_store(tmp_path, yt_lecture("v1", "1"), yt_lecture("v2", "2"))
    yt = ScriptedYouTube({"v1": YouTubeBlocked("429"), "v2": [Cue(0, 500, "hi")]})
    result = fetch_youtube_lane(store, yt, tmp_path, 10)

    assert result.blocked is True
    assert yt.asked == ["v1"]
    lecture = store.get(yt_lecture("v1", "1").key)
    assert lecture.stage == "youtube_human_captions"
    assert lecture.status == "pending"


def test_blocked_lecture_steps_aside_so_one_false_match_cannot_stall_the_lane(tmp_path):
    store = yt_store(tmp_path, yt_lecture("v1", "1"), yt_lecture("v2", "2"))
    yt = ScriptedYouTube({"v1": YouTubeBlocked("content isn't available"), "v2": [Cue(0, 5, "hi")]})
    fetch_youtube_lane(store, yt, tmp_path, 10, now=lambda: 1000.0)
    assert store.get(yt_lecture("v1", "1").key).retry_at > 1000.0 + 3600

    after_pause = fetch_youtube_lane(store, yt, tmp_path, 10, now=lambda: 1000.0 + 3600)
    assert after_pause.done == 1
    assert yt.asked == ["v1", "v2"]


def test_lecture_blocked_three_times_moves_on(tmp_path):
    store = yt_store(tmp_path, yt_lecture("v1", "1"))
    yt = ScriptedYouTube({"v1": YouTubeBlocked("content isn't available")})
    moment = 1000.0
    for _ in range(3):
        fetch_youtube_lane(store, yt, tmp_path, 10, now=lambda m=moment: m)
        moment += 10 * 3600
    lecture = store.get(yt_lecture("v1", "1").key)
    assert lecture.stage == "nptel_mp4"
    assert lecture.error == "repeated_block"


def test_general_failure_retries_later_then_moves_on(tmp_path):
    store = yt_store(tmp_path, yt_lecture())
    yt = ScriptedYouTube({"v1": YouTubeError("timed out")})
    first = fetch_youtube_lane(store, yt, tmp_path, 10, now=lambda: 100.0)
    assert first.retried == 1
    lecture = store.get(yt_lecture().key)
    assert lecture.stage == "youtube_human_captions"
    assert lecture.retry_at > 100.0
