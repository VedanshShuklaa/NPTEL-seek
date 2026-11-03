# Generated student questions (option C) Implementation Plan

> **For agentic workers:** executed natively in the session that wrote it, on branch
> `feat/generated-questions`. Steps use checkbox syntax for tracking.
>
> **Status, 3 November 2026:** Tasks 1 to 5 are done. Results and the two departures from this plan are in
> `docs/research/2026-11-03-generated-questions.md`: output moved from a JSON schema to plain lines, and a
> bounded extra fusion search ran on dev. The paraphrase plan artifact could not be updated ("artifact not found").

**Goal:** Close the paraphrase gap with questions a small open model writes offline for each
captioned lecture, kept in their own index and used only for ranking.

**Architecture:** Offline: Ollama writes questions per lecture (resumable), arctic-embed-xs embeds
them, a lenient Doc2Query-- filter drops those whose own lecture has no close passage, and a publish
step writes optional gzip shards next to the existing index. Query time: two lecture features in
`rankLectures`, a keyword match against question terms and the closest question vector. No model call
beyond the embedder hybrid already loads.

**Tech Stack:** Node 24 TypeScript scripts, Ollama 0.30 HTTP API with a JSON schema `format`,
`qwen3:4b-instruct-2507-q4_K_M` (Apache-2.0, checked on the Hugging Face card for
`Qwen/Qwen3-4B-Instruct-2507` on 3 November 2026), `node --test`.

**Spec:** `docs/research/2026-11-02-wording-mismatch.md`, section C.

## Global Constraints

- No paid API. No model call per search except the existing hybrid embedder.
- Generated questions affect ranking only. Their text is never published in `public/search` or shown.
- Every moment comes from a real caption with its real timestamp.
- Keyword mode downloads no model.
- Tune on dev only. One test run after the configuration is frozen.
- Decision rule: paraphrase MRR up by at least 0.05, exact, acronym and typo MRR down by no more than
  0.01. The rule names a human-written test set. None exists yet, so a test result on the
  Claude-written split is provisional and must be reported as such.
- Baselines (audited labels, `reports/search-eval.json`): hybrid test paraphrase 0.668, all 0.881,
  exact 0.947; keyword test paraphrase 0.540.
- The weak-match flag and its thresholds stay unchanged: question features never feed `support`.
- A query with no transcript, title or course match stays unmatched, so the title-only fallback and
  out-of-scope behaviour hold. Questions can reorder real matches and add lectures to them.

## Anti-contamination rules

- The prompt's few-shot examples come from outside computer science.
- The pilot sample is drawn by hash from all lectures, not from gold labels.
- The prompt is changed only for defects seen in pilot output (format, admin talk, jargon echo),
  never by comparing against benchmark queries.
- The prompt is frozen before any ranking number is computed. Its hash is part of the cache identity.

## Review Focus

1. A lecture with no surviving question: ranks as it does today.
2. A lecture matched only through a question in keyword mode: opens at the question's nearest real
   passage, not at second 0 by accident.
3. A question that echoes a title on a misaligned lesson: the filter should drop it when no passage
   of that lesson is close.
4. Question artifacts missing, stale (other fingerprint) or failing to download: search still works.
5. Model returns broken JSON, fewer questions or repeated text: one retry, then a recorded failure
   that does not stop the run.

## Scope order

The site and benchmark use the 120-course sample (1,328 lectures), so generate those first and measure.
Extend to all 3,446 all-CS lectures only if the result passes; the cache is per lecture, so nothing
is redone.

---

### Task 1: Prompt, passage selection and cleaning

**Files:** create `web/scripts/question-prompt.ts`; test `web/tests/question-prompt.test.ts`.

**Produces:** `lectureInputs(rows, concepts): LectureInput[]`, `selectPassages(windows, idf)`,
`buildPrompt(input): string`, `cleanQuestions(raw: unknown): string[]`, `PROMPT_VERSION`.

- [x] Failing tests: distinctive windows win over filler; output stays under the character cap and in
      time order; prompt carries title and concepts when present; cleaning drops admin talk, duplicates and
      out-of-range lengths; bad shapes return `[]`.
- [x] Implement; tests pass.

### Task 2: Resumable generator

**Files:** create `web/scripts/generate-questions.ts`; modify `web/package.json`.

**Consumes:** Task 1. **Produces:** `data/generated-questions/<key>/questions.jsonl`, one line per
lecture: `{lecture, input, questions, attempts, promptTokens, outputTokens, seconds}`, or
`{lecture, input, error, attempts}`.

- [x] Run with `--limit 30` (hash-sampled) and read the output; fix defects under the rules above.
- [x] Freeze the prompt, commit, and run in the background.

### Task 3: Question index format and ranker features

**Files:** create `web/lib/questions.ts`; modify `web/lib/rank.ts`, `web/lib/search-runtime.ts`;
test `web/tests/questions.test.ts`.

**Produces:** `QuestionIndex`, `decodeQuestions`, `encodeQuestions`, `QUESTION_WEIGHTS`,
`rankLectures(catalog, variants, semantic?, limit?, weights?)` reading `catalog.questions` and
`semantic.questions`.

- [x] Failing tests: keyword match lifts the right lecture; question-only lecture opens at its anchor;
      no base match stays empty; support equal with and without questions; a lecture with no
      questions scores as today; stale fingerprint is ignored; missing vector shard still searches.
- [x] Implement; tests pass, existing suite passes.

### Task 4: Embed, filter and publish

**Files:** create `web/scripts/embed-questions.ts`, `web/scripts/publish-questions.ts`; test in
`web/tests/questions.test.ts`.

**Produces:** per-question own-lecture rank and anchor, vectors per document form, and
`questions-manifest.json` with shards in `public/search`.

- [x] Failing test: publish roundtrip keeps lecture and anchor mapping; shards contain no question text.
- [x] Implement; run on the real output.

### Task 5: Dev tuning, test run, write-up

**Files:** create `web/scripts/tune-questions.ts`; modify `web/scripts/eval-search.ts`; write
`docs/research/2026-11-03-generated-questions.md`, `reports/search-eval-questions.json`,
`PROGRESS.md`.

Pre-registered dev grid, by coordinate descent: question document form (bare, with lecture title, query
prefix); filter rank (none, 1000, 200, 50, 20); keyword weight 0–2; cosine weight 0–3.

- [x] Freeze on dev, then run test once. Report paraphrase, exact, acronym, typo, rewording agreement,
      query latency and download size against the baseline, with the provisional caveat.
- [x] Inspect moved queries by hand for contamination: did a win come from question wording that
      resembles the Claude-written query rather than the student's own?
- [x] Update the paraphrase plan artifact and `PROGRESS.md`.
