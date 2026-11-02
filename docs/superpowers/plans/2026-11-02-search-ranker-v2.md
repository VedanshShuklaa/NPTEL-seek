# Search Ranker v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the shipped passage-level BM25 + RRF search with the v2 lecture ranker: one shared
stemming analyzer, a query plan with typo and acronym handling, a compact v2 index, contextual
arctic-xs embeddings, one row per lecture and an honest weak-match flag, all measured by an
in-repository benchmark.

**Architecture:** Ranking lives in `web/lib` and runs unchanged in the browser worker and in Node
through `SearchRuntime`. Build scripts in `web/scripts` filter the saved corpus, write a binary
keyword index, per-course snippet shards and int8 passage and title vectors. `npm run search:eval`
scores the runtime at lecture level on a fixed dev/test benchmark.

**Tech Stack:** TypeScript on Node 24 (`node --test`), Next.js 16 static export,
`@huggingface/transformers` 4 (ONNX on CPU, WASM or WebGPU).

**Spec:** `docs/superpowers/specs/2026-11-02-search-ranker-v2-design.md`. Prototype code that produced
the spec's numbers is in an earlier session scratchpad (`.../a006da0d-.../scratchpad/exp`) and may
disappear; this plan copies every value it needs.

## Global Constraints

- Free and static: no server, no API keys, no new runtime dependencies.
- Model: `Snowflake/snowflake-arctic-embed-xs`, revision `d8c86521100d3556476a063fc2342036d45c106f`,
  `q8`, CLS pooling, normalized, 384 dimensions, query prefix
  `Represent this sentence for searching relevant passages: `.
- Passage embedding text `course. lecture title. text`; lecture title vector text `title. course`
  (course alone when the cleaned title is empty).
- Lecture score, weights fixed by the spec (prototype `x14`):
  `1·lexMax + 0.3·lexTop3 + 2·title + 1·course + 0.1·density`, plus in hybrid
  `1.5·max(0, z(cosMax) − 2)/10 + 0.5·max(0, z(titleCos) − 2)/10`, z-scored per query.
- Never tune weights on the test split. Weak-match thresholds come from dev only: the 5th
  percentile of answerable dev queries' support, per mode.
- No invented timestamps. Metadata-only lectures stay untimed. The original wording stays
  selectable. No confidence number is shown to users.
- `data/processed/chunks_en.jsonl` is unchanged. Build drops windows under 8 words, under
  0.25 words per second, and exact duplicates (case and whitespace folded).
- Snippets stay at most 280 characters. Every public file is content-addressed, SHA-256 checked
  and at most 25 MiB.
- Commit only when the user asks (session rule); steps below say "checkpoint" instead.
- Out of scope: Hindi, scaling, new transcript sources, public release.

## Review Focus

1. Queries that analyze to nothing (`what is the`, `???`, `the and of`): empty result, no crash,
   no model download. Test in Task 6.
2. A glossary acronym that is rare or absent in transcripts (`amat`, `garch`) must reach the
   glossary, not be typo-corrected into another word first. Test in Task 5.
3. A lecture ranked only by its title or course: its best moment is the lecture's first window,
   never a random window. Test in Task 6.
4. Hybrid load failure or timeout: keyword results stay grouped by lecture, the notice says
   keyword, and weak uses the keyword threshold. Test in Task 6.
5. A damaged snippet shard for one course fails with the integrity error the UI already retries,
   not rows without text. Test in Task 4.

---

### Task 1: Benchmark and evaluation harness, shipped baseline

**Files:**
- Create: `web/eval/benchmark.txt` (copy of prototype `benchmark.txt`, 426 queries, unchanged)
- Create: `web/scripts/eval-search.ts`
- Modify: `web/package.json` (add `"search:eval": "node scripts/eval-search.ts"`)
- Output: `reports/search-eval-baseline.json`

**Interfaces:**
- Produces: `npm run search:eval -- [--split dev|test|all] [--out <file>]`. Default split `dev`,
  default output `../reports/search-eval.json`. Runs `SearchRuntime.search()` in both modes with the
  cached model offline, so it measures exactly what the browser runs.
- Benchmark line format `type|group|query|gold`, gold `CODE:lesson,lesson;CODE:...`. Split is
  `dev` when `parseInt(sha256("seek-bench-1:" + (group || query)).slice(0, 8), 16)` is odd.
  Course codes map to IDs with the prototype `CODES` table (47 entries), copied into the script.

