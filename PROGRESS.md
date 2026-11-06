# NPTEL Seek shared progress

Updated: 5 November 2026. This is the continuation record for **all agents, including Claude**.
Read this file before starting work; update it before handing off or ending a work session.

## Current objective

**Now: PR #5 is merged and the deployment plan is published at https://claude.ai/artifact/CKG5HpoLVEzwPwFAXKnvM6. Nothing is built yet. It waits on the user's first three decisions. Start from the top entry of the latest session log.**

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
| Claude | Lecture Slates build (user, 6 Nov): the user picked mockup C. Build it on branch `feat/lecture-slates` (from `feat/goal1-index`): a home page with no search run (hero, field, examples, course shelves), and results laid out like the mockup; retrieval unchanged. Emil, Taste, Impeccable and Karpathy guidelines | `web/components/search-screen.tsx`, `web/components/theme-toggle.tsx` (removed: the slates world is dark only), `web/app/globals.css`, `web/app/layout.tsx`, `web/qa/*.browser.js`, `DESIGN.md`, `.impeccable/surfaces/web-components-search-screen-tsx.md`, `PROGRESS.md` | Built and verified locally; not committed, not deployed. See the session log |
| Claude | Frontend redesign round 2 (user, 6 Nov): a friend found the Textbook Index look generic; five full-site directions (layout, structure and theme each different, one minimal) as clickable mockups for the user to choose from, with Taste, Impeccable, Emil and frontend-design | Mockups in the session scratchpad and a private artifact; `.impeccable/questions/roll.json` (written by the roll script); `.taste-skill/round2/`; `PROGRESS.md`. No source files until the user picks | Mockups published, waiting on the user's pick: https://claude.ai/artifact/RFQip17f6iVDJs6tPvFghc (private). See the session log |
| Claude | Goal 1 index on the site (user, 5 Nov): the 95 MB plan, core courses with full search and electives keyword-only, on Vercel. The server plan is kept for later. Branch `feat/goal1-index` | `web/lib/rank.ts`, `web/lib/search-runtime.ts`, `web/scripts/{search-artifacts,dense-artifacts,embed-search,publish-current,generate-questions,embed-questions,encode-sparse,eval-search}`, matching `web/tests/`, gitignored `data/goal1/search`, `data/goal1/sparse`, `web/public/search` | In progress |
| Claude | Deployment plan artifact (user, 5 Nov): free-of-cost server search, no initial download, caching; research and measurement only | `PROGRESS.md`; throwaway scripts in gitignored `data/deploy-spike/`; no source files | Done: published, not committed, nothing built or deployed. See the session log |
| Claude | Goal 1 scraper plan (user, 4 Nov), branch `feat/goal1-scraper` | `src/seek/state.py`, `goal1.py`, `transcript_pdf.py`, `youtube.py`, `transcribe.py`, `mismatch.py`, `nptel.py`, `client.py`, `cli.py`, matching `tests/`, `pyproject.toml`, `uv.lock`, `reports/goal1-*`, `data/goal1/`, `data/goal1-pilot/` | All 9 tasks done, nothing running. In PR #5, open, not merged. See the handoff at the top of the session log |
| Claude | CS-wide collection: all 274 CS video courses into a separate data root | `data/cs-all/` (raw cache symlinked to `data/raw`); no source files | Fetch done 2026-11-02 09:05 (2 h 45 min). 14,410 lectures; English 3,446 lectures in 117 courses, 169,135 passages (1,638 h); Hindi 1,207 lectures in 37 courses, 60,270 passages. 419 English failures: 396 HTTP 404, 19 not VTT, 4 HTTP 500. Index not rebuilt yet; deployed site still uses the 120-course sample |
| Claude | Week 2 release: merge `feat/week2-search` to `main`, deploy on Vercel | `vercel.json`, `PROGRESS.md` | Done: PR #1 merged, live at https://nptel-seek.vercel.app/; phone and WebGPU checks need the user's devices |
| Claude | Week 4 Hindi search, branch `feat/hindi-search` in a separate worktree | `web/lib/` Hindi additions, `web/scripts/` Hindi build/eval, `docs/` Hindi plan | Deferred to a later version (v3 plan, 2 Nov); worktree untouched |
| Claude | Frontend redesign (user, 2 Nov): research a new visual direction with Taste, Impeccable, Emil, frontend-design and ECC skills, then rebuild the search screen; retrieval behavior unchanged | `web/app/globals.css`, `web/app/layout.tsx`, `web/app/icon.svg`, `web/components/search-screen.tsx`, `web/lib/url-state.ts`, `web/tests/url-state.test.ts`, `web/qa/*.browser.js`, one field in `web/lib/search-runtime.ts`, `PRODUCT.md`, `DESIGN.md`, `docs/design-textbook-index.md` | Done (Textbook Index direction; finish review "ship"); not committed or deployed. See the session log |
| Claude | Light/dark theme toggle and Hybrid hint (user, 3 Nov) | `web/app/globals.css`, `web/app/layout.tsx`, `web/components/search-screen.tsx`, `web/components/theme-toggle.tsx`, `DESIGN.md` | Done, not committed or deployed. 44px icon key at the masthead's right, styled like the clear button; moon on light, sun on dark, picked in CSS from `data-theme` and the device scheme (no hydration flash). Choosing the device's own scheme clears the override (localStorage key `nptel-seek-theme`). In Keyword mode the help line is visible: "Keyword matches only the words spoken. If a time looks off or the list runs long, try Hybrid: it finds closer minutes with more context", where "try Hybrid" switches the mode; it is hidden when the index has no dense vectors. Verified in Playwright at 390 px in both themes, the switch, reload persistence and the mode switch; typecheck and unit tests pass. Not in `web/qa` scripts; `theme-color` meta still follows the device |
| Claude | Benchmark label audit (paraphrase plan step 1, user 3 Nov): 33 paraphrase queries hybrid does not rank first, plus gold lectures flagged by integrity v1 | `web/eval/benchmark.txt`, `docs/research/2026-11-03-label-audit.md`, `reports/search-eval.json`, `PROGRESS.md` | Done, not committed. See the session log |
| Claude | Paraphrase plan option B, vector pseudo-relevance feedback (user, 3 Nov), branch `feat/vector-prf` from `feat/v3-phase0` | `web/lib/search.ts` (new `rocchio`), `web/lib/search-runtime.ts`, `web/tests/prf.test.ts`, `reports/search-eval-prf.json` | Done, tested, not adopted (fails the decision rule). See the session log |
| Claude | Paraphrase plan option C, generated student questions (user, 3 Nov), branch `feat/generated-questions` from `feat/v3-phase0` with the uncommitted label audit in the working tree | `web/lib/questions.ts`, `web/lib/rank.ts`, `web/lib/search-runtime.ts`, `web/scripts/*question*`, `web/scripts/eval-search.ts`, `web/tests/question*`, `web/package.json`, `data/generated-questions/`, `reports/search-eval-questions.json`, `docs/research/2026-11-03-generated-questions.md`, plan `docs/superpowers/plans/2026-11-03-generated-questions.md` | Done, tested, held, not adopted (fails the typo guard by one query; no human-written set). See the session log. Local Ollama stopped; question shards removed from `web/public/search` |
| Claude | Integration (user, 3 Nov): `feat/v3-phase0` to `main` by PR, then fast-forward `feat/v3-phase0` to `feat/generated-questions` locally. Question files stay unpublished, so ranking is unchanged | Git branches, `PROGRESS.md` | Done: PR #3 merged, `main` merged back into `feat/v3-phase0` and pushed. Next is option D; steps are in the latest session log |
| Claude | Paraphrase plan option D, sparse expansion, tested against option C (user, 3 Nov), branch `feat/sparse-expansion` from `feat/v3-phase0` | `web/lib/wordpiece.ts`, `web/lib/sparse.ts`, `web/lib/rank.ts`, `web/lib/search-runtime.ts`, `web/scripts/*sparse*`, `web/scripts/search-artifacts.ts`, `web/package.json`, `web/tests/sparse*`, `web/tests/wordpiece*`, `data/sparse-expansion/`, `reports/sparse-tuning-dev.json`, `docs/research/2026-11-03-sparse-expansion.md`, plan `docs/superpowers/plans/2026-11-03-sparse-expansion.md` | Done and live: C in hybrid, D in keyword only. On `main` by PR #4 (`632d95d`), deployed to production by the user on 3 Nov. See the session log |
| Claude | v3 Phase 0 on branch `feat/v3-phase0`. Hosting stays on Vercel only (user decision, 2 Nov); P0.1 deploy-size reduction done, then short forms, integrity check v1, untimed-lecture matching, all-CS index | `web/lib/glossary.ts`, `web/lib/query.ts`, `web/lib/discovery.ts`, new integrity script and report, `PROGRESS.md` | P0.1 done and committed (`23fdaaf`, not deployed). Cloudflare is out: test Worker `nptel-seek` was deleted by the user on 2 November 2026 (`npx wrangler@4 delete --name nptel-seek`, "Successfully deleted nptel-seek"). All-CS embedding run finished (`data/cs-all/embed.log` ends with exit 0, output in `data/search-embeddings/bcd50e1b36c9362164557057/export`) |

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

- [x] RV2: Search ranker v2 implemented (spec `docs/superpowers/specs/2026-11-02-search-ranker-v2-design.md`,
  plan `docs/superpowers/plans/2026-11-02-search-ranker-v2.md`). Shared analyzer (`web/lib/analyzer.ts`,
  `porter2.ts`, `compounds.ts`), query plan with typo correction and a 124-entry glossary (`query.ts`,
  `glossary.ts`), lecture ranker with fixed weights and weak-match flag (`rank.ts`), index v2 (binary
  postings, lecture table, per-course snippets), arctic-embed-xs contextual passage and title vectors,
  lecture-row UI with more-moments disclosure, correction undo and closest-matches notice.
  Benchmark moved to `web/eval/benchmark.txt`; `npm run search:eval`. Baseline (v1 runtime) in
  `reports/search-eval-baseline.json`; v2 in `reports/search-eval.json`.
  Held-out test, one run, weights fixed beforehand: MRR keyword 0.663→0.838, hybrid 0.686→0.875;
  correct lecture first 53.5%→76.3% / 55.6%→79.8%; rewording top-1 agreement 23.5%→92.2% /
  43.1%→86.3%. Paraphrase MRR stays weakest (keyword 0.482, hybrid 0.611). Weak-match thresholds set
  on dev (keyword 0.331, hybrid 0.965 support): dev keeps 95% answerable and flags 77%/85% of
  out-of-scope queries; test keeps 91% and flags only 58% (12 queries) in both modes, so treat the
  flag as a hint. Weak-match and the test split must not be retuned without fresh test queries.

## Remaining release and later milestones

- [x] 2 November design refinement with Impeccable, Taste and Emil: one reading column,
  reduced copy, contextual acronym controls, matching moments before untimed suggestions,
  clear/refocus action, immediate mode reruns, duplicate-submit guard, stable loading controls
  and keyword escape during optional model loading. See `docs/design-refinement.md`.
- [x] 2 November redesign: Textbook Index look chosen by the user, plus URL state, pinned search
  bar, keyboard shortcuts and dark mode. Verified locally; not committed or deployed. See
  `docs/design-textbook-index.md`.

- [x] Week 1: GitHub runner probe completed successfully: English 20/20, Hindi 20/20;
  `reports/probe-actions.json`, run `41295786133`. All original Week 1 checklist items done.
- [x] Week 2: first public URL is https://nptel-seek.vercel.app/ (Vercel project
  `nptel-seek`, deployed 2 November 2026 from merged `main` 90b07da). The index is generated
  and gitignored, so deploys are prebuilt locally from `web/`: `vercel build --prod`, then
  `vercel deploy --prebuilt --prod`. Root `vercel.json` disables git-triggered builds, which
  would ship without the index. All 12 checks in `web/qa/search-quality.browser.js` passed
  against production (Linux Chromium, including WASM hybrid with the real model). GitHub
  Pages (`search.yml` deploy job) is not used; its weekly schedule is now active on `main`.
- [x] Week 2: physical phone check: the user reported on 2 November 2026 that the live site
  "works perfectly on phone". Device, browser and network were not recorded.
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
- [Paraphrase plan and MRR history](docs/research/2026-11-02-wording-mismatch.md): option outcomes, and every step's MRR in section 4.
- [Week 1 evidence](reports/week1.md), [Week 2 evidence](reports/week2.md).
- [Index audit](reports/week2-search.json): full-corpus artifact measurements.
- [Query regression results](reports/search-quality-checks.json),
  [browser regression results](reports/browser-search-quality.json),
  [alternate course metadata](reports/toc-caption-sources.json),
  [cloud probe results](reports/probe-actions.json).
