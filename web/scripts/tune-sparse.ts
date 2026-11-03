// Dev-only search over the option D grid, and the comparison with option C. It never reads the test split and never
// writes to public/search: shards live in an overlay folder served to the runtime.
// Grid and verdict rule: docs/superpowers/plans/2026-11-03-sparse-expansion.md.
// Usage: npm run sparse:tune -- --questions <embedded folder>
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createEmbedder } from "../lib/embedding.ts";
import type { SparseWeight } from "../lib/rank.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { mean, metrics, parseBenchmark, round } from "./benchmark.ts";
import { publishQuestions, readEmbedded } from "./question-artifacts.ts";
import { writeAtomic } from "./search-artifacts.ts";
import { publishSparse, readEncoded } from "./sparse-artifacts.ts";
import type { Pooling } from "./sparse-artifacts.ts";

const REVISION = "babf71f3c48695e2e53a978208e8aba48335e3c0";
const { values: args } = parseArgs({ options: {
  questions: { type: "string", default: "../data/generated-questions/1bdef517f3323634/embedded-e49e46e2d79fe43f" },
  out: { type: "string", default: "../reports/sparse-tuning-dev.json" },
} });
const root = resolve("../data/sparse-expansion"), searchFolder = resolve("public/search"), overlay = join(root, "overlay");

const dev = parseBenchmark(await readFile(resolve("eval/benchmark.txt"), "utf8")).filter(query => query.split === "dev" && query.type !== "oos");
const encoder = await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: true });
const queryVectors = new Map<string, Float32Array>();
const embedder = { dispose: async () => {}, embed: async (texts: string[], query?: boolean) => {
  const key = texts.join("\n");
  let vector = queryVectors.get(key);
  if (!vector) queryVectors.set(key, vector = await encoder.embed(texts, query));
  return vector;
} };

type Mode = "keyword" | "hybrid";
type Shape = { input: string; pooling: Pooling; topK: number };
type Row = { query: string; group: string; type: string; rr: number; lectures: string[]; weak: boolean; support: number; ms: number };
type Scores = { all: number; types: Record<string, number> };
const OFF: SparseWeight = { weight: 0, form: "ratio" };
const TYPES = ["exact", "para", "acro", "typo", "var", "stop"];
const GUARDED = ["exact", "acro", "typo"];

function serve(questions: string | null, sparse: string | null) {
  return async (url: string | URL | Request) => {
    const name = String(url).split("/").at(-1)!;
    const folder = name.startsWith("questions-") ? questions : name.startsWith("sparse-") ? sparse : searchFolder;
    if (!folder) return new Response("missing", { status: 404 });
    try { return new Response(await readFile(join(folder, name))); }
    catch (error) { if (error instanceof Error && "code" in error && error.code === "ENOENT") return new Response("missing", { status: 404 }); throw error; }
  };
}

async function measure(runtime: SearchRuntime, mode: Mode, weight: SparseWeight): Promise<Row[]> {
  runtime.sparseWeights = { keyword: OFF, hybrid: OFF, [mode]: weight };
  const rows: Row[] = [];
  for (const query of dev) {
    const response = await runtime.search(query.query, mode);
    if (response.mode !== mode && response.results.length) throw new Error(`${mode} search fell back for "${query.query}"`);
    const lectures = response.results.map(result => result.lecture);
    rows.push({ query: query.query, group: query.group, type: query.type, rr: metrics(lectures, query.gold).rr, lectures, weak: response.weak, support: response.support, ms: response.elapsedMs });
  }
  return rows;
}
const scoresOf = (rows: Row[]): Scores => ({
  all: round(mean(rows.map(row => row.rr))),
  types: Object.fromEntries(TYPES.map(type => [type, round(mean(rows.filter(row => row.type === type).map(row => row.rr)))])),
});
const eligible = (candidate: Scores, reference: Scores) => GUARDED.every(type => candidate.types[type] >= reference.types[type] - 0.01);
const beats = (candidate: Scores, current: Scores) => candidate.types.para > current.types.para || (candidate.types.para === current.types.para && candidate.all > current.all);

/** Top-1 agreement across rewordings of the same concept. */
function agreement(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) if (row.group) groups.set(row.group, [...groups.get(row.group) ?? [], row]);
  let pairs = 0, agree = 0;
  for (const items of groups.values()) for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    pairs++;
    agree += Number(items[i].lectures[0] !== undefined && items[i].lectures[0] === items[j].lectures[0]);
  }
  return { pairs, top1: round(pairs ? agree / pairs : 0) };
}

/** Paired bootstrap of per-query reciprocal rank, seeded, treating queries as independent. */
function bootstrap(after: Row[], before: Row[], type?: string, resamples = 10_000) {
  const pairs = after.map((row, i) => ({ row, change: row.rr - before[i].rr })).filter(item => !type || item.row.type === type);
  let state = 0x5eed;
  const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const means = Array.from({ length: resamples }, () => {
    let sum = 0;
    for (let i = 0; i < pairs.length; i++) sum += pairs[Math.floor(random() * pairs.length)].change;
    return sum / pairs.length;
  }).sort((a, b) => a - b);
  return {
    n: pairs.length, up: pairs.filter(item => item.change > 0).length, down: pairs.filter(item => item.change < 0).length,
    change: round(mean(pairs.map(item => item.change))), low: round(means[Math.floor(resamples * 0.025)]), high: round(means[Math.floor(resamples * 0.975)]),
  };
}

