/** Parsing and per-query metrics for `eval/benchmark.txt`, shared by evaluation and dev tuning. */
import { createHash } from "node:crypto";

/** Benchmark course codes. Gold labels come from lecture titles; concepts_covered was held out. */
const CODES: Record<string, string> = {ACA1:"106102229",ACA2:"106103206",AGT:"106104170",ANLP:"106106211",BC:"106105235",BIA:"106106361",CPA:"106106210",CC:"106105167",CCDS:"106104182",CD:"106105190",CN:"106105154",CA:"106106134",CAO:"106105163",CG:"106103224",COA:"106103180",CSP:"106106248",DBMS:"106105175",DL:"106105215",DLCV:"106106224",DPIP:"106101182",DAA:"106106131",DS:"106105192",ESD:"106105193",HCI:"106106575",IS2:"106106141",CRY:"106107155",HS:"106106931",I40:"106105195",IOT:"106105166",LLM:"106102576",IPC:"106104128",LP:"106104356",MLES:"106105238",ML:"106106202",MA:"106104149",OOSD:"106105224",PCS:"106104467",PSC:"106105171",CPP:"106105234",PDSA:"106106127",PY:"106106212",RTS:"106105229",SN:"106106169",SCD:"106101235",SI:"106105219",TS:"106101578",VLSI:"106105161"};

export type Query = { type: string; group: string; query: string; gold: Set<string>; split: "dev" | "test" };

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

/**
 * `eval/benchmark-forum.jsonl`: real question titles from Stack Exchange, verbatim, with gold judged from a pool of
 * candidates across the whole collection. A lecture outside `judged` counts as wrong, so re-pool after large index changes.
 */
export function parseForumBenchmark(text: string): Query[] {
  return text.split("\n").filter(Boolean).map(line => {
    const { query, gold } = JSON.parse(line) as { query: string; gold: string[] };
    const hash = parseInt(createHash("sha256").update("seek-forum-1:" + query).digest("hex").slice(0, 8), 16);
    return { type: "forum", group: "", query, gold: new Set(gold), split: hash % 2 ? "dev" : "test" };
  });
}

export function metrics(lectures: string[], gold: Set<string>) {
  const rank = lectures.slice(0, 10).findIndex(id => gold.has(id));
  let dcg = 0, ideal = 0;
  lectures.slice(0, 10).forEach((id, i) => { if (gold.has(id)) dcg += 1 / Math.log2(i + 2); });
  for (let i = 0; i < Math.min(10, gold.size); i++) ideal += 1 / Math.log2(i + 2);
  return { rr: rank < 0 ? 0 : 1 / (rank + 1), first: Number(rank === 0), top10: Number(rank >= 0), ndcg: ideal ? dcg / ideal : 0 };
}

export const mean = (values: number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
export const round = (value: number) => Math.round(value * 1000) / 1000;
