import random
import subprocess
from pathlib import Path

import httpx
import pytest

from seek.client import PoliteClient
from seek.goal1 import read_transcript, transcript_path
from seek.state import Lecture, LectureStore
from seek.transcript_pdf import (
    drive_download_url,
    extract_text,
    fetch_pdf_lane,
    parse_transcript,
    pdf_timing_check,
    timing_errors,
)
from seek.vtt import Cue, parse_vtt

FIXTURES = Path(__file__).parent / "fixtures"
PDF_VIEW = "https://drive.google.com/file/d/abc123/view"
PDF_DOWNLOAD = "https://drive.google.com/uc?export=download&id=abc123"


def words(n: int, prefix: str = "word") -> str:
    return " ".join(f"{prefix}{i}" for i in range(n))


def text_at(cues: list[Cue], ms: int) -> str:
    return next(cue.text for cue in cues if cue.start_ms <= ms < cue.end_ms)


def test_markers_become_cue_starts():
    text = (
        f"{words(100, 'intro')}\n(Refer Slide Time: 00:48)\n{words(100, 'body')}\n"
        f"(Refer Slide Time: 01:02:03)\n{words(100, 'tail')}\n"
    )
    cues = parse_transcript(text)
    starts = {cue.text.split()[0][:4]: cue.start_ms for cue in reversed(cues)}
    assert starts["intr"] == 0
    assert starts["body"] == 48_000
    assert starts["tail"] == 3_723_000


def test_inline_refer_time_is_a_time_anchor_and_leaves_the_text():
    text = (
        f"{words(60, 'a')} (Refer Time: 01:00) {words(60, 'b')} (Refer Time: 02:00) end {words(20)}"
    )
    cues = parse_transcript(text)
    all_text = " ".join(cue.text for cue in cues)
    assert "Refer" not in all_text
    assert any(cue.start_ms == 60_000 and cue.text.startswith("b0") for cue in cues)


@pytest.mark.parametrize(
    "marker",
    [
        "(Refer Slide Time:00:48)",
        "(Refer Time: 00: 48)",
        "((Refer Time: 00:48))",
        "(Refer Slide\nTime: 00:48)",
        "(refer slide time: 00:48)",
    ],
)
def test_marker_spellings_found_in_real_pdfs(marker):
    cues = parse_transcript(f"{words(100, 'a')} {marker} {words(100, 'b')}")
    assert any(cue.start_ms == 48_000 and cue.text.startswith("b0") for cue in cues)


def test_header_and_page_numbers_removed():
    text = (
        "                 Operating Systems\n"
        "                 Prof. Example\n\n"
        "                 Lecture - 08\n"
        "                 Traps, Trap Handlers\n\n\n"
        f"{words(50, 'a')}\n"
        "(Refer Slide Time: 00:46)\n"
        f"{words(50, 'b')}\n"
        "   12   \n"
        "\f"
        f"{words(50, 'c')}\n"
        "(Refer Slide Time: 01:30)\n"
        f"{words(50, 'd')}\n"
    )
    all_text = " ".join(cue.text for cue in parse_transcript(text))
    assert "Operating" not in all_text
    assert "Lecture" not in all_text
    assert " 12 " not in all_text
    assert "\f" not in all_text
    assert "a0" in all_text and "d49" in all_text


def test_text_between_markers_spreads_by_word_count():
    text = f"(Refer Slide Time: 00:00) {words(300, 'a')} (Refer Slide Time: 05:00) {words(30, 'b')}"
    cues = parse_transcript(text)
    assert text_at(cues, 150_000).split()[0] in {f"a{i}" for i in range(130, 160)}


def test_long_intervals_split_under_the_window_limit():
    cues = parse_transcript(f"{words(900)} (Refer Slide Time: 05:00) {words(30, 'b')}")
    assert all(cue.end_ms - cue.start_ms <= 20_000 for cue in cues)
    assert " ".join(cue.text for cue in cues).split()[:3] == ["word0", "word1", "word2"]
    assert len(" ".join(cue.text for cue in cues).split()) == 930


def test_text_after_last_marker_uses_measured_speed():
    # 2 words per second before the marker, so 240 words last 120 s.
    cues = parse_transcript(f"{words(240, 'a')} (Refer Slide Time: 02:00) {words(240, 'b')}")
    assert cues[-1].end_ms == pytest.approx(240_000, abs=1000)


def test_duration_sets_the_end_of_the_last_interval():
    text = f"{words(240, 'a')} (Refer Slide Time: 02:00) {words(240, 'b')}"
    assert parse_transcript(text, duration_s=600)[-1].end_ms == 600_000