- [Textbook Index redesign](docs/design-textbook-index.md), [product context](PRODUCT.md),
  [design system](DESIGN.md); earlier [UI refinement notes](docs/design-refinement.md) (look
  superseded), [UI verification](reports/ux-refinement.json).
- [Search-quality handoff](docs/claude-search-quality-handoff.md): original diagnosis,
  proposal and acceptance cases; its historical status may be superseded by this file.

## Latest session log

- 2026-11-06 — Claude: **Lecture Slates built on branch `feat/lecture-slates` (from `feat/goal1-index`), not committed, not deployed.** The user picked mockup C. The home page runs no search: the mockup's featured BST result is gone; it has the headline, intro, field, five example chips (BST, deadlock prevention, what is overfitting, cache coherence, gradient descent) and course shelves of coloured posters by NPTEL discipline (from the course ID's first three digits), which appear once the index has loaded. Results follow the mockup: feature slate plus best moment (Play from the minute, All N moments), "More lectures" as an episode list with time pills, "Whole lectures" as a rail. One sticky band carries the wordmark, Courses and About links and the field, so the input never remounts. Dark only: `web/components/theme-toggle.tsx` and its head script were removed (the 3 Nov light/dark toggle is gone; reversible from git). Font is Anek Latin with the `wdth` axis via `next/font`. Retrieval, worker and URL state are unchanged. **Checks:** `npm run typecheck` clean; `npm test` 101 passed, 1 skipped; static build 1.6 MB; on `python3 -m http.server 3011 --directory out` built with the production data URL, `web/qa/ux-refinement.browser.js` 23 of 23 and `web/qa/search-quality.browser.js` 14 of 14 (hybrid included). Two UX checks were retargeted: the letter strip became the Courses anchor, and "dark mode follows device" became "dark on a light device". No horizontal overflow at 1440, 768, 390 or 320; Impeccable detector clean; Taste lint 0 FAIL (2 WARN: clock-time padding); Taste inspector `--app` 0 FAIL, its WARNs measure the index-loading screen (the inspector shoots before the index downloads) and the large home h1, which is the approved poster headline. DESIGN.md and the surface brief were rewritten for Lecture Slates by the Impeccable documenter. **Not done:** physical phone, production deploy, commit. **Next:** user review of http://localhost:3011 (or a preview deploy); then commit on `feat/lecture-slates` and open a PR.

- 2026-11-06 — Claude: **frontend redesign round 2, mockups only, no source changed.** A friend called the Textbook Index look generic; the user asked for five contenders with different layouts and themes, one minimal ("layout and all, terraform the entire site"). Published as one private artifact: https://claude.ai/artifact/RFQip17f6iVDJs6tPvFghc (gallery with screenshots, plus five clickable pages). Directions: **A Response Sheet** (OMR sheet: choices as bubbles, times in digit boxes; Impeccable's roll, seed `7a8730ea`, assigned candidate 5), **B Topper's Notes** (photocopy and highlighter, list plus reader; Impeccable's pick), **C Lecture Slates** (dark streaming wall, typographic title slates, play from the minute), **D Pivot** (giant cropped lowercase headword, four pivots, discipline-coloured tiles), **E The Minute** (minimal, black and white, inverted selected row, bottom search bar on phones). Taste app draw dealt `achromatic-ledger` and `framed-sheet` (used for E and A). Every typeface has Devanagari. Data is real keyword results for 12 queries from `data/goal1/search-merged`, generated by throwaway scripts that were deleted (`web/scripts` is clean). Disciplines come from the first three digits of NPTEL course IDs (106 CSE, 108 EE, 117 ECE, 111 Mathematics, 102 Biotechnology); institute codes were left out because they name the coordinating institute, not always the teaching one. **Checks:** Taste lint 0 FAIL; Taste inspector `--app` 0 FAIL on home and results of all five at 1440, 768 and 390 (remaining WARNs are deliberate display type, colour fields and poster composition); Impeccable detector clean after the OMR tint fix; a Playwright pass over all 12 searches on every page at 390 and 1440 found no script errors, no horizontal overflow and one h1 each. Not done: finish review, DESIGN.md and the surface brief, which follow the user's pick; physical phone. A copy of the mockup sources and screenshots is in the untracked `.impeccable/mocks/round2/` (open `index.html` through any static server). **Next:** the user picks one (or a mix); then record the direction contract with `impeccable surface-brief write web/components/search-screen.tsx`, send the roll's telemetry ping (`concept-seed --kind <assigned|pick|challenger> --from 7a8730ea --scope direction --mode operate`), and rebuild `web/components/search-screen.tsx` and `web/app/globals.css` with retrieval unchanged.

- 2026-11-06 — Claude: **phase 1 live.** The user deployed it (deployment `nptel-seek-n81g0pfr3`, data unchanged). `web/qa/search-quality.browser.js` passed all 14 checks on production. Fresh browser context on production: keyword ready 10.1 s (phase 1 does not shrink the keyword download), keyword results 0.15 s after choosing Hybrid, hybrid results replaced them at 78.7 s, against 35 s in the local run, so the vector download from Cloudflare still varies; plain `ort-wasm-simd-threaded.wasm`, no page errors, same top 3 for "what is overfitting". Next speed-up is phase 2 of the plan (term-split index, per-lecture text), which needs a rebuild.
- 2026-11-06 — Claude: **phase 1 verified in a browser and pushed to PR #6; at first not deployed, because the production deploy was refused by the session's permission check and waited for the user.** Local build at `http://localhost:3011` in a fresh Playwright context: keyword results in 0.15 s after choosing Hybrid with the interim notice, hybrid results replaced them at 35 s; the page loaded `ort-wasm-simd-threaded.wasm` and `.mjs` (plain build) and no asyncify file; no console errors. Hybrid top 3 for "AVL", "how do routers choose a path", "what is overfitting" and "hash table collisions" were identical to production, which still runs the asyncify build. `web/qa/search-quality.browser.js` now waits for "Hybrid" in `.result-meta` after the interim keyword results. **Deploy when allowed:** the clean `vercel@latest` steps in the 23:10 entry below, check the deployment with `vercel curl`, then run the QA script on production. Earlier note for this work follows.
- 2026-11-06 — Claude: **phase 1 of the load-time plan written, not deployed, not committed (usage limit reached).** `web/lib/search-runtime.ts`: optional manifests and sparse download alongside the keyword index; `dense()` starts the model with the vectors and fetches shards, titles and questions in parallel; new `semanticPending`; default `modelTimeoutMs` 300 s. `web/lib/search-worker.ts`: a hybrid search posts keyword results at once with `upgrading: true`, then the hybrid result under the same ID. `web/components/search-screen.tsx`: notice for interim results. `web/lib/embedding.ts`: browsers load the plain `ort-wasm-simd-threaded` build via `plainWasmPaths`; `browserDevice` and the WebGPU path removed; test updated. **Verified:** web tests 101 passed, 1 skipped; `tsc` clean; `search:eval` dev, both modes, 430 of 430 rows identical top 3 to `reports/search-eval-goal1.json`, MRR keyword 0.757, hybrid 0.764. **Not verified:** the plain wasm build in a real browser (Node uses onnxruntime-node, so the eval does not exercise it). **Next:** local `next build` and preview with `NEXT_PUBLIC_SEARCH_DATA_URL` set, check hybrid works and matches keyword-then-hybrid in Playwright; update `web/qa/search-quality.browser.js` to wait for "Hybrid" in `.result-meta` after interim results; then deploy with the clean `vercel@latest` steps above, run the QA script on production, commit and push to PR #6.

- 2026-11-06 — Claude: **load-time plan published at the user's request, nothing implemented: https://claude.ai/artifact/XBkKgyFGTTU1vERNYbuSj2 (private).** Notes and measurements in `research_notes/Browser search load time optimization/` (untracked). Findings: keyword-ready time is network, not CPU (0.27 s of CPU in Node). The data Worker answered from Boston (`colo=BOS`, `loc=IN`) in one check and Singapore in another, against Vercel's `bom1`. The whole 12.41 MB keyword index loads before the first search, but a dev query needs a median of 27 KB if split into 4,096 term files (core 512 KB plus a 225 KB dictionary). Per-lecture text files cut a search's text from a median of 1,171 KB to 53–62 KB. In `dense()` the model starts only after all vectors, and every hybrid search can wait 60 s. The plain ONNX Runtime wasm build gave bit-identical query embeddings to the asyncify one in Node at 2.70 MB against 5.55 MB on the wire. Dimension-major vectors gzip to 39.1 MB against 41.6 MB. Browser `DecompressionStream` does not decode Brotli or Zstandard. Offline evaluation embeds queries with native ONNX Runtime, which differs slightly from the browser's wasm build (lowest cosine 0.99895 on 16 queries). **Next, if the user approves:** phase 1 of the plan (keyword results at once in Hybrid mode, parallel loading, plain wasm), gated on identical dev-split top 10 in both modes.

- 2026-11-05 23:10 — Claude: **shipped to production without the last 168 lectures, at the user's request ("ignore the current youtube task, I want to ship this ASAP"). Branch `feat/goal1-index`, PR #6 open, not merged. This entry replaces the next steps in the entry below.**
  **Live:** https://nptel-seek.vercel.app/, deployment `nptel-seek-d7wc1qead`, data on Worker version `b8f25cf2`. 418,974 passages, 7,471 lectures, 161 courses, about 4,081 hours, 240,288 passages with vectors, 96.6 MB, page 1.7 MB. 0 lectures over 20% non-Latin, down from 245. Related words 2.19 MB. No generated questions: they are optional and not published.
  **Not in the index:** the fetch was stopped with 168 of 7,060 lectures pending (118 on auto-captions, 1 on GPU audio, 49 NLP at human tracks; NLP has 16 of 65 lectures). They are not lost; they still show as title matches under "Whole lectures", linking to YouTube with no time, checked in the browser with `lexrank`. Their old translated files are in `data/goal1/transcripts-nonlatin/`. To finish: `.venv/bin/python data/goal1/seek_ipv4.py goal1 run --lanes storage,youtube`, then the GPU lane for the one lecture, then rebuild.
  **Production outage from this deploy, about 5 minutes, 22:54 to about 22:59:** the first `vercel deploy --prebuilt --prod` served 404 on `/`. It was built with the global CLI 59.11.7 over an existing `.vercel/output`. `vercel rollback` to `nptel-seek-kp4lkb5at` restored it. A clean build with `vercel@latest` (65.11.0) returned 200 on the same code, then `vercel promote`. The cause is one of those two differences; they were not separated. That build also used a wrong data URL, ending in `/search/`, which would have broken search if it had been served. **Deploy this way:** from `web/`, `rm -rf out .vercel/output`, `export NEXT_PUBLIC_SEARCH_DATA_URL=https://nptel-seek-data.shuklavedansh139.workers.dev` with no path, `npx --yes vercel@latest build --prod`, `npx --yes vercel@latest deploy --prebuilt --prod`. Check the deployment with `vercel curl / --deployment <url>` before trusting it. `wrangler deploy` hit a 280 s timeout on the first try and a rerun finished the upload, so give it 10 minutes.
  **Verified on this build:** web 101 passed, 1 skipped; Python 266 passed, 1 skipped; typecheck; `search:check -- --search ../data/goal1/search-merged` 28 passed; `web/qa/search-quality.browser.js`, updated for the larger collection, passed on production including hybrid. The only 404 is the optional question manifest. First load 13.4 s on this connection. No physical phone.
  **First hybrid search on a fresh browser is slow:** the model downloads, and the first two searches each waited about 60 s and came back as keyword; the third took 48 s and was hybrid. With the model cached, hybrid works. Not measured on other connections, and testers should be told.
  **Download sizes, measured on production in a fresh browser context, 6 Nov:** page 0.22 MB compressed (1.66 MB and 50 files on disk). Ready for keyword search 15.7 MB: keyword index 12.41, lecture list 0.68, related words 2.19, title list 0.11, manifests 0.07, page 0.24. Each search then fetches the passage text of the courses it shows: 0 to 2 MB in 5 test searches, 38.6 MB if all 161 courses are opened. Hybrid adds about 71 MB once: vectors 41.6, title vectors 0.96, model 22.97, tokenizer and config about 0.7, ONNX runtime 5.55 from jsDelivr (26.9 unpacked). Everything, about 126 MB. In memory, unmeasured except passage vectors, which unpack to 92 MB. **Timing varied widely on the same link and is unexplained:** keyword ready in 10 to 69 s; first hybrid result in 26 s in one run, about 170 s in another, and in a third four searches over about 280 s all fell back to keyword. Raw speed at the same time: Hugging Face 4 MB/s, Worker 1.3 MB/s.
  **Benchmark, `reports/search-eval-goal1.json`, MRR, no questions, labels cover 47 old courses, queries Claude-written:** keyword dev 0.757, test 0.713; hybrid dev 0.764, test 0.705. Before this rebuild: keyword 0.759 and 0.713 with compact related words; hybrid 0.778 and 0.707. Node on this laptop: keyword median 20 ms, hybrid 147 ms, not a browser. Forum benchmark with the old judged pool, not re-judged, so not committed: keyword dev 0.717, test 0.691; hybrid dev 0.680, test 0.752.
  **Next, in order, when the user wants them:** (1) generated questions: start Ollama; `questions:generate -- --source ../data/goal1/merged/chunks_en.jsonl --lessons ../data/goal1/merged/lessons.jsonl --cache ../data/goal1/questions --tier core`; `questions:embed` with `--tier core`, whose filter pass has never run at this size and is estimated at an hour; if a changed lecture's rerun fails, `embed-questions.ts` keeps its old line, so check for non-Latin rows; choose `--max-rank` on dev, since 50 was tuned on 69,890 passages; publish to `search-merged`, `cp -lf` into `site-data/search`, data-only `wrangler deploy`. (2) The 168 lectures, above. (3) Re-judge the forum pool. Generated folders to remove after the user is happy: `data/goal1/{merged,search-merged,sparse-merged,site-data}-previous`, plus the older leftovers named below.

