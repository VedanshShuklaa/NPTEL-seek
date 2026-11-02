# Search ranker v2: design

Date: 2 November 2026. Status: implemented on 2 November per
`docs/superpowers/plans/2026-11-02-search-ranker-v2.md`; measured results are in
`reports/search-eval.json` and `PROGRESS.md`. The original experiments ran in a throwaway
scratchpad against the saved corpus.

## Why

The user reports that search feels inconsistent. Testing confirms it. Different wordings of
one concept return different lectures, passing mentions outrank dedicated lectures, and one
lecture can fill the whole result list. Two handoff failures also remain partly open: acronyms
outside a five-word glossary fail, and unrelated semantic neighbours are shown as if they were
good answers.

## Goals

- The same concept finds the same lecture however it is worded: plural, spelling, hyphen, case,
  question form, acronym or typo.
- A student sees one row per lecture, at its best moment, with dedicated lectures first.
- Queries the collection cannot answer are labelled as weak matches, not presented confidently.
- Everything stays free: static hosting, browser-side search, open models, no API keys.
- Smaller downloads than today.

Non-goals: Hindi search (Week 4), scaling to 300 courses (Week 5), new transcript sources (SQ4),
public release and gold minute-level timestamps (Week 3).

Anti-goals: a chatbot or generated answers; invented timestamps; hiding the literal meaning of a
query; a confidence percentage that is not calibrated.

## Measured evidence

Benchmark: 426 queries (401 answerable, 25 out of scope), split by hash into dev and test. Weights
and design choices used dev only. Test was run once on the candidate below. Relevance is at
lecture level. Labels come from lecture titles; `concepts_covered` was held out.

Held-out test, 198 answerable queries, plus 51 variant pairs for agreement:

| System | MRR | Correct lecture first | In top 10 | Variants agree on top lecture |
| --- | ---: | ---: | ---: | ---: |
| Shipped keyword | 0.663 | 53.5% | 89.9% | 23.5% |
| Shipped hybrid | 0.689 | 55.6% | 91.9% | 43.1% |
| Candidate keyword | 0.835 | 75.8% | 96.5% | 92.2% |
| Candidate hybrid | 0.873 | 79.3% | 98.0% | 74.5% |

Limits of this evidence:

- **Labels favour title matching.** A title boost is partly self-fulfilling, so paraphrase queries
  are the fairer test. There, MRR on test went from 0.515 to 0.61 for hybrid, but **fell from 0.549
  to 0.48 for keyword**. Paraphrases remain the weakest category.
- The labels were written by Claude, not by independent assessors.
- This measures the lecture, not the minute. Moment choice was only checked by reading samples.
- Weak-match results rest on 25 out-of-scope queries: 13 in dev and 12 in test.

## Root causes found

1. No stemming or spelling normalisation: `sort`/`sorting`, `tree`/`trees` and
   `normalization`/`normalisation` are unrelated terms.
2. Course and lecture titles are pasted into every passage, so title words inflate every window in
   a lecture. Very short windows then rank highly, including a one-word window, `creating`.
3. Stopword removal makes `or gate` and `and gate` the identical query, and turns `for loop` into
   `loop`.
4. No typo handling: `djikstra` returns nothing by keyword and unrelated text by hybrid.
5. Passages are embedded without context, so "we look at the subtree" does not know it belongs to
   a lecture on binary search trees.
6. No per-lecture grouping: one lecture can take all of the top results.
7. Fusion is rank-only, so an unrelated nearest neighbour scores the same as a true match.
8. Data noise: 563 junk or duplicate windows, 7 duplicated lecture pairs, garbled titles such as
   `Bitcoinâ€‹`, and caption noise such as `[vocalized-noise]`.

## Design

### Index time

1. **Clean.** Repair garbled titles and strip `Lecture NN:` style prefixes. Drop windows under 8
   words or below 0.25 words per second, and exact duplicate windows. `chunks_en.jsonl` stays
   unchanged, so source validation still holds. Filtering happens when the index is built.
2. **Analyse text with one shared analyzer** for the index and the query: lowercase, strip
   possessives, fold UK to US spelling, apply a small reviewed misspelling list, Porter2 stem, and
   emit extra tokens for compounds (`quick sort` and `quicksort`) and reviewed technical phrases
   (`or gate`, `for loop`, `do while`).
3. **Keep titles as separate fields** instead of pasting them into passages.
4. **Embed with context.** Each passage is embedded as `course. lecture title. text`, using
   `Snowflake/snowflake-arctic-embed-xs` q8 (Apache-2.0, 23 MB), plus one vector per lecture title.
5. **Compact artifacts.** Binary delta and varint postings decoded per term on demand. A lecture
   table instead of repeating course and title on every passage. Snippets sharded per course, so a
   search fetches only the courses it shows.

### Query time

1. **Plan.** Strip question wording, correct typos against the collection's vocabulary, and expand
   acronyms from a reviewed glossary of about 100 terms mined from the transcripts. An expansion
   counts as one concept, so `dbms` cannot outweigh `normalization`. Corrections and expansions are
   always shown, and the original wording stays selectable.
