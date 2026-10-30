"""Merge subtitle cues into 30–60 second windows, the unit that gets indexed and returned."""

from typing import NamedTuple

from seek.vtt import Cue


class Window(NamedTuple):
    start_ms: int
    end_ms: int
    text: str


def _window(cues: list[Cue]) -> Window:
    return Window(cues[0].start_ms, cues[-1].end_ms, " ".join(c.text for c in cues))


def windows(
    cues: list[Cue], min_ms: int = 30_000, max_ms: int = 60_000, tail_ms: int = 15_000
) -> list[Window]:
    """Greedy cut at cue boundaries.

    A window closes once it spans ``min_ms``, or before a cue that would push it past ``max_ms``.
    A final window shorter than ``tail_ms`` joins the previous one if the result fits ``max_ms``.
    A single cue longer than ``max_ms`` becomes its own window.
    """
    groups: list[list[Cue]] = []
    current: list[Cue] = []
    for cue in cues:
        if current and cue.end_ms - current[0].start_ms > max_ms:
            groups.append(current)
            current = []
        current.append(cue)
        if current[-1].end_ms - current[0].start_ms >= min_ms:
            groups.append(current)
            current = []
    if current:
        groups.append(current)

    if len(groups) > 1:
        tail, previous = groups[-1], groups[-2]
        short = tail[-1].end_ms - tail[0].start_ms < tail_ms
        if short and tail[-1].end_ms - previous[0].start_ms <= max_ms:
            groups[-2:] = [previous + tail]
    return [_window(group) for group in groups]