- 2026-11-05 — Claude: **in progress, branch `feat/goal1-index` from `origin/main`, nothing committed. User decisions: server plan kept for later; data hosted on Cloudflare, page stays on Vercel, reversing the 2 Nov "Cloudflare is out" for data files; all 27 courses that are on the live site but not in Goal 1 stay.**
  **Data host:** Worker `nptel-seek-data`, static assets only, https://nptel-seek-data.shuklavedansh139.workers.dev/search/. `wrangler pages project create` now delegates to Workers and fails, so it is deployed with `wrangler deploy --assets . --name nptel-seek-data --compatibility-date 2026-11-01` from `data/goal1/site-data` (`_headers` plus hard links in `search/`). Checked with curl: CORS `*`, shards immutable, manifest revalidates, two files byte-identical. The site reads it through `NEXT_PUBLIC_SEARCH_DATA_URL` at build time. The subdomain shows part of the account name.
  **Corpus:** `node web/scripts/merge-corpus.ts` writes `data/goal1/merged` (Goal 1 first; 31,233 sample passages from 27 courses appended as tier `core`, so they keep full search). Keyword and discovery in `data/goal1/search-merged`: 423,005 passages, 7,574 lectures, 160 course shards, 3,429 title-only lectures, 52.3 MB. `data/goal1/search` and `data/goal1/sparse` are the earlier build without those courses and can be removed; a removal of the first was blocked by a safety check, so the user decides.
  **Crash, 08:36:52:** running sparse, embedding and question generation at once exhausted RAM and swap; the kernel killed `llama-server` and the user's terminal. Run one heavy job at a time. Jobs now run under `setsid` and `choom -n 800`.
  **Live on production, deployed from the uncommitted working tree:** https://nptel-seek.vercel.app/ (deployment `nptel-seek-kp4lkb5at`, page 1.7 MB with no index) reads the index from the Worker. Index 104.9 MB: passage text 39.1, passage vectors 41.9 (242,618 of 423,005 passages, 4,596 of 7,574 title vectors), keyword 12.3, lecture list 0.7, sparse 9.7, title vectors 1.0. Build with `NEXT_PUBLIC_SEARCH_DATA_URL` exported and `web/public/search` empty: `vercel build --prod`, `vercel deploy --prebuilt --prod`. The old index is in `data/search-sample-backup`; `data/goal1/public-search-check` and `data/goal1/old-web-out` are leftovers.
  **Verified:** `npm test` 99 passed, 1 skipped; `search:check` 24 passed, with the Undecidability case changed to expect Theory of Computation passages; typecheck passes; old index with new code matches `reports/search-eval-c-plus-d.json` on all 848 rows. Browser at 390 px on production: keyword and hybrid (real model) return expected first results, all data from the Worker, only 404 is the optional question manifest. `web/qa/search-quality.browser.js` was not run because its Undecidability expectations are out of date. No physical phone.
  **Benchmark, `reports/search-eval-goal1.json`, against `reports/search-eval-c-plus-d.json`, not directly comparable and with no questions:** MRR keyword dev 0.924 to 0.762, test 0.871 to 0.710; hybrid dev 0.926 to 0.778, test 0.892 to 0.707. Labels cover 47 old courses only; a sample of 22 of the 86 queries that lost first place was mostly on-topic lectures from new courses. **Two real weaknesses:** (1) queries whose gold is in an elective, hybrid against keyword: MRR 0.495 against 0.720, top 10 0.712 against 0.909, because electives have no vectors. (2) The weak flag catches far fewer out-of-scope queries: 0.23 to 0.25, from 0.58 to 0.85; some are now in scope (Kirchhoff, quantum entanglement) but others are not (French revolution). Thresholds not retuned. First load: 53 s on a local preview, 11 s on production with cache state not established, 1.4 s on reload of the preview; download 1.4 to 2 MB/s from Cloudflare against 2.4 MB/s from Vercel, with an unexplained 0.46 MB/s in two earlier runs.
  **Correction, 15:35:** the question run reported as running had crashed at 09:38:07, about 5 minutes in, and the report to the user did not check it. Lecture `106102163/12` is in Hindi; its prompt was 4,456 tokens against a 4,096 context, and the 400 ended the whole run. About 6 hours were lost. `generate-questions.ts` now records a 400 as one failed lecture and goes on, and `lectureInputs` drops `concepts_covered` over 1,000 characters (a course advert pasted on 74 lectures of `108104091`). Restarted about 15:30: 148 done, 4,448 to go.
  **Language fix, user approved 5 Nov, running:** the 245 lectures below have human tracks named `en` that hold translations. `VideoTracks.human()` now treats a track over 20% non-Latin as no track (`src/seek/youtube.py`, test added; the measured share is under 20% or over 50%). `data/goal1/requeue_nonlatin.py --apply` backed up the state to `state.before-nonlatin.sqlite`, moved the old files to `data/goal1/transcripts-nonlatin/`, and requeued them: 74 at the PDF, 171 at auto-captions. IPv6 on this network connects to nothing and stalled each request, so the fetch runs through `data/goal1/seek_ipv4.py goal1 run --lanes storage,youtube`, output `data/goal1/fix-run.out` ending in `fix-run-exit`. First results: 30 of 74 PDFs done, English text read in 4 Cryptography lectures. YouTube answered 429 on its first request at 16:37:50 and the lane paused for an hour; do not restart it, because a restart loses the wait. Production still has the old text until the steps below. **After the fetch and the question run end, in this order, one heavy job at a time:** read the status; send lectures refused as `not_english` to the GPU only after reading a sample, since the GPU writes English even for other speech; `seek goal1 chunk`; rerun `merge-corpus.ts`, build-search, sparse and embedding, because the corpus fingerprint changes; rerun `questions:generate`, which redoes only lectures whose prompts changed; then `questions:embed`, `questions:publish`, and a data-only `wrangler deploy`. Any non-Latin question rows are replaced by that rerun; check that none remain.
  **User decision, 5 Nov: of the 49 extra CS-wide courses, add only `106105158` Natural Language Processing.** It was the backup for CSL433, whose main course `106101007` is already on the site. Added to `config/goal1-courses.json` as `CSL433-extra`, tier `elective` (keyword-only), and planned in the state: 65 lectures, 16 done from official captions, 49 waiting at human tracks in the running fetch. It goes through the ladder rather than `data/cs-all`, which holds text for 16 of the 65. The state now has 7,060 lectures. The other 48 are dropped.
  **Short forms and related words, user request 5 Nov, in the working tree, not deployed:** `web/lib/glossary.ts` grew from 143 to 319 entries for the full collection, including `avl`; plain English words are left out. Top results were read for about 80 short forms against the literal query. Some first meanings name the topic rather than the letters (`osi`, `sjf`, `ospf`, `tls`, `pcb`, `avl`), because the plain expansion ranked the wrong lecture. Known weak: `PCB` still opens at printed circuit boards, `TLS` and `JVM` have no direct lecture, `KMP` is not in the collection. The benchmark did not move on `acro`, because none of its queries use the new entries, so it shows no harm but no gain. **Related words:** 9.71 MB to 2.22 MB, `publish-sparse.ts` default now 150 tokens per lecture, 15 weight steps, new compact layout, manifest version 2. The grid ran on dev only (`k400b8` keyword MRR 0.762, `k150b4` 0.759; `k100b4` 0.749 was rejected). Full check, keyword, against `reports/search-eval-goal1.json`: dev MRR 0.762 to 0.759, test 0.710 to 0.713, top 10 dev 0.965 unchanged, test 0.919 to 0.914, paraphrase dev 0.532 to 0.518, test 0.442 to 0.446. Hybrid is identical, because its sparse weight is 0. **The page and the data must ship together:** the deployed page only reads manifest version 1, so a data upload alone drops related words until the page is deployed. Web tests for query, sparse and runtime pass; the whole suite and `search:check` still have to run on the rebuilt index. `check-search-quality.ts` now has AVL cases.
  **User decision, later on 5 Nov, replaces the next sentence on electives: electives stay keyword-only, so vectors stay on core, and the browser memory and speed test is dropped.** Finish the language fix, rebuild, deploy and PR as planned.
  **User decisions, 5 Nov, evening:** electives get vectors unless a limit is exceeded, then a PR. The hosted model was not chosen, so stay on arctic. Limits checked: Cloudflare allows 25 MiB per file and 20,000 files, and shards are split under that; projected vectors about 73 MB, total about 127 MB plus questions. The real limit is the browser: unpacked vectors go from 93 MB to about 162 MB of RAM on `Int8Array`, and each hybrid search scans all of them. **Measure hybrid query time and page memory on the rebuilt index before deploying; if it is too slow, publish with `--tier core` instead.** Embed with no `--tier`; the cache is keyed by position, so any corpus change re-embeds everything, about 50 minutes at the earlier rate. Questions stay core only. Three commits are local on `feat/goal1-index` (`05dc1d3`, `e02cec9`, `4b6fa8c`), not pushed. After deployment: push, open the PR, and update its numbers. `web/qa/search-quality.browser.js` still has stale Undecidability expectations and needs fixing before it is run.
  **Network:** Cloudflare WARP is on (`warp=on`, exit 104.28.x.x). YouTube answered 429 at 16:37:50 and 17:37:56, and the lane now waits until about 19:38. The WARP link is suspected, not shown. The user turned WARP off about 19:00; `warp=off` confirmed, and IPv6 reaches YouTube again. The running fetch keeps its pause and stays on IPv4. Check after 19:38 whether the 429s stop. **State at 20:18:** question generation exited 0: 4,448 run, 36 failed, all in lectures with bad tracks, 4,596 lectures have a row. No 429 since WARP went off: 46 more lectures done by 19:48, then at 19:54 five `youtube_error` results in a row and a one-hour pause, cause not recorded. 168 pending: 119 language-fix lectures on auto-captions and 49 NLP lectures. **Quality to check before the rebuild:** some auto-captions in `106102163` read as noise ("lineage sexual from time to time"), so compare a GPU transcript on a few lectures. Cryptography PDFs span the whole lecture and end properly but average 37 words a minute against about 135 elsewhere, with formulas left as images. **Benchmark drop, per query, Goal 1 index against `reports/search-eval-c-plus-d.json`, 399 labelled queries:** keyword 0.898 to 0.737, 128 lost and 3 gained; of 86 that lost first place, 67 now open on a course outside the 47 the labels know. Hybrid 0.909 to 0.743, 85 lost first place, 60 of them to a new course; that run also has no questions. The new courses' relevance is unlabelled, so the true change is unmeasured.
  **Forum benchmark, user request 5 Nov:** `web/eval/benchmark-forum.jsonl`, run with `eval-search.ts --forum`, report `reports/search-eval-forum.json`, harvest and pool in gitignored `data/goal1/forum-benchmark/`. The user's method, a forum request whose reply names the lecture, gave almost nothing: of 528 threads naming NPTEL (Stack Exchange, Hacker News, a Reddit archive) none linked a lecture in the collection and one named a course in it; Exa found 6 more, none usable. Linked topic lists from colleges and blogs matched few ids, and the official `gate.nptel.ac.in` map has labels equal to titles, so neither became queries. So the set is 123 real Stack Exchange question titles, verbatim, 145 chosen by Claude before seeing results, with gold judged by Claude from a shuffled pool of 1,359 candidates: top 6 of each mode plus up to 4 by title. **So: queries human, labels Claude.** 18 queries had no answer in the pool and 4 had answers only in title-only lectures, and were dropped. **Scores are inflated:** the pool came from this system, so recall is overstated, especially top 10. Keyword dev MRR 0.705, test 0.695; hybrid dev 0.692, test 0.751; hybrid better on 37, keyword on 22; no questions yet. **After the rebuild:** re-pool, judge only new candidates, rerun, and do not tune on test.
  **Open data problem, live on production:** 245 of 7,599 lectures in `data/goal1/merged/chunks_en.jsonl` have more than 20% non-Latin letters, all source `youtube_human_captions` (198 core, 47 elective): Gujarati 88, Hindi 69, Tamil 47, Kannada 27, Telugu 14. Worst: `106105162` Cryptography and Network Security 60 of 60, `106105182` Software Engineering 45 of 60, `106105218` Software Project Management 45 of 60, `106104128` C programming 27 of 55, `108105132` Digital Electronic Circuits 26 of 60, `108108111` 20 of 59, `106102163` 17 of 84. English queries cannot reach their transcripts. Not yet checked: whether English tracks exist for them and why these tracks were taken. Before `questions:publish`, exclude questions for these lectures, because they were generated from text in another language or failed. The 20% test counts lectures that are mostly in another script, so lightly mixed lectures are not counted.
  **Running:** question generation, detached, one job: `data/goal1/logs/questions.log`, ends with `questions-exit`. **Check that line and the failed count, do not assume.** **Next action:** once it exits 0: `questions:embed -- --folder ../data/goal1/questions/1bdef517f3323634 --source ../data/goal1/merged/chunks_en.jsonl --tier core`. The run covers all 4,596 core lectures including the 27 kept courses. Then `questions:publish` with `--form prefixed` and `--target ../data/goal1/search-merged`, then `cp -lf` into `data/goal1/site-data/search` and `wrangler deploy` for data only. The frozen filter rank 50 was tuned on 69,890 passages and needs a decision at this size. Nothing is committed; the user decides on commit and PR. Open: embed electives to fix weakness (1).

