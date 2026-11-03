// Dev-only coordinate search over the question configuration. It never reads the test split.
// Stages: document form, filter rank, hybrid weights, keyword weight. Selection follows the decision
// rule's shape: highest paraphrase MRR among settings where exact, acronym and typo MRR
// fall by no more than 0.01, ties broken by overall MRR.
// Usage: npm run questions:tune -- --embedded <folder>
import { mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createEmbedder } from "../lib/embedding.ts";
import type { QuestionWeights } from "../lib/rank.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { mean, metrics, parseBenchmark, round } from "./benchmark.ts";
import { publishQuestions, readEmbedded } from "./question-artifacts.ts";
import type { QuestionForm } from "./question-artifacts.ts";
import { writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  embedded: { type: "string" },
  out: { type: "string", default: "../reports/questions-tuning-dev.json" },
} });
if (!args.embedded) throw new Error("--embedded is required");
const embeddedFolder = resolve(args.embedded), searchFolder = resolve("public/search"), work = resolve("../data/generated-questions/tune");

const dev = parseBenchmark(await readFile(resolve("eval/benchmark.txt"), "utf8")).filter(query => query.split === "dev" && query.type !== "oos");
const encoder = await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: true });
const queryVectors = new Map<string, Float32Array>();
const embedder = { dispose: async () => {}, embed: async (texts: string[], query?: boolean) => {
  const key = texts.join("\n");
  let vector = queryVectors.get(key);
  if (!vector) queryVectors.set(key, vector = await encoder.embed(texts, query));
  return vector;
} };
const serveFrom = (first: string | null) => async (url: string | URL | Request) => {
  const name = String(url).split("/").at(-1)!;
  if (name === "sparse-manifest.json" || (name === "questions-manifest.json" && !first)) return new Response("missing", { status: 404 });
  for (const folder of [first, searchFolder]) {
    if (!folder) continue;
    try { return new Response(await readFile(join(folder, name))); }
    catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error; }
  }
  return new Response("missing", { status: 404 });
};

type Scores = { all: number; types: Record<string, number> };
async function measure(runtime: SearchRuntime, mode: "keyword" | "hybrid"): Promise<Scores> {
  const rows: { type: string; rr: number }[] = [];
  for (const query of dev) {
    const response = await runtime.search(query.query, mode);
    if (response.mode !== mode && response.results.length) throw new Error(`${mode} search fell back for "${query.query}"`);
    rows.push({ type: query.type, rr: metrics(response.results.map(result => result.lecture), query.gold).rr });
  }
  const types = Object.fromEntries(["exact", "para", "acro", "typo", "var", "stop"].map(type => [type, round(mean(rows.filter(row => row.type === type).map(row => row.rr)))]));
  return { all: round(mean(rows.map(row => row.rr))), types };
}

const baseRuntime = new SearchRuntime(serveFrom(null), () => {}, async () => embedder);
await baseRuntime.initialize("");
const baseline = { keyword: await measure(baseRuntime, "keyword"), hybrid: await measure(baseRuntime, "hybrid") };
console.log("baseline", JSON.stringify(baseline));

/** Eligible when the guarded types hold; better when paraphrase, then all queries, are higher. */
function better(mode: "keyword" | "hybrid", candidate: Scores, current: Scores | null): boolean {
  if (["exact", "acro", "typo"].some(type => candidate.types[type] < baseline[mode].types[type] - 0.01)) return false;
  if (!current) return true;
  return candidate.types.para > current.types.para || (candidate.types.para === current.types.para && candidate.all > current.all);
}

const log: unknown[] = [];
const runtimes = new Map<string, SearchRuntime>();
async function runtimeFor(form: QuestionForm, maxRank: number | null) {
  const key = `${form}-${maxRank}`;
  let runtime = runtimes.get(key);
  if (!runtime) {
    const folder = join(work, key);
    await mkdir(folder, { recursive: true });
    const manifest = await publishQuestions(await readEmbedded(embeddedFolder, form), searchFolder, folder, { form, maxRank });
    runtime = new SearchRuntime(serveFrom(folder), () => {}, async () => embedder);
    await runtime.initialize("");
    runtimes.set(key, runtime);
    console.log(`${key}: ${manifest.questions} questions, ${manifest.vectors.bytes} vector bytes`);
  }
  return runtime;
}
async function trial(stage: string, mode: "keyword" | "hybrid", form: QuestionForm, maxRank: number | null, weight: { text: number; cos: number }) {
  const runtime = await runtimeFor(form, maxRank);
  const weights: QuestionWeights = { keyword: { text: 0, cos: 0 }, hybrid: { text: 0, cos: 0 }, [mode]: weight };
  runtime.questionWeights = weights;
  const scores = await measure(runtime, mode);
  log.push({ stage, mode, form, maxRank, weight, scores });
  console.log(stage, mode, form, maxRank, JSON.stringify(weight), `para ${scores.types.para} all ${scores.all} exact ${scores.types.exact} acro ${scores.types.acro} typo ${scores.types.typo}`);
  return scores;
}

// Starting weights are mid-grid guesses, only used to compare forms and filters.
const START = { text: 1, cos: 1.5 };
let best: Scores | null = null, form: QuestionForm = "bare", maxRank: number | null = null;
for (const candidate of ["bare", "title", "prefixed"] as QuestionForm[]) {
  const scores = await trial("form", "hybrid", candidate, null, { text: 0, cos: START.cos });
  if (better("hybrid", scores, best)) { best = scores; form = candidate; }
}
best = null;
for (const candidate of [null, 1000, 200, 50, 20]) {
  const scores = await trial("filter", "hybrid", form, candidate, START);
  if (better("hybrid", scores, best)) { best = scores; maxRank = candidate; }
}
best = null;
let hybrid = START;
for (const cos of [0, 0.5, 1, 1.5, 2, 3]) for (const text of [0, 0.5, 1, 1.5, 2]) {
  const scores = await trial("hybrid-weights", "hybrid", form, maxRank, { text, cos });
  if (better("hybrid", scores, best)) { best = scores; hybrid = { text, cos }; }
}
const hybridScores = best;
best = null;
let keyword = { text: 0, cos: 0 };
for (const text of [0, 0.25, 0.5, 1, 1.5, 2, 3]) {
  const scores = await trial("keyword-weight", "keyword", form, maxRank, { text, cos: 0 });
  if (better("keyword", scores, best)) { best = scores; keyword = { text, cos: 0 }; }
}
const chosen = { form, maxRank, weights: { keyword, hybrid } };
console.log("chosen", JSON.stringify(chosen));
await writeAtomic(resolve(args.out!), JSON.stringify({ split: "dev", generated: new Date().toISOString(), baseline, chosen, chosenScores: { keyword: best, hybrid: hybridScores }, trials: log }, null, 2) + "\n");
await rm(work, { recursive: true, force: true });
await encoder.dispose();
