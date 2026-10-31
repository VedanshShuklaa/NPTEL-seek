from pathlib import Path

from seek.chunk import Window, windows
from seek.vtt import Cue, parse_vtt

FIXTURES = Path(__file__).parent / "fixtures"


def cues_every(seconds: int, count: int) -> list[Cue]:
    return [Cue(i * seconds * 1000, (i + 1) * seconds * 1000, f"c{i}") for i in range(count)]


def test_cuts_once_window_reaches_minimum():
    out = windows(cues_every(10, 9))
    assert out == [
        Window(0, 30_000, "c0 c1 c2"),
        Window(30_000, 60_000, "c3 c4 c5"),
        Window(60_000, 90_000, "c6 c7 c8"),
    ]


def test_never_exceeds_maximum():
    # 25 s cues: two make 50 s, a third would pass 60 s.
    out = windows(cues_every(25, 6))
    assert all(w.end_ms - w.start_ms <= 60_000 for w in out)
    assert [w.text for w in out] == ["c0 c1", "c2 c3", "c4 c5"]


def test_short_tail_merges_into_previous_when_it_fits():
    cues = [Cue(0, 20_000, "a"), Cue(20_000, 40_000, "b"), Cue(40_000, 50_000, "tail")]
    assert windows(cues) == [Window(0, 50_000, "a b tail")]


def test_short_tail_stays_separate_when_merge_would_pass_maximum():
    cues = [Cue(0, 20_000, "a"), Cue(20_000, 55_000, "b"), Cue(55_000, 65_000, "tail")]
    out = windows(cues)
    assert out == [Window(0, 55_000, "a b"), Window(55_000, 65_000, "tail")]


def test_single_overlong_cue_is_its_own_window():
    cues = [Cue(0, 10_000, "a"), Cue(10_000, 90_000, "long"), Cue(90_000, 130_000, "c")]
    out = windows(cues)
    assert [w.text for w in out] == ["a", "long", "c"]


def test_empty_input():
    assert windows([]) == []


def test_overlapping_source_cues_stay_together_at_a_window_boundary():
    cues = [
        Cue(0, 30_000, "first"),
        Cue(25_000, 45_000, "overlapping"),
        Cue(45_000, 75_000, "last"),
    ]
    assert windows(cues) == [
        Window(0, 45_000, "first overlapping"),
        Window(45_000, 75_000, "last"),
    ]


def test_nested_cue_preserves_the_outer_cues_end_time():
    cues = [Cue(0, 40_000, "outer"), Cue(10_000, 20_000, "inner")]
    assert windows(cues) == [Window(0, 40_000, "outer inner")]


def test_fixture_keeps_every_cue_in_order():
    cues = parse_vtt((FIXTURES / "en_lec01.vtt").read_text())
    out = windows(cues)
    assert " ".join(w.text for w in out) == " ".join(c.text for c in cues)
    assert all(w.end_ms - w.start_ms <= 60_000 for w in out)
    assert all(a.end_ms <= b.start_ms for a, b in zip(out, out[1:], strict=False))
    assert out[0].start_ms == cues[0].start_ms
    assert out[-1].end_ms == cues[-1].end_ms