/** Choose on four folds of query groups, score on the fifth. `reference` is always a candidate: "leave it off". */
function crossValidate(reference: Row[], candidates: { name: string; rows: Row[] }[], folds = 5) {
  const foldOf = (row: Row) => parseInt(createHash("sha256").update("seek-sparse-cv:" + (row.group || row.query)).digest("hex").slice(0, 8), 16) % folds;
  const pool = [{ name: "off", rows: reference }, ...candidates];
  const held = new Array<number>(reference.length).fill(0), picks: string[] = [];
  for (let fold = 0; fold < folds; fold++) {
    const train = (rows: Row[]) => rows.filter(row => foldOf(row) !== fold);
    const base = scoresOf(train(reference));
    let best = pool[0], bestScores = base;
    for (const candidate of pool.slice(1)) {
      const scores = scoresOf(train(candidate.rows));
      if (eligible(scores, base) && beats(scores, bestScores)) { best = candidate; bestScores = scores; }
    }
    picks.push(best.name);
    best.rows.forEach((row, i) => { if (foldOf(row) === fold) held[i] = row.rr; });
  }
  const paraphrase = (values: number[]) => round(mean(values.filter((_, i) => reference[i].type === "para")));
  return { picks, referencePara: paraphrase(reference.map(row => row.rr)), crossValidatedPara: paraphrase(held), referenceAll: round(mean(reference.map(row => row.rr))), crossValidatedAll: round(mean(held)) };
}

const moved = (after: Row[], before: Row[]) => after.flatMap((row, i) => row.rr === before[i].rr ? [] : [{ query: row.query, type: row.type, before: round(before[i].rr), after: round(row.rr), top: row.lectures[0] ?? null }]);
const latency = (rows: Row[]) => { const times = rows.map(row => row.ms).sort((a, b) => a - b); return { median: round(times[times.length >> 1]), p95: round(times[Math.floor(times.length * 0.95)]) }; };

// Option C, as frozen and committed.
const questionsFolder = join(overlay, "c");
await mkdir(questionsFolder, { recursive: true });
await publishQuestions(await readEmbedded(resolve(args.questions!), "prefixed"), searchFolder, questionsFolder, { form: "prefixed", maxRank: 50 });

const baseRuntime = new SearchRuntime(serve(null, null), () => {}, async () => embedder);
await baseRuntime.initialize("");
const cRuntime = new SearchRuntime(serve(questionsFolder, null), () => {}, async () => embedder);
await cRuntime.initialize("");
const base = { keyword: await measure(baseRuntime, "keyword", OFF), hybrid: await measure(baseRuntime, "hybrid", OFF) };
const c = await measure(cRuntime, "hybrid", OFF);
const reference = { keyword: scoresOf(base.keyword), hybrid: scoresOf(base.hybrid), c: scoresOf(c) };
console.log("baseline", JSON.stringify(reference));

// Reproduce the recorded numbers before trusting anything measured here.
const expected: [string, number, number][] = [["keyword paraphrase", reference.keyword.types.para, 0.715], ["hybrid paraphrase", reference.hybrid.types.para, 0.759], ["option C paraphrase", reference.c.types.para, 0.782]];
for (const [name, actual, want] of expected) if (actual !== want) throw new Error(`${name}: expected ${want}, measured ${actual}. Stopping before any option D number.`);

const encoded = new Map<string, Awaited<ReturnType<typeof readEncoded>>>();
const manifests = new Map<string, Awaited<ReturnType<typeof publishSparse>>>();
const runtimes = new Map<string, SearchRuntime>();
async function runtimeFor(shape: Shape, withC: boolean) {
  const name = `${shape.input}-${shape.pooling}-${shape.topK}`, key = `${name}-${withC}`;
  let runtime = runtimes.get(key);
  if (runtime) return runtime;
  const folder = join(overlay, name);
  if (!manifests.has(name)) {
    await mkdir(folder, { recursive: true });
    if (!encoded.has(shape.input)) encoded.set(shape.input, await readEncoded(root, REVISION, shape.input));
    const manifest = await publishSparse(encoded.get(shape.input)!, searchFolder, folder, shape);
    manifests.set(name, manifest);
    console.log(`${name}: ${manifest.postings} postings, ${manifest.index.bytes + manifest.meta.bytes} bytes`);
  }
  runtime = new SearchRuntime(serve(withC ? questionsFolder : null, folder), () => {}, async () => embedder);
  await runtime.initialize("");
  runtimes.set(key, runtime);
  return runtime;
}

