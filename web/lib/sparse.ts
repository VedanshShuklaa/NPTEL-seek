/**
 * Learned sparse expansion per lecture: a ranking signal only. Tokens and weights come from an offline model;
 * at query time only a WordPiece tokenizer and an IDF table run. Each posting remembers the passage that
 * earned the token, so a lecture lifted by expansion opens at a real caption.
 */
import type { Variant } from "./query.ts";
import { wordpiece } from "./wordpiece.ts";

export type SparseRow = { lecture: number; token: number; weight: number; offset: number };
export type SparseMeta = { vocabulary: string[]; idf: number[]; scale: number; count: number };
export type SparseIndex = {
  vocab: Map<string, number>; idf: Float32Array; scale: number;
  starts: Uint32Array; lecture: Uint16Array; offset: Uint16Array; weight: Uint8Array;
};

/** Weight steps per posting. On the dev split 15 steps ranked as well as 255, and gzip shrinks them far better. */
const WEIGHT_LEVELS = 15;

function pushVarint(output: number[], value: number) {
  while (value >= 128) { output.push((value & 127) | 128); value >>>= 7; }
  output.push(value);
}

/**
 * Layout, varints unless noted: postings per vocabulary entry; then per posting, in token and lecture order, the
 * lecture's distance from the previous one in that token; then its passage offset; then one byte per posting, its weight step.
 */
export function encodeSparse(rows: readonly SparseRow[], vocabulary: string[], idf: readonly number[]): { meta: SparseMeta; bytes: Uint8Array } {
  const sorted = [...rows].sort((a, b) => a.token - b.token || a.lecture - b.lecture);
  let largest = 0;
  for (const row of sorted) if (row.weight > largest) largest = row.weight;
  const scale = largest / WEIGHT_LEVELS || 1;
  const size = vocabulary.length, counts = new Uint32Array(size);
  for (const row of sorted) {
    if (row.token >= size) throw new Error("Sparse token outside the vocabulary");
    counts[row.token]++;
  }
  const output: number[] = [];
  for (const count of counts) pushVarint(output, count);
  let previous = -1, last = 0;
  for (const row of sorted) {
    if (row.token !== previous) { previous = row.token; last = 0; }
    pushVarint(output, row.lecture - last);
    last = row.lecture;
  }
  for (const row of sorted) pushVarint(output, row.offset);
  // A posting never rounds to nothing: it was chosen as one of the lecture's strongest tokens.
  for (const row of sorted) output.push(Math.max(1, Math.round(row.weight / scale)));
  return { meta: { vocabulary, idf: [...idf], scale, count: sorted.length }, bytes: Uint8Array.from(output) };
}

export function decodeSparse(meta: SparseMeta, bytes: Uint8Array, lectures: readonly { first: number; windows: number }[]): SparseIndex {
  const size = meta.vocabulary.length, count = meta.count;
  if (meta.idf.length !== size) throw new Error("Sparse index size integrity failed");
  let at = 0;
  const read = () => {
    let value = 0, shift = 0, byte: number;
    do {
      if (at >= bytes.length) throw new Error("Sparse index size integrity failed");
      byte = bytes[at++];
      value += (byte & 127) * 2 ** shift;
      shift += 7;
    } while (byte >= 128);
    return value;
  };
  const starts = new Uint32Array(size + 1);
  for (let token = 0; token < size; token++) starts[token + 1] = starts[token] + read();
  if (starts[size] !== count) throw new Error("Sparse index count integrity failed");
  const lecture = new Uint16Array(count), offset = new Uint16Array(count);
  for (let token = 0; token < size; token++) {
    let last = 0;
    for (let i = starts[token]; i < starts[token + 1]; i++) lecture[i] = last += read();
  }
  for (let i = 0; i < count; i++) {
    offset[i] = read();
    const owner = lectures[lecture[i]];
    if (!owner) throw new Error("Sparse lecture integrity failed");
    if (offset[i] >= owner.windows) throw new Error("Sparse passage offset integrity failed");
  }
  if (bytes.length - at !== count) throw new Error("Sparse index size integrity failed");
  return {
    vocab: new Map(meta.vocabulary.map((word, id) => [word, id])), idf: Float32Array.from(meta.idf), scale: meta.scale,
    starts, lecture, offset, weight: bytes.subarray(at),
  };
}

/**
 * Score per lecture, max-merged over variants. `raw` is the inner product of query IDF and lecture weight;
 * `ratio` divides it by the query's total IDF. `anchor` is the passage offset of the query token that
 * contributed most in the winning variant, or -1. Acronym meanings count as one concept, as in the text feature.
 */
export function sparseMatches(index: SparseIndex, variants: readonly Variant[], lectures: number): { ratio: Float32Array; raw: Float32Array; anchor: Int32Array } {
  const ratio = new Float32Array(lectures), raw = new Float32Array(lectures), anchor = new Int32Array(lectures).fill(-1);
  for (const variant of variants) {
    const share = new Map<number, number>();
    for (const meaning of variant.expansion ?? []) {
      const parts = new Set(wordpiece(meaning, index.vocab));
      for (const part of parts) share.set(part, 1 / parts.size);
    }
    const sums = new Map<number, { sum: number; top: number; anchor: number }>();
    let total = 0;
    for (const token of new Set(wordpiece(variant.text, index.vocab))) {
      const query = index.idf[token] * (share.get(token) ?? 1);
      if (!(query > 0)) continue;
      total += query;
      for (let i = index.starts[token]; i < index.starts[token + 1]; i++) {
        const value = query * index.weight[i] * index.scale, lecture = index.lecture[i];
        let item = sums.get(lecture);
        if (!item) sums.set(lecture, item = { sum: 0, top: 0, anchor: -1 });
        item.sum += value;
        if (value > item.top) { item.top = value; item.anchor = index.offset[i]; }
      }
    }
    for (const [lecture, item] of sums) {
      raw[lecture] = Math.max(raw[lecture], variant.weight * item.sum);
      const value = variant.weight * item.sum / total;
      if (value > ratio[lecture]) { ratio[lecture] = value; anchor[lecture] = item.anchor; }
    }
  }
  return { ratio, raw, anchor };
}
