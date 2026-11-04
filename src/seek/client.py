"""Polite, cached HTTP client: one request per host every few seconds, every response on disk.

Cache layout: ``<cache_dir>/<host>/<sha256(url)>.body`` and ``.meta.json``. Successes and
definite misses (404, 410) are cached, so a rerun resumes where the last one stopped; server
errors and network failures are not, so they get retried next run.
"""

import hashlib
import json
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

import httpx

USER_AGENT = "NPTELSeek/0.1 (research crawler; +https://github.com/VedanshShuklaa/nptel-seek)"
RETRY_STATUSES = {429, 500, 502, 503, 504}
CACHED_STATUSES = {200, 404, 410}


class BudgetExhausted(RuntimeError):
    pass


@dataclass(frozen=True)
class FetchResult:
    url: str
    status: int  # 0 when the network failed before any response
    body: bytes
    from_cache: bool
    content_type: str = ""


class PoliteClient:
    def __init__(
        self,
        cache_dir: Path,
        *,
        min_interval: float = 3.0,
        retries: int = 3,
        backoff: float = 5.0,
        timeout: float = 60.0,
        max_requests: int | None = None,
        transport: httpx.BaseTransport | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ):
        self.cache_dir = Path(cache_dir)
        self.min_interval = min_interval
        self.retries = retries
        self.backoff = backoff
        self.max_requests = max_requests
        self.requests_made = 0
        self._clock = clock
        self._sleep = sleep
        self._last_hit: dict[str, float] = {}
        self._pace_lock = threading.Lock()
        self._http = httpx.Client(
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
            timeout=timeout,
            transport=transport,
        )

    def close(self) -> None:
        self._http.close()

    def __enter__(self) -> "PoliteClient":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()

    def _paths(self, url: str) -> tuple[Path, Path]:
        host = urlsplit(url).hostname or "unknown"
        key = hashlib.sha256(url.encode()).hexdigest()
        folder = self.cache_dir / host
        return folder / f"{key}.body", folder / f"{key}.meta.json"

    def cached(self, url: str) -> FetchResult | None:
        body_path, meta_path = self._paths(url)
        if not meta_path.exists():
            return None
        meta = json.loads(meta_path.read_text())
        body = body_path.read_bytes() if body_path.exists() else b""
        return FetchResult(url, meta["status"], body, True, meta.get("content_type", ""))

    def forget(self, url: str) -> None:
        """Drop a cached response, e.g. a 200 that turned out to be an error page."""
        for path in self._paths(url):
            path.unlink(missing_ok=True)

    def _store(self, url: str, response: httpx.Response) -> None:
        body_path, meta_path = self._paths(url)
        body_path.parent.mkdir(parents=True, exist_ok=True)
        body_path.write_bytes(response.content)
        meta = {
            "url": url,
            "status": response.status_code,
            "etag": response.headers.get("ETag"),
            "last_modified": response.headers.get("Last-Modified"),
            "content_type": response.headers.get("Content-Type", ""),
            "fetched_at": datetime.now(UTC).isoformat(timespec="seconds"),
        }
        meta_path.write_text(json.dumps(meta, indent=1))

    def _wait_turn(self, host: str) -> None:
        """Lanes may share a client, so waiting holds the lock: one request per interval."""
        with self._pace_lock:
            last = self._last_hit.get(host)
            if last is not None:
                remaining = self.min_interval - (self._clock() - last)
                if remaining > 0:
                    self._sleep(remaining)
            self._last_hit[host] = self._clock()

    def get(self, url: str, *, refresh: bool = False) -> FetchResult:
        """Return the cached copy, or fetch it. ``refresh`` revalidates with a conditional GET."""
        previous = self.cached(url)
        if previous is not None and not refresh:
            return previous
        if self.max_requests is not None and self.requests_made >= self.max_requests:
            raise BudgetExhausted(f"request budget of {self.max_requests} spent")
        self.requests_made += 1

        headers = {}
        if previous is not None:
            meta = json.loads(self._paths(url)[1].read_text())
            if meta.get("etag"):
                headers["If-None-Match"] = meta["etag"]
            if meta.get("last_modified"):
                headers["If-Modified-Since"] = meta["last_modified"]

        host = urlsplit(url).hostname or "unknown"
        response: httpx.Response | None = None
        for attempt in range(self.retries + 1):
            if attempt:
                self._sleep(self.backoff * 2 ** (attempt - 1))
            self._wait_turn(host)
            try:
                response = self._http.get(url, headers=headers)
            except httpx.TransportError:
                response = None
                continue
            if response.status_code not in RETRY_STATUSES:
                break

        if response is None:
            return FetchResult(url, 0, b"", False)
        if response.status_code == 304 and previous is not None:
            return FetchResult(url, previous.status, previous.body, True, previous.content_type)
        if response.status_code in CACHED_STATUSES:
            self._store(url, response)
        return FetchResult(
            url,
            response.status_code,
            response.content,
            False,
            response.headers.get("Content-Type", ""),
        )
