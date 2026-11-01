import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { EMBEDDING_CONFIG, embeddingText, browserDevice } from "../lib/embedding.ts";
import { openCache, readBatch, saveBatch, compareFormats } from "../scripts/embedding-cache.ts";

test("passages stay unprefixed while retrieval queries use the BGE instruction", () => {
  assert.equal(embeddingText("cache coherence", false), "cache coherence");
  assert.equal(embeddingText("cache coherence", true), "Represent this sentence for searching relevant passages: cache coherence");
  assert.equal(EMBEDDING_CONFIG.dimensions, 384);
  assert.equal(EMBEDDING_CONFIG.pooling, "cls");
  assert.match(EMBEDDING_CONFIG.revision, /^[a-f0-9]{40}$/);
});

test("embedding cache resumes verified batches and rejects stale identities or damaged vectors", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-embed-test-"));
  try {
    const identity = { fingerprint: "corpus-one", documents: 2, config: EMBEDDING_CONFIG };
    await openCache(folder, identity);
    assert.equal(await readBatch(folder, 0, 2), null);
    const values = new Float32Array(2 * 384).fill(.05);
    await saveBatch(folder, 0, values);
    assert.deepEqual(await readBatch(folder, 0, 2), values);
    await openCache(folder, identity);
    await assert.rejects(openCache(folder, {...identity, fingerprint: "corpus-two"}), /incompatible/i);
    await assert.rejects(readBatch(folder, 0, 1), /count|incompatible/i);
    const metadata = JSON.parse(await readFile(join(folder, "batch-0.json"), "utf8"));
    await writeFile(join(folder, metadata.file), new Uint8Array(values.byteLength));
    await assert.rejects(readBatch(folder, 0, 2), /integrity|checksum/i);
    await assert.rejects(saveBatch(folder, 0, new Float32Array(3)), /dimension/i);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("format comparison measures ranking agreement and actual storage bytes", () => {
  const vectors = new Float32Array([.8, .6, 0, 0, -.8, -.6, 0, 0, 0, 0, .6, .8]);
  const report = compareFormats(vectors, [new Float32Array([.8, .6, 0, 0])], 4, 1);
  assert.equal(report.fp32.bytes, 48);
  assert.equal(report.int8.bytes, 12);
  assert.equal(report.binary.bytes, 3);
  assert.equal(report.int8.topKOverlapWithFp32, 1);
  assert.equal(report.binary.topKOverlapWithFp32, 1);
});

test("browser without a usable GPU adapter selects WASM before model initialization", async () => {
  assert.equal(await browserDevice(), "wasm");
  assert.equal(await browserDevice({requestAdapter:async()=>null}), "wasm");
  assert.equal(await browserDevice({requestAdapter:async()=>{throw new Error("unavailable");}}), "wasm");
  assert.equal(await browserDevice({requestAdapter:async()=>({})}), "webgpu");
});
