# Week 2 indexing implementation plan

**Goal:** Start Week 2 with reproducible browser-compatible retrieval artifacts over the
validated English corpus. This is the indexing milestone, not completion of Week 2.

**Spec:** `docs/build-plan.md`, Week 2. Python remains the collection pipeline; TypeScript
owns offline and future browser retrieval so tokenization, quantization and scoring agree.
The Next.js interface, browser worker, hosting and device checks follow this milestone.

## Constraints and decisions

- Work on `feat/week2-search`; preserve the existing local corpus and `.codegraph/`.
- Publish derived postings, snippets capped at 280 characters and source metadata only.
- Every search shard must be at most 25 MiB and carry a checksum and byte count.
- Pin `Xenova/bge-small-en-v1.5` to a model revision. Use normalized CLS pooling, a q8
  ONNX encoder and the BGE query instruction; reuse the exact implementation in the browser.
- Compare fp32, scalar int8 and sign-bit binary representations using actual model output;
  report ranking agreement as an engineering check, not labelled retrieval accuracy.
- Resume embeddings only when corpus content, order and embedding configuration agree.
- Build commands must reject missing/empty source data and corrupt/incompatible caches.
- No deployment or modification of GitHub settings in this milestone.

## Tasks

1. [x] Write failing retrieval tests, then implement `web/lib/search.ts`: tokenizer,
   BM25, deterministic reciprocal rank fusion, fp32/int8/binary scoring and snippets.
   Cover punctuation, empty queries, out-of-vocabulary queries, repeated terms and ties.
2. [x] Write failing artifact tests, then implement `web/scripts/search-artifacts.ts`
   and `web/scripts/build-search.ts`. Build the complete lexical corpus, shard it,
   verify checksums, reconstruct it and run a real query without raw caches.
3. [x] Implement `web/lib/embedding.ts` and resumable `web/scripts/embed-search.ts`.
   Verify actual model dimensions, normalization, deterministic reload and quantization
   ranking agreement on a representative sample. Keep full embedding generation explicit.
4. [x] Add command-line search, npm scripts, ignores, usage and measured status.
   Run the full Node/Python suites, TypeScript checks and existing Next.js build.

## Review focus

- Stale/resumed embeddings must never attach to a different passage order.
- Shard boundaries must preserve global document IDs and deterministic ranking.
- Missing input must fail rather than publish a successful empty index.
- Short public snippets must not accidentally become full transcript exports.
- Zero vectors, empty text and tied scores must have defined behavior.

## Execution record

- Baseline: 45 Python tests pass. Frontend is still a placeholder.
- Existing Week 2 specification is sufficient authorization to begin this milestone.
- Scope: build the indexing milestone first; do not claim the remaining Week 2 work is done.
- Indexing checks passed; the full embedding build is running. Continue the authorized
  Week 2 plan while it computes: browser worker with verified assets, accessible search UI,
  root/project-path browser checks, and reproducible index/deployment workflows.
- Search UI is delegated with an explicit worker message contract; retrieval and artifacts
  remain owned by the primary agent. Deployment itself remains a separate final action.
- Full embedding build completed in 790.6 seconds. Int8 selected: 98% top-10 overlap
  with fp32 on five comparison queries, versus 54% for binary; not a relevance benchmark.
- Additional delivered work: React search UI, browser worker, root/project-prefix static
  exports, hybrid WASM inference, simulated download failure/retry, responsive viewport
  checks, scheduled builds and Pages workflow. See `reports/week2.md`.
- Review: fixed the confirmed failed-rebuild overwrite bug with content-addressed filenames
  and a regression test. The follow-up browser/deployment review found no material bugs.
- Remaining: publish the prepared site and verify on a physical phone; real-GPU acceleration
  is not exercised on the current browser hardware.