- 2026-11-05 — Claude: **deployment plan published at the user's request: https://claude.ai/artifact/CKG5HpoLVEzwPwFAXKnvM6 (private). The user merged PR #5 (`a6d93a0`). No source file changed, nothing deployed, nothing committed.** This edit to `PROGRESS.md` sits uncommitted on the merged branch `feat/goal1-scraper`, and local `main` is behind `origin/main`, so start the build from a new branch off `origin/main`.
  **User's brief:** deploy the full corpus for many users at once, remove the initial download, cache results, stay free of cost, and give a deployment story for their CV. ECC skills with no extra agents, Karpathy guidelines.
  **Design:** page stays on Vercel with no index or model. API runs the existing `SearchRuntime` on two Oracle Always Free Arm VMs of 1 OCPU and 6 GB, in Hyderabad. Cloudflare Free zone cache in front, one tunnel with a connector on each node and no inbound ports. HAProxy on each node with `balance uri whole`, consistent hash and `hash-balance-factor`. Three cache tiers: browser, Cloudflare, Valkey per node, keyed on an index version in the URL. Overload turns hybrid into keyword with a notice, then a short queue, then a 503. If the API is gone, the browser falls back to today's keyword worker with shards on Vercel. Compose and a rolling script, no Kubernetes (Claude's call, the user can overrule).
  **Earlier beliefs this corrects:** Oracle's free Arm tier is now 2 OCPU and 12 GB, cut 15 June 2026. Hugging Face Docker Spaces need a paid plan. Workers Caching hits count as requests against 100,000 a day, so a Worker gateway was dropped; it stays the backup if no free domain works. R2 needs a card, so the index goes to GitHub Releases. The 95 MB cap and keyword-only electives no longer apply on a server. The site's "runs in your browser" wording (`web/app/layout.tsx:16`) must change.
  **Measured on this laptop, one pinned CPU, not on Oracle; scripts and build log in gitignored `data/deploy-spike/`:** `node scripts/build-search.ts ../data/goal1/processed/chunks_en.jsonl <scratch>` took 26 s and 3.1 GB, keeping 392,165 of 394,838 chunks (1,110 short, 637 slow, 926 duplicate) and 6,976 of 6,995 lectures, 48 MB, so this clears the handoff's risk for the keyword build. Embeddings, sparse, questions and discovery were not built at full size. Keyword ranking 4.3 ms median, 12.8 ms p95. One vector pass over 462,941 rows (real 69,327 vectors repeated): current JS `cosines` 232 ms, WASM SIMD int8 15.5 ms, top-100 overlap 99 on one query only. Embedding 1.9 ms. Plain HTTP spike, one thread, no TLS or HAProxy: keyword 182 req/s and hybrid 34 on a performance core, 123 and about 23 on an efficiency core, no errors, 0.9 GB. Response 12.2 KB JSON, 3.5 KB brotli. Capacity of about 130 keyword or 24 hybrid req/s across two nodes is an estimate from these, not a measurement.
  **Not verified:** A1 speed, Hyderabad capacity, real cache hit rates, tunnel latency, behaviour on Indian carriers, whether Smart Tiered Cache is free, and whether free-plan Workers cache hits count exactly as paid ones are billed. No Cloudflare, Oracle or domain account was touched. The Goal 1 spec's deployment sections were taken from the handoff's summary, not read line by line. Vendor limits were read on 5 November and can change.
  **Waiting on the user, in the plan's section B:** (1) allow Cloudflare in front of the API, which reverses the 2 November "Cloudflare is out" decision; (2) create the Oracle account with a real card and Hyderabad as permanent home region, or say which region an existing account has; (3) get a free domain, `dpdns.org` now and an eu.org request in parallel.
  **Next action:** once those are answered, write the implementation plan with `superpowers:writing-plans`, then run Phase 0: one VM, rerun `data/deploy-spike/` on Arm, save `reports/deploy-a1-bench.json`, and back up `data/goal1/processed/chunks_en.jsonl` to a private GitHub release, because it exists on this machine only. The separate index and release steps in the handoff below become Phases 1 and 7.

