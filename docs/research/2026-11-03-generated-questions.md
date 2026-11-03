# Generated student questions (option C): results

**Update, 3 November 2026: adopted for hybrid mode by the user's decision, who dropped the human-written query set and accepted
the failed typo guard. Keyword mode uses option D instead: see `2026-11-03-sparse-expansion.md`. The "held" verdict below is the
record as first written.**

Date: 3 November 2026. Branch: `feat/generated-questions`.
Plan: `docs/research/2026-11-02-wording-mismatch.md`, section C. Implementation plan:
`docs/superpowers/plans/2026-11-03-generated-questions.md`.

## Verdict

**Held, not adopted.** Option C is the first option to clear the paraphrase bar, but it does not pass
the decision rule as written, and the set that rule names does not exist yet.

| Decision rule | Result, hybrid, test split | |
| --- | --- | --- |
| Paraphrase MRR up by at least 0.05 | 0.668 → 0.722 (+0.054) | Passes, by less than one query (one query moves MRR by 0.025) |
| Exact down by at most 0.01 | 0.947 → 0.952 (+0.005) | Passes |
| Acronym down by at most 0.01 | 0.923 → 0.958 (+0.035) | Passes |
| Typo down by at most 0.01 | 0.955 → 0.927 (−0.028) | **Fails**, on one query of 11: "hash tabel", 0.5 → 0.2 |
| Measured on a human-written test set | Claude-written split | **Not met**: no human-written set exists |

Two more results matter:

- **Keyword mode gets nothing.** Every weight in the planned grid lowered keyword paraphrase MRR on dev, so
  the weight stays 0. Keyword is the default mode, so most searches see no change.
- **Rewording consistency fell on test:** top-1 agreement 0.863 → 0.745 (51 pairs). It rose on dev,
  0.725 → 0.788 (80 pairs), so this may be partly noise, but inconsistency is what ranker v2 was built
  to fix, and options A and B lost agreement in the same way.

For comparison, on the same audited labels: option A paraphrase 0.668 → 0.662, option B 0.668 → 0.679,
option C 0.668 → 0.722.

## What was built

1. `npm run questions:generate`: `qwen3:4b-instruct-2507-q4_K_M` in local Ollama writes up to 10 searches
   per lecture from its title, NPTEL's `concepts_covered` and up to 6 most distinctive passages. Licence
   Apache-2.0, checked on the Hugging Face card for `Qwen/Qwen3-4B-Instruct-2507`.
2. `npm run questions:embed`: embeds each question three ways and finds the closest passage of its own
   lecture among all passages. That passage gives the question's rank (for the filter) and its anchor.
3. `npm run questions:publish`: writes optional gzip shards holding terms, lecture slots, anchors and int4
   vectors. Question text is not published.
4. `web/lib/questions.ts` and `rankLectures`: a keyword feature (scored like a lecture title) and a closest
   question vector feature (`lift` of its z-score, as for passages).

Rules the code enforces, each with a test in `web/tests/questions.test.ts`:

- Credit from a question also goes to its anchor, so moments are always real captions with real timestamps.
- With no transcript, title or course match anywhere, questions stay silent, so a query only a generated
  question contains cannot look answered. The title-only fallback for "Undecidability" is unchanged.
- Questions never feed `support`, so the weak-match flag is identical (confirmed: `weak` matches baseline
  in all four mode and split combinations).
- Missing, stale or damaged shards leave search working; losing only the vectors keeps hybrid mode.

## Measured costs

| | |
| --- | --- |
| Generation, 1,321 lectures | 5,205 s (87 min), 3.9 s per lecture, 47 tokens/s, about 3.3 GB of GPU memory on the RTX 4050 |
| Output | 12,054 questions, mean 9.1 per lecture, minimum 5; 0 failures, 2 retries |
| Embedding and filter pass, CPU | 366 s |
| Questions kept by the filter (rank ≤ 50) | 7,710 |
| Download added | 1.46 MB (vectors 1.34 MB, keyword index and terms 121 KB) |
| Static export | 24.7 MB, budget 95 MB |
| Hybrid query latency in Node, dev | median 55 → 59 ms, p95 65 → 71 ms |

