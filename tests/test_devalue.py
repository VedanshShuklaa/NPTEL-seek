import json
from pathlib import Path

import pytest

from seek.devalue import DevalueError, decode, page_data

FIXTURES = Path(__file__).parent / "fixtures"


def test_primitives_and_nesting():
    flat = [{"a": 1, "b": 2}, "x", [3, 4], 5, None]
    assert decode(flat) == {"a": "x", "b": [5, None]}


def test_shared_references_resolve_to_equal_values():
    flat = [{"a": 1, "b": 1}, "same"]
    assert decode(flat) == {"a": "same", "b": "same"}


def test_negative_sentinels():
    flat = [[-1, -3, -4, -5, -6]]
    out = decode(flat)
    assert out[0] is None
    assert out[1] != out[1]  # NaN
    assert out[2] == float("inf")
    assert out[3] == float("-inf")
    assert out[4] == 0


def test_date_becomes_iso_string():
    flat = [{"d": 1}, ["Date", "2026-01-01T00:00:00.000Z"]]
    assert decode(flat) == {"d": "2026-01-01T00:00:00.000Z"}


def test_cycle_raises():
    flat = [{"self": 0}]
    with pytest.raises(DevalueError):
        decode(flat)


def test_unknown_type_tag_raises():
    flat = [["RegExp", "abc", "g"]]
    with pytest.raises(DevalueError):
        decode(flat)


def test_page_data_reads_last_data_node():
    payload = {"type": "data", "nodes": [None, {"type": "data", "data": [{"k": 1}, "v"]}]}
    assert page_data(payload) == {"k": "v"}


def test_real_course_page():
    payload = json.loads((FIXTURES / "course_106106145.json").read_text())
    course = page_data(payload)["courseOutline"]
    assert course["title"] == "Programming, Data Structures And Algorithms Using Python"
    first = course["units"][0]["lessons"][0]
    assert first["youtube_id"] == "9MmC_uGjBsM"
    assert first["vtt_url"]["English"] == "1PxjPehoFljFE4Pjv0PDf_dvsQDPrjwXS"
    assert first["vtt_url"]["Hindi"].startswith("gs://")
    assert first["vtt_url"]["Telugu"] is None
