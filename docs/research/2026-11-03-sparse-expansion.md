# Sparse expansion (option D): results

Date: 3 November 2026. Plan and pre-registered grid: `docs/superpowers/plans/2026-11-03-sparse-expansion.md`.
Numbers: `reports/sparse-tuning-dev.json` (dev grid), `reports/search-eval-c-plus-d.json` (both splits, as adopted).

## Adopted, by the user's decision

On 3 November 2026 the user dropped the human-written query set and chose to adopt both options: **C in hybrid mode,
D in keyword mode only.** Merged into `feat/v3-phase0`. Not pushed to `main` and not deployed.

With the human-written set dropped, the frozen settings below had one run on the Claude-written test split, with no tuning
afterwards. Against `reports/search-eval.json`:

| Test split, MRR | Keyword: baseline → D | Hybrid: baseline → C |
| --- | --- | --- |
| Paraphrase (n 40) | 0.540 → 0.619 | 0.668 → 0.722 |
| Paraphrase, correct lecture first | 0.375 → 0.475 | 0.500 → 0.575 |
| Exact (n 75) | 0.925 → 0.938 | 0.947 → 0.952 |
| Acronym (n 28) | 0.917 → 0.929 | 0.923 → 0.958 |
| Typo (n 11) | 0.932 → 0.955 | 0.955 → 0.927 |
| Variant (n 37) | 0.919 → 0.932 | 0.919 → 0.901 |
| Stop words (n 6) | 0.889 → 0.917 | 0.917 → 0.833 |
| All answerable (n 197) | 0.844 → 0.871 | 0.881 → 0.892 |
| Top-1 agreement (51 pairs) | 0.922 → 0.922 | 0.863 → 0.745 |

**D did better on test than dev suggested.** Keyword paraphrase changed by +0.079 (12 up, 2 down, paired bootstrap 95% interval
+0.030 to +0.133), and all answerable queries by +0.027 (22 up, 2 down, +0.014 to +0.042). These are the first intervals in this
plan that exclude zero. The dev section below predicted closer to +0.03; that was too cautious. Exact, acronym and typo all
rose, so keyword D passes the numbers in the decision rule, on Claude-written queries rather than the human-written set the rule named.

**Hybrid still carries C's known costs:** the typo guard fails by one query ("hash tabel"), top-1 agreement falls on test, and
short queries lose. The user accepted these. The weak flag is unchanged in every mode and split.

**Disclosure.** The test split was scored twice. The first run had D switched off because an edit was blocked, so it measured
only C, and it matched C's recorded numbers and revealed nothing about D. The second run is the one reported here.

The finding below still stands: D's wins are mostly words the lecture does say, and nothing here measures human wording.

### Browser check

On a local root build with both sets of shards: `web/qa/search-quality.browser.js` passed 12 of 12, including hybrid with the
real model, in Linux Chromium, not on a phone. Keyword searches fetched the sparse shards, requested no model and logged no warnings.

The first hybrid search on a cold browser cache fell back to keyword at the existing 60 s deadline. The same happened before
option D, and the check passed once the model was cached. D does not add to that load, but the fallback remains a real first-use limit on slow connections.

### Costs as adopted

Keyword mode's startup download is 2.39 → 4.18 MB: sparse 1.67 MB, plus question terms 121 KB that keyword mode loads but does not
use. Hybrid adds 1.34 MB of question vectors. Static export 26.3 MB, budget 95 MB. Keyword median about 17 ms in Node.

### Rebuilding the shards

Shards are generated and gitignored, so a fresh checkout ranks as baseline until they are published. Before deploying, from `web/`:

```sh
npm run questions:publish -- --embedded ../data/generated-questions/1bdef517f3323634/embedded-e49e46e2d79fe43f --form prefixed --max-rank 50
npm run sparse:publish
```

A corpus change alters the fingerprint, and old shards are then ignored safely. `data/generated-questions/` and
`data/sparse-expansion/` must be regenerated for the new corpus; this has not been done for all-CS.

## Verdict on dev, written before adoption

**Does D improve on C? In hybrid mode, no. In keyword mode, yes on dev, provisionally.** The test split was
not touched, so none of this meets the decision rule yet.