def test_marker_going_backwards_is_ignored():
    text = (
        f"{words(100, 'a')} (Refer Slide Time: 02:00) {words(100, 'b')} "
        f"(Refer Slide Time: 01:00) {words(100, 'c')} (Refer Slide Time: 03:00) {words(50, 'd')}"
    )
    cues = parse_transcript(text)
    assert all(a.start_ms < b.start_ms for a, b in zip(cues, cues[1:], strict=False))
    assert not any(cue.start_ms == 60_000 and cue.text.startswith("c0") for cue in cues)
    assert any(cue.start_ms == 180_000 and cue.text.startswith("d0") for cue in cues)


def test_no_markers_returns_empty():
    assert parse_transcript((FIXTURES / "transcript_no_markers.txt").read_text()) == []


def test_scanned_pdf_returns_empty():
    assert parse_transcript("\f\f\f") == []
    assert parse_transcript("") == []


def test_speed_cannot_be_measured_from_a_marker_at_the_start():
    """All the text follows one early marker, so any timing would be invented."""
    assert parse_transcript(f"(Refer Slide Time: 00:07) {words(170)}") == []


@pytest.mark.parametrize("name", ["transcript_slide_markers.txt", "transcript_inline_markers.txt"])
def test_real_transcripts_parse(name):
    text = (FIXTURES / name).read_text()
    cues = parse_transcript(text)
    assert len(cues) > 5
    assert all(cue.start_ms < cue.end_ms for cue in cues)
    assert all(a.end_ms <= b.start_ms for a, b in zip(cues, cues[1:], strict=False))
    joined = " ".join(cue.text for cue in cues)
    assert "Refer" not in joined
    assert not joined.startswith(("Operating", "Prof", "Data Analytics"))


def test_real_transcript_keeps_its_slide_time():
    cues = parse_transcript((FIXTURES / "transcript_slide_markers.txt").read_text())
    assert any(cue.start_ms == 46_000 and cue.text.startswith("And there is") for cue in cues)


def test_extract_text_from_real_pdf():
    text = extract_text((FIXTURES / "transcript_one_marker.pdf").read_bytes())
    assert "Refer Slide Time: 00:07" in text
    assert "Cloud Dataproc" in text


def test_extract_text_of_garbage_is_empty():
    assert extract_text(b"<html>not a pdf</html>") == ""


def test_extract_text_gives_up_on_a_hung_tool(monkeypatch):
    def hang(*args, **kwargs):
        raise subprocess.TimeoutExpired("pdftotext", kwargs["timeout"])

    monkeypatch.setattr(subprocess, "run", hang)
    assert extract_text(b"%PDF") == ""


def test_drive_view_url_becomes_download_url():
    assert drive_download_url(PDF_VIEW) == PDF_DOWNLOAD
    other = "https://example.org/a.pdf"
    assert drive_download_url(other) == other


# --- lane ---


def pdf_lecture(**fields) -> Lecture:
    values = {
        "course_id": "106102132",
        "lesson_id": "8",
        "youtube_id": "yt8",
        "title": "Traps",
        "tier": "core",
        "pdf_url": PDF_VIEW,
        "pdf_label": "english-Unverified",
    }
    return Lecture(**{**values, **fields})


def pdf_store(tmp_path: Path) -> LectureStore:
    """A lecture with no human track, so the PDF is next."""
    store = LectureStore(tmp_path / "state.sqlite")
    store.add(pdf_lecture())
    store.record(pdf_lecture().key, "youtube_human_captions", "failed", error="no_human_track")
    return store


def fake_client(tmp_path: Path, status: int, body: bytes) -> PoliteClient:
    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == PDF_DOWNLOAD
        return httpx.Response(status, content=body)

    return PoliteClient(
        tmp_path / "raw",
        min_interval=0,
        retries=0,
        transport=httpx.MockTransport(handler),
        sleep=lambda _: None,
    )


def fake_extract(text: str):
    return lambda body: text


def test_lane_saves_cues_and_keeps_unverified_label(tmp_path):
    text = (FIXTURES / "transcript_slide_markers.txt").read_text()
    store = pdf_store(tmp_path)
    with fake_client(tmp_path, 200, b"%PDF-1.5 real bytes") as client:
        result = fetch_pdf_lane(store, client, tmp_path, 10, extract=fake_extract(text))

    assert result.done == 1
    lecture = store.get(pdf_lecture().key)
    assert (lecture.status, lecture.source) == ("done", "official_pdf")
    saved = read_transcript(transcript_path(tmp_path, lecture))
    assert saved["label"] == "english-Unverified"
    assert saved["timing"] == "markers"
    assert saved["cues"]