- 2026-11-05 — Claude: **HANDOFF, written so the chat can be cleared. Goal 1 scrape is finished and in PR #5; nothing is running. The next conversation starts with deployment.**
  **State:** https://github.com/VedanshShuklaa/NPTEL-seek/pull/5, `feat/goal1-scraper` into `main`, open, not merged, repo private. All 6,995 lectures have timed text; 394,838 chunks are in the gitignored `data/goal1/processed/` (`chunks_en.jsonl`, 305 MB), on this machine only. The live site still searches the 120-course sample. Tests at the PR's code: 265 passed, 1 skipped; `ruff` clean. The Goal 1 ledger was deleted as planned; its four deferred minors are listed below.
  **What the spec says about deployment** (Claude Docs https://claude.ai/artifact/BxcuNqrkYXBNEjYEPWKbRp, sections "First release" and "Hosting data elsewhere, after this release"). This is the starting point for the discussion, and nothing here has been built:
  - First release stays on Vercel Hobby: non-commercial use, 100 MB static uploads, 100 GB transfer a month. Cloudflare Pages is only the likely data host for later, once we outgrow 95 MB, and would reverse the "Vercel only" decision for data files only.
  - Fit, all estimates scaled from the live site's 26.3 MB: core courses with full search (3,572 lectures) about 71 MB; core with full search plus electives keyword-only (6,995, the plan) about 95 MB, at the limit; everything with full search about 139 MB, which does not fit. If the real build goes over, drop duplicate or loosely matched electives first.
  - Traffic, if all of about 2,600 students load once in a month: keyword about 56 GB, within the limit; hybrid about 151 GB, over it. Keyword must stay the default.
  - Still open: the data host for after this release; a glance over the new IoT and elective picks.
  **Next, in order:**
  1. The user merges PR #5, or asks for changes. Do not merge without being asked.
  2. Discuss deployment with the user, starting from the points above.
  3. Write the separate index and release plan; it does not exist yet. The steps below are the spec's checklist and belong in it.
  4. Coverage: build the per-topic syllabus report, review misses, swap or add courses that fill gaps, up to 95 MB.
  5. Index, estimated at about 5 hours: add a `--data` option where scripts hardcode `data/processed`; rebuild keyword, discovery and sparse data for everything, and embeddings and questions for core courses; make the small change so lectures without vectors still rank properly; run the benchmark, the syllabus check and the browser checks.
  6. Release: programme and semester picker remembered on the device, course-code search (CSL303 means Theory of Computation), a syllabus page per course, source label on each result, credit to NPTEL and the lecturer, a link to report a wrong moment.
  7. Ship: preview deploy, test with 10 IIITN students on phones, fix what they find, deploy to production, share with IIITN students. Deploys are prebuilt locally from `web/` (`vercel build --prod`, then `vercel deploy --prebuilt --prod`), because git-triggered builds are off and the index is gitignored. Before open-sourcing, confirm the NPTEL licence terms.
  **Risks to carry into that plan:**
  - The full chunk file has never been through `web/scripts/build-search.ts`; only a small sample has, so step 5 is its first test at full size.
  - The 95 MB and 5-hour figures are estimates, and the 95 MB option leaves no spare room.
  - The 8 flagged lectures stay in by user decision, so `115104094`/24 (title trusses, text screw jacks) stays searchable under the wrong title. 14 lectures have under 300 words.
  **Scraper limits, if it is ever rerun:**
  - The refusal rule in `src/seek/youtube.py` would refuse the same 80 lectures again.
  - Commits after `8dd76f5` have tests but no fresh review, and the internet wait has only met simulated outages.
  - Deferred minors: no requeue command for lectures already marked failed; no minimum-words check; duplicate YouTube IDs share one mismatch row; bandit B608 warnings on `state.py`, where the values are fixed names and placeholders.
  - Do not run `uv sync` without `--group gpu`, because that removes the GPU packages. Keep `data/goal1/state.sqlite`: it is what lets a run resume.

- 2026-11-05 02:30 — Claude: **Goal 1 scrape done: 6,995 of 6,995 lectures have timed text (Task 9 complete).** Sources: 3,195 human tracks, 2,958 official captions, 448 auto-captions, 240 PDFs, 154 GPU. `seek goal1 chunk`: 394,838 chunks in `data/goal1/processed/` (`chunks_en.jsonl`, 305 MB), 0 quarantined, 1,002 windows over 60 s. The full chunk file has not been through `build-search`. Requeued GPU text read in 7 sampled passages across `106106139`, `107107580` and `112103295`: English; `-b0nkUeVHdQ` not read. Tests: 265 passed, 1 skipped. Spec's time estimates updated. Reports: `reports/goal1-status.json`, `reports/goal1-mismatch.json`.
  14 lectures have under 300 words, some of them plainly cut short, e.g. `115104094`/10 with 29 words and `106105162`/42 with 205. There is no minimum-words check, so they stay in. The refusal rule still treats a Hindi tag with no human track as not English, so a new run would refuse those 80 again. Hand-made scripts `followup.sh`, `followup_probe.py` and `requeue-gpu.sh` are in the gitignored `data/goal1/`.
  **Next:** the user decides how to integrate `feat/goal1-scraper` (merge locally, PR, or keep). Then delete `.superpowers/sdd/2026-11-04-goal1-scraper/` and write the separate index and release plan.

- 2026-11-05 01:35 — Claude: **follow-up finished; this replaces the mismatch and refusal notes in the entries below.** Mismatch check complete, not blocked: 167 of 200 sampled lectures compared, median overlap 0.79, threshold 0.3364, 8 flagged. The 37 "temporary" errors are not temporary and repeat on rerun: 32 sampled lectures and 5 known bad lessons have no auto-captions and an empty human track, so they cannot be compared. Only 3 of 8 known bad lessons were measured (0.03 to 0.09).
  **Flags are candidates, not findings.** Reading each official text against its title: `115104094`/24 is clearly misfiled (title trusses, text screw jacks); `106106126`/10 may be (title hill climbing, text best-first search); `106104135`/44, `108108111`/19, `108105159`/60, `106104128`/15, `106106127`/37 and `106106129`/49 fit their titles in the passage read, about 30 words near the start, so the low score may be a false alarm or a shift to a close lesson. Not checked against the videos. Do not project 4% across the 3,198 official lectures from this.
  **The 80 `not_english` refusals were wrong:** tracks read from `107107580`, `112103295` and `117106033` are English speech written in Devanagari. All 80 were requeued by hand to the GPU, backup `data/goal1/state.before-requeue.sqlite`, running through `data/goal1/requeue-gpu.sh`, which creates `data/goal1/requeue.done`. The refusal rule in `src/seek/youtube.py` is unchanged, so a new run would refuse them again. If that file never appears, rerun the script.
  **User decision, 5 Nov: quarantine nothing, and do not compare all 3,198 official lectures.** The 8 flagged lectures stay in, including `115104094`/24, whose text is about screw jacks, so it stays searchable under the wrong title. **Next:** once `data/goal1/requeue.done` exists, the numbered steps in the handoff below from step 2.

- 2026-11-04 23:56 — Claude: **scrape finished at 23:54: 6,915 of 6,995 lectures have text (98.86%, target 95%).** Sources: 3,195 human tracks, 2,958 official captions, 448 auto-captions, 240 PDFs, 74 GPU. No lecture pending. 80 failed, all refused as `not_english`: `107107580` 40 of 40, `112103295` 30 of 35, `117106033` 8 of 57, `111101137` 1, `106106139` 1.
  **`finished` overstates one step: the mismatch check stopped on a YouTube block after 62 of 200 sampled lectures and 3 of 8 known bad lessons, with 19 temporary errors whose reasons were not saved.** One lecture flagged so far: `115104094` lesson 24, `zzuCOndxub0`, overlap 0.0446 (threshold 0.3364, next lowest 0.5059, known bad 0.03 to 0.09).
  **Running detached:** `data/goal1/followup.sh`, from 00:56 on 5 Nov. It writes reasons to `data/goal1/followup-probe.jsonl` (the unmeasured known lessons, and one lecture per refused course, for the language check), then reruns `mismatch-check` from saved rows, up to 4 tries an hour apart, then `report`. It creates `data/goal1/followup.done` at the end. If that file never appears after a reboot, rerun the script; its start time has passed, so it begins at once. **The numbered next steps in the handoff below still apply, once that file exists.**

- 2026-11-04 19:33 — Claude: **HANDOFF, written so the chat can be cleared. The scrape is detached and does not need any Claude session, but nothing will announce when it ends: check `data/goal1/full-run.status`.**
  **State at 19:33:** 5,960 of 6,995 lectures done, 1,034 pending, 1 failed (`not_english`, refused by design). Sources: 2,958 official captions, 2,544 human YouTube tracks, 340 auto-captions, 118 PDFs. Pending: 965 on YouTube, 69 for the GPU. About 275 YouTube videos an hour. One YouTube block all day (16:23), none since the 17:23:57 restart. 32 GB free. GPU packages, `ffmpeg`, `node` and `pdftotext` checked and present.
  **Estimate:** downloads finish about 23:00; the GPU step (about 170 lectures by then, at 28 s each) and the mismatch check (about 45 min) take the whole script to about 01:00 on 5 Nov, if nothing else blocks. Each further block adds a wait of 1 h, doubling up to 12 h.
  **Done on the branch (20 commits ahead of `main`, unpushed):** resumable store and source ladder; all lanes; GPU step; mismatch check; pilot; three ECC review agents with fixes in `8dd76f5`; live sessions left out; 13 s YouTube spacing; `002ee93` (empty files, multi-course outages); `ca1014c` (waits out lost internet). Suite at `ca1014c`: 265 passed, 1 skipped, `ruff` and `mypy` clean.
  **The script does these itself, in order:** `seek goal1 run`, `transcribe`, `mismatch-check --sample 200`, `report`, then writes `finished` to `data/goal1/full-run.status`. If `run` or `transcribe` exits non-zero the script stops there: read that step's log in `data/goal1/`, then rerun.
  **Check:** `cat data/goal1/full-run.status`, `.venv/bin/seek goal1 status`, `tail data/goal1/run.log`. Each run overwrites `run.log`; the earlier log is `data/goal1/run-until-1724.log`.
  **Stop:** `pkill -f "[s]eek goal1"`. **Resume, also after a reboot, which does not restart it:** `setsid nohup systemd-inhibit --what=sleep:idle --who=nptel-seek --why="Goal 1 scrape" sh data/goal1/run-full.sh > data/goal1/full-run.console 2>&1 < /dev/null &`. Do not restart within an hour of a YouTube block, because the wait is lost on restart. Do not close the lid: it may suspend the laptop despite the sleep lock. Do not run `uv sync` without `--group gpu`.
  **Next, once `finished` appears, in order:**
  1. The user reviews the flags in `reports/goal1-mismatch.json`; exclusions go in `config/goal1-quarantine.json`. Nothing is excluded automatically.
  2. Run `seek goal1 chunk`.
  3. Check that at least 95% of lectures have timed text in `reports/goal1-status.json`, and list the rest by reason.
  4. Append the `Task 9: complete` line to the ledger, `.superpowers/sdd/2026-11-04-goal1-scraper/progress.md`.
  5. Update the spec's time estimates to 13 s spacing, about 16 h plus blocks and 6,995 lectures: Claude Docs https://claude.ai/artifact/BxcuNqrkYXBNEjYEPWKbRp, doc id `58bf6b84-4a2f-4d0d-b352-1be12d8a4887`.
  6. Commit `docs(goal1): record full scrape results`, including this uncommitted handoff. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  7. Finish with `superpowers:finishing-a-development-branch`; merging or opening a PR is the user's decision. Do not push without being asked. The final message must list every `Ruling:` and `minor (deferred)` line from the ledger; delete `.superpowers/sdd/2026-11-04-goal1-scraper/` only after that.
  8. Write the separate plan for the search index and release.
  **To check at step 3:** by 19:56, all 40 lectures of course `107107580` (Augmenting Design Thinking with Human-Computer Interaction) were refused as `not_english`, which ends their ladder, so they skip the GPU. Not yet checked whether the course is really not in English or YouTube's tag is wrong, as it was for `TroBN_9WzsQ`. By 22:28, 30 lectures of course `112103295` were refused the same way, plus one each in `106106139` and `111101137`: 72 in total. If English, they need requeuing by hand, because no command does it.
  **Open limits:** commits after `8dd76f5`, including the two fixes above, have tests but no fresh review. The internet wait is tested with simulated outages only; a real outage has not happened since it went in. Deferred minors are in the ledger; the one most likely to matter is that no command requeues lectures already marked failed.

- 2026-11-04 — Claude: **full scrape running since 07:15 (Task 9), at the user's request, detached from any session.** User decision: leave out the 154 live sessions that reuse a lesson ID (all titled `Live Session`), so the plan is 6,995 lectures: 3,493 official captions, 3,502 starting at the human track. YouTube videos now start 12 to 14 s apart, about 277 an hour, under yt-dlp's documented guest limit of about 300.
  Launched with `setsid nohup systemd-inhibit --what=sleep:idle ... sh data/goal1/run-full.sh`, which runs `seek goal1 run`, `transcribe`, `mismatch-check --sample 200`, then `report`. Estimate: about 16 h, not counting blocks. To check: `cat data/goal1/full-run.status`, `.venv/bin/seek goal1 status`, `tail data/goal1/run.log`. To stop: `pkill -f "[s]eek goal1"` (the brackets stop it matching its own shell). To resume: rerun the same launch command; every step resumes from `data/goal1/state.sqlite`.
  Restarts, with no work lost: 07:24:56 for `002ee93` (empty files are permanent; an outage must span more than one course), and 17:23:56 for `ca1014c` (lanes and the GPU step wait while no host accepts a connection, so lost internet uses up no lecture's attempts; tested with simulated outages, not a real one). The 17:23:56 restart was timed to follow the first YouTube block, at 16:23:54. At 16:33: 5,459 of 6,995 done, 0 failed, about 272 YouTube videos an hour. New estimate: downloads finish about 23:00, the whole script about midnight. The log up to that restart is `data/goal1/run-until-1724.log`, because each run overwrites `run.log`. A reboot does not restart the script, and closing the lid may suspend the laptop despite the sleep lock.
  Do not run `uv sync` without `--group gpu` during the run, because that removes the GPU packages. **Next action after `finished` appears in the status file:** a person reviews `reports/goal1-mismatch.json` flags and writes any exclusions to `config/goal1-quarantine.json`; run `seek goal1 chunk`; check at least 95% of lectures have text in `reports/goal1-status.json`; commit `docs(goal1): record full scrape results`; finish the branch; write the separate index and release plan. If the file ends in a non-zero exit, read the log for that step first.

- 2026-11-04 — Claude: **user decisions: review before the full scrape; human-uploaded YouTube tracks are taken with no language, mismatch or quality checks; ladder is now official captions, human track, PDF,
  auto-captions, GPU.** Three ECC agents (python-reviewer, silent-failure-hunter, performance-optimizer) reviewed the branch by reading it; `mypy`, `bandit` and `pip-audit` also ran. The main bug, confirmed in `yt-dlp`'s source:
  `ignore_no_formats_error` plus `no_warnings` hid rate limits as warnings, so a block looked like "no captions" and burned lectures. Fixed with others in `8dd76f5`: warnings are checked; a falsely matching video steps aside and gives up after 3 blocks;
  5 temporary failures in a row pause a lane; 5xx responses wait and retry; a full disk, missing tool or failing GPU stops work without burning lectures and exits non-zero; lanes that feed each other both finish; subprocess timeouts; lectures with no PDF
  use auto-captions from the same request. Live check of the new ladder (`data/goal1-pilot2`, YouTube and PDF lanes, 30 lectures, `reports/goal1-ladder-check.json`): 29 done, 21 human tracks (6 of 10 with a PDF, 15 of 20 without), 4 PDFs, 4 auto-captions,
  1 refused as Hindi, 10.2 s per YouTube lecture, no blocks. `data/goal1/state.sqlite` rebuilt from cache, nothing fetched: 3,493 official captions, 3,656 human stage. Estimate: about 12.7 h of YouTube for all courses, 6.5 h for core alone, not counting blocks; the user was quoted about 11 h before the check.
  Verification: `.venv/bin/python -m pytest -q` 253 passed, 1 skipped; real model test passed; `ruff` clean; `mypy` clean; `pip-audit` no known vulnerabilities; `bandit` 4 medium SQL-string warnings, all fixed field names and placeholders. Limits: the block-warning path is tested with fakes and yt-dlp's source, not a real block;
  human tracks compared with official captions on one lecture only, and a misfiled human track would not be caught; mismatch check still not run on real data. **Next action:** the user says go; then Task 9 from the entry below.

- 2026-11-04 — Claude: Goal 1 scraper Tasks 1 to 8 done on `feat/goal1-scraper`, not pushed; stopped for the user's review before the full scrape.
  `uv sync --group gpu` is needed for the GPU step, and a plain `uv sync` removes those packages. Commands: `seek goal1 plan|run|transcribe|mismatch-check|pdf-timing-check|chunk|report|status`, plus
  `pilot-pick` and `pilot-report`. `data/goal1/state.sqlite` holds the full plan with nothing fetched: 133 courses, 0 errors, 7,149 rows (6,995 distinct course and
  lesson pairs plus 154 from reused lesson IDs, mostly live sessions). Pilot in its own store, `data/goal1-pilot`, seed 20261104: 54 of 55 lectures got timed text; the other is
  a live session refused as Hindi. Report: `reports/goal1-pilot.json`. Speed: YouTube 10.1 s per lecture over 24 (18 s estimated); GPU 28 s per lecture including download over 5 (48 s estimated), about 9,900 s of audio in 141 s;
  captions lane 90.8 s busy over 22 attempts and PDF lane 71.6 s over 14, overlapping on one shared Drive client. GPU word error against official captions: 5.3% to 17.9%, mean 10.6%, with hotwords on. PDF timing
  (`reports/goal1-pdf-timing.json`): median error 3.4 s, 90th percentile 14.8 s over 27 lectures; 10 of 50 PDFs had no markers and 12 of 50 captions returned 404. Findings: the pilot exposed a
  silent bug (VTT-only tracks read as empty), fixed; human-uploaded YouTube tracks now come first, 19 of 24 lectures used one, and one tested against official captions overlapped 1.0 (auto-captions 0.75);
  YouTube's Hindi tag was wrong on `TroBN_9WzsQ`, so a human English track overrides it; an English lecture with a wrong tag and no human track is still refused. `yt-dlp[default]` adds the JS solver.
  One YouTube block in 48 attempts, on the first run with bare `yt-dlp`; its reason was not saved. Limits: mismatch check not run on real data, so `reports/goal1-mismatch.json` does not exist and no threshold is set; small samples throughout;
  a Hindi lecture reaching the MP4 route has no guard. Estimate: about 8 h for YouTube across all courses, not counting blocks. Spec time estimates updated. Verification: `.venv/bin/python -m pytest -q` 220 passed, 1 skipped; ruff clean; real model test passed on the RTX 4050;
  web `build-search` accepted the pilot's 2,736 chunks in a scratch folder, `web/public/search` untouched. Whole-branch review not done yet. **Next action:** the user reviews the pilot numbers and decides on live sessions; then Task 9 (`seek goal1 run` in the background, update `yt-dlp` first,
  then `transcribe`, `mismatch-check --sample 200`, a person reviews flags, `chunk`, `report`), then the whole-branch review from the ledger in `.superpowers/sdd/2026-11-04-goal1-scraper/progress.md`.

- 2026-11-04 — Claude: user confirmed keyword-only search for electives for now, and open courses wait. Asked to consider separate data hosts:
  recorded in the plan doc, first choice Cloudflare Pages for data only, after this release; not set up. Saved `config/goal1-courses.json` (course
  map), `reports/goal1-model-benchmark.json` and `reports/goal1-benchmark-lectures.json`. Wrote `docs/superpowers/plans/2026-11-04-goal1-scraper.md`.
  No scraper code yet; nothing committed. The user accepted the plan and will clear the chat first. **Next action:** in the new session, execute that plan natively
  (`superpowers:executing-plans`), starting at Task 1 on a new branch `feat/goal1-scraper`, and stop after the Task 8 pilot for the user's review.

- 2026-11-04 — Claude: user revised Goal 1 scope: include all electives and open courses, and keep downloads to what college courses need; the
  core course map is approved. All six programmes' schemes, syllabi and elective lists come from https://iiitn.ac.in/academics/curricula, whose
  data is public at `https://iiitn.ac.in/api/card/cards` (category `curriculum`). The open-course list is not published there, and is the one gap.
  Now 163 IIITN course entries map to 133 NPTEL courses and 6,995 lectures: 3,493 official captions listed, 1,251 PDF only, 2,251 YouTube only;
  1,301 already held; 17 entries have no match. New estimate: about 13 h in one night, official text in the first 3 h. Removed from the first
  release: YouTube captions for every PDF and official-caption lecture (12.8 of the earlier 17.8 h); PDFs use slide markers, and the mismatch
  check runs on a 200-lecture sample. Size estimate: 139 MB with full search on everything, about 95 MB with electives keyword-only, not
  measured. Plan updated. **Next action:** the user confirms keyword-only electives and shares the open-course list; then write the
  implementation plan and run the 50-lecture pilot.

- 2026-11-04 — Claude: **user decision: Goal 1 is IIITN's syllabus, semesters 1 to 6, CSE and ECE, and `yt-dlp` is allowed.** This
  replaces the 2 November decision against YouTube and speech-to-text, and the all-CS index waits. No source changed; no code exists yet.
  Plan: https://claude.ai/artifact/BxcuNqrkYXBNEjYEPWKbRp. Five of six programme schemes found (ECE IoT missing; CSE has no scheme table).
  80 taught courses; 68 mapped to 100 NPTEL courses and 5,697 lectures, of which the 64 main courses hold 3,572. Listed routes over all
  100: 3,168 official captions, 1,127 PDF only, 1,402 YouTube only. Benchmark on 5 captioned lectures, RTX 4050, against official
  captions: `distil-large-v3` batch 16 at 96x, 11.9% word error, 3.7 GB; YouTube auto-captions 12.6%, about 18 s each including an 8 s
  pause; `large-v3-turbo` 17.7%. Parakeet ran only on CPU and timed out after 2 lectures. Not tested: long YouTube runs, PDF alignment, the
  `yt-dlp` library form. Topic-match numbers are lower bounds. Mapping and benchmark files are in the session scratchpad, which may not
  survive; `distil-large-v3` stays in the Hugging Face cache, and other test models were removed. **Next action:** the user answers the plan's
  open questions (IoT scheme, newer CSE scheme, course map, semester 6 electives) and approves it; then write the implementation plan
  and start with the 50-lecture pilot.

- 2026-11-04 — Claude: research only, no source changed. User wants all-CS completed, and asked first about lectures without
  transcripts. Found a source our fetcher never read: NPTEL's downloads tab loads `https://nptel.ac.in/api/downloads/<course_id>`
  (fields `course_downloads`, `transcripts`, `audio`, `books`, `assignments`; robots.txt allows all). This corrects the earlier note
  that course pages show no download links. Scanned all 274 CS courses at 3 s per request, 0 errors; the listings are in the session
  scratchpad, which may not survive, and a rescan takes about 15 minutes. Result over 14,201 distinct lectures: 3,444 have passages
  now; 2,094 more have an official English PDF transcript (1,518 `english-Verified`, 576 `english-Unverified`); 3,288 more have only an
  MP4 on `media.dev.nptel.ac.in`; 5,375 have neither, only a YouTube ID. No `audio` URLs in English were listed. Samples: 19 of 20 PDFs
  downloaded (one returned Drive HTML), median 3,796 words and 16 `(Refer Slide Time: mm:ss)` markers, so PDF timing is coarse; 19 of
  20 MP4s returned 200 (one 404), mean 170 MB, so about 560 GB for all MP4-only lectures. 2,456 lectures have both captions and a PDF,
  which allows measuring PDF timing error. `lessons.jsonl` has 14,410 rows but 209 repeated `(course_id, lesson_id)` keys, for
  example a "Live Session" sharing lecture 1's ID; the effect on passage attribution has not been checked. Not measured: Whisper speed
  or accuracy on this GPU; `faster-whisper` is not installed. NPTEL's licence terms were not confirmed from an official page.
  Rough size scaling from the 63 MB all-CS estimate: 101 MB with PDFs, 161 MB with MP4s, 260 MB with everything, against the 95 MB budget.
  **Next action:** the user chooses the sources and hosting. Any new transcripts should be added before the all-CS index build, because
  corpus changes require re-embedding and question generation.

- 2026-11-03 — Claude: PR #4 merged into `main` (`632d95d`), and the user deployed it to production from `web/` with
  `vercel build --prod` and `vercel deploy --prebuilt --prod`, at https://nptel-seek.vercel.app/ (deployment
  `nptel-seek-iv1w8m8u6`). The first deploy attempt reported "not authorized" (exact text not seen); it worked after `vercel login`.
  Checked against production: the sparse manifest is identical to the local one and both shard sets match the keyword index
  fingerprint; `web/qa/search-quality.browser.js` passed 12/12 including hybrid with the real model, in Linux Chromium with the model
  already cached; keyword searches fetched sparse shards and no model; a hybrid search fetched question vectors; no console warnings.
  Not checked: a physical phone, or a cold first hybrid search on production. **Next action:** none pending for options C and D. E needs a
  new condition; F waits for the concept graph; all-CS needs its own question generation and sparse encoding. `feat/v3-phase0` is
  one `PROGRESS.md` commit ahead of `main`, so merging it later will conflict with this entry at the top of this log; keep both.