All-CS has 3,446 lectures, so generation would take about 3.8 h and the download about 3.8 MB (both
extrapolated, not measured). Keyword mode downloads the 121 KB too, although its weight is 0; moving that
load into the hybrid path would remove it if C ships unchanged.

The pilot changed the plan's output format. A JSON schema spent 362 to 400 tokens on what plain lines
say in about 95, through whitespace under grammar sampling, and that truncated replies. Plain lines took
generation from 9.6 s to 3.9 s per lecture with no failures. The first prompt also produced vague text
("how do systems know if something is wrong"). Prompt q2 names 5 specific ideas first, then writes 2
searches per idea that make sense alone. Its few-shot examples are from biology and economics, so the
prompt cannot leak benchmark wording. It was frozen on a 30 lecture hash-sampled pilot before any ranking
number existed.

## Dev tuning

Pre-registered grid (`reports/questions-tuning-dev.json`, `web/scripts/tune-questions.ts`), hybrid baseline
paraphrase 0.759:

- Form, at cosine 1.5: bare 0.780 (rejected by the typo guard), title 0.703, query-prefixed 0.761.
- Filter, at text 1 and cosine 1.5: none 0.732, rank 1000 0.766, 200 0.766, 50 0.768, 20 0.753.
- Weights: text 0.5 and cosine 1 gave 0.782. Keyword baseline 0.715; every keyword weight lowered it
  (0.669 to 0.695), so it stays 0.

**Frozen:** query-prefixed form, filter rank 50, hybrid text 0.5 and cosine 1, keyword off (`064f3d3`).

The dev gain was small, so one more bounded search ran on dev before spending the test run. Standalone
question similarity (paraphrase MRR 0.46 to 0.56) is well below passage similarity (0.68), yet it rescues
some misses ("finding hidden themes in a collection of documents": passage rank 42, question rank 1), which
pointed at fusion. About 1,800 settings were tried: stricter z thresholds, top-2 question average, RRF,
rerank-only, and a coverage floor for keyword.

- Best hybrid: 0.789 (rerank within the top 10). Median eligible setting per shape: 0.753 to 0.759.
- Best keyword: 0.736, against 0.715. Median 0.724.

Nothing reached +0.05 even when picking the best of 1,800, so the pre-registered winner stayed frozen.
This search was a scratch script and is not committed.

## Test run

`reports/search-eval-questions.json`, against `reports/search-eval.json` (`--split all`).

| Hybrid, MRR | Dev | Test |
| --- | --- | --- |
| Paraphrase | 0.759 → 0.782 (n 28) | 0.668 → 0.722 (n 40) |
| Paraphrase, correct lecture first | 0.643 → 0.679 | 0.500 → 0.575 |
| Paraphrase, in top 10 | 0.929 → 0.964 | 0.900 → 0.925 |
| Exact | 0.941 → 0.937 (n 93) | 0.947 → 0.952 (n 75) |
| Acronym | 0.956 → 0.953 (n 17) | 0.923 → 0.958 (n 28) |
| Typo | 1.000 → 1.000 (n 9) | 0.955 → 0.927 (n 11) |
| Variant | 0.970 → 0.980 (n 50) | 0.919 → 0.901 (n 37) |
| Stop words | 0.900 → 0.767 (n 5) | 0.917 → 0.833 (n 6) |
| All answerable | 0.926 → 0.926 | 0.881 → 0.892 |

Keyword mode is identical to baseline, as its weight is 0.

**How sure is the paraphrase gain?** Paired bootstrap of per-query reciprocal rank, 10,000 resamples,
treating queries as independent:

| | n | Up / down | Mean change | 95% interval |
| --- | --- | --- | --- | --- |
| Test, paraphrase | 40 | 10 / 4 | +0.055 | −0.017 to +0.130 |
| Dev, paraphrase | 28 | 5 / 2 | +0.023 | −0.054 to +0.100 |
| Dev and test, paraphrase | 68 | 15 / 6 | +0.042 | −0.011 to +0.096 |
| Test, all answerable | 197 | 15 / 9 | +0.011 | −0.010 to +0.031 |

Suggestive, not conclusive: every interval includes zero.

