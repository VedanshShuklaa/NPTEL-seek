// Embeds generated questions and runs the Doc2Query-- filter pass: for each question, how close is the
// nearest passage of its own lecture among all passages? That passage becomes the question's anchor.
// Usage: npm run questions:embed -- --folder ../data/generated-questions/<key> [--source ...]
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { cleanTitle } from "../lib/analyzer.ts";
import { createEmbedder, EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { lectureKey, prepareCorpus } from "./corpus.ts";
import { ownRank } from "./question-artifacts.ts";
import type { EmbeddedQuestion } from "./question-artifacts.ts";
import { fingerprint, readPassages, sha256, writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  folder: { type: "string" },
  source: { type: "string", default: "../data/processed/chunks_en.jsonl" },
  cache: { type: "string", default: "../data/search-embeddings" },
  "batch-size": { type: "string", default: "32" },
  tier: { type: "string" },
} });
if (!args.folder) throw new Error("--folder is required");
const folder = resolve(args.folder), batchSize = Number(args["batch-size"]), dimensions = EMBEDDING_CONFIG.dimensions;

const corpus = prepareCorpus(await readPassages(resolve(args.source!))).rows;
// With a tier, vectors and ranks cover that tier only; anchors still point into the whole corpus.
const rows = args.tier ? corpus.filter(row => row.tier === args.tier) : corpus;
const corpusIds = new Map(corpus.map((row, id) => [row.id, id]));
const hash = fingerprint(corpus);
const lectures = new Map<string, { first: number; windows: number; title: string }>();
rows.forEach((row, id) => {
  const key = lectureKey(row), lecture = lectures.get(key);
  if (lecture) lecture.windows++;
  else lectures.set(key, { first: id, windows: 1, title: cleanTitle(row.title) });
});

// A later line for a lecture replaces an earlier one, so a retried failure wins.
const generated = new Map<string, string[]>();
let failures = 0;
for (const line of (await readFile(join(folder, "questions.jsonl"), "utf8")).split("\n")) {
  if (!line) continue;
  const row = JSON.parse(line) as { lecture: string; questions?: string[] };
  if (row.questions) generated.set(row.lecture, row.questions); else failures++;
}
const texts: { lecture: string; text: string }[] = [];
for (const key of lectures.keys()) for (const text of generated.get(key) ?? []) texts.push({ lecture: key, text });
const missing = [...lectures.keys()].filter(key => !generated.has(key)).length;
console.log(`${texts.length} questions from ${lectures.size - missing}/${lectures.size} lectures; ${missing} lectures have none; ${failures} failed lines`);

// The passage export must be the build of this exact corpus, as in publish-current.ts.
const identity = { fingerprint: fingerprint(rows), documents: rows.length, config: EMBEDDING_CONFIG, batchSize: 16 };
const exportFolder = resolve(args.cache!, sha256(JSON.stringify(identity)).slice(0, 24), "export");
const build = JSON.parse(await readFile(join(exportFolder, "dense-manifest.json"), "utf8"));
if (build.fingerprint !== identity.fingerprint) throw new Error("Passage embeddings do not match the corpus");
const passages = new Float32Array(rows.length * dimensions);
let at = 0;
for (const shard of build.formats.find((item: { format: string }) => item.format === "fp32").shards) {
  const bytes = await readFile(join(exportFolder, shard.file));
  passages.set(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), at);
  at += shard.count * dimensions;
}
if (at !== passages.length) throw new Error("Passage embedding count mismatch");

const embedder = await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: true });
const output = join(folder, `embedded-${hash.slice(0, 16)}`);
await mkdir(output, { recursive: true });
const started = performance.now();
try {
  async function embedAll(text: (item: typeof texts[number]) => string, query: boolean) {
    const vectors = new Float32Array(texts.length * dimensions);
    for (let start = 0; start < texts.length; start += batchSize) {
      vectors.set(await embedder.embed(texts.slice(start, start + batchSize).map(text), query), start * dimensions);
    }
    return vectors;
  }
  const forms = {
    query: await embedAll(item => item.text, true),
    bare: await embedAll(item => item.text, false),
    title: await embedAll(item => [lectures.get(item.lecture)!.title, item.text].filter(Boolean).join(". "), false),
  };
  console.log(`Embedded in ${((performance.now() - started) / 1000).toFixed(0)} s`);
  for (const [name, vectors] of Object.entries(forms)) await writeAtomic(join(output, `${name}.f32`), new Uint8Array(vectors.buffer));
  const questions: EmbeddedQuestion[] = texts.map((item, i) => {
    const { first, windows } = lectures.get(item.lecture)!;
    const { rank, anchor } = ownRank(forms.query.subarray(i * dimensions, (i + 1) * dimensions), passages, dimensions, first, windows);
    if (i && i % 2000 === 0) console.log(`Filter pass ${i}/${texts.length}, ${((performance.now() - started) / 1000).toFixed(0)} s`);
    return { lecture: item.lecture, text: item.text, rank, anchor: corpusIds.get(rows[anchor].id)! };
  });
  const generator = JSON.parse(await readFile(join(folder, "identity.json"), "utf8"));
  await writeAtomic(join(output, "questions.json"), JSON.stringify({ fingerprint: hash, generator: { model: generator.model, prompt: generator.prompt }, questions }));
  const ranks = questions.map(item => item.rank).sort((a, b) => a - b);
  const share = (limit: number) => (ranks.filter(rank => rank <= limit).length / ranks.length).toFixed(3);
  console.log(JSON.stringify({ output, questions: questions.length, seconds: Math.round((performance.now() - started) / 1000), median: ranks[ranks.length >> 1], within: { 20: share(20), 50: share(50), 200: share(200), 1000: share(1000) } }));
} finally { await embedder.dispose(); }
