from pathlib import Path

from seek.vtt import Cue, parse_timestamp, parse_vtt

FIXTURES = Path(__file__).parent / "fixtures"


def test_timestamps_with_and_without_hours():
    assert parse_timestamp("00:01.270") == 1270
    assert parse_timestamp("01:02:03.004") == 3_723_004
    assert parse_timestamp("75:00.000") == 4_500_000


def test_multiline_cue_tags_bom_and_settings():
    text = (
        "﻿WEBVTT\n\nNOTE a comment\n\n"
        "1\n00:00.000 --> 00:02.500 align:start\n<v Prof>Hello</v>\n<i>world</i>\n\n"
        "00:02.500 --> 00:04.000\n  spaced   out  \n"
    )
    assert parse_vtt(text) == [
        Cue(0, 2500, "Hello world"),
        Cue(2500, 4000, "spaced out"),
    ]


def test_crlf_and_malformed_cues_are_skipped():
    text = (
        "WEBVTT\r\n\r\n00:00.000 --> 00:01.000\r\nok\r\n\r\n"
        "not a cue\r\n\r\n00:02.000 -->\r\nbad\r\n"
    )
    assert parse_vtt(text) == [Cue(0, 1000, "ok")]


def test_empty_text_cues_are_dropped():
    text = "WEBVTT\n\n00:00.000 --> 00:01.000\n\n00:01.000 --> 00:02.000\n<b></b>\n"
    assert parse_vtt(text) == []


def test_zero_duration_and_negative_start_cues_are_dropped():
    text = (
        "WEBVTT\n\n00:01.000 --> 00:01.000\ninstant\n\n"
        "-1:00.000 --> 00:02.000\nnegative\n\n"
        "00:02.000 --> 00:03.000\nvalid\n"
    )
    assert parse_vtt(text) == [Cue(2000, 3000, "valid")]


def test_english_fixture():
    cues = parse_vtt((FIXTURES / "en_lec01.vtt").read_text())
    assert cues[0] == Cue(
        1270,
        7520,
        "Welcome to the first lecture on the course on Programming Data Structures and Algorithm",
    )
    assert len(cues) > 100
    assert all(a.start_ms <= b.start_ms for a, b in zip(cues, cues[1:], strict=False))


def test_hindi_fixture():
    cues = parse_vtt((FIXTURES / "hi_lec01.vtt").read_text())
    assert cues[0].start_ms == 1270
    assert cues[0].text.startswith("एल्गोरिदम")
