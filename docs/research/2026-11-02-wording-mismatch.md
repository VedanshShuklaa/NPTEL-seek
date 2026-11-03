# Wording mismatch and MRR: research and plan

Date: 2 November 2026, updated 3 November 2026. Status: C adopted for hybrid and D for keyword, merged into
`feat/v3-phase0`; A and B rejected; E and F not started. Progress so far: [section 4](#4-mrr-history).

"Wording mismatch" here means a student describing a concept in their own words ("why does the
CPU guess which way an if statement will go") while the lecture names it ("branch prediction").
This is the paraphrase category of `web/eval/benchmark.txt`, still the weakest: held-out test MRR
is 0.482 for keyword and 0.611 for hybrid (int4 shipped: 0.628), against 0.94 for exact queries.

Constraints: no paid APIs, no query-time LLM (search runs in the browser), no multi-day GPU work.
Allowed: CPU work, a few hours on the local RTX 4050 (6 GB), or Kaggle's free GPUs (already in the
v3 plan).

## 1. Fix the measurement before tuning anything

Evidence found in this session, from the saved 120-course corpus:

- The gold lecture "Beam Search" (`106106211/83`, NLP course) carries the transcript of
  "Introduction to Conversation Modeling". The word "beam" occurs 0 times in it. The paraphrase
  query "keeping only the top few candidate output sequences while decoding" cannot be answered,
  but it counts as a failure.
- The "Dynamic Programming" lecture (`106106127/56`) never says "overlapping" or "subproblem"
  (it says "sub problems" 3 times). Some failures are genuine wording gaps, not ranking bugs.
- 23 of the 509 lectures used as gold labels are flagged by integrity check v1
  (`reports/integrity.json`). Eight are in the NLP course `106106211` (lessons 42, 50, 64, 75, 76,
  82, 83, 84), three are Pandas lectures in `106106212` (the "table with rows and columns in
  python" query). v1 precision was reviewed at about 0.2 to 0.35, so each one needs reading.
- The paraphrase test split has 40 queries. One query moving from rank 1 to a miss changes MRR by
  0.025, so gains under about 0.05 cannot be told apart from noise.
- All benchmark queries were written by Claude. Any method below that uses an LLM to generate
  text can learn the same phrasing and score well for that reason alone.

Actions:

1. Read the 33 paraphrase queries with hybrid reciprocal rank of 0.5 or lower (19 below 0.5;
   6 at zero) and the 23 flagged gold
   lectures. Fix or drop labels whose gold transcript does not contain the concept, and record
   each change in the benchmark file.
2. Write a fresh, independent paraphrase set of at least 100 queries (this is the Week 3
   benchmark): written by people, not by Claude, without looking at titles first. Free sources of
   naturally descriptive wording: NPTEL weekly assignment questions and GATE previous-year
   questions, rewritten as searches. Hold it out as the new test split.
3. Decision rule for every experiment below: tune on dev only; ship only if paraphrase MRR rises
   by at least 0.05 on the fresh test set and exact, acronym and typo MRR drop by no more than 0.01.

   **Update, 3 November 2026:** the user dropped the human-written set and adopted C for hybrid and D for keyword. See
   `2026-11-03-sparse-expansion.md`. Option E below was conditional on that set, so it needs a new condition before it runs.

## 2. Options, cheapest first

### A. Query-adaptive semantic weight (CPU, about a day)

**Rejected, 3 November 2026.** Hybrid test paraphrase 0.668 → 0.662, rewording agreement fell. Kept on branch
`feat/adaptive-semantic-weight` for reference.

`rankLectures` (`web/lib/rank.ts`) gives semantic similarity a fixed weight of 1.5. Descriptive
queries made of common words ("storing answers of overlapping subproblems") gain little from
keyword scores and need the semantic part more; queries with rare terms ("tomasulo") need it less.
Make the semantic weight a smooth function of query specificity (mean IDF of the query terms, or the
strength of the best keyword score), with one scalar tuned on dev.

Evidence: QARF (2026) derives a per-query fusion weight from IDF statistics already in the index,
with no training; a 2026 study by Thomson Reuters found 74 of 128 dynamic fusion methods significantly
better than fixed RRF, and that the best weight per query is usually an interval, so a coarse rule is
enough. Both used RRF, not this repository's linear score, so the size of any gain here is unknown.

Cost: a few lines and no new artifacts. Applies to hybrid mode only.

### B. Vector pseudo-relevance feedback (CPU, half a day)

**Rejected, 3 November 2026.** Hybrid test paraphrase 0.668 → 0.679, short of +0.05, and rewording agreement fell. Kept on
branch `feat/vector-prf` for reference.

Move the query vector towards the mean of the top 2 or 3 passage vectors from a first pass
(Rocchio), then score again. Vectors are already in memory.

Evidence: Li et al. (TOIS 2023) found vector PRF improves dense retrievers on nDCG@10 and recall,
but not consistently on reciprocal rank or nDCG@1, and it hurts when the first pass is weak (Li et
al. 2022). MRR is this project's main metric, so expect little; try it only after A.

### C. Generated student questions per lecture, in a separate index (GPU, one evening)

**Adopted for hybrid mode, 3 November 2026, by the user's decision.** Hybrid test paraphrase 0.668 → 0.722. Off in keyword mode.
It misses the typo guard by one query and lowers rewording agreement; the user accepted both. Record:
`2026-11-03-generated-questions.md`.

For each captioned lecture, a small open model writes about 10 questions or descriptions a student
might type, from the title, `concepts_covered` when present, and the lecture's most distinctive
transcript passages. Keep them out of passage text and use them two ways:

- a separate keyword field with a modest weight in `rankLectures`;
- a separate set of question vectors (arctic-embed-xs), with "best query-to-question similarity" as
  a lecture-level feature. Matching a query to a question is a symmetric paraphrase task, which small
  embedding models handle better than query-to-transcript matching.

Filter out questions the lecture cannot answer: drop a question when no passage in its own lecture
is among its closest matches (Doc2Query-- style). Keep the filter lenient: a reproduction (Mansour
et al., SIGIR 2024) found filtering can hurt recall.

Evidence: on MS MARCO, Doc2Query raised BM25 MRR@10 from 0.185 to 0.277, and filtering raised it to
0.323 (Gospodinov et al., ECIR 2023). LLM prompting without training matches trained T5 generators
(Liu et al. 2025). Doc2Query++ (2025) found appending generated queries to text harms dense retrieval
and recommends a separate index fused at query time, which is the design above.

Honesty rules: generated questions influence ranking only. They are never shown as transcript, and
moments still come from real caption passages with real timestamps.

Cost (estimates, not measured): 3,446 English all-CS lectures; a 4B instruct model at 4-bit in
llama.cpp fits in 6 GB; with prompts of about 1,500 tokens, roughly 2 to 5 hours, resumable like the
embedding cache. Use an Apache-2.0 model (for example the Qwen3 instruct family) and confirm the
licence on the model card. Download added: about 34,000 question vectors at int4 is about 6.6 MB,
plus a small keyword field, inside the 95 MB budget (all-CS estimate is about 55 MB).

### D. Inference-free learned sparse expansion for keyword mode (GPU, under an hour)

**Adopted for keyword mode, 3 November 2026, by the user's decision.** Keyword test paraphrase 0.540 → 0.619, with exact, acronym
and typo all up. Off in hybrid mode. Dev chose `doc-v3-distill`, `top3` pooling and 400 tokens per lecture, not the max
pooling and 200 tokens proposed below. Record: `2026-11-03-sparse-expansion.md`.

Keyword mode is the default and downloads no model, so A to C help it only partly. OpenSearch's
inference-free sparse encoders (`opensearch-neural-sparse-encoding-doc-v3-distill`, 67M parameters;
`doc-v2-mini`, 23M) add related vocabulary to documents offline. At query time they need only a
WordPiece tokenizer and an IDF lookup table: no model download and under a millisecond. The model
cards report average nDCG@10 of 0.497 to 0.546 over 13 BEIR datasets (zero-shot).

Plan: encode passages offline, max-pool them into one sparse vector per lecture, keep the top 200 or
so tokens, and add the result as one more feature in `rankLectures`. Ship WordPiece vocabulary and
IDF table (a few hundred KB).

Unknowns: the models were trained on web question-answer data, not spoken lecture transcripts;
the analyzer differs from the Porter2 one, so this is a separate field; licence to confirm on the
model card.

### E. Fine-tune arctic-embed-xs on the generated questions (GPU, about an hour, after C)

**Not started.** Its condition, signal on the human-written set, no longer exists, so it needs a new one first.

Use C's questions as training pairs (GPL / QGen style): MultipleNegativesRankingLoss, hard negatives
from other lectures in the same course, 1 to 2 epochs, low learning rate. Re-embed all passages on
the GPU, export ONNX q8 for transformers.js, host the model on a free public Hugging Face repository.

Evidence: GPL improved domain-specific retrieval by up to 9.3 nDCG@10 points over a model trained
only on MS MARCO (Wang et al., NAACL 2022); practitioner write-ups report similar gains from a few
thousand synthetic pairs in minutes to hours on one GPU. Risks: overfitting to the generator's
wording (the contamination risk in section 1), forgetting general wording, and every stored vector
becoming incompatible, so the full re-embed and cache invalidation are required. Only worth it if C
shows signal on the fresh test set.

### F. Concept definitions from Wikipedia (CPU, joins the v3 concept graph)

**Not started.** Waits for the v3 concept graph work.

A reverse-dictionary bridge: for each concept already in the glossary, lecture titles and
`concepts_covered`, take the Wikipedia lead sentence plus redirects and Wikidata aliases, and index
them as a "concept description" field linked to lectures that name the concept. "Keeping only the
top few candidate sequences" then matches the definition of beam search, not the transcript.

Evidence: older but consistent. Wikipedia redirects closely match professional thesaurus synonymy
(Milne et al. 2007), and Wikipedia lead paragraphs helped definitional questions at TREC 2005 (MIT
CSAIL). No measured result for this exact setup. Wikipedia text is CC BY-SA 4.0: it is used for
ranking only, but give attribution.

### Not recommended

- Query-time LLM expansion (HyDE, query2doc, MuGI): needs a generative model on every query; not
  possible in the browser without a large download, and paid APIs are excluded.
- Cross-encoder reranking: already tested in ranker v2; MRR fell and a 23 MB model took about 97 ms
  per pair.
- Larger embedding models or multi-vector (ColBERT) indexes: bigger downloads, and arctic-xs with
  context already beat bge-small and arctic-s on paraphrase.
- `concepts_covered` as a general ranking field: only 1,019 of 3,865 captioned all-CS lectures have
  it, so it would favour those lectures. Use it as generation input in C instead.
- BM25 RM3 feedback: classic results improve recall more than reciprocal rank.

## 3. Suggested order

1. Section 1: label audit, fresh human paraphrase set. Without it no result below is trustworthy.
2. A, then B, on CPU.
3. C, one GPU evening. If it helps, D for keyword mode and then E.
4. F alongside the concept graph work.

Total one-off GPU time is estimated at 4 to 7 hours, and none of it runs at query time.

## 4. MRR history

**The direction is right: overall MRR is up about 0.21 in both modes since the first measurement, and both adopted options
raised paraphrase.** Paraphrase is still the weakest type, and option C's lower rewording agreement is the one step backwards.

Held-out test split. Each bracket is the change from the previous kept row. Rejected rows do not carry forward.

| Step | Date | Outcome | Keyword, all | Keyword, paraphrase | Hybrid, all | Hybrid, paraphrase |
| --- | --- | --- | --- | --- | --- | --- |
| First measured version (v1 runtime) | 2 Nov | Start | 0.663 | 0.549 | 0.686 | 0.515 |
| Ranker v2 | 2 Nov | Kept | 0.838 (+0.175) | 0.482 (−0.067) | 0.875 (+0.189) | 0.611 (+0.096) |
| Int4 vectors, for a smaller download | 2 Nov | Kept | 0.838 (0) | 0.482 (0) | 0.882 (+0.007) | 0.628 (+0.017) |
| Label audit: benchmark corrected, not search | 3 Nov | Kept | 0.844 (+0.006) | 0.540 (+0.058) | 0.881 (−0.001) | 0.668 (+0.040) |
| Option A: adaptive semantic weight | 3 Nov | Rejected | unchanged | unchanged | 0.882 (+0.001) | 0.662 (−0.006) |
| Option B: vector feedback | 3 Nov | Rejected | unchanged | unchanged | 0.886 (+0.005) | 0.679 (+0.011) |
| Option C: generated questions | 3 Nov | Adopted, hybrid only | unchanged | unchanged | 0.892 (+0.011) | 0.722 (+0.054) |
| Option D: sparse expansion | 3 Nov | Adopted, keyword only | 0.871 (+0.027) | 0.619 (+0.079) | unchanged | unchanged |
| **Now** | | | **0.871** | **0.619** | **0.892** | **0.722** |

Dev split, kept steps only. Weights were tuned on these queries, so they flatter each step and matter mainly as a cross-check.

| Step | Keyword, all | Keyword, paraphrase | Hybrid, all | Hybrid, paraphrase |
| --- | --- | --- | --- | --- |
| First measured version | 0.725 | 0.473 | 0.761 | 0.613 |
| Ranker v2 | 0.915 | 0.667 | 0.933 | 0.726 |
| Int4 vectors | 0.915 | 0.667 | 0.932 | 0.724 |
| Label audit | 0.910 | 0.715 | 0.926 | 0.759 |
| Option C | 0.910 | 0.715 | 0.926 | 0.782 |
| Option D | 0.924 | 0.775 | 0.926 | 0.782 |

Start against now on the test split, by query type:

| Test split | Keyword, start | Keyword, now | Hybrid, start | Hybrid, now |
| --- | --- | --- | --- | --- |
| All answerable MRR | 0.663 | 0.871 | 0.686 | 0.892 |
| Correct lecture first | 0.535 | 0.802 | 0.556 | 0.822 |
| Exact MRR | 0.808 | 0.938 | 0.818 | 0.952 |
| Paraphrase MRR | 0.549 | 0.619 | 0.515 | 0.722 |
| Acronym MRR | 0.670 | 0.929 | 0.633 | 0.958 |
| Typo MRR | 0.425 | 0.955 | 0.443 | 0.927 |
| Variant MRR | 0.580 | 0.932 | 0.699 | 0.901 |
| Stop words MRR | 0.493 | 0.917 | 0.756 | 0.833 |
| Rewording top-1 agreement | 0.235 | 0.922 | 0.431 | 0.745 |

How to read these:

- **Ranker v2 made most of the overall gain.** Options C and D are smaller, but they target the hardest queries.
- **Some of the paraphrase rise is the benchmark, not search.** The label audit changed scores without changing search. Search
  changes alone moved test paraphrase by +0.012 in keyword and +0.167 in hybrid; the audit added +0.058 and +0.040.
- **Keyword paraphrase is less bad than +0.012 suggests.** Ranker v2 lowered it on test (−0.067) but raised it on dev (+0.194),
  so that drop may be partly specific to the split. Option D then raised it on both.
- **Hybrid rewording agreement fell with option C,** from 0.863 to 0.745 on test. It rose on dev, 0.725 to 0.788, and remains above
  the 0.431 start. Paraphrase also remains well below exact: 0.619 against 0.938 in keyword, 0.722 against 0.952 in hybrid.

Limits: Claude wrote every query and label. The test split has now been read for six changes, so it is no longer fully independent,
and one paraphrase query can move its MRR by up to 0.025. All of this is the 120-course sample; all-CS has not been measured.

Sources: `reports/search-eval-baseline.json`; `reports/search-eval.json` at commits `8ed138d`, `23fdaaf` and `2431d1b`;
`reports/search-eval-prf.json` on `feat/vector-prf`; `reports/search-eval-questions.json`; `reports/search-eval-c-plus-d.json`.
Option A is from `2026-11-03-label-audit.md`, its rerun on the audited labels.

## Sources

1. Gospodinov, MacAvaney, Macdonald. Doc2Query--: When Less is More. ECIR 2023.
   https://arxiv.org/abs/2301.03266
2. Mansour, Zhuang, Zuccon, Mackenzie. Revisiting Document Expansion and Filtering for Effective
   First-Stage Retrieval. SIGIR 2024. https://doi.org/10.1145/3626772.3657850
3. Kuo et al. Doc2Query++: Topic-Coverage based Document Expansion and its Application to Dense
   Retrieval via Dual-Index Fusion. 2025. https://arxiv.org/abs/2510.09557
4. Liu, Liu, Diao. Exploring Large Language Model-Aided Document Expansion for Sparse Retrieval.
   2025. https://doi.org/10.1109/ainit65432.2025.11035404
5. Wang, Thakur, Reimers, Gurevych. GPL: Generative Pseudo Labeling for Unsupervised Domain
   Adaptation of Dense Retrieval. NAACL 2022. https://arxiv.org/abs/2112.07577
6. OpenSearch inference-free sparse encoder model cards.
   https://huggingface.co/opensearch-project/opensearch-neural-sparse-encoding-doc-v3-distill
   and https://huggingface.co/opensearch-project/opensearch-neural-sparse-encoding-doc-v2-mini
7. OpenSearch, doc-only neural sparse search (query side is tokenizer plus IDF lookup).
   https://opensearch.org/blog/a-deep-dive-into-faster-semantic-sparse-retrieval-in-os-2-12/
8. Query Adaptive Rank Fusion (QARF). 2026.
   https://www.scitepress.org/Papers/2026/151894/151894.pdf
9. Ma et al. Optimal Fusion Weights Form Intervals, Not Points. 2026.
   https://doi.org/10.48550/arxiv.2610.24341
10. Li, Mourad, Zhuang, Koopman, Zuccon. Pseudo Relevance Feedback with Deep Language Models and
    Dense Retrievers: Successes and Pitfalls. TOIS 2023. https://doi.org/10.1145/3570724
11. Li et al. How does Feedback Signal Quality Impact Effectiveness of Pseudo Relevance Feedback
    for Passage Retrieval? 2022. https://arxiv.org/abs/2205.05888
12. Milne, Witten, Nichols. A knowledge-based search engine powered by Wikipedia (Koru). CIKM 2007.
    https://doi.org/10.1145/1321440.1321504
13. Hill, Cho, Korhonen, Bengio. Learning to Understand Phrases by Embedding the Dictionary. TACL
    2016. https://aclanthology.org/Q16-1002/
14. Wang et al. Query2doc: Query Expansion with Large Language Models. 2023 (rejected option).
    https://arxiv.org/abs/2303.07678

## Methodology

About 12 web searches (Exa) over document expansion, learned sparse retrieval, domain adaptation,
dynamic fusion, pseudo-relevance feedback, reverse dictionaries and lecture-video retrieval; model
cards read in full. Repository evidence from `reports/search-eval.json`, `reports/integrity.json`,
`web/eval/benchmark.txt` and `data/processed/chunks_en.jsonl`. Cost figures marked as estimates were
not measured.