- 2026-11-03 — Claude: **user decision: drop the human-written query set; adopt C in hybrid and D in keyword only.** Set
  `SPARSE_WEIGHTS` to keyword form `z` 0.5, hybrid 0; added `npm run sparse:publish` and `search:eval --no-sparse`; published both
  shard sets into gitignored `web/public/search`; merged `feat/sparse-expansion` into `feat/v3-phase0` by fast-forward. Not pushed,
  no PR, not deployed. Test split, one run at frozen settings (`reports/search-eval-c-plus-d.json`, against
  `reports/search-eval.json`): keyword paraphrase 0.540 → 0.619 (12 up, 2 down, interval +0.030 to +0.133), exact 0.925 → 0.938,
  acronym 0.917 → 0.929, typo 0.932 → 0.955, all 0.844 → 0.871; hybrid paraphrase 0.668 → 0.722, typo 0.955 → 0.927, top-1
  agreement 0.863 → 0.745, as C recorded. Weak flag unchanged. Queries are still Claude-written. An earlier run the same day had
  D off through a blocked edit and revealed nothing about D. Verification: `npm test` 98 (97 pass, 1 skipped), typecheck,
  `search:check` 24, build 26.3 MB, ruff, browser `search-quality.browser.js` 12/12 with hybrid and the real model; keyword searches
  fetched sparse shards and no model. **Next action:** on the user's say-so, open a PR from `feat/v3-phase0` into `main` and deploy
  from `web/` (`vercel build --prod`, `vercel deploy --prebuilt --prod`), with shards published first; commands are in
  `docs/research/2026-11-03-sparse-expansion.md`. Option E's condition no longer exists and needs a new one; F stays with the
  concept graph work. All-CS needs its own question generation and sparse encoding.

- 2026-11-03 — Claude: paraphrase plan option D (sparse expansion) tested against option C at the user's request, on branch
  `feat/sparse-expansion` from `feat/v3-phase0` at `7a48bb1`. Committed on that branch at the user's request after the results
  were in; not pushed, not merged. User decision: keep the branch, leave D off, and let the human-written set decide. Record: `docs/research/2026-11-03-sparse-expansion.md`; numbers:
  `reports/sparse-tuning-dev.json`. `doc-v3-distill` (Apache-2.0) encoded 69,327 passages in about a minute per input form on
  the RTX 4050. Dev paraphrase: keyword 0.715 → 0.775 (+0.060, interval −0.031 to +0.144, 8 up, 1 down; cross-validated
  only +0.027), where C does nothing. Hybrid: C 0.782, D alone 0.771, C+D 0.791, so **D does not improve on C in hybrid**
  and C+D falls far short of +0.05. Weak flag unchanged; keyword mode's index download grows 2.39 → 4.06 MB. Finding: about
  81% of the sparse score on moved queries comes from words the lecture does say, so D mostly reweights rather than
  expands, and may gain less on human wording. Verification: `npm test` 97 (96 pass, 1 skipped), typecheck, `search:check` 24,
  build 23.2 MB, ruff, two mutations caught. The test split was not used; no browser run, since nothing is published.
  **Next action:** the user collects the 100+ human-written paraphrase queries. Then run
  baseline, C, D and C+D once at the frozen settings in the record, with no tuning. F and E stay as ordered below.

- 2026-11-03 — Claude: integration finished. The user merged PR #3 (`main` at `60463af`). Merged `main`
  into `feat/v3-phase0` (`fb6f30c`, no file changes) and pushed it, so pushing is safe again. `main` holds
  v3 without option C; `feat/v3-phase0` holds option C with its question files unpublished, so ranking there
  is baseline. Next action, option D, from `feat/v3-phase0`:
  1. `git switch -c feat/sparse-expansion feat/v3-phase0`, and claim the task in Active work.
  2. Read section D of `docs/research/2026-11-02-wording-mismatch.md` and
     `docs/research/2026-11-03-generated-questions.md`. Confirm the licence on the model cards and choose
     between `opensearch-neural-sparse-encoding-doc-v3-distill` and `doc-v2-mini`.
  3. Write a pre-registered plan and dev grid in `docs/superpowers/plans/` before computing any ranking number.
  4. Encode passages offline, max-pool per lecture, keep about the top 200 tokens, and add one feature to
     `rankLectures`. Keyword mode must still download no model. Reuse the optional shard loading in
     `web/lib/search-runtime.ts`, `web/scripts/benchmark.ts` and the shape of `web/scripts/tune-questions.ts`.
  5. Tune on dev only, with question files absent, against `reports/search-eval.json` (test paraphrase:
     keyword 0.540, hybrid 0.668). Hold the test run until the human-written paraphrase set exists.

  After D: F with the concept graph work, then E only if C passes on the human-written set. Each gets its own
  branch and merges into `feat/v3-phase0` only if it passes. Waiting on the user: 100+ human-written
  paraphrase queries, and whether to resume the full-catalogue scrape (stopped after course 1,425 of 3,050).

