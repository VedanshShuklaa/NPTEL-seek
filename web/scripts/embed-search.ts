import { mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { createEmbedder, EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { quantize } from "../lib/search.ts";
import { compareFormats, openCache, readBatch, saveBatch } from "./embedding-cache.ts";
import { lectureKey, passageText, prepareCorpus, titleText } from "./corpus.ts";
import { fingerprint, MAX_SHARD_BYTES, readPassages, sha256, writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  source: { type: "string", default: "../data/processed/chunks_en.jsonl" },
  cache: { type: "string", default: "../data/search-embeddings" },
  limit: { type: "string" },
  "batch-size": { type: "string", default: "16" },
  offline: { type: "boolean", default: false },
} });
const batchSize = Number(args["batch-size"]);
if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error("Batch size must be a positive integer");
const allRows = prepareCorpus(await readPassages(resolve(args.source))).rows;
const limit = args.limit === undefined ? allRows.length : Number(args.limit);
if (!Number.isInteger(limit) || limit < 1 || limit > allRows.length) throw new Error("Limit must be a positive integer no larger than the prepared corpus");
// An explicit limited run samples across the corpus, rather than only one lecture.
const rows = limit === allRows.length ? allRows : Array.from({length: limit}, (_, i) => allRows[Math.floor(i * allRows.length / limit)]);
const lectures = new Map<string, typeof rows[number]>();
for (const row of rows) if (!lectures.has(lectureKey(row))) lectures.set(lectureKey(row), row);
const identity = { fingerprint: fingerprint(rows), documents: rows.length, config: EMBEDDING_CONFIG, batchSize };
const folder = resolve(args.cache, sha256(JSON.stringify(identity)).slice(0, 24));
await openCache(folder, identity);
console.log(`Embedding ${rows.length}/${allRows.length} prepared passages and ${lectures.size} lecture titles; resumable cache: ${folder}`);
const started = performance.now();
const embedder = await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: args.offline });
try {
  const dimensions = EMBEDDING_CONFIG.dimensions;
  const vectors = new Float32Array(rows.length * dimensions);
  let resumed = 0;
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize);
    let values = await readBatch(folder, start, batch.length);
    if (values) resumed += batch.length;
    else {
      values = await embedder.embed(batch.map(passageText));
      await saveBatch(folder, start, values);
    }
    vectors.set(values, start * dimensions);
    if (start % (batchSize * 50) === 0 || start + batchSize >= rows.length) console.log(`${Math.min(start + batchSize, rows.length)}/${rows.length} passages (${resumed} cached)`);
  }
  const titleRows = [...lectures.values()];
  const titleVectors = new Float32Array(titleRows.length * dimensions);
  for (let start = 0; start < titleRows.length; start += batchSize) {
    titleVectors.set(await embedder.embed(titleRows.slice(start, start + batchSize).map(titleText)), start * dimensions);
  }
  const queries = ["cache coherence", "binary search trees", "deadlock prevention", "normal subgroups", "gradient descent"];
  const queryVectors = await embedder.embed(queries, true);
  const queryRows = queries.map((_, i) => queryVectors.slice(i * dimensions, (i + 1) * dimensions));
  const sampleText = passageText(rows[0]);
  // A fresh pipeline reload catches accidental dependence on state from document batches.
  await embedder.dispose();
  const reloaded = await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: args.offline });
  let reloadCosine: number;
  let singletonBatchCosine: number;
  try {
    const verification = await reloaded.embed(rows.slice(0, batchSize).map(passageText));
    const singleton = await reloaded.embed([sampleText]);
    function cosine(other: Float32Array) {
      let dot = 0, a = 0, b = 0;
      for (let d = 0; d < dimensions; d++) { dot += vectors[d] * other[d]; a += vectors[d] ** 2; b += other[d] ** 2; }
      return dot / Math.sqrt(a * b);
    }
    reloadCosine = cosine(verification);
    singletonBatchCosine = cosine(singleton);
    if (reloadCosine < 0.9999) throw new Error(`Embedding reload parity failed: ${reloadCosine}`);
  } finally { await reloaded.dispose(); }
  const output = join(folder, "export");
  await mkdir(output, { recursive: true });
  const formats = [];
  for (const format of ["fp32", "int8", "binary"] as const) {
    const strideBytes = format === "fp32" ? dimensions * 4 : format === "int8" ? dimensions : Math.ceil(dimensions / 8);
    const perShard = Math.floor(MAX_SHARD_BYTES / strideBytes);
    const shards = [];
    for (let start = 0; start < rows.length; start += perShard) {
      const count = Math.min(perShard, rows.length - start);
      const encoded = quantize(vectors.subarray(start * dimensions, (start + count) * dimensions), dimensions, format);
      const bytes = new Uint8Array(encoded.buffer, encoded.byteOffset, encoded.byteLength);
      const file = `${format}-${start}.bin`;
      await writeAtomic(join(output, file), bytes);
      shards.push({ file, start, count, bytes: bytes.byteLength, sha256: sha256(bytes) });
    }
    formats.push({ format, shards });
  }
  const titleBytes = new Uint8Array(quantize(titleVectors, dimensions, "int8").buffer);
  await writeAtomic(join(output, "titles-int8.bin"), titleBytes);
  const report = {
    ...identity, sourceDocuments: allRows.length, sample: rows.length !== allRows.length,
    passageIds: rows.map(row => row.id), lectureKeys: titleRows.map(lectureKey), queryTexts: queries,
    elapsedSeconds: (performance.now() - started) / 1000, resumed, reloadCosine, singletonBatchCosine,
    formats, titles: { file: "titles-int8.bin", start: 0, count: titleRows.length, bytes: titleBytes.byteLength, sha256: sha256(titleBytes) },
    comparison: compareFormats(vectors, queryRows, dimensions),
    note: "Ranking agreement with fp32 is not relevance accuracy; see reports/search-eval.json for the lecture-level benchmark.",
  };
  await writeAtomic(join(output, "dense-manifest.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ ...report, passageIds: undefined, lectureKeys: undefined, output }, null, 2));
} finally { await embedder.dispose(); }
