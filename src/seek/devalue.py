"""Decoder for SvelteKit's devalue format, used by NPTEL's ``__data.json`` endpoints.

A devalue payload is a flat list. Index 0 is the root; dicts and lists hold indices into the
list rather than values, so shared values are stored once. Negative indices are sentinels.
"""

from typing import Any

_SENTINELS: dict[int, Any] = {
    -1: None,  # undefined
    -2: None,  # array hole
    -3: float("nan"),
    -4: float("inf"),
    -5: float("-inf"),
    -6: 0.0,  # negative zero
}


class DevalueError(ValueError):
    pass


def decode(flat: list[Any]) -> Any:
    """Resolve a devalue flat list into plain Python values."""

    def resolve(index: int, stack: frozenset[int]) -> Any:
        if index < 0:
            if index not in _SENTINELS:
                raise DevalueError(f"unknown sentinel {index}")
            return _SENTINELS[index]
        if index in stack:
            raise DevalueError(f"cycle through index {index}")
        stack = stack | {index}
        value = flat[index]
        if isinstance(value, dict):
            return {key: resolve(ref, stack) for key, ref in value.items()}
        if isinstance(value, list):
            if value and isinstance(value[0], str):
                return typed(value)
            return [resolve(ref, stack) for ref in value]
        return value

    def typed(value: list[Any]) -> Any:
        tag = value[0]
        if tag == "Date":
            return value[1]
        raise DevalueError(f"unsupported devalue type {tag!r}")

    return resolve(0, frozenset())


def page_data(payload: dict[str, Any]) -> Any:
    """Decode the page's own data: the last non-null data node of a ``__data.json`` payload."""
    nodes = [node for node in payload.get("nodes", []) if node and node.get("type") == "data"]
    if not nodes:
        raise DevalueError("payload has no data nodes")
    return decode(nodes[-1]["data"])
