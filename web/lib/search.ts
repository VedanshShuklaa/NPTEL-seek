/** Retrieval primitives shared by offline commands and the browser worker. No Node APIs. */
export type Hit = { id: number; score: number };
export type VectorFormat = "fp32" | "int8" | "binary";
export type Vectors = Float32Array | Int8Array | Uint8Array;

/** Lecture table, term dictionary and typo vocabulary, published as one JSON file. */
export type SearchMeta = {
  courses: { id: string; title: string }[];
  lectures: { course: number; lesson: string; title: string; youtube: string }[];
  terms: string[];
  df: number[];
  /** Byte offsets into the postings, one more than the number of terms. */
  offsets: number[];
  /** Alphabetic surface words (length ≥ 3, document frequency ≥ 10) for typo correction. */
  vocabulary: [string, number][];
};
export type SnippetRecord = { id: string; start: number; end: number; snippet: string };

/** Postings `[id, tf, id, tf, ...]` with ascending IDs as LEB128 varints of ID gaps and frequencies. */
export function encodePostings(pairs: readonly number[]): Uint8Array {
  const bytes: number[] = [];
  const push = (value: number) => {
    while (value >= 0x80) { bytes.push((value & 0x7f) | 0x80); value = Math.floor(value / 128); }
    bytes.push(value);
  };
  let previous = 0;
  for (let i = 0; i < pairs.length; i += 2) {
    if (i && pairs[i] <= previous) throw new Error("Postings must have ascending document IDs");
    push(pairs[i] - previous); push(pairs[i + 1]);
    previous = pairs[i];
  }
  return Uint8Array.from(bytes);
}

/** Keyword index over passages. Postings stay compressed and decode per query term. */
export class KeywordIndex {
  readonly count: number;
  readonly averageLength: number;
  readonly lengths: Uint16Array;
  readonly lectureOf: Uint16Array;
  private slots = new Map<string, number>();
  private frequencies: number[];
  private offsets: number[];
  private bytes: Uint8Array;

  constructor(data: { count: number; averageLength: number; lengths: Uint16Array; lectureOf: Uint16Array; terms: string[]; df: number[]; offsets: number[]; postings: Uint8Array }) {
    if (data.lengths.length !== data.count || data.lectureOf.length !== data.count || data.df.length !== data.terms.length
      || data.offsets.length !== data.terms.length + 1 || data.offsets.at(-1) !== data.postings.length) throw new Error("Search index count integrity failed");
    this.count = data.count; this.averageLength = data.averageLength; this.lengths = data.lengths; this.lectureOf = data.lectureOf;
    data.terms.forEach((term, slot) => this.slots.set(term, slot));
    this.frequencies = data.df; this.offsets = data.offsets; this.bytes = data.postings;
  }

  df(term: string): number {
    const slot = this.slots.get(term);
    return slot === undefined ? 0 : this.frequencies[slot];
  }

  postings(term: string): Int32Array {
    const slot = this.slots.get(term);
    if (slot === undefined) return new Int32Array(0);
    const output = new Int32Array(this.frequencies[slot] * 2);
    let at = this.offsets[slot], previous = 0;
    for (let i = 0; i < output.length; i++) {
      let value = 0, scale = 1, byte: number;
      do { byte = this.bytes[at++]; value += (byte & 0x7f) * scale; scale *= 128; } while (byte & 0x80);
      if (i % 2 === 0) { previous += value; output[i] = previous; } else output[i] = value;
    }
    if (at !== this.offsets[slot + 1] || output.some((value, i) => i % 2 === 0 && value >= this.count)) throw new Error("Search index postings integrity failed");
    return output;
  }
}

/** Binary index layout: Uint16 lecture per passage, Uint16 length per passage, then postings. */
export function keywordIndex(meta: SearchMeta, bytes: Uint8Array, count: number, averageLength: number): KeywordIndex {
  if (bytes.length < count * 4) throw new Error("Search index count integrity failed");
  const lectureOf = new Uint16Array(bytes.slice(0, count * 2).buffer);
  const lengths = new Uint16Array(bytes.slice(count * 2, count * 4).buffer);
  if (lectureOf.some(lecture => lecture >= meta.lectures.length)) throw new Error("Search index lecture integrity failed");
  return new KeywordIndex({ count, averageLength, lengths, lectureOf, terms: meta.terms, df: meta.df, offsets: meta.offsets, postings: bytes.subarray(count * 4) });
}

export function quantize(values: Float32Array, dimensions: number, format: VectorFormat): Vectors {
  if (!Number.isInteger(dimensions) || dimensions <= 0 || values.length % dimensions) throw new Error("Invalid vector dimensions");
  if (values.some(value => !Number.isFinite(value))) throw new Error("Non-finite embedding");
  if (format === "fp32") return values.slice();
  if (format === "int8") {
    // A loop, not Int8Array.from(values, fn): that builds a JS array of every value first,
    // which exceeds V8's array length limit at all-CS scale (64.5M values).
    const output = new Int8Array(values.length);
    for (let i = 0; i < values.length; i++) output[i] = Math.max(-127, Math.min(127, Math.round(values[i] * 127)));
    return output;
  }
  const stride = Math.ceil(dimensions / 8);
  const output = new Uint8Array(values.length / dimensions * stride);
  for (let row = 0; row < values.length / dimensions; row++) {
    for (let d = 0; d < dimensions; d++) {
      if (values[row * dimensions + d] > 0) output[row * stride + (d >> 3)] |= 1 << (d & 7);
    }
  }
  return output;
}