- [ ] **Step 1:** Copy the benchmark; write the harness: per query, lecture ranking = unique lecture
  IDs of `results` in order (v1 passage IDs `en-<course>-<lesson>-<ms>`, v2 `lecture` field), first
  10. Metrics per query: reciprocal rank@10, correct first, in top 10, nDCG@10. Aggregate overall,
  per type (`exact para acro typo var stop`) and top-1 agreement plus top-5 Jaccard across variant
  groups. When results carry `support`/`weak`, also report AUROC (answerable vs `oos`), the dev
  5th-percentile threshold and kept/flagged rates at the shipped thresholds.
- [ ] **Step 2:** Run on the shipped v1 runtime: `npm run search:eval -- --split all --out
  ../reports/search-eval-baseline.json`. Expected: test hybrid MRR within ±0.02 of 0.689 and test
  keyword within ±0.02 of 0.663 (v1 shows 20 passages, the prototype read 100, so top-10 can be
  a little lower). Remove the v1 ID fallback after v2 lands.
- [ ] **Step 3:** Checkpoint.

### Task 2: Shared analyzer

**Files:**
- Create: `web/lib/porter2.ts`, `web/lib/analyzer.ts`, `web/lib/compounds.ts`
- Test: `web/tests/analyzer.test.ts`

**Interfaces:**
- Produces: `stem(word: string): string`; `words(text: string): string[]` (lowercase, strip
  possessive `'s`, tokens `[a-z0-9]+(\+\+|#)?`); `canon(word: string): string` (misspelling list,
  then UK→US fold, then Porter2 for purely alphabetic words; memoized); `analyze(text: string):
  string[]` (canon of non-stopwords plus one canon compound token per adjacent surface pair found
  in `COMPOUNDS`, repeats kept for term frequency); `isStopword(word)`; `fixText(text)`;
  `cleanTitle(title)`.

- [ ] **Step 1: Failing tests.**
  `stem`: `running→run`, `trees→tree`, `generalization→general`, `undecidability` and
  `undecidable→undecid`, Snowball references `caresses→caress`, `ponies→poni`, `agreed→agre`,
  `dying→die`, `skies→sky`, `knightly→knight`.
  `canon`: `normalisation`, `normalization`, `normalize` equal; `colour` equals `color`;
  `djikstra` equals `dijkstra`; `c++` and `l1` unchanged.
  `analyze("or gate")` and `analyze("and gate")` differ; `analyze("for loop")` contains a compound
  token; `analyze("quick sort")` and `analyze("quicksort")` share a token; `analyze("the and of")`
  is `[]`.
  `cleanTitle("Lecture 12: Bitcoinâ€‹ Basics (contd.)") === "Bitcoin Basics"`;
  `cleanTitle("Lecture 7") === ""`; `fixText` repairs `â€™` to `'`.
- [ ] **Step 2:** Run `node --test tests/analyzer.test.ts`; expect failures (missing module).
- [ ] **Step 3:** Port the prototype stemmer and analyzer. Stopwords: the shipped list. Misspellings:
  prototype `TERM_VARIANTS` (13 entries). UK map: prototype `UK` list. `-ise` fold: replace
  `^(.{3,})is(e|es|ed|er|ers|ing|ation|ations|able)$` with `iz` only when the root is in a reviewed
  list (prototype roots, plus roots whose `-iz-` form occurs in the corpus, minus caption noise such
  as `vocal` and `cru`). The prototype checked the corpus vocabulary at run time; a fixed list keeps
  index and query analysis identical without shipping that vocabulary. `COMPOUNDS`: the 397
  reviewed pairs from prototype `compounds.json`.
- [ ] **Step 4:** Tests pass. Checkpoint.

### Task 3: Corpus preparation and contextual embeddings

**Files:**
- Create: `web/scripts/corpus.ts`
- Modify: `web/lib/embedding.ts` (config), `web/scripts/embed-search.ts`,
  `web/scripts/embedding-cache.ts` (identity type), `web/tests/embedding.test.ts`
- Test: `web/tests/corpus.test.ts`

**Interfaces:**
- Consumes: `fixText`, `cleanTitle` (Task 2).
- Produces: `prepareCorpus(rows: Passage[]): { rows: Passage[]; dropped: { short: number; slow:
  number; duplicate: number } }` (source order kept); `passageText(row): string`;
  `titleText(row): string`; `lectureKey(row): string` (`course_id/lesson_id`).
  `EMBEDDING_CONFIG` gains `passageText: "course. lecture title. text"` so cached vectors from
  another template are rejected. Embed export adds `titles-int8.bin` (lectures in first-appearance
  order) next to the passage shards; its build manifest lists `lectureKeys`.

