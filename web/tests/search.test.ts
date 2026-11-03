import assert from "node:assert/strict";
import test from "node:test";
import { cosines, encodePostings, KeywordIndex, snippet, toInt8 } from "../lib/search.ts";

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

test("int8 vectors keep the nearest row and reject bad shapes", () => {
  const values = new Float32Array([.8, .6, 0, 0, -.8, -.6, 0, 0, 0, 0, .6, .8]);
  const encoded = toInt8(values, 4);
  assert.equal(encoded.byteLength, 12);
  const scores = cosines(new Float32Array([.8, .6, 0, 0]), encoded, 4);
  assert.equal(scores.indexOf(Math.max(...scores)), 0);
  assert.throws(() => toInt8(values, 5), /dimension/);
  assert.throws(() => toInt8(new Float32Array([NaN]), 1), /Non-finite/);
});

test("snippets are bounded and readable", () => {
  const text = " cache\ncoherence\t" + "protocol ".repeat(100);
  const result = snippet(text);
  assert.ok(result.length <= 280);
  assert.ok(result.startsWith("cache coherence protocol"));
  assert.ok(result.endsWith("…"));
  assert.equal(snippet("short passage"), "short passage");
});
