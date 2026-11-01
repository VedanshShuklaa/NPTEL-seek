import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { createEmbedder } from "../lib/embedding.ts";

test("pinned encoder produces normalized 384-dimensional vectors and releases safely twice", { skip: process.env.SEEK_MODEL_TEST !== "1" }, async () => {
  const embedder = await createEmbedder({ device: "cpu", cacheDir: resolve(".cache/models"), localFilesOnly: true });
  try {
    const values = await embedder.embed(["A cache coherence protocol keeps replicated cache lines consistent."]);
    assert.equal(values.length, 384);
    assert.ok(values.every(Number.isFinite));
    const norm = Math.sqrt(values.reduce((total, value) => total + value * value, 0));
    assert.ok(Math.abs(norm - 1) < 1e-5);
    const sameBatch = await embedder.embed(["A cache coherence protocol keeps replicated cache lines consistent."]);
    assert.deepEqual(sameBatch, values);
    await assert.rejects(embedder.embed([""]), /nonempty/i);
    await embedder.dispose();
    await embedder.dispose();
  } finally { await embedder.dispose(); }
});
