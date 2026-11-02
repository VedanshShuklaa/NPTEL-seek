# Week 2: English search

Updated 2 November 2026. English search is working locally. Public hosting and a physical
phone check remain pending; Week 2 is not complete.

## Implemented

- BM25 with shared tokenization, cosine dense retrieval and reciprocal rank fusion
  (`k=60`, top 100 candidates per retriever, top 20 displayed).
- All 69,890 English passages from 1,328 lectures embedded with
  `Xenova/bge-small-en-v1.5`, revision `ea104dacec62c0de699686887e3f920caeb4f3e3`.
  Build and browser use the same q8 ONNX model, 384 dimensions, normalized CLS pooling
  and the recommended BGE query instruction. Passages are unprefixed.
- Resumable, checksummed embedding batches keyed by corpus content/order, encoder settings
  and batch size. Sample exports cannot be attached to the complete keyword index.
- Content-addressed public shards with SHA-256 validation, snippets of at most 280
  characters and timestamped source links. Failed rebuilds preserve the previous index.
- A Next.js search screen and worker with keyword default, optional hybrid mode, lazy
  result snippets, loading, empty, errors, retry and stale-response protection.
- Scheduled/manual index build and Pages workflow in `.github/workflows/search.yml`.
  The workflow is prepared locally; it has not run. It deploys only from `main` and
  requires GitHub Pages to be enabled with GitHub Actions as the source.

## Build measurements

The complete embedding build took 790.6 seconds with batch size 16 on this machine,
without resumed batches. [Machine-readable audit](week2-search.json).

| Artifact | Uncompressed bytes | Approximate MiB |
| --- | ---: | ---: |
| BM25 postings and document lengths | 19,970,544 | 19.0 |
| Short snippets and source metadata | 32,235,850 | 30.7 |
| Selected int8 vectors | 26,837,760 | 25.6 |
| Largest individual public shard | 26,214,248 | <25.0 |

The keyword index loads first; snippet shards load after a query needs their documents.
The encoder and ONNX runtime load only for hybrid search. No raw VTT or pipeline cache
is copied to the public site. Current artifact size remains substantial for mobile data;
the default keyword route avoids the optional model/vector downloads.

## Quantization comparison

Five engineering queries: cache coherence, binary search trees, deadlock prevention,
normal subgroups and gradient descent. Compare each representation's top 10 against the
fp32 embedding representation over the entire corpus, using the same scoring code as
the browser. This is **ranking agreement, not Recall@10, MRR or a relevance benchmark**.

| Representation | Vector bytes | Mean top-10 overlap with fp32 |
| --- | ---: | ---: |
| fp32 embeddings | 107,351,040 | 100% |
| int8 embeddings | 26,837,760 | 98% |
| Binary sign bits | 3,354,720 | 54% |

Int8 is selected for its storage/precision trade-off on this small comparison. Week 3
must evaluate it with independently labelled queries before making relevance claims.
These representations describe embedding storage; all are produced by the same q8 encoder.

Reloading the encoder with an identical document batch gave cosine 1.0. Encoding the
first passage alone instead of within its batch gave cosine 0.99770: dynamic quantization
depends slightly on batch composition. Identical model settings do not imply bit-identical
vectors across batch sizes or different hardware. Direct CPU-versus-browser vector parity
has not been numerically measured.

## Browser verification

Linux Chromium, local static exports, both `/` and `/NPTEL-seek/`:

- Keyword query `cache coherence` links to lecture `Cache Coherence` at 6:14
  (`0ZIHaf2VaMo`, `t=374s`).
- Keyword `binary search trees` returns the corresponding lecture; a nonsense query
  produces the empty state.
- Hybrid queries run successfully using WebAssembly with no available GPU adapter.
  A cached hybrid query for `binary search trees` completed in about 165 ms in this
  session. A cold hybrid load on a separate local origin took about 42 seconds,
  including model and runtime downloads. These are smoke-check timings, not a benchmark.
- All document, vector, worker and script requests respect the project-site prefix.
- Aborting the manifest request shows the error state; restoring the network and
  choosing Retry completes the queued `deadlock prevention` query.
- Layout checked at 1440, 768 and 390 pixels; 390-pixel results have no page overflow.
  Design inspector: zero failures; supporting-text size and paper-tint warnings reviewed.

GPU acceleration remains untested on real GPU hardware. Physical phone testing and the
first public URL remain outstanding. Browser cache behavior and first-download size should
also be measured on a real mobile connection.

## Search-quality continuation

Current state and remaining tasks are maintained in [PROGRESS.md](../PROGRESS.md), which
Claude and other agents must read before continuing. The original report is retained above.

- Implemented shared, reviewed acronym expansion for BST, BFS, DFS, DP and DBMS. BST's
  bounded-skew-tree interpretation is selected with clock/VLSI context or explicit choice.
  Original-only search remains available. Query variants do not multiply a result's votes.
- CLI and browser now share the runtime and query policy. Existing embeddings were reused.
- Added a separate 850,344-byte checksummed discovery artifact containing 4,353 lecture
  records with no indexed transcript. Coverage explicitly says 47/120 searchable courses.
- `Undecidability` suggests the known Theory of Computation lecture and links to the
  full video, with no fabricated transcript snippet or matching timestamp. For queries
  with no keyword candidates and a known metadata-only title match, hybrid search shows
  this fallback instead of unrelated dense neighbors. General relevance calibration is
  still outstanding; this is a narrow missing-content rule, not a confidence threshold.
- 18 actual-corpus regression cases passed across keyword/hybrid modes; see
  [machine-readable results](search-quality-checks.json). These are targeted engineering
  checks, not an independent relevance benchmark.
- Browser checks verified expansion, alternate/literal meanings, manual-edit reset,
  contextual BST, untimed fallback, collection coverage, mobile layout and WASM hybrid.
  [Saved browser result](browser-search-quality.json). The reusable MCP browser check
  is `web/qa/search-quality.browser.js`.
- A cold root-origin encoder download stalled during QA. A tested 60-second model-load
  deadline now restores keyword results while the model may continue loading in the
  background. The final project-prefix hybrid/browser checks passed. External model
  availability and mobile download performance remain evaluation items.
- Inspected four alternate NPTEL course records (187 lectures): none lists English tracks.
  [Source investigation](toc-caption-sources.json). YouTube captions and other sources
  remain unverified; no additional transcript content was ingested.

## References

The 2 November design refinement is recorded in [design notes](../docs/design-refinement.md)
and [UI verification](ux-refinement.json); it preserves the corpus/retrieval implementation.

- [BGE model and CLS pooling](https://huggingface.co/BAAI/bge-small-en-v1.5)
- [ONNX conversion used here](https://huggingface.co/Xenova/bge-small-en-v1.5)
- [Transformers.js browser inference](https://huggingface.co/docs/transformers.js)
- [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports)