**One procedural error, disclosed.** The first evaluation command ran while the edit setting the frozen
weights had been blocked, so it scored both splits with weights 0. All 848 rows matched baseline, so it
revealed nothing about option C, and it confirmed that published shards at zero weight change nothing. The
commit made at that moment was amended to include the weights before the real run. The test split was
therefore scored twice, with one of the two runs carrying no information.

## Audit of what moved

All 24 test queries whose rank changed were read, with the closest question in the gold lecture.

**Wins look real, mostly.** By my reading, 8 of the 10 paraphrase wins have an on-point question:

- "keypoints that do not change with scale": "how to spot key points that don't move when an image is
  rotated" (0.50 → 1.00, shares 0 of 3 query terms).
- "why does the cpu guess which way an if statement will go": "what happens when a computer fails to guess
  if a code path will be taken" (miss → 10th, still weak).
- "an agent improves from rewards through trial and error": "how an agent improves without needing to know
  how actions lead to outcomes" (0.50 → 1.00).

Two look incidental: "depend on abstractions instead of concrete classes" was lifted by "how a class avoids
handling too many different tasks over time", and "how to compute derivatives layer by layer" by "what
technique lets different neurons compute values simultaneously". This reading names the closest question and
does not decompose the score, so other features may share the credit.

**Contamination is not ruled out.** Word overlap between query and matching question is low (typically 1 or 2
of 5 terms), so verbatim copying is not the driver, and the model's "how to" style differs from the benchmark's
terse fragments. But both are LLM text, and only queries written by people can settle this.

**Losses cluster on very short queries:** "data set", "data sets", "not gate", "hash tabel". A two-word query's
embedding matches questions loosely. Stop-word queries fell on dev as well. Other losses are a neighbouring
lecture winning on a closer question, such as "table with rows and columns in python", where lesson 14 wins on
a close question while its misaligned transcript is about NumPy.

## Limits

- Claude wrote every benchmark query and label; a local model wrote every question.
- The test split has now been used for this configuration. A change made after reading these results, such as
  the short-query gate below, cannot be validated on it.
- Measured on the 120-course sample only. All-CS has more competing lectures, which may change both gains and losses.
- Moment quality is not measured. "Recursive functions" opens at 0:00 for "a function that calls itself": a
  real caption, but only a welcome line. Anchors may deserve their own check.
- The browser check used Linux Chromium, not a phone.

## Verification

From `web/`: `npm test` 81 (80 pass, 1 model test skipped), `SEEK_MODEL_TEST=1` model test passed, `npm run typecheck`
passed, `npm run search:check` 24 real-corpus cases passed, `npm run build` passed. Ruff passed from the root.
With the frozen configuration in a real browser, `web/qa/search-quality.browser.js` passed 12 of 12, including
hybrid with the real model. Hybrid fetched the vector shard, keyword did not, and the two queries spot-checked
ranked as in the report. Two mutations were tried, removing the no-real-match gate and the anchor credit; tests
caught both.

The local question shards were removed from `web/public/search` afterwards, so the site's index is unchanged and a
deploy from this folder cannot ship them. Without shards, this branch ranks as baseline: 0 of 430 dev rows differ
at the frozen weights.

To restore them and reevaluate, from `web/` (generation and embedding are cached in `data/generated-questions/`,
67 MB, not in git):

```sh
npm run questions:publish -- --embedded ../data/generated-questions/1bdef517f3323634/embedded-e49e46e2d79fe43f --form prefixed --max-rank 50
npm run search:eval -- --split all --out ../reports/search-eval-questions.json
```

To regenerate from nothing, run `ollama serve`, then `npm run questions:generate`, then
`npm run questions:embed -- --folder ../data/generated-questions/<key>`. The model stays in `~/.ollama` (2.4 GB).

## Next

1. Collect the 100+ human-written paraphrase queries the plan calls for. This decides option C: run the frozen
   configuration against them, with no tuning.
2. Optionally, try a gate that switches question features off for queries of one or two content words, tuned on dev
   only. It targets the observed losses, but it must be judged on the human set.
3. If C then passes: generate for all 3,446 all-CS lectures (about 3.8 h), and rerun the checks.
4. Keyword mode needs its own route. Option D (sparse expansion) targets it; option E builds on these questions and
   should wait for step 1.
