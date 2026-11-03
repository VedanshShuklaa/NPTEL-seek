import threading
import time

import httpx
import pytest

from seek.client import BudgetExhausted, PoliteClient


class FakeTime:
    def __init__(self):
        self.now = 1000.0
        self.slept: list[float] = []

    def clock(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


def make(tmp_path, handler, **kwargs):
    fake = FakeTime()
    client = PoliteClient(
        tmp_path,
        transport=httpx.MockTransport(handler),
        clock=fake.clock,
        sleep=fake.sleep,
        **kwargs,
    )
    return client, fake


def test_get_returns_body_and_caches(tmp_path):
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, content=b"hello", headers={"ETag": '"v1"'})

    client, _ = make(tmp_path, handler)
    first = client.get("https://a.example/x")
    second = client.get("https://a.example/x")
    assert (first.status, first.body, first.from_cache) == (200, b"hello", False)
    assert (second.status, second.body, second.from_cache) == (200, b"hello", True)
    assert len(calls) == 1
    assert "NPTELSeek" in calls[0].headers["User-Agent"]


def test_throttles_per_host(tmp_path):
    client, fake = make(tmp_path, lambda r: httpx.Response(200, content=b"."), min_interval=3.0)
    client.get("https://a.example/1")
    client.get("https://a.example/2")
    client.get("https://b.example/1")
    assert fake.slept == [3.0]


def test_refresh_sends_conditional_get_and_keeps_cache_on_304(tmp_path):
    seen = []

    def handler(request):
        seen.append(request.headers.get("If-None-Match"))
        if request.headers.get("If-None-Match") == '"v1"':
            return httpx.Response(304)
        return httpx.Response(200, content=b"body", headers={"ETag": '"v1"'})

    client, _ = make(tmp_path, handler)
    client.get("https://a.example/x")
    again = client.get("https://a.example/x", refresh=True)
    assert seen == [None, '"v1"']
    assert (again.status, again.body) == (200, b"body")


def test_retries_server_errors_then_succeeds(tmp_path):
    responses = iter([httpx.Response(503), httpx.Response(429), httpx.Response(200, content=b"ok")])
    client, fake = make(tmp_path, lambda r: next(responses), backoff=5.0)
    result = client.get("https://a.example/x")
    assert result.body == b"ok"
    assert fake.slept[:2] == [5.0, 10.0]


def test_gives_up_after_retries_without_caching(tmp_path):
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(500)

    client, _ = make(tmp_path, handler, retries=2)
    assert client.get("https://a.example/x").status == 500
    assert len(calls) == 3
    client.get("https://a.example/x")
    assert len(calls) == 6  # failures are not cached


def test_not_found_is_cached_as_negative(tmp_path):
    calls = []

    def handler(request):
        calls.append(1)
        return httpx.Response(404)

    client, _ = make(tmp_path, handler)
    assert client.get("https://a.example/gone").status == 404
    assert client.get("https://a.example/gone").from_cache
    assert len(calls) == 1


def test_request_budget(tmp_path):
    client, _ = make(tmp_path, lambda r: httpx.Response(200, content=b"."), max_requests=1)
    client.get("https://a.example/1")
    client.get("https://a.example/1")  # cache hit costs nothing
    with pytest.raises(BudgetExhausted):
        client.get("https://a.example/2")


def test_one_client_paces_a_host_across_threads(tmp_path):
    """Two lanes share a client, so Drive must still see one request per interval."""
    seen: list[float] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(time.monotonic())
        return httpx.Response(200, content=b"ok")

    client = PoliteClient(tmp_path, min_interval=0.05, transport=httpx.MockTransport(handler))
    threads = [
        threading.Thread(target=client.get, args=(f"https://drive.example/{i}",)) for i in range(6)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    gaps = [b - a for a, b in zip(sorted(seen), sorted(seen)[1:], strict=False)]
    assert len(seen) == 6
    assert min(gaps) >= 0.04