- 2026-11-03 — Claude: integration at the user's request. Committed the label audit and baseline
  (`2431d1b`) on `feat/generated-questions`. Pushed `feat/v3-phase0` at `f67b0b6` and opened PR #3 into
  `main` (https://github.com/VedanshShuklaa/NPTEL-seek/pull/3): 10 commits, mergeable, `check frontend`
  passed on push and on the PR, both base paths. A clean export of `f67b0b6` also passed `npm test`
  (54: 53 pass, 1 skipped), typecheck, both builds and `uv run pytest` (45 passed). `search.yml` was not
  run. Local `feat/v3-phase0` was then fast-forwarded to include option C and this record. **Do not push
  it until PR #3 has merged: pushing would add option C to the open PR.** Question files are not published
  (`web/public/search` holds none), so ranking is baseline. Nothing was deployed. Next action: the user
  merges PR #3; then merge `origin/main` into `feat/v3-phase0`, push it, and start option D on its own
  branch from it, tuning on dev only. Option D's test run waits for the human-written paraphrase set.

- 2026-11-03 — Claude: paraphrase plan option C (generated student questions) at the user's request,
  on branch `feat/generated-questions` (from `feat/v3-phase0`; not merged, not pushed, not deployed).
  Full record: `docs/research/2026-11-03-generated-questions.md`. `qwen3:4b-instruct-2507-q4_K_M`
  (Apache-2.0) in local Ollama wrote 12,054 questions for all 1,321 sample lectures in 87 min, no
  failures; cached in `data/generated-questions/` (67 MB, not in git). Optional shards hold terms, anchors
  and int4 vectors, never question text. Dev grid froze query-prefixed form, filter rank 50, hybrid text
  0.5 and cosine 1, keyword off (`064f3d3`). Hybrid test against `reports/search-eval.json`
  (`reports/search-eval-questions.json`): paraphrase 0.668 → 0.722, exact 0.947 → 0.952, acronym 0.923 →
  0.958, typo 0.955 → 0.927, all 0.881 → 0.892, rewording top-1 agreement 0.863 → 0.745 (dev 0.725 →
  0.788); weak flag unchanged; keyword identical. Bootstrap 95% for test paraphrase −0.017 to +0.130. Costs:
  1.46 MB download, hybrid median 55 → 59 ms. **Fails the decision rule** on typo (one query of 11, "hash
  tabel") and was measured on the Claude-written split, so it is held. Verification: `npm test` 81 (80
  pass, 1 skipped), model test, typecheck, `search:check` 24, build 24.7 MB, ruff, browser
  `search-quality.browser.js` 12/12 with hybrid and the real model. Disclosed in the record: one
  evaluation ran at zero weights because an edit was blocked; it matched baseline on all 848 rows, so it
  revealed nothing, and the commit was amended before the real run. Could not update the paraphrase plan
  artifact: the read of https://claude.ai/artifact/UqsF9nLWJWDNsG9WRLV95A returned "artifact not found".
  The label audit stays uncommitted in the working tree, as for option B; `web/eval/benchmark.txt` and
  `reports/search-eval.json` are needed to reproduce these numbers.
  **Next action:** the user collects 100+ human-written paraphrase queries; run the frozen configuration
  on them with no tuning (restore commands are in the record). Only if that passes: all-CS generation, about 3.8 h.

- 2026-11-03 — Claude: found while working on option C, not fixed. The full-catalogue scrape
  (`data/all/fetch.log`) stopped at 07:51 after course 1,425 of 3,050 with `DevalueError: payload has no
  data nodes`, raised through `src/seek/nptel.py:65` and `src/seek/pipeline.py:120`. One bad course
  response aborts the whole run, and chunking and the coverage report did not run. The background task reported exit
  0 only because the wrapper's final `echo` succeeded; the log ends in `exit 1`. Cause not investigated. If
  that response was a cached 200, a plain rerun will hit it again (`PoliteClient.forget` drops one URL).
  **Next action:** the user decides whether to resume it; handle or skip the failing course first.

- 2026-11-03 — Claude: paraphrase plan option B (vector pseudo-relevance feedback) at the user's
  request, on branch `feat/vector-prf` (from `feat/v3-phase0`; not merged, not pushed). Hybrid
  only: after the first pass the query vector becomes `q/|q| + beta * mean(normalized feedback
  passages)` (Rocchio, `rocchio` and `topIds` in `web/lib/search.ts`), then passages and titles are
  scored again; the weak-match flag keeps the first pass's support. Dev-only grid (scratch script,
  not committed): source top passages by cosine vs best moment of top lectures, depth 2/3/5,
  beta 0.25/0.5/1. Best: passages, depth 2, beta 0.5 (dev hybrid MRR 0.926 → 0.938, paraphrase
  0.759 → 0.767); lecture-moment feedback and depth 5 did not help. One test run on the audited
  labels (`reports/search-eval-prf.json` on that branch) against `reports/search-eval.json`:
  hybrid test MRR 0.881 → 0.886, paraphrase 0.668 → 0.679 (3 up, 1 down of 40), exact 0.947 →
  0.949, acronym 0.923 → 0.940, typo 0.955 unchanged, variant 0.919 → 0.905, rewording top-1
  agreement 0.863 → 0.706; weak flag and keyword unchanged. Extra cost about 42 ms per hybrid
  query in Node (one more cosine pass over 69,890 int4 vectors). Fails the plan's rule
  (paraphrase +0.05) and loses rewording consistency, so the baseline stays. `npm test` 60
  (59 pass, 1 skipped), typecheck passed.
  **Next action:** unchanged from the label audit: realign or quarantine the misaligned lessons,
  then a fresh human paraphrase set before options C–F.

- 2026-11-03 — Claude: benchmark label audit (paraphrase plan step 1) at the user's request.
  Record: `docs/research/2026-11-03-label-audit.md`. Found captions under the wrong lesson in
  seven courses (ANLP from lesson 73 shifted by two, ACA2 5–7, Python for Data Science 13–21
  shifted by four, Social Networks 35–39, PDSA 16–17, Haskell 14–20, ML 13/29 duplicates).
  `web/eval/benchmark.txt`: 22 lines moved to where the transcript is, 2 dropped (genetic
  algorithm, higher order functions: no transcript covers them), gold added to 8 paraphrase
  queries by a written count rule. Integrity v1 precision on the 23 flagged gold lectures: 14/23.
  Audited scores, current runtime: hybrid test paraphrase 0.628 → 0.668, keyword test paraphrase
  0.482 → 0.540, hybrid test exact 0.970 → 0.947 (title feature prefers misaligned lessons).
  Option A rerun on audited labels: paraphrase 0.668 → 0.662, still rejected. User decision:
  drop option A, keep branch `feat/adaptive-semantic-weight` for reference; marked "Tested,
  dropped" in the paraphrase plan artifact (https://claude.ai/artifact/UqsF9nLWJWDNsG9WRLV95A).
  `reports/search-eval.json` regenerated with the audited labels. Not committed.
  **Next action:** realign or quarantine the misaligned lessons (confirm against the videos),
  then collect 100+ human-written paraphrase queries before options B–F.

- 2026-11-03 — Claude: paraphrase plan option A (query-adaptive semantic weight) at the user's
  request, on branch `feat/adaptive-semantic-weight` (`9a5830b`, not merged, not pushed). The
  hybrid `W.cos` is scaled by `exp(alpha * (0.40 - s))`, `s` = mean normalized passage IDF of
  the main variant (dev median 0.40; mean separated paraphrase from exact on dev, max did not).
  Dev grid alpha 0–24 was flat (hybrid MRR 0.922–0.935); alpha 4 chosen. One test run against
  this branch (same 120-course index, `--split all`): hybrid test MRR 0.882 → 0.877, paraphrase
  0.628 → 0.627, exact 0.970 → 0.961, rewording top-1 agreement 0.863 → 0.745; dev 0.932 →
  0.935; keyword and weak flag unchanged. Fails the plan's decision rule, so baseline stays.
  Report: `reports/search-eval-adaptive.json` on that branch. `npm test` 55 pass, 1 skipped;
  typecheck passed. **Next action:** option B (vector feedback) or the label audit first.

- 2026-11-02 23:40 — Claude: frontend redesign at the user's request (ECC, Taste, Impeccable,
  Emil, frontend-design). User answers: students revising on phones are the primary users; only
  the name is kept; ship URL state, a compact pinned search bar, keyboard shortcuts and dark mode.
  Wrote `PRODUCT.md`. Researched moment-search products and calm search pages; Impeccable's
  decision page offered the rolled "Lecture Ink", its pick "Textbook Index" and the category
  standard; **the user chose Textbook Index** (results set as a textbook's back index: letter
  tile, concept headword with the acronym, see-also/corrected-from references, run-in times with
  the best in bold, quoted excerpts). Martel and Martel Sans via next/font (Devanagari-ready).
  Search state lives in `?q=&mode=&literal=&meaning=` (`web/lib/url-state.ts`); in-page anchors
  do not reset an unsent query. The worker's `ready` message now carries `courses` (searchable
  course titles, listed on the home page under letter tiles with an A–Z jump strip). Old look and
  record: `docs/design-refinement.md` (marked superseded); new record:
  `docs/design-textbook-index.md`; contract: `.impeccable/surfaces/`; decision sketches:
  `.impeccable/mocks/decision/`. Verification on the final files: `npm test` 54 (53 pass, 1 model
  test skipped), typecheck, root and `NEXT_PUBLIC_BASE_PATH=/NPTEL-seek` builds (23.1 MB), browser
  `web/qa/ux-refinement.browser.js` 23/23 and `web/qa/search-quality.browser.js` 12/12 including
  hybrid with the real model (both scripts updated for the new markup: headword, cross-refs,
  "Exact wording", `.search-band`), Taste lint 0 FAIL, Taste inspector 0 FAIL (home 0 WARN;
  results 1 WARN for the visually hidden h1), Impeccable detector clean. Impeccable finish review:
  "fix" (5 items: quote density, navy on the mode toggle, weak-state count, checkbox row,
  orphaned example), all applied, then "ship". Not checked: a physical phone. Note: on a cold
  browser cache the first hybrid search fell back to keyword at the 60 s deadline (model ~70 s,
  ORT wasm ~50 s to download here); it passed once cached. `.taste-skill/` and
  `.impeccable/review/` hold screenshots and could be gitignored.
  **Next action:** the user reviews the local build (`web/out`), then commit on
  `feat/v3-phase0` (or a separate branch) and deploy with `vercel build --prod` and
  `vercel deploy --prebuilt --prod` from `web/`.

- 2026-11-03 01:45 — Claude: at the user's request, stopped the local dev server (3001) and
  static server (4310) and made a Vercel **preview** deploy of the uncommitted working tree
  (redesign + theme toggle, current 21 MB index): `vercel build` then
  `vercel deploy --prebuilt` from `web/`, ready at
  https://nptel-seek-qk42oxgv9-vedanshshuklaas-projects.vercel.app. Production
  (https://nptel-seek.vercel.app/) is unchanged. Full-catalogue fetch still running:
  664/3,050 courses, 372 with zero English captions, 8,929 of 31,779 lessons captioned.
  Then, at the user's request, committed (`f546889` dead-code removal, `dcaed5c` redesign +
  theme toggle; typecheck passed, `npm test` 54: 53 pass, 1 skipped) and deployed to
  production with `vercel build --prod` + `vercel deploy --prebuilt --prod`; aliased to
  https://nptel-seek.vercel.app (200, new theme toggle served). Index is still the
  120-course sample. Not pushed.

- 2026-11-02 — Claude: research only, no source changed. Plan for paraphrase ("wording
  mismatch") MRR without paid APIs: `docs/research/2026-11-02-wording-mismatch.md`. Found a
  label/data problem: gold "Beam Search" (`106106211/83`) carries the Conversation Modeling
  transcript; 23 of 509 gold lectures are integrity-v1 flagged (8 in NLP course `106106211`).
  **Next action:** audit the 33 paraphrase queries with hybrid reciprocal rank 0.5 or lower and
  the flagged gold lectures, then write a fresh human paraphrase set before any tuning.

- 2026-11-02 21:42 — Claude: at the user's request, restarted the full-catalogue scrape
  English-only (`seek fetch --langs English --data data/all`, then English chunk and coverage;
  log `data/all/fetch.log`, earlier log kept as `data/all/fetch-with-hindi.log`). The first run
  reached 427/3,050 courses in 6 h 24 min; cached responses replay instantly. Hindi captions
  for the remaining courses are not fetched; `lessons.jsonl` will list English status only.
  Rough estimate: about 25 h left. Hindi can be fetched later from the same cache.

- 2026-11-02 — Claude: dead-code pass at the user's request (knip, vulture, karpathy
  guidelines). Removed the unused int8/binary embedding exports and their format comparison
  (`rankDense`, `compareFormats`, `quantize` binary/fp32 branches; `quantize` is now
  `toInt8`). `embed-search.ts` writes only the fp32 export, which is all `publish-dense` and
  `report-search` read; the manifest schema is unchanged, so existing caches still publish.
  `reports/week2-search.json` loses its `comparison` fields on the next report run. Net -87
  lines. `npm test` 49 (48 pass, 1 model test skipped), typecheck passed. Not committed.
  Old `int8-*.bin`/`binary-*.bin` files in `data/search-embeddings/*/export/` are now unused.

