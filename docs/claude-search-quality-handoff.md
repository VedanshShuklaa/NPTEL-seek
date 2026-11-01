# Search quality handoff for Claude

Date: 1 November 2026  
Status: historical diagnosis and proposal. Acronym handling, coverage information and
separate lecture-title discovery have since been implemented. **Read [PROGRESS.md](../PROGRESS.md)
first** for current verification, remaining work and agent file ownership; this document
preserves the original evidence and acceptance requirements. Timed Theory of Computation
transcript coverage is still missing.

## Purpose

Address two failures reported by the user after the initial Week 2 search build:

1. Searching **“Undecidability”** did not find the expected Theory of Computation content.
2. Searching **“BST”** did not find binary search trees.

These have different causes: missing transcript coverage and missing acronym handling.
Treat both as product failures, even though the data pipeline and implementation tests pass.

## Current state and reproduction

The saved English index contains **69,890 passages from 1,328 lectures across 47 courses**.
The collection sampled 120 courses; that does not mean all 120 have searchable transcripts.
BM25 is the default search method. Hybrid search combines BM25 and BGE embeddings with
reciprocal rank fusion. Neither path currently expands acronyms.

On branch `feat/week2-search`, the working tree includes uncommitted Week 2 files. Inspect
the current files, not just committed HEAD (`6e5e19e` when this handoff was written), and
preserve existing work. Data, generated indexes and model caches are ignored by git;
another checkout may need to rebuild them before reproducing the observations.

From `web/`, with the saved index available:

```sh
npm run search -- Undecidability
npm run search -- BST
npm run search -- "binary search trees"
```

The CLI currently exercises BM25. Test hybrid separately in the UI or through
`SearchRuntime.search(query, "hybrid")`; do not assume the CLI tests both methods.

### Verified observations

| Query | Keyword behavior | Hybrid behavior in the diagnostic run |
| --- | --- | --- |
| `Undecidability` | No results | Unrelated nearest matches, including compiler passages about undefined symbols |
| `BST` | One VLSI result about **bounded skew tree** | Top results did not recover the intended binary-search-tree lecture; included time-series and VLSI passages |
| `binary search trees` | Relevant results were verified during browser checks | Returns the **Binary Search Trees** lecture in **Programming, Data Structures and Algorithms using C** |

The hybrid diagnostic used the current shared ranking code, published int8 vectors and
the pinned encoder on local CPU. Its exact ordering may vary slightly from browser
inference; the observed failures are not claims about every possible device or query.

## Problem 1: Theory of Computation is absent from the passage index

### Evidence

The two sampled Theory of Computation courses have the following saved metadata:

| Course ID | Title | Listed lectures | Listed English subtitle links | Indexed English passages |
| --- | --- | ---: | ---: | ---: |
| `106104148` | NOC:Theory of Computation | 39 | 0 | 0 |
| `106106242` | NOC:Theory of Computation | 70 | 0 | 0 |

Relevant lecture records exist in `data/processed/lessons.jsonl`:

| Course / lesson ID | Lecture title | Stored YouTube ID |
| --- | --- | --- |
| `106104148` / `31` | Undecidability | `4EsJDKLt7yg` |
| `106104148` / `32` | More on Undecidability | `XxVB32lKmSo` |
| `106106242` / `41` | Proof of Existence of Undecidable Languages | `Fwsy8ampXVc` |
| `106106242` / `42` | Halting Problem | `9RGNfWWViaw` |
| `106106242` / `45` | Examples of Proving Undecidability Using Reductions | `0niOxXMi4ME` |

These records have empty `subs` and `fetch` dictionaries in the saved collection. The
chunking stage emits passages only for successfully fetched English subtitle tracks,
so these lectures never reach either BM25 or dense indexing.

There are **zero** transcript passages containing the exact word `undecidability`.
Two passages contain `undecidable`, but they are incidental mentions in other courses.
Changing tokenization or embeddings cannot recover the missing Theory of Computation
explanations from this index.