- [ ] **Step 1: Failing tests.** A 7-word window, a 10-word window over 60 s, and a repeat that
  differs only in case/spacing are dropped; counts reported; order kept.
  `passageText` of course `Data Structures`, title `Lecture 50: Binary Search Trees`, text `t` is
  `Data Structures. Binary Search Trees. t`; with title `Lecture 3` it is `Data Structures. t`.
  `titleText` gives `Binary Search Trees. Data Structures`. Config test: model, revision and prefix
  as in Global Constraints.
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement, then point `embed-search.ts` at prepared rows, embed `passageText`, then
  embed one `titleText` per lecture and export it as int8.
- [ ] **Step 4:** Tests pass. Start the full build in the background:
  `npm run index:embed` (downloads the pinned model once; about 30 minutes on this machine).
  Checkpoint.

### Task 4: Index format v2

**Files:**
- Modify: `web/lib/search.ts`, `web/scripts/search-artifacts.ts`, `web/scripts/build-search.ts`,
  `web/scripts/dense-artifacts.ts`, `web/scripts/publish-current.ts`, `web/scripts/build-discovery.ts`,
  `web/scripts/report-search.ts`
- Test: `web/tests/search.test.ts`, `web/tests/artifacts.test.ts`, `web/tests/dense-artifacts.test.ts`,
  `web/tests/discovery.test.ts`

**Interfaces:**
- Consumes: `analyze`, `words`, `fixText` (Task 2); `prepareCorpus` (Task 3).
- Produces in `lib/search.ts`: `encodePostings(pairs: number[]): Uint8Array` (ascending doc gaps and
  term frequencies as LEB128 varints); `class KeywordIndex` built from `{count, averageLength,
  lengths: Uint16Array, lectureOf: Uint16Array, terms: string[], df: number[], offsets: number[],
  postings: Uint8Array}` with `df(term)` and `postings(term): Int32Array` (`[id, tf, ...]`, decoded
  on demand); `cosines(query: Float32Array, values: Int8Array, dimensions: number): Float32Array`.
  Remove `tokenize`, `buildBM25`, `rankBM25`, `fuseRanks` once nothing uses them.
- Manifest v2 (`manifest.json`): `{version: 2, fingerprint, documents, lectures, averageLength,
  attribution, meta: Shard, index: Shard, snippets: Shard[]}`. `fingerprint` is
  `sha256(JSON.stringify(preparedRows))`. `meta` JSON: `{courses: {id, title}[], lectures: {course,
  lesson, title, youtube}[], terms, df, offsets, vocabulary: [word, df][]}` (vocabulary: alphabetic
  surface words, length ≥ 3, document frequency ≥ 10). `index` binary: `Uint16 lectureOf[N]`,
  `Uint16 lengths[N]`, then postings (little-endian). One snippet shard per course, a contiguous
  passage range: `{id, start, end, snippet}[]`.
- Dense manifest v2: `{version: 2, fingerprint, documents, lectures, dimensions: 384, format: "int8",
  config, shards: Shard[], titles: Shard}`; publish rejects stale fingerprints, sampled builds, other
  configs and passage or lecture order mismatches.
- `loadArtifacts(folder)` returns `{manifest, meta, index: KeywordIndex, snippets}` for scripts.

- [ ] **Step 1: Failing tests.** Varint round trip including gaps ≥ 128 and 16,384. Build three
  lectures, reload: postings for `cach` list the right passages, `lectureOf` and lengths match, every
  file verifies size and SHA-256 within a small cap, snippets ≤ 280 and full text absent, a lecture
  table entry per lecture, one snippet shard per course. Damaged snippet shard: load rejects with
  `/checksum|integrity/`. Courses interleaved in source: build throws. Existing duplicate-ID, timing,
  empty-corpus, fingerprint and failed-rebuild tests keep their meaning. Dense publish: matching
  build accepted; stale fingerprint, sample, damaged bytes and wrong title count rejected. Discovery:
  accepts a v2 index manifest; `findLectures(data, ["undecidable"])` now finds the Undecidability
  titles (shared analyzer).
