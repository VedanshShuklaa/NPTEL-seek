# Search quality continuation plan

**Goal:** Implement the two reported search-quality improvements and a durable shared handoff.
**Spec:** `docs/claude-search-quality-handoff.md`; current status lives in `PROGRESS.md`.
**Architecture:** Shared deterministic query planning feeds BM25 and dense queries. Merge
query variants without multiple synonym votes. Keep metadata-only lecture discovery in
a separate checksummed artifact and result section; passage IDs/embeddings stay unchanged.

## Constraints

- Preserve corpus/order hashes, timing validation, raw-cache exclusion and static export.
- No invented transcript snippet or matching timestamp for a metadata-only lecture.
- Keep BST's bounded-skew interpretation reachable; support literal-only searches.
- Expose interpretation and actual searchable course count; no silent forced expansion.
- No claim that nearest-neighbor scores are calibrated relevance confidence.
- Preserve uncommitted work; all agents use `PROGRESS.md` for claims and continuation.

## Tasks

1. [x] Create shared tracker and Claude/all-agent entry instructions.
2. [x] Test-first `web/lib/query.ts`: reviewed glossary, case/word boundaries, context,
   literal option and max-score merging across variants. Feed runtime and CLI alike.
3. [x] Test-first `web/lib/discovery.ts` and `web/scripts/build-discovery.ts`: title-only
   catalog, coverage and shard descriptor; consume saved lessons/courses/passages.
4. [x] Integrate optional discovery loading and separately typed lecture suggestions in
   runtime/worker. Test no fabricated `start`/`end` fields and project-prefix URLs.
5. [x] Update the incumbent UI: interpretation controls, coverage, distinct lecture links.
6. [x] Rebuild derived discovery data (no embedding rebuild), run full suites/static exports,
   actual-corpus BST/Undecidability checks and browser retry/mobile/base-path checks.
7. [x] Review changes and update shared progress, diagnosis status and remaining milestones.

## Completion evidence

See `PROGRESS.md` for current handoff. This continuation delivered 31 passing Node tests
(including the real model), 45 passing Python tests, 18 targeted corpus cases and 10
project-prefix browser checks. Fixed the review's stale-meaning-on-edit finding. Added
a tested model-load deadline after a cold-download stall. The cloud subtitle-host probe
also completed 40/40. Timestamped ToC ingestion, relevance evaluation, public deployment
and physical-device testing remain outstanding; they are not marked complete here.

## Review focus

- Alias ambiguity/unknown acronyms/substrings; variants must not multiply one result's vote.
- Dense failure must preserve expanded keyword retrieval and literal-only behavior.
- Optional discovery absence/corruption must not break passage search.
- Metadata-only results must never masquerade as timed matching passages.
- Metadata-derived discovery must match current passage corpus and preserve base paths.