const log: unknown[] = [];
type Trial = { name: string; shape: Shape; weight: SparseWeight; rows: Row[]; scores: Scores };
async function trial(stage: string, mode: Mode, shape: Shape, weight: SparseWeight, withC = false): Promise<Trial> {
  const rows = await measure(await runtimeFor(shape, withC), mode, weight);
  const scores = scoresOf(rows), name = `${shape.input}/${shape.pooling}/${shape.topK}/${weight.form}/${weight.weight}`;
  log.push({ stage, mode, withC, shape, weight, scores });
  console.log(stage, mode, withC ? "with C" : "", name, `para ${scores.types.para} all ${scores.all} exact ${scores.types.exact} acro ${scores.types.acro} typo ${scores.types.typo}`);
  return { name, shape, weight, rows, scores };
}

// Stage 1, index shape, keyword mode: the mode option D targets.
const shapes: Shape[] = [];
for (const input of ["passage", "titled"]) for (const pooling of ["max", "top3"] as Pooling[]) for (const topK of [100, 200, 400]) shapes.push({ input, pooling, topK });
const stage1: Trial[] = [];
for (const shape of shapes) stage1.push(await trial("shape", "keyword", shape, { weight: 1, form: "ratio" }));
let winner: Trial | null = null;
for (const item of stage1) if (eligible(item.scores, reference.keyword) && (!winner || beats(item.scores, winner.scores))) winner = item;
const shapeHeldGuards = winner !== null;
// No shape held the guards at weight 1: take the best paraphrase, and let stage 2's smaller weights find out.
if (!winner) for (const item of stage1) if (!winner || beats(item.scores, winner.scores)) winner = item;
const shape = winner!.shape;
console.log("shape", JSON.stringify(shape), "held guards at weight 1:", shapeHeldGuards);

// Stage 2 and 3, form and weight.
const WEIGHTS = [0.25, 0.5, 1, 1.5, 2, 3];
async function stage(name: string, mode: Mode, referenceScores: Scores, withC: boolean) {
  const trials: Trial[] = [];
  for (const form of ["ratio", "z"] as const) for (const weight of WEIGHTS) trials.push(await trial(name, mode, shape, { weight, form }, withC));
  let best: Trial | null = null;
  for (const item of trials) if (eligible(item.scores, referenceScores) && beats(item.scores, best?.scores ?? referenceScores)) best = item;
  return { trials, best };
}
const keyword = await stage("keyword-weights", "keyword", reference.keyword, false);
const hybrid = await stage("hybrid-weights", "hybrid", reference.hybrid, false);
const withC = await stage("c-plus-d-weights", "hybrid", reference.c, true);

// Shards at weight 0 must change nothing.
const atZero = { keyword: await measure(await runtimeFor(shape, false), "keyword", OFF), hybrid: await measure(await runtimeFor(shape, false), "hybrid", OFF) };
const differ = (a: Row[], b: Row[]) => a.filter((row, i) => row.lectures.join() !== b[i].lectures.join() || row.support !== b[i].support).length;
const weightZeroDiffers = { keyword: differ(atZero.keyword, base.keyword), hybrid: differ(atZero.hybrid, base.hybrid) };
if (weightZeroDiffers.keyword || weightZeroDiffers.hybrid) throw new Error(`Shards at weight 0 changed ranking: ${JSON.stringify(weightZeroDiffers)}`);

const compare = (after: Row[], before: Row[]) => ({
  paraphrase: bootstrap(after, before, "para"), all: bootstrap(after, before), types: { before: scoresOf(before), after: scoresOf(after) },
  agreement: { before: agreement(before), after: agreement(after) }, weakChanged: after.filter((row, i) => row.weak !== before[i].weak).length,
  latencyMs: { before: latency(before), after: latency(after) }, moved: moved(after, before),
});
const dKeyword = keyword.best?.rows ?? base.keyword, dHybrid = hybrid.best?.rows ?? base.hybrid, cPlusD = withC.best?.rows ?? c;
const chosen = { shape, shapeHeldGuards, keyword: keyword.best?.weight ?? null, hybrid: hybrid.best?.weight ?? null, cPlusD: withC.best?.weight ?? null };
const manifest = manifests.get(`${shape.input}-${shape.pooling}-${shape.topK}`)!;
const report = {
  split: "dev", generated: new Date().toISOString(), plan: "docs/superpowers/plans/2026-11-03-sparse-expansion.md", reference, chosen,
  bytes: { index: manifest.index.bytes, meta: manifest.meta.bytes, postings: manifest.postings },
  weightZeroDiffers,
  comparisons: {
    keywordDAgainstBaseline: compare(dKeyword, base.keyword),
    hybridCAgainstBaseline: compare(c, base.hybrid),
    hybridDAgainstBaseline: compare(dHybrid, base.hybrid),
    hybridDAgainstC: compare(dHybrid, c),
    hybridCPlusDAgainstC: compare(cPlusD, c),
  },
  crossValidation: {
    keyword: crossValidate(base.keyword, [...stage1, ...keyword.trials]),
    hybrid: crossValidate(base.hybrid, hybrid.trials),
    cPlusD: crossValidate(c, withC.trials),
  },
  trials: log,
};
await writeAtomic(resolve(args.out!), JSON.stringify(report, null, 2) + "\n");
console.log("chosen", JSON.stringify(chosen));
console.log(JSON.stringify(report.crossValidation));
await encoder.dispose();
