// Writes student-style questions per captioned lecture with a local Ollama model. Resumable: one JSON
// line per finished lecture, and a rerun skips them. Output stays in data/, which git ignores.
// Usage: npm run questions:generate -- [--source ...] [--lessons ...] [--limit 30] [--parallel 2]
import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { prepareCorpus } from "./corpus.ts";
import { buildPrompt, lectureInputs, parseQuestions, PROMPT_VERSION, sampleByHash } from "./question-prompt.ts";
import type { LectureInput } from "./question-prompt.ts";
import { readPassages, sha256, writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  source: { type: "string", default: "../data/processed/chunks_en.jsonl" },
  lessons: { type: "string", default: "../data/processed/lessons.jsonl" },
  cache: { type: "string", default: "../data/generated-questions" },
  model: { type: "string", default: "qwen3:4b-instruct-2507-q4_K_M" },
  host: { type: "string", default: "http://127.0.0.1:11434" },
  limit: { type: "string" },
  tier: { type: "string" },
  parallel: { type: "string", default: "1" },
} });
const parallel = Number(args.parallel);
if (!Number.isInteger(parallel) || parallel < 1) throw new Error("--parallel must be a positive integer");

const OPTIONS = { temperature: 0.6, top_p: 0.9, repeat_penalty: 1.1, num_ctx: 4096, num_predict: 400 };
const MAX_ATTEMPTS = 2, MIN_QUESTIONS = 5;

const concepts = new Map<string, string>();
for (const line of (await readFile(resolve(args.lessons!), "utf8")).split("\n")) {
  if (!line) continue;
  const lesson = JSON.parse(line) as { course_id: string; lesson_id: number | string; concepts_covered?: string | null };
  if (lesson.concepts_covered) concepts.set(`${lesson.course_id}/${lesson.lesson_id}`, lesson.concepts_covered);
}
const prepared = prepareCorpus(await readPassages(resolve(args.source!))).rows;
const all = lectureInputs(args.tier ? prepared.filter(row => row.tier === args.tier) : prepared, concepts);
const chosen = args.limit ? new Set(sampleByHash(all.map(input => input.key), Number(args.limit))) : null;
const inputs = chosen ? all.filter(input => chosen.has(input.key)) : all;

// The cache belongs to one model and prompt; each lecture line is keyed by its exact prompt, so
// a corpus change regenerates only the lectures whose excerpts changed.
const identity = { model: args.model, prompt: PROMPT_VERSION, options: OPTIONS };
const folder = resolve(args.cache!, sha256(JSON.stringify(identity)).slice(0, 16));
await mkdir(folder, { recursive: true });
await writeAtomic(join(folder, "identity.json"), JSON.stringify(identity, null, 2) + "\n");
const output = join(folder, "questions.jsonl");
const done = new Set<string>();
try {
  for (const line of (await readFile(output, "utf8")).split("\n")) if (line) { const row = JSON.parse(line); if (!row.error) done.add(row.input); }
} catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }

const inputHash = (input: LectureInput) => sha256(buildPrompt(input)).slice(0, 16);
const pending = inputs.filter(input => !done.has(inputHash(input)));
console.log(`${inputs.length} lectures, ${inputs.length - pending.length} already done, ${pending.length} to go; cache ${folder}`);

/** The seed depends only on the lecture, so a rerun reproduces its output as far as the model allows. */
function seed(input: LectureInput, attempt: number): number {
  return parseInt(createHash("sha256").update(`${input.key}:${attempt}`).digest("hex").slice(0, 7), 16);
}

async function generate(input: LectureInput, attempt: number) {
  const response = await fetch(`${args.host}/api/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
    model: args.model, stream: false, think: false, keep_alive: "30m",
    messages: [{ role: "user", content: buildPrompt(input) }],
    options: { ...OPTIONS, seed: seed(input, attempt) },
  }) });
  // A 400 is about this one prompt, so the lecture is recorded as failed and the run goes on; a rerun retries it.
  if (response.status === 400) return { message: { content: `rejected: ${await response.text()}` } } as { message: { content: string }; prompt_eval_count?: number; eval_count?: number; total_duration?: number; done_reason?: string };
  if (!response.ok) throw new Error(`Ollama returned ${response.status}: ${await response.text()}`);
  return await response.json() as { message: { content: string }; prompt_eval_count?: number; eval_count?: number; total_duration?: number; done_reason?: string };
}

const started = performance.now();
let next = 0, finished = 0, failed = 0, tokens = 0;

async function worker() {
  while (next < pending.length) {
    const input = pending[next++];
    let parsed: ReturnType<typeof parseQuestions> = { ideas: [], questions: [] }, attempts = 0, reply: Awaited<ReturnType<typeof generate>> | undefined;
    while (attempts < MAX_ATTEMPTS && parsed.questions.length < MIN_QUESTIONS) {
      reply = await generate(input, ++attempts);
      tokens += reply.eval_count ?? 0;
      const next = parseQuestions(reply.message.content, reply.done_reason === "length");
      if (next.questions.length > parsed.questions.length) parsed = next;
    }
    const { ideas, questions } = parsed;
    const row = questions.length
      ? { lecture: input.key, input: inputHash(input), ideas, questions, attempts, promptTokens: reply?.prompt_eval_count, outputTokens: reply?.eval_count, seconds: (reply?.total_duration ?? 0) / 1e9 }
      : { lecture: input.key, input: inputHash(input), error: "no usable questions", reply: reply?.message.content.slice(0, 300), attempts };
    if (!questions.length) failed++;
    await appendFile(output, JSON.stringify(row) + "\n");
    finished++;
    if (finished % 25 === 0 || finished === pending.length) {
      const elapsed = (performance.now() - started) / 1000;
      console.log(`${finished}/${pending.length} lectures, ${failed} failed, ${(tokens / elapsed).toFixed(1)} tokens/s, ${(elapsed / finished).toFixed(1)} s per lecture, about ${((pending.length - finished) * elapsed / finished / 3600).toFixed(2)} h left`);
    }
  }
}

await Promise.all(Array.from({ length: parallel }, worker));
console.log(`Finished: ${finished} lectures, ${failed} failed, ${((performance.now() - started) / 1000).toFixed(0)} s. Output ${output}`);
