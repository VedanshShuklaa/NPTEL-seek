# NPTEL Seek

Moment search for NPTEL lectures: type a concept in English or Hindi and jump to the minute of
the lecture that teaches it. It is a search tool with a benchmark, not a chatbot. For every
benchmark query, the returned timestamp is either right or wrong.

Status: ranker v2 runs locally over 1,321 lectures and 69,327 timestamped passages (563 junk
or duplicate windows are dropped at build time). Results are one row per lecture at its best
moment. On a held-out half of a 426-query lecture-level benchmark, MRR is 0.838 keyword and
0.875 hybrid (shipped v1: 0.663 and 0.686); see `reports/search-eval.json`. The labels were
written by Claude from lecture titles, so they are not an independent assessment. Public
deployment, a physical-phone check and Week 3's independent minute-level benchmark remain pending. Week 1's collection and local/cloud validation
are complete; the GitHub runner subtitle probe passed 40/40 files.

## Stack

- **Frontend:** Next.js App Router, React and TypeScript in `web/`.
- **Data pipeline:** Python, httpx and Typer in `src/seek/`.
- **Hosting:** static export; query embedding and search will run in the browser.

The Next.js interface shows transcript snippets and timestamped YouTube links, with keyword
search by default and optional hybrid search. See [the Week 2 record](reports/week2.md)
and [the build plan](docs/build-plan.md) for measurements and remaining milestones.

Agents continuing this project, including Claude, must start with
[PROGRESS.md](PROGRESS.md). It tracks completed work, current ownership, verification,
remaining issues and the next concrete actions.

Common CS acronyms are expanded visibly: `BST` searches binary search tree(s), while
`BST clock synthesis` selects bounded skew tree(s). Choose the alternate meaning or
“Use original wording only” in the UI. The CLI uses the same policy:
`npm run search -- --literal BST` or `npm run search -- --meaning "bounded skew tree" BST`.
Lectures without indexed transcripts appear separately as title matches, without invented
timestamps. The current collection has searchable passages from 47 of 120 sampled courses.

How ranking works (design: `docs/superpowers/specs/2026-11-02-search-ranker-v2-design.md`):
one shared analyzer for index and query (UK→US spelling, a reviewed misspelling list, Porter2
stemming, reviewed compounds such as `quick sort`/`quicksort` and `or gate`); question wording
is stripped; typos are corrected against the collection's own vocabulary and always shown with
an undo; about 120 reviewed acronyms expand as one concept each. Lectures are scored by a fixed
linear model over passage text, title and course matches, plus z-scored similarity from
`Snowflake/snowflake-arctic-embed-xs` in hybrid mode. Queries without enough support inside any
lecture are shown as "closest matches" below any title suggestions. The flag is set on the dev
split; on held-out queries it catches 58% of out-of-scope queries while keeping 91% of answerable
ones, so it is a hint, not a guarantee.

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
npm test                # offline retrieval, artifact, cache and browser-runtime unit tests
npm run typecheck
npm run build           # static site in web/out/
npm run preview         # serve the export at http://localhost:3000
```

For GitHub Pages project hosting, build with `NEXT_PUBLIC_BASE_PATH=/NPTEL-seek npm run build`.
Omit the variable for a domain root or custom domain. The path is fixed at build time; serve
the exported directory at that same path. A scheduled/manual GitHub Actions build and Pages
deployment workflow is prepared, but has not been run or published.

## Build search data

Collect the validated English corpus first, then run these from `web/`:

```sh
npm ci
npm run index:build             # filtered corpus, binary keyword index, lecture table, per-course snippets
npm run index:discovery         # separate lecture-title suggestions + collection coverage
npm run index:embed             # contextual passage + lecture-title embeddings; downloads pinned model once
npm run index:publish-current   # verifies corpus/order/checksums and selects int8 for the site
npm run index:check             # audits public data against source; writes reports/week2-search.json
npm run build
npm run preview
npm run search -- "cache coherence"  # offline keyword command-line check (same runtime as the site)
npm run search:check            # actual-corpus acceptance cases; cached model required
npm run search:eval             # lecture-level benchmark, dev split; `-- --split all` for test too
```

`index:embed` resumes verified batches and binds its cache to the exact corpus, order,
model configuration and batch size. After downloading the model, add `-- --offline`
to avoid Hub access. For a quick representative sample, use
`npm run index:embed -- --limit 64 --batch-size 8`; sampled embeddings cannot be published
over the complete corpus. Actual-model regression check after the weights are cached:
`SEEK_MODEL_TEST=1 npm test`. Default tests do not need the model or network.

Generated indexes and model caches are ignored by git. A fresh clone can build the UI,
but needs the collection/index commands above before search will work. Only derived search
files enter `web/public/search/`; raw subtitle caches stay under `data/`.

Keyword search downloads a 4.3 MB binary index and 0.8 MB of metadata, then only the snippet
file of each course shown (at most 1.3 MB each). The optional hybrid path adds about 27 MB of
passage and title vectors, a 23 MB encoder and its WebAssembly runtime on first use. Do not tune
ranking weights against the benchmark's test split; it has been used once. Keyword search needs no model. Model/runtime files are
cached by Transformers.js; index files use normal HTTP caching. Queries run on the device.
