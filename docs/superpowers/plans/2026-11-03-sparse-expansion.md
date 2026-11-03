# Sparse expansion (option D) Implementation Plan

> **For agentic workers:** executed natively in the session that wrote it, on branch
> `feat/sparse-expansion`. Steps use checkbox syntax for tracking.

**Goal:** Find out whether inference-free learned sparse expansion lifts paraphrase MRR in keyword mode,
and whether it beats or adds to option C in hybrid mode, on dev.

**Architecture:** Offline: a learned sparse model expands each passage into weighted WordPiece tokens,
which are pooled per lecture and kept as a small inverted index. Query time: a TypeScript WordPiece
tokenizer and an IDF table score lectures, added to `rankLectures` as one more feature. No model runs at query time.

**Tech Stack:** Python script with inline uv dependencies (torch, transformers) for offline encoding only;
Node 24 TypeScript for everything else; `node --test`.

**Spec:** `docs/research/2026-11-02-wording-mismatch.md`, section D.

**Model:** `opensearch-project/opensearch-neural-sparse-encoding-doc-v3-distill`, revision
`babf71f3c48695e2e53a978208e8aba48335e3c0`. Licence Apache-2.0, read on the model card and Hub metadata on
3 November 2026. Chosen over `doc-v2-mini` (also Apache-2.0) because the card reports higher average nDCG@10
(0.517 against 0.497), and the document model's size does not matter: it never ships. `doc-v3-gte` (0.546) is
outside the plan's two candidates and is not tried here.

## Global Constraints

- No paid API. Keyword mode downloads no model.
- Every moment comes from a real caption with its real timestamp.
- Tune on dev only. **No code path in this plan reads the test split.** The test run waits for the user's
  human-written paraphrase set, or the user's explicit say-so.
- Nothing is written to `web/public/search`. Shards for this experiment live under `data/sparse-expansion/`
  and are served to the runtime from an overlay, so a deploy from this folder cannot ship them.
- Sparse features never feed `support`, so the weak-match flag stays identical.
- A query with no transcript, title or course match stays unmatched.
- Option C's configuration is frozen as committed: query-prefixed form, filter rank 50, hybrid text 0.5,
  cosine 1, keyword off. It is not retuned here.
- Baselines (dev, audited labels, `reports/search-eval.json`): keyword paraphrase 0.715; hybrid paraphrase 0.759.
  Option C hybrid dev paraphrase 0.782 (`docs/research/2026-11-03-generated-questions.md`).

## Pre-registered dev grid

Written before any ranking number for this option exists.

**Feature.** For each query variant, `q_t` is the model's IDF for each distinct WordPiece token, and `d_lt` is
the token's weight in lecture `l`. Max-merged over variants, scaled by `variant.weight`:

- `ratio`: `sum(q_t * d_lt) / sum(q_t)`
- `z`: the existing `lift` of the z-score of `sum(q_t * d_lt)` over all lectures

**Stage 1, index shape** (form `ratio`, weight 1, keyword mode):

