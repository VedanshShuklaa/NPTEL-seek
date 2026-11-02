import { resolve } from "node:path";
import { buildArtifacts, readPassages } from "./search-artifacts.ts";
import { prepareCorpus } from "./corpus.ts";

const source = resolve(process.argv[2] ?? "../data/processed/chunks_en.jsonl");
const output = resolve(process.argv[3] ?? "public/search");
const started = performance.now();
const { rows, dropped } = prepareCorpus(await readPassages(source));
const manifest = await buildArtifacts(rows, output);
console.log(JSON.stringify({ ...manifest, snippets: `${manifest.snippets.length} course shards`, dropped, output, elapsedSeconds: (performance.now() - started) / 1000 }, null, 2));
