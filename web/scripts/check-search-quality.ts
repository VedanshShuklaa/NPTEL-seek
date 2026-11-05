import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { createEmbedder } from "../lib/embedding.ts";
import type { QueryOptions } from "../lib/query.ts";
import { writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: { search: { type: "string", default: "public/search" } } });

// Real-corpus acceptance cases from the reported failures and the ranker v2 design.
let encoder: Awaited<ReturnType<typeof createEmbedder>> | undefined;
const runtime = new SearchRuntime(async url => {
  try { return new Response(await readFile(join(resolve(args.search!), String(url).split("/").at(-1)!))); }
  catch (error) { if (error instanceof Error && "code" in error && error.code === "ENOENT") return new Response("missing", {status: 404}); throw error; }
}, () => {}, async () => encoder ??= await createEmbedder({device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: true}));
try {
  const ready = await runtime.initialize("");
  const cases: {query: string; options?: QueryOptions; expect: "binary" | "skew" | "transcript" | "avl" | "none"}[] = [
    {query: "BST", expect: "binary"}, {query: "bst", expect: "binary"}, {query: "Bst", expect: "binary"},
    {query: "binary search tree", expect: "binary"}, {query: "binary search trees", expect: "binary"},
    {query: "what is a binary search tree?", expect: "binary"},
    {query: "BST clock synthesis", expect: "skew"}, {query: "BST", options: {literal: true}, expect: "skew"},
    {query: "BST", options: {meaning: "bounded skew tree"}, expect: "skew"},
    {query: "Undecidability", expect: "transcript"},
    {query: "AVL", expect: "avl"}, {query: "avl tree", expect: "avl"},
    {query: "XQZ", expect: "none"}, {query: "bstar", expect: "none"},
  ];
  const outcomes = [];
  for (const mode of ["keyword", "hybrid"] as const) for (const item of cases) {
    const result = await runtime.search(item.query, mode, item.options);
    const top = result.results.slice(0, 5);
    if (item.expect === "binary") assert.ok(top.some(row => row.title === "Binary Search Trees"), `${mode}/${item.query} misses the intended lecture`);
    if (item.expect === "skew") assert.ok(top.some(row => row.course === "VLSI Physical Design"), `${mode}/${item.query} loses alternate meaning`);
    // Goal 1 added the Theory of Computation transcripts this query once had to fall back from.
    if (item.expect === "transcript") assert.ok(top.some(row => /theory of computation/i.test(row.course)), `${mode}/${item.query} misses Theory of Computation`);
    // "AVL" is also an ECG lead, and a user reported that lecture ranking first.
    if (item.expect === "avl") assert.ok(top.some(row => row.title === "Balanced search trees") && !/biomedical/i.test(top[0].course), `${mode}/${item.query} misses AVL trees`);
    assert.ok(result.suggestions.every(row => !("start" in row) && !("snippet" in row)));
    if (item.expect === "none") assert.deepEqual(result.interpretations, [], `${mode}/${item.query} invented an expansion`);
    assert.equal(new Set(result.results.map(row => row.lecture)).size, result.results.length);
    outcomes.push({query: item.query, requestedMode: mode, options: item.options, actualMode: result.mode, weak: result.weak, interpretations: result.interpretations, corrections: result.corrections,
      top: top.map(row => ({lecture: row.lecture, course: row.course, title: row.title, start: row.best.start})), suggestions: result.suggestions});
  }
  await writeAtomic(resolve("../reports/search-quality-checks.json"), JSON.stringify({generated: new Date().toISOString(), passed: true, coverage: ready.coverage, cases: outcomes, note: "Targeted engineering regression cases from reported failures, not an independent relevance benchmark."}, null, 2) + "\n");
  console.log(`Passed ${outcomes.length} actual-corpus keyword/hybrid regression cases.`);
} finally { await encoder?.dispose(); }