- [ ] **Step 2:** Run; expect failures.
- [ ] **Step 3:** Implement; switch `findLectures` to `analyze(cleanTitle(...))` and
  `analyze(fixText(course))`; `report-search.ts` audits snippets against prepared rows and records
  sizes in `reports/week2-search.json`.
- [ ] **Step 4:** Tests pass. `npm run index:build && npm run index:discovery`. Checkpoint.

### Task 5: Query plan v2

**Files:**
- Create: `web/lib/glossary.ts` (prototype glossary, reviewed by hand)
- Modify: `web/lib/query.ts`
- Test: `web/tests/query.test.ts`

**Interfaces:**
- Consumes: `words`, `analyze`, `canon`, `isStopword` (Task 2).
- Produces:
  `type Variant = {text: string; weight: number; expansion?: string[]}`;
  `type Correction = {from: string; to: string}`;
  `type QueryPlan = {query, text, variants: Variant[], denseQuery, corrections: Correction[],
  interpretations: Interpretation[]}` (`Interpretation` unchanged);
  `stripQuestion(query): string`;
  `class Speller(vocabulary: [string, number][], df: (term: string) => number)` with
  `correct(word): {to: string; replace: boolean} | null`;
  `planQuery(query, options?: QueryOptions, speller?: Speller): QueryPlan`.
- Prototype rules to keep: strip leading question wording and trailing `work|works|mean|...`
  (fallback to the original if nothing meaningful remains). Speller ignores words under 4
  letters, stopwords and glossary keys; skips words whose stem has df ≥ 40; edit distance ≤ 1
  for ≤ 5 letters (same first and last letter, not shorter, same second letter at equal length),
  else ≤ 2 (first letter may differ only at distance 1); candidate df ≥ max(10, 20 × own df);
  nearest wins, then higher df. `replace` when the stem has df 0, otherwise the corrected text is
  added as a variant. Variants: with acronyms `[{expanded, 1, expansion}, {text, 0.8}]`, else
  `[{text, alt ? 0.6 : 1}]`; plus `{alt, 1}` when a non-replacing correction exists. Plural acronym
  `bsts` maps to `bst`. `BST` with `clock|clocks|skew|vlsi|synthesis|bounded` takes the bounded
  skew tree meaning unless `meaning` overrides. `literal` returns the query untouched as one variant.

- [ ] **Step 1: Failing tests.** `BST`, `bst`, `Bst` expand to binary search tree with the
  alternative offered; `BST clock synthesis` picks bounded skew tree; `meaning` overrides both
  ways; literal gives one variant and no interpretations. `what is a binary search tree?` and
  `how does quicksort work` strip to the topic; `what is the` stays as typed. With a vocabulary
  containing `dijkstra` (df 50) and index df 0 for `dijkstr`, `djikstra` corrects and replaces;
  `djkstra` too. `amat` with df 0 is not corrected and expands. Unknown `XQZ`, `bstar`,
  `abstention` get no interpretation and no correction. Expansion terms are listed in `expansion`.
- [ ] **Step 2:** Run; expect failures. **Step 3:** Implement. **Step 4:** Pass. Checkpoint.

### Task 6: Lecture ranker and runtime v2

**Files:**
- Create: `web/lib/rank.ts`
- Modify: `web/lib/search-runtime.ts`, `web/lib/search-worker.ts` (types only if needed),
  `web/scripts/query-search.ts`, `web/scripts/check-search-quality.ts`
