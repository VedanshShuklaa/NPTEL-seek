# NPTEL Seek shared progress

Updated: 2 November 2026. This is the continuation record for **all agents, including Claude**.
Read this file before starting work; update it before handing off or ending a work session.

## Current objective

Preserve the verified Week 2 search-quality fixes, then continue transcript-source
investigation, relevance evaluation and public release. BST now finds binary search trees;
Undecidability has an honest lecture-title fallback but no indexed Theory of Computation
transcript. Week 2 source, tests, reports and UI refinement are preserved in the
checkpoint on `feat/week2-search`; continue the outstanding tasks below.

## How to continue safely

1. Read this file, `AGENTS.md`, `docs/build-plan.md` and the relevant linked handoff/plan.
2. Inspect `git status` and the live source. Do not reset, discard or overwrite existing work.
3. Before editing, claim a bounded task in Active work below with your agent name and files.
   Other agents must avoid those files or coordinate a handoff. Do not treat old claims as
   abandoned without checking whether their owner is still running.
4. Add regression tests for behavioral changes, run relevant checks, then record exact
   commands/results and remaining limitations here. A passing implementation suite is not
   evidence of retrieval relevance. Mark Done only after verification.
5. On interruption, record the last successful step, failing check and exact next action.
   Keep this file as the current state; supporting plans/reports supply detail.

## Active work

| Owner | Task | Owned files | State |
| --- | --- | --- | --- |
| — | No active file claims | — | Claim the next bounded task here before editing |

## Done before this continuation

- [x] Python discovery, cached/polite downloads, subtitle parsing, quality filtering and
  independent source-to-passage validation.
- [x] Fixed sample: 120 courses; English search contains 69,890 passages from 1,328 lectures
  across **47 courses**. Sampled courses and searchable courses are different counts.
- [x] Local fixed subtitle-host probe: 40/40; three automated audio spot checks.
- [x] BM25, BGE dense retrieval, RRF, full embeddings and checksummed/content-addressed shards.
- [x] Int8 selected after five-query representation comparison: 98% top-10 agreement with
  fp32; **not** relevance accuracy. No full relevance benchmark exists yet.
- [x] Next.js search UI and browser worker; lazy snippets; error/empty/retry states;
  WebGPU adapter probe with tested WASM route; NPTEL attribution.
- [x] Static exports and keyword/hybrid smoke checks at `/` and `/NPTEL-seek/`;
  viewport checks at desktop/tablet/390px. Physical phone and real GPU are not verified.
- [x] Scheduled/manual index build and Pages deployment workflow prepared locally.
- [x] Diagnosed the two user reports; recorded evidence and proposed fixes in
  [Claude search-quality handoff](docs/claude-search-quality-handoff.md).

## Next tasks, in execution order

- [x] SQ1: Shared acronym expansion, context-sensitive BST meaning, deduplicated variant
  ranking, original-only option, visible interpretation; same behavior in CLI/browser.
  Real corpus and browser checks pass. A review found stale meaning after manual edits;
  fixed it and retained the failing-then-passing case in the reusable browser check.
- [x] SQ2: Separate lecture-title discovery for metadata-only lectures; visible collection
  coverage. Do not invent matching passage timestamps or transcripts. Artifact and runtime
  integration verified by unit tests; 4,353 title-only lectures, 47/120 searchable courses.
  CLI and browser both use the shared runtime; metadata links never include an invented time.
- [x] SQ3: Verify BST, literal BST, BST clock synthesis, full-form searches and
  Undecidability fallback on the real corpus; 18 keyword/hybrid cases pass in
  `reports/search-quality-checks.json`. Project-prefix browser check passes all 10 cases.
- [ ] SQ4: Investigate alternate Theory of Computation transcript sources. Two sampled
  courses (`106104148`, `106106242`) have 109 lecture records and no listed English tracks.
  Missing NPTEL metadata is not proof that all external caption sources are unavailable.
  **Partial investigation done:** four alternate NPTEL course metadata records (187
  lectures) also list no English tracks. Evidence: `reports/toc-caption-sources.json`.
  **Next action:** check legitimate YouTube/other caption availability for the known videos;
  document availability/provenance and an ingestion decision before supplementing the corpus.
- [ ] SQ5: Define relevance/weak-match evaluation with labelled in-/out-of-corpus queries.
  Do not use an arbitrary cosine cutoff or RRF score as a confidence probability.

## Remaining release and later milestones

- [x] 2 November design refinement with Impeccable, Taste and Emil: one reading column,
  reduced copy, contextual acronym controls, matching moments before untimed suggestions,
  clear/refocus action, immediate mode reruns, duplicate-submit guard, stable loading controls
  and keyword escape during optional model loading. See `docs/design-refinement.md`.

- [x] Week 1: GitHub runner probe completed successfully: English 20/20, Hindi 20/20;
  `reports/probe-actions.json`, run `41295786133`. All original Week 1 checklist items done.
- [ ] Week 2: run the build/deployment workflow and publish/verify the first public URL.
- [ ] Week 2: test a physical phone and record device/browser/network details.
- [ ] Week 2: verify optional WebGPU inference on real compatible hardware.
- [ ] Week 3: ~100 independent syllabus queries, gold lecture intervals, BM25/dense/hybrid
  Recall@10/MRR, latency/size evaluation and published measured results.
