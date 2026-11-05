// Lecture-level benchmark of the shipped runtime, in both modes, exactly as the browser runs it.
// Usage: npm run search:eval -- [--split dev|test|all] [--out ../reports/search-eval.json] [--no-questions] [--no-sparse]
// Weights are fixed by the design. Never tune them against the test split.
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createEmbedder } from "../lib/embedding.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { mean, metrics, parseBenchmark, parseForumBenchmark, round } from "./benchmark.ts";
import { writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  split: { type: "string", default: "dev" },
  out: { type: "string", default: "../reports/search-eval.json" },
  "no-questions": { type: "boolean", default: false },
  "no-sparse": { type: "boolean", default: false },
  source: { type: "string", default: "../data/processed/chunks_en.jsonl" },
  search: { type: "string", default: "public/search" },
  "partial-gold": { type: "boolean", default: false },
  forum: { type: "boolean", default: false },
} });
if (!["dev", "test", "all"].includes(args.split!)) throw new Error("--split must be dev, test or all");

function auroc(positive: number[], negative: number[]) {
  let wins = 0;
  for (const a of positive) for (const b of negative) wins += a > b ? 1 : a === b ? .5 : 0;
  return positive.length && negative.length ? wins / (positive.length * negative.length) : null;
}

const queries = args.forum
  ? parseForumBenchmark(await readFile(resolve("eval/benchmark-forum.jsonl"), "utf8"))
  : parseBenchmark(await readFile(resolve("eval/benchmark.txt"), "utf8"));
const known = new Set<string>();
for (const line of (await readFile(resolve(args.source!), "utf8")).split("\n")) {
  if (line) { const row = JSON.parse(line); known.add(`${row.course_id}/${row.lesson_id}`); }
}
// A corpus without some benchmark courses keeps the queries it can still answer. Gold it no longer holds
// is removed, and a query left with none is skipped: it is not out of scope, its course is just absent.
let skipped = 0;
const inCorpus = queries.filter(query => {
  const missing = [...query.gold].filter(id => !known.has(id));
  if (missing.length && !args["partial-gold"]) throw new Error(`Unknown gold lecture ${missing[0]} for "${query.query}"`);
  for (const id of missing) query.gold.delete(id);
  if (missing.length && !query.gold.size) { skipped++; return false; }
  return true;
});
if (skipped) console.log(`Skipped ${skipped}/${queries.length} queries whose gold courses are not in this corpus`);
const selected = inCorpus.filter(query => args.split === "all" || query.split === args.split);

let encoder: Awaited<ReturnType<typeof createEmbedder>> | undefined;
const runtime = new SearchRuntime(async url => {
  if (args["no-questions"] && String(url).endsWith("questions-manifest.json")) return new Response("missing", {status: 404});
  if (args["no-sparse"] && String(url).endsWith("sparse-manifest.json")) return new Response("missing", {status: 404});
  try { return new Response(await readFile(join(resolve(args.search!), String(url).split("/").at(-1)!))); }
  catch (error) { if (error instanceof Error && "code" in error && error.code === "ENOENT") return new Response("missing", {status: 404}); throw error; }
}, () => {}, async () => encoder ??= await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: true }));

type Row = { query: string; type: string; split: string; mode: string; rr: number; first: number; top10: number; ndcg: number; top: string[]; support?: number; weak?: boolean; elapsedMs?: number };
const rows: Row[] = [];
try {
  await runtime.initialize("");
  for (const mode of ["keyword", "hybrid"] as const) {
    for (const query of selected) {
      const response = await runtime.search(query.query, mode);
      if (response.mode !== mode && response.results.length) throw new Error(`${mode} search fell back to ${response.mode} for "${query.query}"`);
      const lectures = response.results.map(result => result.lecture);
      rows.push({ query: query.query, type: query.type, split: query.split, mode, ...metrics(lectures, query.gold), top: lectures.slice(0, 3), support: response.support, weak: response.weak, elapsedMs: response.elapsedMs });
    }
  }
} finally { await encoder?.dispose(); }

function summarize(subset: Row[]) {
  const answerable = subset.filter(row => row.type !== "oos");
  const by = (items: Row[]) => ({ n: items.length, mrr: round(mean(items.map(r => r.rr))), first: round(mean(items.map(r => r.first))), top10: round(mean(items.map(r => r.top10))), ndcg: round(mean(items.map(r => r.ndcg))) });
  const types = Object.fromEntries(["exact", "para", "acro", "typo", "var", "stop", "forum"].map(type => [type, by(answerable.filter(r => r.type === type))]));
  const groups = new Map<string, Row[]>();
  for (const row of answerable) {
    const group = queries.find(query => query.query === row.query)!.group;
    if (group) groups.set(group, [...groups.get(group) ?? [], row]);
  }
  let pairs = 0, agree = 0, jaccard = 0;
  for (const items of groups.values()) for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = new Set(items[i].top), b = new Set(items[j].top);
    pairs++; agree += Number(items[i].top[0] !== undefined && items[i].top[0] === items[j].top[0]);
    jaccard += (a.size || b.size) ? [...a].filter(id => b.has(id)).length / new Set([...a, ...b]).size : 1;
  }
  const times = subset.map(r => r.elapsedMs ?? 0).sort((a, b) => a - b);
  const summary: Record<string, unknown> = { all: by(answerable), types, latencyMs: { median: Math.round(times[times.length >> 1] ?? 0), p95: Math.round(times[Math.floor(times.length * .95)] ?? 0) }, agreement: { pairs, top1: round(pairs ? agree / pairs : 0), top3Jaccard: round(pairs ? jaccard / pairs : 0) } };
  if (subset.some(row => row.support !== undefined)) {
    const positive = answerable.map(r => r.support!), negative = subset.filter(r => r.type === "oos").map(r => r.support!);
    const sorted = [...positive].sort((a, b) => a - b);
    const area = auroc(positive, negative);
    summary.weak = {
      auroc: area === null ? null : round(area),
      fifthPercentileSupport: sorted[Math.floor(sorted.length * .05)],
      answerableKept: round(mean(answerable.map(r => Number(!r.weak)))),
      outOfScopeFlagged: round(mean(subset.filter(r => r.type === "oos").map(r => Number(r.weak)))),
      outOfScope: negative.length,
    };
  }
  return summary;
}

const report: Record<string, unknown> = { generated: new Date().toISOString(), split: args.split, benchmark: "web/eval/benchmark.txt", modes: {} as Record<string, unknown> };
for (const mode of ["keyword", "hybrid"]) {
  const splits: Record<string, unknown> = {};
  for (const split of args.split === "all" ? ["dev", "test"] : [args.split!]) splits[split] = summarize(rows.filter(r => r.mode === mode && r.split === split));
  (report.modes as Record<string, unknown>)[mode] = splits;
}
report.note = "Lecture-level relevance from Claude-written title labels; not an independent assessment. Weights are fixed; weak-match thresholds come from the dev split only.";
report.queries = rows;
await writeAtomic(resolve(args.out!), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report.modes, null, 2));