| Dev, paraphrase MRR (n 28) | Before | After | Change | 95% interval | Up / down |
| --- | --- | --- | --- | --- | --- |
| Keyword: D against baseline, which is also C | 0.715 | 0.775 | +0.060 | −0.031 to +0.144 | 8 / 1 |
| Hybrid: C against baseline | 0.759 | 0.782 | +0.023 | −0.052 to +0.101 | 5 / 2 |
| Hybrid: D against baseline | 0.759 | 0.771 | +0.012 | −0.042 to +0.068 | 4 / 2 |
| Hybrid: D against C | 0.782 | 0.771 | −0.011 | −0.080 to +0.060 | 2 / 3 |
| Hybrid: C+D against C | 0.782 | 0.791 | +0.009 | 0.000 to +0.024 | 2 / 0 |

Against the verdict rule written before any number existed:

- **Keyword: worth a test run.** Paraphrase rises by at least 0.05 with exact, acronym and typo held, and the
  cross-validated gain stays positive. C does nothing in this mode, so D is the only option that helps it.
- **Hybrid: D does not improve on C.** D alone is slightly lower. C+D adds +0.009, far below the +0.05 the rule
  asks for, and top-1 rewording agreement falls from 0.788 to 0.738.

Every interval above includes zero or touches it, and 28 queries cannot separate these options by much.

**How much of the keyword gain is selection?** Choosing on four folds and scoring on the fifth gives keyword 0.715
→ 0.742 (+0.027), under half the headline +0.060. The same check for hybrid D is 0.759 → 0.732, a loss, and for C+D
0.782 → 0.791. Keyword's folds picked different settings each time. Expect closer to +0.03 than +0.06.

## Frozen settings

`SPARSE_WEIGHTS` in `web/lib/rank.ts` holds the keyword setting and weight 0 for hybrid. The two hybrid rows were not adopted.

| | Setting |
| --- | --- |
| Index | `titled` input, `top3` pooling, 400 tokens per lecture |
| Keyword (adopted) | form `z`, weight 0.5 |
| Hybrid, D alone (not adopted) | form `ratio`, weight 1 |
| Hybrid, with C (not adopted) | form `ratio`, weight 0.5 |

## All query types, dev MRR

| | Keyword baseline and C | Keyword D | Hybrid baseline | Hybrid C | Hybrid D | Hybrid C+D |
| --- | --- | --- | --- | --- | --- | --- |
| Paraphrase (n 28) | 0.715 | 0.775 | 0.759 | 0.782 | 0.771 | 0.791 |
| Exact (n 93) | 0.930 | 0.932 | 0.941 | 0.937 | 0.946 | 0.942 |
| Acronym (n 17) | 0.956 | 0.956 | 0.956 | 0.953 | 0.956 | 0.953 |
| Typo (n 9) | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 | 1.000 |
| Variant (n 50) | 0.960 | 0.970 | 0.970 | 0.980 | 0.980 | 0.990 |
| Stop words (n 5) | 0.800 | 0.900 | 0.900 | 0.767 | 0.900 | 0.800 |
| All answerable (n 202) | 0.910 | 0.924 | 0.926 | 0.926 | 0.932 | 0.933 |
| Top-1 agreement (80 pairs) | 0.775 | 0.788 | 0.725 | 0.788 | 0.788 | 0.738 |

Two things this table shows beyond the verdict:

- **Hybrid D is gentler than C outside paraphrase.** C's stop-word loss (0.900 → 0.767), seen on both splits in its own
  report, does not appear with D, and D's overall MRR is 0.932 against C's 0.926. D trades a little paraphrase for that.
- **Keyword D nearly reaches hybrid C on dev,** 0.775 against 0.782 on paraphrase and 0.924 against 0.926 overall, with
  no model download. These are unpaired means on 28 queries, and keyword trails hybrid by more on test (baseline 0.540
  against 0.668), so read this only as a reason to look further.

## D is mostly reweighting, not expansion

This matters most for the human-written set. For the 12 keyword queries whose rank moved, 18.5% of the gold lecture's
sparse score comes from tokens not spoken in that lecture, and that share includes WordPiece fragments of spoken words
("central" and "##ity" from "centrality"). The large contributions are query words the lecture does say:

- "choosing a coordinator among distributed processes": coordinator, distributed, processes, all spoken.
- "breaking source code into tokens": token, code, source, all spoken.
- "long run equilibrium between non stationary series": every query token spoken.

So D mainly learns which lecture is about a word, rather than bridging to words it never says. True bridging exists but
is the smaller part: "smallest" in the Heaps lecture, "converting" in the analog to digital lecture.

**A query sharing no words with the lecture should gain little.** Claude wrote these queries and they share many words
with the lectures, so this set may flatter D. Only human wording can settle it.

