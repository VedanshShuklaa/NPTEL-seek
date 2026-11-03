// Writes encoder input in search index order, for `scripts/encode-sparse.py`. One line per passage:
// the caption text alone and the `passageText` template the dense model uses.
// Usage: npm run sparse:prepare -- [--source ../data/processed/chunks_en.jsonl]
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { passageText, prepareCorpus } from "./corpus.ts";
import { fingerprint, readPassages } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  source: { type: "string", default: "../data/processed/chunks_en.jsonl" },
  out: { type: "string", default: "../data/sparse-expansion/input" },
} });
const rows = prepareCorpus(await readPassages(resolve(args.source!))).rows;
const folder = resolve(args.out!);
await mkdir(folder, { recursive: true });
await writeFile(join(folder, "inputs.jsonl"), rows.map(row => JSON.stringify({ passage: row.text.trim(), titled: passageText(row) })).join("\n") + "\n");
await writeFile(join(folder, "inputs.json"), JSON.stringify({ fingerprint: fingerprint(rows), count: rows.length }) + "\n");
console.log(`${rows.length} passages, ${folder}`);