2. **Score lectures** with one small linear model:

   ```text
   score = best passage text score + 0.3 x mean of top 3 passages
         + 2 x title match + 1 x course match + 0.1 x match density
         + (when semantic is loaded) 1.5 x best passage similarity + 0.5 x title similarity
   ```

   Text scores are normalised against the query's maximum. Similarities are z-scored per query, so
   a nearest neighbour must stand out from the corpus to earn credit.
3. **Present by lecture.** One row per lecture at its best moment, with up to two more moments
   behind a disclosure, in time order.
4. **Flag weak matches** from support inside one lecture (mean of its top 3 passages, plus semantic
   similarity when loaded), not from an arbitrary cosine cutoff. Weak results sit under a "closest
   matches" notice, below any lecture-title suggestions. The threshold is set on dev. On dev it
   keeps 95% of answerable queries and flags 85% of out-of-scope ones in hybrid and 77% in keyword.
   It has not yet been measured on test.

The Keyword and Hybrid choice stays, because semantic search is a real download. Keyword becomes
strong enough to be the fast default.

### Interface changes

Only what the ranker needs: a row per lecture, a "more moments" disclosure, a "Showing results for"
line with an undo, and the weak-match notice. No redesign.

## Options tested and rejected

| Option | Result on dev | Decision |
| --- | --- | --- |
| Cross-encoder reranker, 4 MB and 23 MB | MRR fell as its weight rose, and the 23 MB model took about 97 ms per pair | Rejected |
| General phrase index | No measurable gain, and 4.3M extra postings | Rejected; keep the short reviewed list |
| Merge near-identical spellings automatically | Mostly false merges, for example `genetic` into `generic` | Rejected; keep a reviewed list |
| PCA to shrink vectors | Fused paraphrase MRR fell from 0.72 to about 0.63, without retuning | Rejected for now |
| Lecture centroids, intro-window boost, overview penalty | No gain or worse | Rejected |
| Binary first pass then int8 | Quality held (MRR 0.936 vs 0.940), but scanning is not the bottleneck at this size | Deferred until scaling |

Model comparison on dev, semantic-only MRR:

| Model and text | Download | MRR | Paraphrase MRR |
| --- | ---: | ---: | ---: |
| bge-small, raw (shipped) | 34 MB | 0.692 | 0.56 |
| mxbai-xsmall, raw | 24 MB | 0.607 | 0.53 |
| MiniLM-L6, raw | 23 MB | 0.717 | 0.53 |
| arctic-s, raw | 34 MB | 0.719 | 0.60 |
| arctic-xs, raw | 23 MB | 0.739 | 0.66 |
| arctic-s, with context | 34 MB | 0.783 | 0.56 |
| bge-small, with context | 34 MB | 0.835 | 0.55 |
| **arctic-xs, with context** | **23 MB** | **0.844** | **0.68** |

## Expected download sizes

| Artifact | Now | Proposed |
| --- | ---: | ---: |
| Keyword index | 20 MB JSON | about 4.3 MB binary (measured from a prototype encoder) |
| Snippets fetched for a search | 26–32 MB | a few MB, per course shown (estimate) |
| Query model, semantic only | 34 MB | 23 MB |
| Passage vectors, semantic only | 27 MB | about 27 MB |

The full snippet store shrinks from 32 MB to about 20 MB. Title vectors add about 0.5 MB.

## Handoff acceptance checks

Keep the existing regression cases and add these to the new benchmark:

- `BST`, `bst`, `Bst` find the Binary Search Trees lecture in the top 5, in both modes.
- `BST clock synthesis` and literal-only `BST` keep the bounded skew tree meaning.
- Unknown acronyms and substrings get no invented expansion.
- `Undecidability` is flagged weak, offers the Theory of Computation title suggestions first, and
  invents no timestamp. Two real but passing transcript mentions of "undecidable" now also match,
  because stemming joins the words, so they must appear only under the weak-match notice.
- Metadata-only results keep their distinct treatment. Title suggestions use the shared analyzer.
- Hybrid failure still falls back to keyword.

## Delivery

1. Move the benchmark and an `npm run search:eval` report into the repository. Record shipped
   numbers as the baseline.
2. Shared analyzer and query plan, tests first.
3. Index format v2 and builder; embed with context; publish.
4. Ranker, grouping and weak-match in the runtime, used by the browser and CLI alike.
5. Small interface changes and browser checks.
6. Rerun the benchmark and record measured results. Update `PROGRESS.md`, the README and reports.

A rebuild is required: changing the corpus filter and embedding text means a full re-embed, about
15–30 minutes on this machine. No new runtime dependencies are planned. The new stemmer is about
100 lines in the repository.

## Calls made by Claude, for review

- Switch model to arctic-xs and replace bge-small.
- Keep the Keyword and Hybrid toggle rather than making semantic automatic.
- Show one row per lecture rather than up to 20 passages.
- Keep published snippets at 280 characters and do not publish full windows, so highlighted words
  can still fall outside the snippet.
- Do not retune weights against the test split. It has now been used, so a future tuning round
  needs fresh test queries.