- Test: `web/tests/rank.test.ts`, `web/tests/runtime.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 4, 5.
- Produces in `lib/rank.ts`: `type Catalog = {index: KeywordIndex; lectures: {course: number; terms:
  Set<string>}[]; courses: {terms: Set<string>}[]}`; `catalog(index, meta): Catalog` (title terms
  from `analyze(cleanTitle(title))`, course terms from `analyze(fixText(course))`);
  `rankLectures(catalog, variants, semantic?: {passages: Float32Array; titles: Float32Array},
  limit = 10): {lectures: {lecture: number; score: number; best: number; more: number[]}[]; support:
  number}`; `WEAK_SUPPORT: {keyword: number; hybrid: number}` (filled in Task 7).
- Feature definitions (prototype `features.ts`, `x14.ts`), per variant and max-merged:
  passage text score = Σ idf·m·tf/(tf + 1.2·(1 − 0.75 + 0.75·len/avg)) ÷ Σ idf·m over unique query
  tokens, times variant weight; idf = ln(1 + (N − df + 0.5)/(df + 0.5)); m = 1/k for the k tokens of
  one acronym expansion, else 1. Title: cov²·(0.5 + 0.5·matched/|title terms|) with cov the
  title-idf-weighted share of query tokens in the title (idf over lectures); course: (course-idf
  share)². Density √(hits/windows) when lexMax > 0. Similarities: cosine per window and per title,
  z-scored over all windows and all titles.
- Moments: window score = text score + (hybrid) 1.5·max(0, z − 2)/10; best = highest, ties earliest;
  no positive window means the lecture's first window; `more` = next two positive windows in time
  order.
- Support = max over lectures of mean top-3 text score + (hybrid) mean top-3 cosine.
- `SearchRuntime.search(query, mode, options)` returns `{query, mode, results: LectureResult[],
  suggestions, interpretations, corrections, terms, weak, support, elapsedMs, notice?}` with
  `LectureResult = {id, lecture, course, title, youtube, score, best: Moment, more: Moment[]}` and
  `Moment = {id, start, end, snippet}`. Snippets load per course shown. Hybrid keeps the existing
  60-second load deadline and keyword fallback, and still skips semantic search when no transcript
  word matches but titles do.

- [ ] **Step 1: Failing tests.** One lecture with ten matching windows and another with one: one
  row each, dedicated lecture first, `more` ≤ 2 and in time order. A title-only match returns the
  first window. `or gate` ranks an OR-gate window over an AND-gate window. `quick sort` finds a
  `quicksort` window. Query `the and of` returns no rows and loads no model. Two windows mentioning
  `undecidable` in passing: `weak` true and Theory of Computation suggestions returned. Hybrid with
  a stalled embedder: mode keyword, notice mentions keyword, rows grouped. Semantic boost needs a
  window to stand out (z > 2): a uniform cosine vector changes nothing. Existing runtime tests
  (prefixed base path, lazy snippets, damaged assets, BST in both modes, untimed metadata) keep their
  meaning with the new shapes.
- [ ] **Step 2:** Run; expect failures. **Step 3:** Implement; update the CLI output and the
  real-corpus regression cases (spec "Handoff acceptance checks"). **Step 4:** Pass. Checkpoint.

### Task 7: Publish, set thresholds on dev, measure test once

**Files:**
- Modify: `web/lib/rank.ts` (`WEAK_SUPPORT`), `web/public/search/**` (generated)
- Output: `reports/search-eval.json`, `reports/search-quality-checks.json`, `reports/week2-search.json`

- [ ] **Step 1:** After the embed finishes: `npm run index:publish-current && npm run index:check`.
  Expected: checksums pass, keyword index near 4–5 MB, passage vectors near 27 MB.
- [ ] **Step 2:** `npm run search:eval` (dev). Copy the printed dev 5th-percentile thresholds into
  `WEAK_SUPPORT`; rerun dev; expected kept ≈ 95% answerable per mode.
- [ ] **Step 3:** One run: `npm run search:eval -- --split all`. Record test numbers next to the
  spec's (0.835 keyword, 0.873 hybrid) and the baseline. Do not change weights or thresholds after
  this run. `npm run search:check` passes. Checkpoint.

### Task 8: Interface changes and browser checks

**Files:**
- Modify: `web/components/search-screen.tsx`, `web/app/globals.css`, `web/qa/search-quality.browser.js`,
  `web/qa/ux-refinement.browser.js`

- [ ] **Step 1:** One row per lecture: course, title with best-moment time link, highlighted snippet
  (a word is highlighted when `canon(word)` is in `response.terms`), and a `<details>` "N more
  moments" with time links. "Showing results for “…”" with a button that reruns literally. When
  `weak`: title suggestions first, then a "Closest matches" notice above the rows. Result meta says
  lectures, not moments. No other visual change.
- [ ] **Step 2:** `npm run typecheck`, `npm test`, both static builds. Update and run both Playwright
  QA scripts against a local preview of `out/` at 390 px and desktop; confirm BST, Undecidability,
  a typo query and the disclosure work in keyword and hybrid.

### Task 9: Records

**Files:** `README.md`, `PROGRESS.md`, `docs/superpowers/specs/2026-11-02-search-ranker-v2-design.md`
(status line only)

- [ ] **Step 1:** README: model, analyzer, lecture rows, weak matches, `search:eval`. PROGRESS: done
  items with measured numbers and exact commands, remaining limits (Claude-written labels, paraphrase
  weakness, moment choice unmeasured, no real phone or GPU check), release claim cleared.