/** Per-dimension clipping range for 4-bit scalar quantization. */
export type Int4Range = { lo: number[]; hi: number[] };

/**
 * 0.5th and 99.5th percentile per dimension (linear interpolation, as numpy). On the v2
 * benchmark this kept hybrid MRR and paraphrase MRR within 0.003 of int8 at half the bytes.
 */
export function int4Range(values: Float32Array, dimensions: number): Int4Range {
  const rows = values.length / dimensions;
  if (!Number.isInteger(rows) || rows < 1) throw new Error("Invalid vector dimensions");
  const lo: number[] = [], hi: number[] = [], column = new Float64Array(rows);
  const at = (p: number) => { const x = p * (rows - 1), i = Math.floor(x), j = Math.min(i + 1, rows - 1); return column[i] + (x - i) * (column[j] - column[i]); };
  for (let d = 0; d < dimensions; d++) {
    for (let row = 0; row < rows; row++) column[row] = values[row * dimensions + d];
    column.sort();
    lo.push(at(.005)); hi.push(at(.995));
  }
  return { lo, hi };
}

/** Two 4-bit levels per byte: dimension 2k in the low nibble, 2k+1 in the high nibble. */
export function packInt4(values: Float32Array, dimensions: number, range: Int4Range): Uint8Array {
  if (dimensions % 2 || values.length % dimensions) throw new Error("int4 packing needs an even number of dimensions");
  const output = new Uint8Array(values.length / 2);
  for (let i = 0; i < values.length; i++) {
    const d = i % dimensions, span = range.hi[d] - range.lo[d];
    const level = span > 0 ? Math.max(0, Math.min(15, Math.round((values[i] - range.lo[d]) / span * 15))) : 0;
    output[i >> 1] |= i & 1 ? level << 4 : level;
  }
  return output;
}

/** Reconstructs each row, renormalizes it and stores it as int8 for `cosines`. */
export function unpackInt4(bytes: Uint8Array, dimensions: number, range: Int4Range): Int8Array {
  if (dimensions % 2 || (bytes.length * 2) % dimensions || range.lo.length !== dimensions || range.hi.length !== dimensions) throw new Error("Invalid int4 vector dimensions");
  const output = new Int8Array(bytes.length * 2), row = new Float64Array(dimensions);
  for (let start = 0; start < output.length; start += dimensions) {
    let norm = 0;
    for (let d = 0; d < dimensions; d++) {
      const byte = bytes[(start + d) >> 1], level = d & 1 ? byte >> 4 : byte & 15;
      row[d] = range.lo[d] + level / 15 * (range.hi[d] - range.lo[d]);
      norm += row[d] * row[d];
    }
    const scale = norm > 0 ? 127 / Math.sqrt(norm) : 0;
    for (let d = 0; d < dimensions; d++) output[start + d] = Math.max(-127, Math.min(127, Math.round(row[d] * scale)));
  }
  return output;
}

/** Cosine similarity of one query against every int8 row; zero rows score 0. */
export function cosines(query: Float32Array, values: Int8Array, dimensions: number): Float32Array {
  if (query.length !== dimensions || values.length % dimensions) throw new Error("Invalid vector dimensions");
  if (query.some(value => !Number.isFinite(value))) throw new Error("Non-finite query embedding");
  const queryNorm = Math.sqrt(query.reduce((sum, value) => sum + value * value, 0));
  const output = new Float32Array(values.length / dimensions);
  if (!queryNorm) return output;
  for (let row = 0, at = 0; row < output.length; row++, at += dimensions) {
    let dot = 0, norm = 0;
    for (let d = 0; d < dimensions; d++) { const value = values[at + d]; dot += value * query[d]; norm += value * value; }
    output[row] = norm ? dot / (queryNorm * Math.sqrt(norm)) : 0;
  }
  return output;
}

function top(scores: Map<number, number>, limit: number): Hit[] {
  return Array.from(scores, ([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit);
}

/** Cosine for fp32/int8; signed-bit agreement for binary. Used to compare stored formats. */
export function rankDense(query: Float32Array, values: Vectors, dimensions: number, format: VectorFormat, limit = 100): Hit[] {
  const stride = format === "binary" ? Math.ceil(dimensions / 8) : dimensions;
  if (!Number.isInteger(dimensions) || dimensions <= 0 || query.length !== dimensions || values.length % stride) throw new Error("Invalid vector dimensions");
  if (query.some(value => !Number.isFinite(value))) throw new Error("Non-finite query embedding");
  const queryNorm = Math.sqrt(query.reduce((sum, value) => sum + value * value, 0));
  if (!queryNorm) return [];
  const scores = new Map<number, number>();
  for (let id = 0; id < values.length / stride; id++) {
    let dot = 0, norm = 0;
    for (let d = 0; d < dimensions; d++) {
      if (format === "binary") {
        const bit = (values[id * stride + (d >> 3)] >> (d & 7)) & 1;
        dot += bit === Number(query[d] > 0) ? 1 : -1;
      } else {
        const value = values[id * stride + d];
        dot += value * query[d];
        norm += value * value;
      }
    }
    if (format === "binary") scores.set(id, dot / dimensions);
    else if (norm) scores.set(id, dot / (queryNorm * Math.sqrt(norm)));
  }
  return top(scores, limit);
}

export function snippet(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 280) return clean;
  const head = clean.slice(0, 279);
  const space = head.lastIndexOf(" ");
  return head.slice(0, space > 180 ? space : 279) + "…";
}