- [ ] Week 4: Hindi retrieval experiments and a labelled Hindi evaluation.
- [ ] Week 5: content-use review before scaling, 200–300 courses, explicit refresh policy,
  dataset/export, student trials and demo. See `docs/build-plan.md` for full scope.

## Verification and resume commands

Latest continuation verification: 45 Python + 31 Node tests passed (including actual cached
model), lint/typecheck and both static exports passed. Eighteen real-corpus regression
cases passed. Project-prefix browser QA passed 10 checks including WASM hybrid. A cold
root-origin model download stalled; a 60-second load deadline with keyword fallback was
added and unit-tested; final post-deadline project-prefix browser QA passed. External model
availability and cold-download performance remain deployment/device evaluation concerns.

2 November UI verification: 31 Node tests passed again; 13 UI browser checks passed
(real-index clear/focus plus controlled-worker lifecycle cases) and 10 real-corpus browser
checks passed. Confirmed no overflow at 320/390/768/1440px, contrast, focus and reduced
motion. Both root and project-prefix static builds pass. Impeccable scan and Taste lint/
inspection had no failures; reviewed warnings are documented in `docs/design-refinement.md`.
The backend, corpus and embedding artifacts were not changed by the design refinement.

From repository root: `.venv/bin/python -m pytest -q`, `.venv/bin/ruff check .`.
From `web/`: `npm test`, `npm run typecheck`, `npm run build`, and
`NEXT_PUBLIC_BASE_PATH=/NPTEL-seek npm run build`.
Actual-model regression: `SEEK_MODEL_TEST=1 npm test` after caching the pinned model.
Targeted corpus acceptance: `npm run search:check` from `web/` (cached model required).
Browser acceptance: navigate to the current preview, then run Playwright MCP
`browser_run_code_unsafe` with `filename: "web/qa/search-quality.browser.js"`.
UI interaction acceptance: use the same tool with `filename: "web/qa/ux-refinement.browser.js"`.
Latest saved result: `reports/browser-search-quality.json` (phone viewport, not real phone).

Generated data is ignored by git. For an existing saved corpus, from `web/`:

```sh
npm run index:build
npm run index:discovery          # metadata-only titles and coverage; no embedding change
npm run index:embed -- --offline  # only after the pinned model is cached
npm run index:publish-current
npm run index:check
```

Query-only expansion does not require re-embedding documents. Corpus/order changes do.
Do not run a full collection or embedding build unnecessarily. Preview servers and `/tmp`
artifacts from earlier sessions may no longer exist; inspect before relying on them.

## Key references

- [Build plan](docs/build-plan.md): architecture and Week 1–5 scope.
- [Week 1 evidence](reports/week1.md), [Week 2 evidence](reports/week2.md).
- [Index audit](reports/week2-search.json): full-corpus artifact measurements.
- [Query regression results](reports/search-quality-checks.json),
  [browser regression results](reports/browser-search-quality.json),
  [alternate course metadata](reports/toc-caption-sources.json),
  [cloud probe results](reports/probe-actions.json).
- [UI refinement notes](docs/design-refinement.md), [UI verification](reports/ux-refinement.json).
- [Search-quality handoff](docs/claude-search-quality-handoff.md): original diagnosis,
  proposal and acceptance cases; its historical status may be superseded by this file.

## Latest session log

- 2026-11-02 — Codex: prepared the requested GitHub checkpoint of all pending project
  source, tests, workflows, reports and documentation on `feat/week2-search`. Preserved
  local `.codegraph/` indexing state outside Git; generated corpus/model/build files remain
  ignored. Fresh verification: `.venv/bin/python -m pytest -q` (45 passed),
  `.venv/bin/ruff check .` (passed); from `web/`, `npm test` (30 passed, one optional
  model integration test skipped), `npm run typecheck`, `npm run build`, and
  `NEXT_PUBLIC_BASE_PATH=/NPTEL-seek npm run build` (all passed). Next concrete action:
  SQ4 caption-source investigation, followed by SQ5 relevance evaluation; public release,
  physical-phone testing and real WebGPU verification remain outstanding.

- 2026-11-02 — Codex: completed the requested Impeccable/Taste/Emil refinement, preserving
  the existing paper/ink/green identity and all retrieval behavior. Removed sidebar/preamble,
  redundant status/timing and initial literal controls; kept coverage and provenance in a
  disclosure. Added focus-safe clear, duplicate suppression, automatic mode updates and a
  slow-hybrid keyword escape. A review found first-search mode switching did not rerun;
  reproduced and fixed it with a persistent browser regression. No publication performed.

- 2026-11-01 — Codex: created this shared tracker and agent/Claude entry instructions.
  Implemented expansion and discovery, passed targeted and browser checks, and completed
  the previously pending Week 1 cloud probe. See above for next actions and remaining work.
- Review found one material issue: manually editing a query retained the prior meaning
  override. Fixed by clearing the override on input edits while preserving literal mode;
  the browser regression reproduced the failure before the fix and now passes.
- At the end of the 1 November session, added source/docs were still uncommitted on
  `feat/week2-search`; no feature push, merge or public deployment had been performed.
  The 2 November checkpoint entry above supersedes that Git status. `.codegraph/` is pre-existing user
  indexing state and must not be discarded or accidentally staged with project changes.
- Local preview at the end of this session: `http://127.0.0.1:3036/NPTEL-seek/`, serving
  `web/out` through `/tmp/nptel-seek-pages/NPTEL-seek`. It is not a public URL and may not
  survive a restart. Check server/process state before using it in another session.