**Important distinction:** English subtitle links are absent from the saved NPTEL
metadata. This is not evidence that subtitles are unavailable on every source, that
YouTube has no captions, or that a subtitle download failed. No fresh alternate-source
investigation was performed for this diagnosis. The YouTube IDs above are stored
metadata, not a new playback or availability verification.

### Proposed work

1. **Make coverage visible.** Distinguish courses with searchable passages from sampled
   courses and metadata-only lectures. State the current limitation near search and
   in appropriate no-match states.
2. **Add a separate lecture-title fallback.** Search known course and lecture titles
   even when transcripts are absent. Display these as lecture-level suggestions such
   as “Transcript unavailable; open the lecture,” separate from timestamped passages.
   For the stored Undecidability record, link to the video without a fabricated time
   offset. Do not invent a passage, snippet, or matching interval.
3. **Investigate legitimate additional transcript sources.** Check alternate course
   editions and available caption/transcript sources before selecting an ingestion
   route. Preserve source provenance and actual timing. If considering speech
   recognition, evaluate its cost and accuracy as a separate decision.
4. **Keep the original sample reproducible.** Add any targeted coverage supplement
   explicitly rather than silently changing the seeded Week 1 sample. Rebuild lexical
   and dense artifacts together when the passage corpus changes.

The fallback improves discovery. It does not complete timestamped coverage of this
topic; that requires actual timed transcript data.

## Problem 2: “BST” is not expanded to “binary search tree”

### Evidence

- At least 35 passages contain the exact singular phrase `binary search tree`; the
  corresponding lecture is already searchable using its full name.
- Only one transcript passage contains the literal token `bst`. It is in
  **VLSI Physical Design**, lecture **CLOCK NETWORK SYNTHESIS (PART 3)**, at 1074.059
  seconds, and explicitly means **bounded skew tree**.
- `tokenize()` lowercases and splits words and removes stopwords. It has no acronym,
  synonym or morphological expansion.
- `SearchRuntime.search()` sends the original query to BM25 and to the embedding
  encoder. The embedding model did not resolve this acronym reliably in the test.

The VLSI match is a legitimate alternate meaning, not corrupt source data. A fix must
improve the intended CS lookup without making that alternate meaning unreachable.

### Proposed baseline: deterministic query expansion

Use a small, reviewed CS glossary initially. For example, map `BST` to the singular
and plural forms of **binary search tree**, while recording **bounded skew tree** as
an alternate interpretation. BFS, DFS, DP and DBMS are additional candidates, not an
already approved or exhaustive glossary.

Suggested behavior:

1. Preserve the original query and identify standalone acronyms case-insensitively.
   Do not replace character sequences inside unrelated words.
2. Generate query variants from the glossary. For `BST`, include `binary search tree`
   and `binary search trees`; expand multiword queries without dropping their context.
3. Use expanded variants in **both** BM25 and query embedding. An expansion confined
   to UI text or keyword search leaves the other retrieval path inconsistent.
4. Combine original and expanded candidates and deduplicate passages. Group variants
   within each retriever before the final fusion, or otherwise normalize their
   contributions, so several synonymous variants do not give one passage several
   independent votes. Choose ranking weights using labelled examples.
5. Resolve ambiguity with surrounding query words and, when available, course scope.
   With no context, a proposed default is the common CS interpretation, with a visible
   alternate-meaning control. This ranking policy still needs evaluation.
6. Show the interpretation, for example “Also searching: binary search trees,” and
   provide an original-query-only option. Never silently discard the literal meaning.

Implement this in shared retrieval code, with tests, so the browser and CLI use the
same expansion policy. Query-only expansion does **not** require regenerating existing
document embeddings. Changes to indexed text or passage ordering do.

Later, extract glossary candidates from patterns such as “binary search tree (BST)”
in transcripts and metadata, then review them. Do not depend on a remote LLM guessing
an expansion on every query for the initial implementation.

## Related gap: knowing when not to present a passage as an answer

Dense nearest-neighbor search returns candidates even when the desired content is
missing. RRF scores are rank-fusion scores, not calibrated probabilities of relevance.
The Undecidability failure demonstrates that a successful hybrid response can still be
unhelpful.

