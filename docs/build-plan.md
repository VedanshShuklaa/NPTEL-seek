# NPTEL Seek build plan

Updated 1 November 2026. This repository plan supersedes the frontend stack choice in the
earlier Claude planning notes. The frontend is **Next.js + React + TypeScript**. The existing
Python pipeline remains the source of course metadata, subtitles and timestamped passages.

## Architecture

Python fetches public course metadata and subtitles, creates 30–60 second passages, and will
build keyword and embedding indexes offline. Next.js App Router exports static HTML and
React client bundles to `web/out/`. Search will run in the browser, with query embedding in
a Web Worker and WebGPU where available, falling back to WebAssembly.

Use Client Components for interactive search and browser-only APIs. Keep model loading and
worker creation out of server rendering. No request-time server, API routes, Server Actions
or runtime image optimization are required for the planned static site. Static export
supports GitHub Pages; `NEXT_PUBLIC_BASE_PATH` supplies a project-site prefix at build time.
Future fetches for index files and model assets must respect that prefix too.

Do not copy raw subtitle caches into the public site. Publish derived search artifacts,
short snippets and source links, subject to the content-use review before scaling.

## Current foundation

- Course discovery, polite cached downloads, English/Hindi parsing, chunking and coverage
  reports are implemented. The saved sample contains 120 courses and 5,741 lectures.
- After quality filtering: English has 1,328 lectures and 69,890 passages; Hindi has 388
  lectures and 19,769 passages. See [the validation record](../reports/week1.md).
- Next.js search interface, browser worker, BM25 and BGE dense retrieval with reciprocal rank
  fusion are implemented. All 69,890 English passages have embeddings. Public artifacts
  contain short snippets and derived indexes; source transcripts remain local.

## Week 1: finish data validation

- [x] Reach at least 1,000 chunked English lectures through a larger reproducible sample.
- [x] Investigate subtitle download failures; distinguish missing files from transient failures.
- [x] Validate the entire saved corpus against source cues; quarantine backwards tracks and
  exclude passages whose source timing cannot meet the 60-second cap.
- [x] Download the fixed 20-English/20-Hindi sample afresh locally: all 40 files succeeded.
- [x] Run the prepared GitHub Actions subtitle-host probe and save its results: 40/40
  succeeded; see `reports/probe-actions.json` and `reports/week1.md`.
- [x] Independently spot-check three sampled timestamps against actual lecture audio.

## Week 2: search and first public URL

- [x] Generate English embeddings with `bge-small-en-v1.5`, using the same pinned q8 ONNX
  encoder, CLS pooling and normalization for build-time and browser queries.
- [x] Build BM25 and dense retrieval with reciprocal rank fusion. Compare fp32, int8 and
  binary; select int8 and keep every shard at most 25 MiB.
- [x] Implement the React search interface with accessible loading, empty, error and retry
  states; course, lecture, timestamp, short snippet and YouTube deep link on each result.
- [x] Load the query encoder in a browser worker, probe a usable WebGPU adapter and use
  WebAssembly otherwise. Attribute NPTEL and keep raw caches out of the public site.
- [x] Prepare scheduled/manual reproducible index builds and a GitHub Pages deployment job.
- [x] Verify root and `/NPTEL-seek` exports, keyword/hybrid search, empty results, failed
  downloads, retry and mobile viewport layout in Linux Chromium.
- [x] Add shared acronym expansion, visible meaning/literal controls, collection coverage
  and separate untimed lecture-title suggestions for missing transcripts. Continuation
  status and remaining search-quality work live in [PROGRESS.md](../PROGRESS.md).
- [ ] Run the workflow and publish the first public GitHub Pages URL.
- [ ] Verify on a physical phone and record hardware/browser details.

See [Week 2 measurements and caveats](../reports/week2.md). Browser viewport emulation is
not a claim of physical-device verification; quantization agreement is not relevance accuracy.

## Week 3: benchmark

- Write about 100 syllabus-derived queries before inspecting system results. Hold
  `concepts_covered` out of gold labelling.
- Document gold lecture intervals and overlap-based relevance rules.
- Evaluate BM25, dense and hybrid ranking with Recall@10 and MRR, using the same scoring and
  quantization as browser search. Measure index size and latency alongside accuracy.
- Publish measured results in the README.

## Week 4: Hindi search

- Use multilingual embeddings to compare Hindi-query retrieval over English passages against
  retrieval over Hindi passages followed by time-overlap mapping to English passages.
- Do not assume English and Hindi subtitle cue boundaries match.
- Label Hindi benchmark queries and publish results for both routes.

## Week 5: scale and release

- Review NPTEL's terms before scaling publication.
- Expand to 200–300 courses using resumable builds and a deliberate cache-refresh policy.
- Publish the benchmark and a Parquet export on Hugging Face.
- Document decisions and trade-offs, recruit 5–10 students and record a two-minute demo.

## Framework references

- [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports)
- [Next.js basePath](https://nextjs.org/docs/app/api-reference/config/next-config-js/basePath)
- [Next.js server and client components](https://nextjs.org/docs/app/getting-started/server-and-client-components)
