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
- Next.js App Router shell, React, strict TypeScript, static-export configuration and frontend
  build checks are present in `web/`. The home page is a placeholder, not working search.

## Week 1: finish data validation

- [x] Reach at least 1,000 chunked English lectures through a larger reproducible sample.
- [x] Investigate subtitle download failures; distinguish missing files from transient failures.
- [x] Validate the entire saved corpus against source cues; quarantine backwards tracks and
  exclude passages whose source timing cannot meet the 60-second cap.
- [x] Download the fixed 20-English/20-Hindi sample afresh locally: all 40 files succeeded.
- [ ] Run the prepared GitHub Actions subtitle-host probe and save its results.
- [x] Independently spot-check three sampled timestamps against actual lecture audio.

## Week 2: search and first public URL

- Generate English embeddings with `bge-small-en-v1.5`; verify build-time and browser query
  embeddings agree, or use the same ONNX model for both.
- Build BM25 keyword search and dense retrieval, combining their rankings with reciprocal
  rank fusion. Compare fp32, int8 and binary representations; keep shards at most 25 MiB.
- Implement the React search interface in `web/app/`, with accessible loading, empty and error
  states. Results show course, lecture, timestamp, a short snippet and a YouTube deep link.
- Load the embedding model in a browser worker with a WebAssembly fallback. Attribute NPTEL
  on results and avoid exposing pipeline caches.
- Add scheduled index builds and deploy the Next.js static export to GitHub Pages. The new
  frontend check workflow only validates builds; it does not deploy.
- Verify useful timestamped results on a phone and a Linux laptop.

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