Add coverage-aware messaging and evaluate weak-match/abstention behavior using labelled
in-corpus and out-of-corpus queries. Do not add an arbitrary universal cosine cutoff
and assume it solves relevance. Keep metadata-only lecture suggestions distinguishable
from genuine matching transcript moments.

## Acceptance checks for Claude

| Case | Expected behavior |
| --- | --- |
| `BST`, `bst`, `Bst` | A matching passage from the actual **Binary Search Trees** lecture appears in the top 5 using the documented default interpretation, in keyword and hybrid modes. |
| `binary search tree` / `binary search trees` | Full-form searches continue to find the lecture; expansion does not create duplicate result rows. |
| `BST clock synthesis` | The bounded-skew-tree interpretation remains discoverable and is favored by the context. |
| Literal-only `BST` | Preserves the actual literal VLSI match rather than silently forcing the expansion. |
| Unknown acronym or an unrelated word containing acronym letters | No invented expansion or substring replacement. |
| `Undecidability`, with the current corpus | Clearly communicates the absence of a transcript match and offers the known lecture-title match separately; invents no matching timestamp. |
| Metadata-only result | Uses a normal lecture link and an explicit unavailable-transcript label, not the visual treatment of a verified timestamped passage. |
| Hybrid unavailable | Expanded keyword retrieval remains useful and the existing fallback notice still works. |
| Representative out-of-corpus queries | Do not present unrelated dense neighbors as confidently relevant answers; evaluate the chosen behavior against labels. |

Turn the user's two queries into permanent regression cases. Include ambiguous and
negative cases, not just a test asserting that a glossary contains `BST`.

The previously recorded 45 Python and 17 Node tests establish implementation behavior,
not retrieval relevance. The earlier 98% int8/fp32 top-10 agreement measures quantization
agreement, also not relevance. Keep gold relevance labels independent of
`concepts_covered`, as required by the build plan.

## Where to work

| File / data | Relevance |
| --- | --- |
| [search.ts](../web/lib/search.ts) | Tokenization, BM25, dense scoring and RRF; shared expansion must feed these consistently. |
| [search-runtime.ts](../web/lib/search-runtime.ts) | Query orchestration and hybrid/keyword fallback. |
| [query-search.ts](../web/scripts/query-search.ts) | CLI currently calls BM25 directly; avoid divergent query behavior. |
| [search-screen.tsx](../web/components/search-screen.tsx) | Interpretation controls, coverage information and honest result/empty states. |
| [search-artifacts.ts](../web/scripts/search-artifacts.ts) | Derived passage artifacts and schema; metadata-only discovery needs an explicit separate representation. |
| [nptel.py](../src/seek/nptel.py) | Seeded course selection and parsing of lecture titles, video IDs and subtitle links. |
| [pipeline.py](../src/seek/pipeline.py) | Collection and transcript-only chunk generation. |
| `data/processed/{slice,courses,lessons,chunks_en}.jsonl` | Local evidence for sampled courses, metadata and actual searchable content. |
| [web/tests](../web/tests) | Existing retrieval, artifact, cache and browser-runtime tests. |
| [build plan](build-plan.md), [Week 2 record](../reports/week2.md) | Architecture, constraints and current verification limits. |

If adding course filters, note that the current public `SearchDocument` carries a course
title but no dedicated course-ID field. Propagate any schema change through artifact
generation, loading, worker messages and tests.

## Suggested order and preserved constraints

1. Add failing regression cases and implement shared, visible acronym expansion.
2. Expose coverage and add the clearly separated lecture-title fallback.
3. Investigate and document a transcript-ingestion route for the missing courses.
4. Expand the relevance evaluation with these cases, ambiguity and missing-topic queries.

Preserve browser-side search, static export, the `/NPTEL-seek` base path, NPTEL attribution,
short public snippets, raw-cache exclusion, and existing corpus fingerprint/checksum
guards. Do not weaken source timing validation to manufacture matching moments.

Completion should include test results, before/after rankings for both reported queries,
the unresolved coverage limitations, and any artifact rebuild required by the actual fix.
