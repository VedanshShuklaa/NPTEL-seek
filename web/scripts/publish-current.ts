import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { fingerprint, readPassages, sha256 } from "./search-artifacts.ts";
import { prepareCorpus } from "./corpus.ts";
import { publishDense } from "./dense-artifacts.ts";

// Identical to the embedding build of this source and tier. No glob can pick a sample
// or an older corpus's export by mistake.
const { values: args } = parseArgs({ options: {
  source: { type: "string", default: "../data/processed/chunks_en.jsonl" },
  target: { type: "string", default: "public/search" },
  tier: { type: "string" },
} });
const corpus = prepareCorpus(await readPassages(resolve(args.source!))).rows;
const rows = args.tier ? corpus.filter(row => row.tier === args.tier) : corpus;
const identity = {fingerprint:fingerprint(rows),documents:rows.length,config:EMBEDDING_CONFIG,batchSize:16};
const folder = resolve("../data/search-embeddings",sha256(JSON.stringify(identity)).slice(0,24));
console.log(JSON.stringify(await publishDense(join(folder,"export"),resolve(args.target!)),null,2));