**The one keyword loss points to a bias.** "ranking web pages by their incoming links" fell from 1.00 to 0.20: the gold is
"Google Page Rank (2 min)", and Introduction to Spark overtook it. `top3` averages a token's three highest passages and
counts missing ones as zero, so a very short lecture is marked down. This is the likely cause, not a tested one. Not fixed:
the setting was chosen by the grid and a fix would need its own dev run.

## Costs

| | |
| --- | --- |
| Encoding, 69,327 passages, RTX 4050 | 61 s (`passage`), 71 s (`titled`), 1.3 GB GPU memory peak |
| Mean tokens per passage | 201 |
| Passages truncated at 512 tokens | 12 |
| Stored on disk | 162 MB (`data/sparse-expansion/`, not in git) |
| Download added | 1.67 MB: index 1.49 MB, vocabulary and IDF 178 KB |
| Keyword mode's index download | 2.39 → 4.06 MB, up 70% |
| All-CS estimate | about 4.1 MB, extrapolated from 3,446 against 1,321 lectures, not measured |
| Model at query time | None. A test fails if keyword mode asks for one. |
| Weak flag | Unchanged on all rows in every comparison |

Query latency looks unaffected: keyword median 19.6 → 18.4 ms, p95 31.6 → 22.9 ms. This does not show D is faster, since
the baseline ran first, before the runtime warmed up. Shard decode time at startup was not measured, and every keyword user
pays it, along with the larger download. The format was not optimized: postings store raw lecture and offset values, so
delta encoding should shrink it.

## Model choice

`opensearch-neural-sparse-encoding-doc-v3-distill`, revision `babf71f3c48695e2e53a978208e8aba48335e3c0`, Apache-2.0, read
on the model card and Hub metadata. Chosen over `doc-v2-mini` (also Apache-2.0) for higher card nDCG@10 (0.517 against
0.497); document model size does not matter because it never ships. Reading 10 hash-sampled passages, expansions were
sensible with some noise: "gradient" added descent and minimize, but also java and sort.

## Grid and disclosures

- **The grid is jumpy, which is itself evidence.** At weight 1, keyword paraphrase ranged from 0.687 to 0.811 across the
  12 shapes, with no clear pattern. Small settings move a few queries.
- **The best shape was rejected by the rule.** `passage/top3/400` scored 0.811 in stage 1 but lowered typo by 0.056, one
  query of 9. It was not pursued, and the rule's pick, `titled/top3/400` at 0.762, went forward.
- **The winner is larger than the plan's starting point.** The spec suggested max pooling and about 200 tokens. The grid
  chose `top3` and 400, which doubles the postings.
- **One rule was added in code, not in the plan:** if no shape held the guards in stage 1, take the best paraphrase and
  let stage 2 test smaller weights. It did not fire.
- **Pre-registration is not independently provable.** The plan was committed only after the results, in the same commits,
  because commits waited for the user. Its SHA-256 was recorded before any ranking number: `70b725d236fb7eac4b39b4689cdd43df662abefc7888f9c285fccaf3c3952b98`, at
  2026-11-03 17:43:59 +05:30. The file has not been edited since, so its checkboxes remain unticked.

## Limits

- Claude wrote every query and label, on both splits. Every setting here is the best of a grid on dev.
- Measured on the 120-course sample. All-CS has more competing lectures.
- Moment quality was not measured. Lectures lifted by D open at the passage where the winning token peaked, a real
  caption, but nobody has judged whether it is a good place to start.

## Verification

From `web/`, as adopted with shards published: `npm test` 98 (97 pass, 1 model test skipped), `npm run typecheck` passed,
`npm run search:check` 24 real-corpus cases passed, `npm run build` passed at 26.3 MB. Ruff passed from the root. The TypeScript
tokenizer matched the Python one on all 436 fixture cases.

Inside the tuning run: baseline keyword 0.715, hybrid 0.759 and C 0.782 reproduced exactly before any D number, and shards at
weight 0 changed 0 of 404 dev rows. Two mutations were tried, removing the no-real-match gate and the anchor credit; tests
caught both.

To reproduce the encoding and grid, from `web/`:

```sh
npm run sparse:prepare
uv run --no-project scripts/encode-sparse.py encode --input passage
uv run --no-project scripts/encode-sparse.py encode --input titled
npm run sparse:tune
```

## Next

1. Merge into `main` and deploy, when the user asks. Publish the shards first (commands above).
2. Optional, on dev only: delta encode the postings to shrink the download, and test the short-lecture bias.
3. All-CS: generate questions (about 3.8 h), encode passages, and rerun these checks. The current shards cover the 120-course sample only.
