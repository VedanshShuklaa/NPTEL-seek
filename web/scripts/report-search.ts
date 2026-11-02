import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fingerprint, loadArtifacts, MAX_SHARD_BYTES, readPassages, sha256, writeAtomic } from "./search-artifacts.ts";
import { prepareCorpus } from "./corpus.ts";
import { snippet } from "../lib/search.ts";

// Audits the published v2 index against the validated source corpus; writes reports/week2-search.json.
const root = resolve("..");
const { rows: source, dropped } = prepareCorpus(await readPassages(join(root, "data/processed/chunks_en.jsonl")));
const { manifest, meta, snippets } = await loadArtifacts(resolve("public/search"));
assert.equal(fingerprint(source), manifest.fingerprint);
assert.equal(source.length, snippets.length);
source.forEach((row, i) => {
  const doc = snippets[i];
  assert.equal(doc.id, row.id);
  assert.equal(doc.start, row.start_s); assert.equal(doc.end, row.end_s);
  assert.equal(doc.snippet, snippet(row.text)); assert.ok(doc.snippet.length <= 280);
});
const lectureOf = new Map(meta.lectures.map(lecture => [`${meta.courses[lecture.course].id}/${lecture.lesson}`, lecture]));
for (const row of source) assert.equal(lectureOf.get(`${row.course_id}/${row.lesson_id}`)?.youtube, row.youtube_id);
const dense = JSON.parse(await readFile(resolve("public/search/dense-manifest.json"), "utf8"));
assert.equal(dense.version, 3);
assert.equal(dense.format, "int4");
assert.equal(dense.fingerprint, manifest.fingerprint);
for (const shard of [...dense.shards, dense.titles]) {
  const bytes = await readFile(resolve("public/search", shard.file));
  assert.equal(sha256(bytes), shard.sha256); assert.equal(bytes.length, shard.bytes);
  assert.ok(bytes.length <= MAX_SHARD_BYTES);
}
const identity = { fingerprint: manifest.fingerprint, documents: manifest.documents, config: dense.config, batchSize: 16 };
const embeddingFolder = join(root, "data/search-embeddings", sha256(JSON.stringify(identity)).slice(0, 24), "export");
const embeddingReport = JSON.parse(await readFile(join(embeddingFolder, "dense-manifest.json"), "utf8"));
let minimumNorm = Infinity, maximumNorm = 0, vectorCount = 0;
for (const shard of embeddingReport.formats.find((format: { format: string }) => format.format === "fp32").shards) {
  const bytes = await readFile(join(embeddingFolder, shard.file));
  assert.equal(sha256(bytes), shard.sha256);
  assert.equal(bytes.length, shard.count * 384 * 4);
  const vectors = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  for (let i = 0; i < vectors.length; i += 384) {
    let squared = 0; for (let d = 0; d < 384; d++) squared += vectors[i + d] ** 2;
    const norm = Math.sqrt(squared); assert.ok(Number.isFinite(norm) && Math.abs(norm - 1) < 1e-4);
    minimumNorm = Math.min(minimumNorm, norm); maximumNorm = Math.max(maximumNorm, norm); vectorCount++;
  }
}
assert.equal(vectorCount, manifest.documents);
const shards = [manifest.meta, manifest.index, ...manifest.snippets, ...dense.shards, dense.titles];
const report = {
  generated: new Date().toISOString(), passed: true, version: 2, fingerprint: manifest.fingerprint,
  documents: manifest.documents, lectures: manifest.lectures, droppedAtBuild: dropped,
  checks: ["All snippets and endpoints match the prepared source corpus", "Every lecture maps to its source video", "All public files verify SHA-256 and stay within 25 MiB", "Dense corpus fingerprint agrees with the keyword index", "Full 384-dimensional normalized contextual embeddings generated"],
  keywordBytes: manifest.meta.bytes + manifest.index.bytes,
  snippetBytes: manifest.snippets.reduce((total, shard) => total + shard.bytes, 0),
  largestSnippetShardBytes: Math.max(...manifest.snippets.map(shard => shard.bytes)),
  denseBytes: dense.shards.reduce((total: number, shard: { bytes: number }) => total + shard.bytes, 0),
  titleVectorBytes: dense.titles.bytes,
  largestShardBytes: Math.max(...shards.map(shard => shard.bytes)),
  embedding: { config: dense.config, elapsedSeconds: embeddingReport.elapsedSeconds, resumed: embeddingReport.resumed, minimumNorm, maximumNorm, sameBatchReloadCosine: embeddingReport.reloadCosine, singletonBatchCosine: embeddingReport.singletonBatchCosine, comparison: embeddingReport.comparison, comparisonQueries: embeddingReport.queryTexts },
  note: "Artifact audit, not relevance. Lecture-level relevance is in reports/search-eval.json.",
};
await writeAtomic(join(root, "reports/week2-search.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
