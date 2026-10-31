# NPTEL Seek

Moment search for NPTEL lectures: type a concept in English or Hindi and jump to the minute of
the lecture that teaches it. It is a search tool with a benchmark, not a chatbot. For every
benchmark query, the returned timestamp is either right or wrong.

Status: week-one data target met: 1,328 English lectures, about 671.7 hours, and 69,890
timestamped passages. Cloud-runner validation is pending. Search and benchmarks come next;
measured retrieval results will lead this README once they exist.

## Stack

- **Frontend:** Next.js App Router, React and TypeScript in `web/`.
- **Data pipeline:** Python, httpx and Typer in `src/seek/`.
- **Hosting:** static export; query embedding and search will run in the browser.

The Next.js foundation is in place. Search indexes, ranking and the search interface are still
to be built. See [the build plan](docs/build-plan.md) for the remaining milestones.

## Data

All data comes from NPTEL's public, keyless endpoints. robots.txt allows crawling.

| Source | Used for |
| --- | --- |
| `nptel.ac.in/courses/__data.json` | Catalogue: 3,484 courses |
| `nptel.ac.in/courses/<id>/__data.json` | Lessons, YouTube IDs, subtitle locations |
| Google Drive `uc?export=download` | Public WebVTT subtitles |
| Google Cloud Storage (public) | Public English and regional subtitles |

The crawler sends one request per host every 3 seconds, caches every response, and resumes
where it stopped. It never reuses the Drive API key embedded in NPTEL's JavaScript. Subtitle
coverage is uneven, so only lectures with subtitles are indexed. See
[reports/coverage.md](reports/coverage.md).

The reproducible CS sample now contains 120 courses (seed `20261031`); it was expanded from
50 because the first sample produced only 468 English lectures. After quality filtering,
Hindi contributes another 19,769 passages across 388 lectures, overlapping the English set.
Tracks with backwards timestamps are quarantined, and passages over 60 seconds are excluded
without inventing finer timing. See the [week-one validation record](reports/week1.md).

Lecture content belongs to NPTEL and the lecturers. This project publishes a derived index,
short snippets and deep links, and credits NPTEL on every result. For takedown requests, open
an issue.

## Run

```sh
uv sync
uv run seek run --n 120    # reproduce the expanded sample; cached downloads are reused
uv run seek --help         # each stage on its own
uv run pytest
uv run python scripts/validate_week1.py  # offline source-to-passage integrity checks
```

`seek run` without `--n` defaults to the original 50-course sample. To repeat the host probe
with fresh downloads of the fixed 40-file sample:

```sh
uv run seek probe --manifest reports/probe-manifest.json --where local
```

For the frontend, use Node.js 24 LTS and npm:

```sh
cd web
npm ci
npm run dev             # http://localhost:3000
npm run typecheck
npm run build           # static site in web/out/
npm run preview         # serve the export at http://localhost:3000
```

For GitHub Pages project hosting, build with `NEXT_PUBLIC_BASE_PATH=/NPTEL-seek npm run build`.
Omit the variable for a domain root or custom domain. The path is fixed at build time; serve
the exported directory at that same path. Deployment is not configured yet.