| Dimension | Values |
| --- | --- |
| Encoder input | `passage` (caption text), `titled` (the `passageText` template the dense model uses) |
| Pooling per lecture | `max`, `top3` (mean of the token's three highest passage weights) |
| Tokens kept per lecture | 100, 200, 400 |

**Stage 2, form and weight, per mode, on the winning shape:** form `ratio` or `z`, weight 0.25, 0.5, 1, 1.5, 2, 3.

**Stage 3, D with C, hybrid only:** C at its frozen weights plus D, same stage 2 grid.

**Selection, as in option C:** highest paraphrase MRR among settings where exact, acronym and typo MRR fall by
no more than 0.01 against the reference, ties broken by overall MRR. The reference is baseline for stages 1 and 2,
and option C for stage 3.

**What gets reported:** every trial, plus these honesty checks, because 28 dev paraphrase queries are few and
each setting chosen here is the best of a grid:

- Paired bootstrap of per-query reciprocal rank, 10,000 resamples, for each comparison.
- 5-fold cross-validation over query groups: choose on four folds, score on the fifth, to estimate how much of the
  gain is selection.
- Rewording top-1 agreement, weak flag equality, keyword latency and bytes added.

**Verdict rule, dev only and provisional:**

- *Keyword:* D is worth a test run if paraphrase rises by at least 0.05 with the guards held and the
  cross-validated gain stays positive.
- *D against C, hybrid:* D improves on C only if D alone, or C+D, beats C by at least 0.05 on paraphrase with the
  guards held against C. Otherwise the answer is no, or too close to call, and is reported as such.
- Keyword and hybrid are answered separately. C does nothing in keyword mode, so there "D against C" equals
  "D against baseline".

## Review Focus

1. A lecture lifted only by an expansion token in keyword mode: it must open at the passage that earned the token,
   not at second 0 by accident. Tested in Task 2.
2. A query such as "C++", "don't" or one with non-ASCII text: the TypeScript tokenizer must match the Python one.
   Tested by a golden fixture in Task 1.
3. A query made only of tokens absent from the index: feature is zero, ranks as baseline. Tested in Task 2.
4. Missing, stale (other fingerprint) or damaged sparse shards: search still works and ranks as baseline. Tested in Task 2.
5. A passage over the model's 512 token limit (the longest is 25,278 characters): truncated, and the count is reported. Task 3.

---

### Task 1: WordPiece tokenizer

**Files:** create `web/lib/wordpiece.ts`, `web/tests/wordpiece.test.ts`, `web/tests/fixtures/wordpiece-golden.json`.

**Produces:** `wordpiece(text: string, vocab: Map<string, number>): number[]`, with BERT uncased rules: lowercase,
NFD accent stripping, split on whitespace and punctuation, greedy longest match with `##`, `[UNK]` for a word
with no match or over 100 characters. No special tokens are added.

- [ ] Failing test: output equals the fixture, generated by the Python tokenizer at the pinned revision from
      all benchmark queries plus hand cases ("C++", "don't", "naïve", "x86-64", "O(n log n)", a 120 character word).
- [ ] Implement; test passes.

### Task 2: Sparse index format, ranker feature and runtime loading

**Files:** create `web/lib/sparse.ts`, `web/tests/sparse.test.ts`; modify `web/lib/rank.ts`,
`web/lib/search-runtime.ts`, `web/scripts/search-artifacts.ts` (manifest type).

**Produces:**

- `encodeSparse(rows: { lecture: number; token: number; weight: number; offset: number }[], vocab, idf)` and
  `decodeSparse(meta, bytes, lectures): SparseIndex`. Postings grouped by token: Uint16 lecture, Uint8 weight
  (quantized by `meta.scale`), Uint16 passage offset in the lecture.
- `sparseMatches(index, variants, lectures): { score: Float32Array; anchor: Int32Array }` for form `ratio`, with raw
  sums available for form `z`. The anchor is the passage of the query token contributing most.
- `SPARSE_WEIGHTS: { keyword: SparseWeight; hybrid: SparseWeight }`, `SparseWeight = { weight: number; form: "ratio" | "z" }`,
  both weight 0 until a frozen setting justifies otherwise. `SearchRuntime.sparseWeights` mirrors `questionWeights`.
- `sparse-manifest.json`, version 1, loaded like the question manifest; failure is logged and costs only this feature.

- [ ] Failing tests: encode and decode roundtrip; an offset outside its lecture is rejected; an expansion-only lecture
      rises and opens at its anchor; no base match stays empty; `support` equal with and without sparse; weight 0 ranks
      exactly as without the index; a query with only unindexed tokens ranks as baseline; a stale fingerprint is
      ignored; a damaged shard leaves search working; keyword search with an embedding factory that throws still ranks
      with sparse features on.
- [ ] Implement; tests and the existing suite pass.

### Task 3: Offline encoding and publishing

**Files:** create `web/scripts/sparse-prepare.ts` (writes input text in index order with the fingerprint),
`web/scripts/encode-sparse.py` (PEP 723 inline dependencies, GPU, resumable per form, safetensors only, no remote code),
`web/scripts/sparse-artifacts.ts` (pooling, top-k, writing shards); modify `web/package.json`; extend `web/tests/sparse.test.ts`.

**Produces:** `data/sparse-expansion/<revision>/<input>/{tokens.u16,weights.f32,offsets.u32,encode.json}`, and
`publishSparse(encoded, searchFolder, outputFolder, { pooling, topK })`.

- [ ] Failing tests: `max` and `top3` pooling and top-k on a small fixture; the anchor is the highest-weight passage; a
      fingerprint mismatch throws; published shards contain no caption text.
- [ ] Implement. Encode both inputs on the RTX 4050. Record time, truncation count, tokens per passage.
- [ ] Sanity check the expansions by reading 10 passages sampled by hash, without looking at benchmark queries.

### Task 4: Dev tuning and comparison

**Files:** create `web/scripts/tune-sparse.ts`; write `reports/sparse-tuning-dev.json`.

- [ ] Before any D number, reproduce from the overlay: baseline keyword paraphrase 0.715, hybrid 0.759, C hybrid 0.782.
      Stop and investigate on any mismatch.
- [ ] D at weight 0 matches baseline on every dev row.
- [ ] Run the grid above, freeze the winners, report every comparison in the verdict rule.

### Task 5: Write-up

**Files:** write `docs/research/2026-11-03-sparse-expansion.md`; update `PROGRESS.md`.

- [ ] Read every dev query whose rank moved, with the token that moved it.
- [ ] `npm test`, `npm run typecheck`, `npm run search:check`, `npm run build`, ruff. Confirm `web/public/search` is unchanged.
- [ ] Record the verdict. Ask the user how to spend the test split.
