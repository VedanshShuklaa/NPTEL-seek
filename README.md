# NPTEL Seek

Moment search for NPTEL lectures: type a concept in English or Hindi and jump to the minute of
the lecture that teaches it. It is a search tool with a benchmark, not a chatbot. For every
benchmark query, the returned timestamp is either right or wrong.

Status: week 1 of 5, data pipeline. Benchmark numbers will lead this README once they exist.

## Data

All data comes from NPTEL's public, keyless endpoints. robots.txt allows crawling.

| Source | Used for |
| --- | --- |
| `nptel.ac.in/courses/__data.json` | Catalogue: 3,484 courses |
| `nptel.ac.in/courses/<id>/__data.json` | Lessons, YouTube IDs, subtitle locations |
| Google Drive `uc?export=download` | English WebVTT subtitles |
| Google Cloud Storage (public) | Hindi and other regional subtitles |

The crawler sends one request per host every 3 seconds, caches every response, and resumes
where it stopped. It never reuses the Drive API key embedded in NPTEL's JavaScript. Subtitle
coverage is uneven, so only lectures with subtitles are indexed. See
[reports/coverage.md](reports/coverage.md).

Lecture content belongs to NPTEL and the lecturers. This project publishes a derived index,
short snippets and deep links, and credits NPTEL on every result. For takedown requests, open
an issue.

## Run

```sh
uv sync
uv run seek run            # discover, fetch, chunk, coverage (about 1–2 h at 3 s per host)
uv run seek --help         # each stage on its own
uv run pytest
```
