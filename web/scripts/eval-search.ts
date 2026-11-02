// Lecture-level benchmark of the shipped runtime, in both modes, exactly as the browser runs it.
// Usage: npm run search:eval -- [--split dev|test|all] [--out ../reports/search-eval.json]
// Weights are fixed by the design. Never tune them against the test split.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createEmbedder } from "../lib/embedding.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  split: { type: "string", default: "dev" },
  out: { type: "string", default: "../reports/search-eval.json" },
} });
if (!["dev", "test", "all"].includes(args.split!)) throw new Error("--split must be dev, test or all");

/** Benchmark course codes. Gold labels come from lecture titles; concepts_covered was held out. */
const CODES: Record<string, string> = {ACA1:"106102229",ACA2:"106103206",AGT:"106104170",ANLP:"106106211",BC:"106105235",BIA:"106106361",CPA:"106106210",CC:"106105167",CCDS:"106104182",CD:"106105190",CN:"106105154",CA:"106106134",CAO:"106105163",CG:"106103224",COA:"106103180",CSP:"106106248",DBMS:"106105175",DL:"106105215",DLCV:"106106224",DPIP:"106101182",DAA:"106106131",DS:"106105192",ESD:"106105193",HCI:"106106575",IS2:"106106141",CRY:"106107155",HS:"106106931",I40:"106105195",IOT:"106105166",LLM:"106102576",IPC:"106104128",LP:"106104356",MLES:"106105238",ML:"106106202",MA:"106104149",OOSD:"106105224",PCS:"106104467",PSC:"106105171",CPP:"106105234",PDSA:"106106127",PY:"106106212",RTS:"106105229",SN:"106106169",SCD:"106101235",SI:"106105219",TS:"106101578",VLSI:"106105161"};

type Query = { type: string; group: string; query: string; gold: Set<string>; split: "dev" | "test" };

export function parseBenchmark(text: string): Query[] {
  return text.split("\n").filter(line => line && !line.startsWith("#")).map(line => {
    const [type, group, query, gold = ""] = line.split("|");
    const lectures = new Set<string>();
    for (const part of gold.split(";").filter(Boolean)) {
      const [code, ids] = part.split(":");
      if (!CODES[code]) throw new Error(`Unknown course code ${code}`);
      for (const id of ids.split(",")) lectures.add(`${CODES[code]}/${id}`);
    }
    const hash = parseInt(createHash("sha256").update("seek-bench-1:" + (group || query)).digest("hex").slice(0, 8), 16);
    return { type, group, query, gold: lectures, split: hash % 2 ? "dev" : "test" };
  });
}

function metrics(lectures: string[], gold: Set<string>) {
  const rank = lectures.slice(0, 10).findIndex(id => gold.has(id));
  let dcg = 0, ideal = 0;
  lectures.slice(0, 10).forEach((id, i) => { if (gold.has(id)) dcg += 1 / Math.log2(i + 2); });
  for (let i = 0; i < Math.min(10, gold.size); i++) ideal += 1 / Math.log2(i + 2);
  return { rr: rank < 0 ? 0 : 1 / (rank + 1), first: Number(rank === 0), top10: Number(rank >= 0), ndcg: ideal ? dcg / ideal : 0 };
}

const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
const round = (value: number) => Math.round(value * 1000) / 1000;

function auroc(positive: number[], negative: number[]) {
  let wins = 0;
  for (const a of positive) for (const b of negative) wins += a > b ? 1 : a === b ? .5 : 0;
  return positive.length && negative.length ? wins / (positive.length * negative.length) : null;
}

const queries = parseBenchmark(await readFile(resolve("eval/benchmark.txt"), "utf8"));
const known = new Set<string>();
for (const line of (await readFile(resolve("../data/processed/chunks_en.jsonl"), "utf8")).split("\n")) {
  if (line) { const row = JSON.parse(line); known.add(`${row.course_id}/${row.lesson_id}`); }
}
for (const query of queries) for (const id of query.gold) if (!known.has(id)) throw new Error(`Unknown gold lecture ${id} for "${query.query}"`);
const selected = queries.filter(query => args.split === "all" || query.split === args.split);

let encoder: Awaited<ReturnType<typeof createEmbedder>> | undefined;
const runtime = new SearchRuntime(async url => {
  try { return new Response(await readFile(join(resolve("public/search"), String(url).split("/").at(-1)!))); }
  catch (error) { if (error instanceof Error && "code" in error && error.code === "ENOENT") return new Response("missing", {status: 404}); throw error; }
}, () => {}, async () => encoder ??= await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: true }));

type Row = { query: string; type: string; split: string; mode: string; rr: number; first: number; top10: number; ndcg: number; top: string[]; support?: number; weak?: boolean };
const rows: Row[] = [];
try {
  await runtime.initialize("");
  for (const mode of ["keyword", "hybrid"] as const) {
    for (const query of selected) {
      const response = await runtime.search(query.query, mode);
      if (response.mode !== mode && response.results.length) throw new Error(`${mode} search fell back to ${response.mode} for "${query.query}"`);
      const lectures = response.results.map(result => result.lecture);
      rows.push({ query: query.query, type: query.type, split: query.split, mode, ...metrics(lectures, query.gold), top: lectures.slice(0, 3), support: response.support, weak: response.weak });
    }
  }
} finally { await encoder?.dispose(); }

function summarize(subset: Row[]) {
  const answerable = subset.filter(row => row.type !== "oos");
  const by = (items: Row[]) => ({ n: items.length, mrr: round(mean(items.map(r => r.rr))), first: round(mean(items.map(r => r.first))), top10: round(mean(items.map(r => r.top10))), ndcg: round(mean(items.map(r => r.ndcg))) });
  const types = Object.fromEntries(["exact", "para", "acro", "typo", "var", "stop"].map(type => [type, by(answerable.filter(r => r.type === type))]));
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
  const summary: Record<string, unknown> = { all: by(answerable), types, agreement: { pairs, top1: round(pairs ? agree / pairs : 0), top3Jaccard: round(pairs ? jaccard / pairs : 0) } };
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
