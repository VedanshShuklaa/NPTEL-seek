import assert from "node:assert/strict";
import test from "node:test";
import { cosines, encodePostings, KeywordIndex, quantize, rankDense, snippet } from "../lib/search.ts";

function index(pairs: Record<string, number[]>, count: number) {
  const terms = Object.keys(pairs).sort(), offsets = [0], parts: Uint8Array[] = [];
  for (const term of terms) { const bytes = encodePostings(pairs[term]); parts.push(bytes); offsets.push(offsets.at(-1)! + bytes.length); }
  const postings = new Uint8Array(offsets.at(-1)!);
  let at = 0; for (const part of parts) { postings.set(part, at); at += part.length; }
  return new KeywordIndex({ count, averageLength: 3, lengths: new Uint16Array(count).fill(3), lectureOf: new Uint16Array(count), terms, df: terms.map(term => pairs[term].length / 2), offsets, postings });
}

test("varint postings round-trip large gaps and frequencies and decode per term", () => {
  const pairs = [0, 1, 127, 2, 128, 300, 16_512, 1, 70_000, 65_535];
  const keyword = index({ cach: pairs, coher: [5, 1] }, 70_001);
  assert.deepEqual([...keyword.postings("cach")], pairs);
  assert.deepEqual([...keyword.postings("coher")], [5, 1]);
  assert.equal(keyword.df("cach"), 5);
  assert.equal(keyword.df("missing"), 0);
  assert.deepEqual([...keyword.postings("missing")], []);
  assert.throws(() => encodePostings([3, 1, 3, 1]), /ascending/);
  assert.throws(() => index({ cach: [9, 1] }, 5).postings("cach"), /integrity/);
});

test("cosines score every int8 row and keep zero rows at zero", () => {
  const values = Int8Array.from([127, 0, 0, 127, 0, 0]);
  const scores = cosines(new Float32Array([1, 0]), values, 2);
  assert.deepEqual([...scores].map(value => Math.round(value * 100) / 100), [1, 0, 0]);
  assert.throws(() => cosines(new Float32Array(3), values, 2), /dimension/);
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
