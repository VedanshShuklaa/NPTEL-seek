"""Minimal WebVTT parser for NPTEL subtitle files.

NPTEL files write timestamps as ``MM:SS.mmm`` with no hours part, so both forms are accepted.
"""

import re
from typing import NamedTuple

_TIMING = re.compile(r"^\s*(\S+)\s+-->\s+(\S+)")
_TAG = re.compile(r"<[^>]*>")
_SPACE = re.compile(r"\s+")


class Cue(NamedTuple):
    start_ms: int
    end_ms: int
    text: str


def parse_timestamp(stamp: str) -> int:
    """``[HH:]MM:SS.mmm`` to milliseconds. Raises ValueError on anything else."""
    parts = stamp.split(":")
    if len(parts) not in (2, 3):
        raise ValueError(f"bad timestamp {stamp!r}")
    seconds, _, millis = parts[-1].partition(".")
    hours = int(parts[0]) if len(parts) == 3 else 0
    minutes = int(parts[-2])
    return ((hours * 60 + minutes) * 60 + int(seconds)) * 1000 + int(millis.ljust(3, "0")[:3])


def _clean(lines: list[str]) -> str:
    return _SPACE.sub(" ", _TAG.sub("", " ".join(lines))).strip()


def parse_vtt(text: str) -> list[Cue]:
    """Parse cue blocks; skips the header, NOTE/STYLE blocks, malformed and empty cues."""
    text = text.lstrip("﻿").replace("\r\n", "\n").replace("\r", "\n")
    cues: list[Cue] = []
    for block in re.split(r"\n\s*\n", text):
        lines = block.strip("\n").split("\n")
        timing_at = next((i for i, line in enumerate(lines) if "-->" in line), None)
        if timing_at is None:
            continue
        match = _TIMING.match(lines[timing_at])
        if not match:
            continue
        try:
            start, end = parse_timestamp(match[1]), parse_timestamp(match[2])
        except ValueError:
            continue
        body = _clean(lines[timing_at + 1 :])
        if body and 0 <= start < end:
            cues.append(Cue(start, end, body))
    return cues