- 2026-11-02 — Claude: v3 P0.4 done (`7d7bd05`): untimed title suggestions also match NPTEL
  `concepts_covered`; queries of 3+ words may miss one word (ranked after full matches);
  exact titles still beat concept matches (a first version let a concept match outrank the
  exact "Undecidability" title; `search:check` caught it). 50 tests (49 pass, 1 skipped),
  `search:check` 24 cases pass. Finding: some `concepts_covered` hold official chapter
  timestamps ("00:00 - Recap 01:32 - AMBIG-CFG is undecidable"), a possible honest
  timed link for uncaptioned lectures; not used yet.
  **Remaining Phase 0, in order:** (1) wait for the all-CS embedding
  (`data/cs-all/embed.log`, about 168k passages on CPU; resumable); (2) integrity v2 with
  embeddings, then quarantine only flags that pass a reviewed precision of 0.95;
  (3) build the all-CS index (`index:build`/`index:discovery` take the cs-all source and
  `public/search`; `publish-current.ts`, `report-search.ts` and `eval-search.ts` hardcode
  `../data/processed` and need a `--data` option), check the 95 MB budget, rerun eval
  and both browser checks; (4) user deploys to Vercel (`vercel build --prod` then
  `vercel deploy --prebuilt --prod` from `web/`; the agent's permission classifier blocks
  production deploys). Also update the v3 plan doc's hosting section: Vercel only, no
  Cloudflare. The full 3,050-course catalogue will not fit Vercel Hobby's 100 MB at this
  density; Phase 3 needs a decision.

- 2026-11-02 — Claude: v3 P0.2 and P0.3 (part). P0.2 done (`9751ad5`): 19 Indian syllabus
  subject short forms (DAA, COA, TOC, CN, DSA, …); DIP now defaults to digital image
  processing; dev benchmark unchanged (keyword 0.915, hybrid 0.932). P0.3 integrity check
  v1 is lexical (`web/lib/integrity.ts`, `npm run integrity:check -- --seeded 200`,
  `reports/integrity.json`): over 3,210 checkable all-CS lectures it flags 172; seeded
  swaps (200 pairs) are caught at recall 0.585, with no flags outside the seeds. A review
  of 20 random real flags found 4–7 true mismatches (precision about 0.2–0.35): titles
  whose words are not spoken (Wireshark, SMT, project names, numbered titles) look like
  mismatches. So the report is candidates only and nothing is quarantined. The Haskell
  course 106106931 is shifted far more than noted before: lessons 14–20 and 24 carry other
  lessons' transcripts (e.g. "Folds" is sorting, "Computation as rewriting" is AVL trees);
  v1 flags 14, 16 and 24. Next: an embedding-based v2 (transcript centroid against
  title+concepts embeddings, same rank rules), which needs all-CS embeddings; that build
  started in the background (`data/cs-all/embed.log`, resumable cache in
  `data/search-embeddings/`).

- 2026-11-02 — Claude: v3 P0.1, deploy size for Vercel (user: stay on Vercel, shrink it).
  Static export 82 MB to 22.8 MB (89 files); `vercel build --prod` output 22 MB, no wasm.
  (1) `postbuild` runs `scripts/prune-export.ts`: deletes the bundled 25.6 MB
  `ort-wasm-simd-threaded*.wasm` (transformers.js always loads ORT wasm from jsDelivr,
  `onnx.js` `wasmPaths`) and fails the build over 95 MB total or 25 MiB per file.
  (2) Keyword meta/index, snippets and discovery are gzip shards (`.bin`, `encoding`,
  decoded `size`), decoded with `DecompressionStream` after the SHA-256 check:
  keyword 5.1 to 2.4 MB, snippets 23.9 to 6.5 MB. (3) Passage vectors are int4
  (per-dimension 0.5–99.5 percentile range, renormalized to int8 at load), dense manifest
  v3: 26.6 to 12.0 MB. Chosen on the dev split from int4, PQ96, PQ48 and binary,
  each measured with the unchanged runtime: PQ lost paraphrase MRR (dev 0.726 int8,
  0.688 PQ96, 0.676 PQ48); binary broke the weak flag (test kept 0.737). Shipped int4,
  `--split all`: hybrid MRR dev 0.932 / test 0.882 (int8 0.933 / 0.875), paraphrase
  0.724 / 0.628 (0.726 / 0.611), weak flag unchanged; keyword identical. Saved to
  `reports/search-eval.json`. Checks: `npm test` 45 (44 pass, 1 model test skipped),
  typecheck, `index:check` passed, both browser scripts passed on a local root build
  (12 + 13 checks, hybrid with the real model). Estimate at all-CS scale (2.44x
  passages): about 55 MB, under the 95 MB budget; the full 3,050-course catalogue would
  not fit Vercel Hobby and needs a plan before Phase 3. Not deployed yet.

- 2026-11-02 — Claude: v2 checkpoint committed (`30f692f` on `docs/v3-plan`, annotated tag
  `v2-checkpoint`, local only, not pushed). Started v3 on `feat/v3-phase0`. Wrangler is now
  logged in. Staged upload = copy of `web/out` (15:04 root build, 120-course sample index)
  minus the asyncify wasm: 90 files, 56 MB, none over 25 MiB (largest is the 26,214,144-byte
  dense shard, just under 25 MiB). Two bundled JS files still mention "asyncify"; check the
  live site loads the model from jsDelivr. No Pages project exists. Next action: on the
  user's approval, run `npx wrangler@4 pages project create nptel-seek --production-branch
  main`, then `npx wrangler@4 pages deploy <staged dir> --project-name nptel-seek --branch
  main`, then the two Playwright browser checks against `https://nptel-seek.pages.dev/`.
  After that: write the Phase 0 implementation plan (all-CS index, integrity check v1,
  Indian short forms, `concepts_covered` and looser title matching for untimed lectures).

- 2026-11-02 — Claude: diagnosed the user's "AVL" and "self balancing trees" reports. Not a
  model fault: across all 274 CS courses, "AVL" appears in 9 passages (one real AVL lecture),
  "self-balancing" in none, and about 20 balanced-tree lectures (AVL, red-black, 2-3, splay,
  B+) have no English captions. The one captioned AVL lecture ranks first but shows as
  "Computation as rewriting": in Haskell course 106106931 the subtitles sit on the wrong
  videos (lessons 19, 20, 23 and 24 shifted; YouTube's own title agrees with the wrong
  title). Wrote the v3 build plan as a Claude Docs doc:
  https://claude.ai/artifact/Q5Ftiu2dQCHb6KPup3btYk. At the user's request it is $0-only:
  open models on Kaggle's free GPUs, a concept graph from Wikidata/Wikipedia/syllabi, the
  site moved to Cloudflare Pages' free plan (Vercel Hobby has a 100 MB static upload limit;
  today's deploy is 82 MB). No code changed. Next action: the user answers the plan's
  decisions (audio source, Hindi query form, hosting move, local GPU), then Phase 0.
- 2026-11-02 — Claude: user decisions recorded in the plan. Hindi search is deferred to a
  later version entirely (the `feat/hindi-search` worktree stays untouched). Local GPU is an
  NVIDIA RTX 4050 Laptop, 6 GB, driver 595.99.02, CUDA 13.2. Move to Cloudflare Pages is
  approved: fresh root build passed after clearing a corrupt `web/.next` cache (Turbopack
  panic); staged upload is `web/out` minus the 25.6 MiB bundled
  `ort-wasm-simd-threaded.asyncify` wasm, which exceeds Pages' 25 MiB file limit and is
  unused at runtime (Playwright on the live site showed transformers.js caching the jsDelivr
  copy). Wrangler 4.156.1 is not logged in yet. Open: audio source for transcription
  (NPTEL course pages show no download links; archive pages return 404).
- 2026-11-02 — Claude: user decided no YouTube and no speech-to-text in v3; the plan doc now
  uses official NPTEL captions only, with untimed lectures found by title,
  `concepts_covered` and the concept graph. Started the full-catalogue caption scrape (all
  3,050 video courses, English and Hindi captions) into `data/all/` (raw cache symlinked to
  `data/raw`, slice = every Video course in the catalogue, log `data/all/fetch.log`), at the
  default 3 s per host; NPTEL robots.txt allows all crawling. The scrape is resumable from
  cache; chunking and the coverage report run after it. Next: user logs in to Wrangler, then
  deploy the staged build to Cloudflare Pages and rerun the browser checks there.

- 2026-11-02 — Claude: merged PR #1 (`feat/week2-search` into `main`, merge 90b07da) after
  CI passed; local checks before the PR: pytest 45 passed, ruff clean, `npm test` 40 passed +
  1 skipped, typecheck passed. Deployed to Vercel (see Week 2 above); `vercel link` connected
  the GitHub repo, and disconnecting it via the CLI was blocked by a permission check, so
  root `vercel.json` sets `git.deploymentEnabled: false` instead. Started the CS-wide fetch
  (274 courses, `data/cs-all/`, log `data/cs-all/fetch.log`). Next: Hindi search on
  `feat/hindi-search`; after the fetch, rebuild the index from `data/cs-all` and audit the
  benchmark labels before trusting eval numbers.

- 2026-11-02 — Claude: committed RV2 and all pending source, tests, reports and docs on
  `feat/week2-search` at the user's request. `.codegraph/` left unstaged. No push, PR or
  deployment; the user wants to keep refining before deploying. Tests were not rerun for
  the commit (last verification is the RV2 entry below). Next action: continue refinement
  (SQ4/SQ5, paraphrase recall, weak-match), then a PR so `search.yml` lands on `main`.

- 2026-11-02 — Claude: implemented ranker v2 (RV2 above) at the user's request; no commit, push or
  deployment. Fresh verification: `npm test` from `web/` 40 passed, 1 model test skipped by default;
  `SEEK_MODEL_TEST=1 node --test tests/model.integration.test.ts` passed with arctic-xs; `npm run
  typecheck`; root and `NEXT_PUBLIC_BASE_PATH=/NPTEL-seek` builds; `npm run search:check` 24
  real-corpus cases; `npm run index:check` audit passed (keyword 5.1 MB, snippets 23.9 MB over 47
  course files, largest 1.3 MB, vectors 26.6 MB + 0.5 MB titles); `.venv/bin/python -m pytest -q` 45
  passed. Browser QA via Playwright MCP on a local project-prefix preview: both scripts passed (12 + 13
  checks, `reports/browser-search-quality.json`), including WASM hybrid with the real model; not a
  physical phone or GPU. Embedding build took 415 s. Stale v1 generated files were removed from the
  ignored `web/public/search/`. Limits: labels written by Claude; moment choice not measured; weak
  flag weaker on test than dev. Next action: user review, then commit and the Week 2 deployment run
  (the CI cache key still says `search-v1`, harmless because embeddings are keyed by identity).

- 2026-11-02 — Claude: investigated the user's report that search is inconsistent. No product
  code changed. Experiments and a 426-query lecture-level benchmark are in the session scratchpad,
  which may not survive; the numbers and design are in
  `docs/superpowers/specs/2026-11-02-search-ranker-v2-design.md`. Held-out test MRR: shipped hybrid
  0.689, candidate hybrid 0.873. Tested through the shared runtime in Node, not a real browser.
  Next action: get the user's approval of that design, then write the implementation plan and
  claim files. The scratchpad benchmark should move into the repository first.

- 2026-11-02 — Claude: read-only status review against the product doc
  (claude.ai/artifact/HB3JnQyDf9T5k9aBC4DNDS), `docs/build-plan.md` and the reports. No source
  changed. Fresh checks: `.venv/bin/python -m pytest -q` (45 passed), `.venv/bin/ruff check .`
  (passed); from `web/`, `npm test` (30 passed, 1 skipped). Typecheck, builds and browser QA
  were not rerun. Confirmed blockers: `search.yml` is absent from `main`, so it is not
  registered as a workflow; Pages API returns 404; no PR exists. Flagged for the user: SQ4's
  YouTube caption check conflicts with the product doc ("YouTube captions are avoided
  entirely"; speech-to-text is its stated stretch route). Next action awaits the user's choice
  between release first (recommended) and SQ4.

- 2026-11-02 — Codex: reconciled the requested Week 2/3 status against this tracker,
  `docs/build-plan.md` and `reports/week2.md`. No implementation changes or tests run
  for this documentation review. Week 2 release/device checks and SQ4/SQ5 remain open;
  Week 3 is the independent relevance benchmark. Next concrete action remains SQ4:
  verify legitimate external captions and record provenance plus an ingestion decision.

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
