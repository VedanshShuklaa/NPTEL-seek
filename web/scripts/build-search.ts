import { resolve } from "node:path";
import { buildArtifacts, readPassages } from "./search-artifacts.ts";

const source = resolve(process.argv[2] ?? "../data/processed/chunks_en.jsonl");
const output = resolve(process.argv[3] ?? "public/search");
const started = performance.now();
const manifest = await buildArtifacts(await readPassages(source), output);
console.log(JSON.stringify({ ...manifest, output, elapsedSeconds: (performance.now() - started) / 1000 }, null, 2));
