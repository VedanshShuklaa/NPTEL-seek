import json
from pathlib import Path

from seek.nptel import (
    course_url,
    downloads_url,
    looks_like_vtt,
    parse_catalogue,
    parse_course,
    parse_downloads,
    select_slice,
    subtitle_url,
)

FIXTURES = Path(__file__).parent / "fixtures"


def catalogue_payload(courses: list[dict]) -> dict:
    """Encode a tiny catalogue in devalue form, one entry per value."""
    flat: list = [{"courses": 1, "disciplines": 2}, [], []]
    for course in courses:
        refs = {}
        for key, value in course.items():
            flat.append(value)
            refs[key] = len(flat) - 1
        flat.append(refs)
        flat[1].append(len(flat) - 1)
    return {"type": "data", "nodes": [None, {"type": "data", "data": flat}]}


def course(id_, discipline=106, content="Video"):
    return {
        "id": id_,
        "title": f"Course {id_}",
        "professor": "Prof. Example",
        "instituteName": "IIT Example",
        "disciplineId": discipline,
        "contentType": content,
        "noccourse": True,
    }


def test_parse_catalogue_normalises_fields():
    rows = parse_catalogue(catalogue_payload([course(106106001)]))
    assert rows == [
        {
            "course_id": "106106001",
            "title": "Course 106106001",
            "professor": "Prof. Example",
            "institute": "IIT Example",
            "discipline_id": "106",
            "content_type": "Video",
            "noc": True,
        }
    ]


def test_select_slice_filters_and_is_seeded():
    rows = parse_catalogue(
        catalogue_payload(
            [course(106000000 + i) for i in range(20)]
            + [course(101000001, discipline=101), course(106999999, content="Web")]
        )
    )
    first = select_slice(rows, n=5, seed=7)
    assert first == select_slice(rows, n=5, seed=7)
    assert len(first) == 5
    assert all(r["discipline_id"] == "106" and r["content_type"] == "Video" for r in first)
    assert [r["course_id"] for r in first] == sorted(r["course_id"] for r in first)
    assert len(select_slice(rows, n=100, seed=7)) == 20


def test_subtitle_url_forms():
    assert subtitle_url("1PxjPeh") == "https://drive.google.com/uc?export=download&id=1PxjPeh"
    assert (
        subtitle_url("gs://bucket.appspot.com/assets/vtt/x/Hindi/Lec-01.vtt")
        == "https://storage.googleapis.com/bucket.appspot.com/assets/vtt/x/Hindi/Lec-01.vtt"
    )
    assert subtitle_url("https://example.org/a.vtt") == "https://example.org/a.vtt"
    assert subtitle_url(None) is None
    assert subtitle_url("") is None


def test_parse_real_course():
    payload = json.loads((FIXTURES / "course_106106145.json").read_text())
    meta, lessons = parse_course("106106145", payload)
    assert meta["title"] == "Programming, Data Structures And Algorithms Using Python"
    assert len(lessons) == 45
    first = lessons[0]
    assert first["course_id"] == "106106145"
    assert first["lesson_id"] == 1
    assert first["week"] == "Week 1 : Introduction"
    assert first["youtube_id"] == "9MmC_uGjBsM"
    assert first["subs"]["English"].startswith("https://drive.google.com/uc?")
    assert first["subs"]["Hindi"].startswith("https://storage.googleapis.com/")
    assert "Telugu" not in first["subs"]
    assert len({lesson["lesson_id"] for lesson in lessons}) == 45


def test_looks_like_vtt():
    assert looks_like_vtt(b"WEBVTT\n\n00:00.000 --> 00:01.000\nhi")
    assert looks_like_vtt(b"\xef\xbb\xbfWEBVTT\n")
    assert not looks_like_vtt(b"<!DOCTYPE html><html>Google Drive - Virus scan warning")
    assert not looks_like_vtt(b"")


def test_course_url():
    assert course_url("106106145") == "https://nptel.ac.in/courses/106106145/__data.json"


def listing(name: str) -> dict:
    return json.loads((FIXTURES / f"{name}.json").read_text())


def test_downloads_url():
    assert downloads_url("106106145") == "https://nptel.ac.in/api/downloads/106106145"


def test_parse_real_verified_listing():
    parsed = parse_downloads(listing("downloads_verified"))
    label, url = parsed.transcripts["1"]
    assert label == "english-Verified"
    assert url == "https://drive.google.com/file/d/1t2R0CcKNCqn6EvCkRNkAbQGK1lMeD8In/view"
    assert parsed.mp4["1"].endswith(".mp4")


def test_parse_real_unverified_listing_keeps_label():
    label, url = parse_downloads(listing("downloads_unverified")).transcripts["1"]
    assert label == "english-Unverified"
    assert url.startswith("https://drive.google.com/file/d/")


def test_parse_downloads_prefers_verified_english():
    payload = {
        "data": {
            "transcripts": [
                {
                    "lesson_id": "7",
                    "downloads": [
                        {"language": "english-Unverified", "url": "https://x/un"},
                        {"language": "english-Verified", "url": "https://x/ver"},
                    ],
                }
            ]
        }
    }
    assert parse_downloads(payload).transcripts == {"7": ("english-Verified", "https://x/ver")}


def test_parse_downloads_ignores_null_urls_and_other_languages():
    parsed = parse_downloads(listing("downloads_null_urls"))
    assert parsed.transcripts == {}
    payload = {
        "data": {
            "transcripts": [
                {
                    "lesson_id": 3,
                    "downloads": [
                        {"language": "hindi", "url": "https://x/hi"},
                        {"language": "english", "url": None},
                    ],
                }
            ],
            "course_downloads": [{"lesson_id": "3", "url": None}],
        }
    }
    parsed = parse_downloads(payload)
    assert parsed.transcripts == {}
    assert parsed.mp4 == {}


def test_parse_downloads_empty_listing():
    parsed = parse_downloads(listing("downloads_empty"))
    assert parsed.transcripts == {}
    assert parsed.mp4 == {}
    assert parse_downloads({"message": "Not found"}).transcripts == {}