def test_html_body_with_status_200_is_failed_fetch(tmp_path):
    store = pdf_store(tmp_path)
    html = b"<!DOCTYPE html><html>Google Drive - Quota exceeded</html>"
    with fake_client(tmp_path, 200, html) as client:
        result = fetch_pdf_lane(store, client, tmp_path, 10, now=lambda: 100.0)
        assert client.cached(PDF_DOWNLOAD) is None

    assert (result.done, result.retried) == (0, 1)
    lecture = store.get(pdf_lecture().key)
    assert lecture.stage == "official_pdf"
    assert lecture.error == "not_pdf"
    assert lecture.retry_at > 100.0
    assert not transcript_path(tmp_path, lecture).exists()


def test_empty_pdf_moves_on_at_once(tmp_path):
    store = pdf_store(tmp_path)
    with fake_client(tmp_path, 200, b"") as client:
        result = fetch_pdf_lane(store, client, tmp_path, 10, now=lambda: 100.0)
    assert (result.failed, result.retried) == (1, 0)
    assert store.get(pdf_lecture().key).error == "empty_pdf"


def test_no_markers_moves_on_to_youtube_captions(tmp_path):
    text = (FIXTURES / "transcript_no_markers.txt").read_text()
    store = pdf_store(tmp_path)
    with fake_client(tmp_path, 200, b"%PDF-1.5 real bytes") as client:
        result = fetch_pdf_lane(store, client, tmp_path, 10, extract=fake_extract(text))

    assert result.failed == 1
    lecture = store.get(pdf_lecture().key)
    assert lecture.stage == "youtube_captions"
    assert lecture.error == "no_timing"
    assert not transcript_path(tmp_path, lecture).exists()


def test_http_404_moves_on(tmp_path):
    store = pdf_store(tmp_path)
    with fake_client(tmp_path, 404, b"") as client:
        fetch_pdf_lane(store, client, tmp_path, 10)
    assert store.get(pdf_lecture().key).stage == "youtube_captions"


# --- timing check ---


def spoken_cues(tokens: list[str], rate: float, shift_s: float = 0) -> list[Cue]:
    size = 10
    cues = []
    for start in range(0, len(tokens), size):
        begin = int((start / rate + shift_s) * 1000)
        end = int(((start + size) / rate + shift_s) * 1000)
        cues.append(Cue(begin, end, " ".join(tokens[start : start + size])))
    return cues


def test_timing_errors_measures_a_known_shift():
    tokens = [f"t{i}" for i in random.Random(1).sample(range(10_000), 600)]
    caption = spoken_cues(tokens, rate=2.0)
    pdf = spoken_cues(tokens, rate=2.0, shift_s=30)
    errors = timing_errors(pdf, caption)
    assert len(errors) > 500
    assert sorted(errors)[len(errors) // 2] == pytest.approx(30, abs=1)


def test_timing_errors_is_empty_for_different_lectures():
    rng = random.Random(2)
    first = [f"a{i}" for i in rng.sample(range(10_000), 200)]
    second = [f"b{i}" for i in rng.sample(range(10_000), 200)]
    assert timing_errors(spoken_cues(first, 2.0), spoken_cues(second, 2.0)) == []


def test_timing_errors_ignores_case_and_punctuation():
    caption = [Cue(0, 10_000, "So, we Look at THE stack, right now today")]
    pdf = [Cue(0, 10_000, "so we look at the stack right now today")]
    assert timing_errors(pdf, caption)


def test_timing_check_reports_measured_lectures_and_skips(tmp_path):
    vtt = (FIXTURES / "en_lec01.vtt").read_bytes()
    caption_text = " ".join(c.text for c in parse_vtt(vtt.decode()))
    tokens = caption_text.split()
    half = len(tokens) // 2
    pdf_text = f"{' '.join(tokens[:half])}\n(Refer Slide Time: 05:00)\n{' '.join(tokens[half:])}\n"

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "id=cap" in url:
            return httpx.Response(200, content=vtt)
        if "id=missing" in url:
            return httpx.Response(404)
        return httpx.Response(200, content=b"%PDF-1.5 bytes")

    store = LectureStore(tmp_path / "state.sqlite")
    store.add(
        pdf_lecture(
            lesson_id="1",
            youtube_id="a",
            vtt_url="https://drive.google.com/uc?export=download&id=cap",
        )
    )
    store.add(
        pdf_lecture(
            lesson_id="2",
            youtube_id="b",
            vtt_url="https://drive.google.com/uc?export=download&id=missing",
        )
    )
    store.add(pdf_lecture(lesson_id="3", youtube_id="c"))  # no captions, so not sampled
    client = PoliteClient(
        tmp_path / "raw",
        min_interval=0,
        retries=0,
        transport=httpx.MockTransport(handler),
        sleep=lambda _: None,
    )
    with client:
        report = pdf_timing_check(store, client, sample=10, extract=lambda body: pdf_text)

    assert report["sampled"] == 2
    assert report["measured"] == 1
    assert report["skipped"] == {"caption_failed": 1}
    assert report["pooled_median_error_s"] is not None
    assert report["lectures"][0]["lesson_id"] == "1"
