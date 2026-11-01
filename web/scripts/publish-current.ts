import { resolve, join } from "node:path";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { fingerprint, readPassages, sha256 } from "./search-artifacts.ts";
import { publishDense } from "./dense-artifacts.ts";

// Identical to the default full-corpus embedding build. No glob can pick a sample
// or an older corpus's export by mistake.
const rows = await readPassages(resolve("../data/processed/chunks_en.jsonl"));
const identity = {fingerprint:fingerprint(rows),documents:rows.length,config:EMBEDDING_CONFIG,batchSize:16};
const folder = resolve("../data/search-embeddings",sha256(JSON.stringify(identity)).slice(0,24));
console.log(JSON.stringify(await publishDense(join(folder,"export"),resolve("public/search")),null,2));
