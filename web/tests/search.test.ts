import assert from "node:assert/strict";
import test from "node:test";
import { tokenize, buildBM25, rankBM25, fuseRanks, quantize, rankDense, snippet } from "../lib/search.ts";

test("tokenization handles technical punctuation and ignores common words", () => {
  assert.deepEqual(tokenize("The C++ cache-coherence in L1, and C#."), ["c++", "cache", "coherence", "l1", "c#"]);
});

test("BM25 ranks a focused passage above a verbose match and excludes unrelated passages", () => {
  const index = buildBM25(["cache coherence protocol", "cache " + "memory ".repeat(100), "algebra rings fields"]);
  assert.deepEqual(rankBM25(index, "cache coherence").map(x => x.id), [0, 1]);
  assert.deepEqual(rankBM25(index, "coherence coherence"), rankBM25(index, "coherence"));
  for (const query of ["", "the and", "nonexistent"]) assert.deepEqual(rankBM25(index, query), []);
  assert.deepEqual(rankBM25(buildBM25([]), "cache"), []);
});

test("reciprocal rank fusion rewards agreement and breaks ties deterministically", () => {
  const ranking = fuseRanks([[{id: 2, score: 10}, {id: 1, score: 9}], [{id: 1, score: 1}, {id: 3, score: .9}]]);
  assert.equal(ranking[0].id, 1);
  assert.equal(ranking[0].score, 1/61 + 1/62);
  assert.deepEqual(fuseRanks([[{id: 2, score: 1}], [{id: 0, score: 1}]]).map(x => x.id), [0, 2]);
  assert.deepEqual(fuseRanks([]), []);
});

test("dense representations preserve the nearest vector and defined zero-vector behavior", () => {
  const values = new Float32Array([.8, .6, 0, 0, -.8, -.6, 0, 0, 0, 0, .6, .8]);
  const query = new Float32Array([.8, .6, 0, 0]);
  for (const format of ["fp32", "int8", "binary"] as const) {
    const encoded = quantize(values, 4, format);
    assert.equal(rankDense(query, encoded, 4, format)[0].id, 0);
    assert.equal(encoded.byteLength, format === "fp32" ? 48 : format === "int8" ? 12 : 3);
  }
  assert.deepEqual(rankDense(new Float32Array(4), values, 4, "fp32"), []);
  assert.throws(() => quantize(values, 5, "binary"), /dimension/);
  assert.throws(() => rankDense(query, new Float32Array(3), 4, "fp32"), /dimension/);
});

test("snippets are bounded and readable", () => {
  const text = " cache\ncoherence\t" + "protocol ".repeat(100);
  const result = snippet(text);
  assert.ok(result.length <= 280);
  assert.ok(result.startsWith("cache coherence protocol"));
  assert.ok(result.endsWith("…"));
  assert.equal(snippet("short passage"), "short passage");
});
