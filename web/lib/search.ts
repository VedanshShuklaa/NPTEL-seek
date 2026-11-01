/** Retrieval shared by offline commands and the future browser worker. No Node APIs. */
export type Hit = { id: number; score: number };
export type VectorFormat = "fp32" | "int8" | "binary";
export type Vectors = Float32Array | Int8Array | Uint8Array;
export type BM25Index = {
  count: number;
  averageLength: number;
  lengths: number[];
  /** Alternating global document ID and term frequency. */
  postings: Record<string, number[]>;
};

const stopwords = new Set(("a an and are as at be been being but by can could did do does for from had has have he her here him his how i if in into is it its let me more my no not of on or our s she so some than that the their them then there these they this those to us was we were what when where which who will with would you your").split(" "));

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+(?:\+\+|#)?/g) ?? []).filter(term => !stopwords.has(term));
}

export function buildBM25(texts: string[]): BM25Index {
  const postings: Record<string, number[]> = Object.create(null);
  const lengths = texts.map((text, id) => {
    const terms = tokenize(text);
    const counts = new Map<string, number>();
    for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
    for (const [term, tf] of counts) (postings[term] ??= []).push(id, tf);
    return terms.length;
  });
  return { count: texts.length, averageLength: lengths.reduce((a, b) => a + b, 0) / (texts.length || 1), lengths, postings };
}

function top(scores: Map<number, number>, limit: number): Hit[] {
  return Array.from(scores, ([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit);
}

export function rankBM25(index: BM25Index, query: string, limit = 100): Hit[] {
  const scores = new Map<number, number>();
  const k1 = 1.2, b = 0.75;
  for (const term of new Set(tokenize(query))) {
    const posting = Object.hasOwn(index.postings, term) ? index.postings[term] : [];
    const df = posting.length / 2;
    const idf = Math.log(1 + (index.count - df + 0.5) / (df + 0.5));
    for (let i = 0; i < posting.length; i += 2) {
      const id = posting[i], tf = posting[i + 1];
      const norm = k1 * (1 - b + b * index.lengths[id] / (index.averageLength || 1));
      scores.set(id, (scores.get(id) ?? 0) + idf * tf * (k1 + 1) / (tf + norm));
    }
  }
  return top(scores, limit);
}

export function fuseRanks(rankings: Hit[][], limit = 20): Hit[] {
  const scores = new Map<number, number>();
  for (const ranking of rankings) {
    const seen = new Set<number>();
    ranking.forEach(({ id }, i) => {
      if (!seen.has(id)) scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + i + 1));
      seen.add(id);
    });
  }
  return top(scores, limit);
}

export function quantize(values: Float32Array, dimensions: number, format: VectorFormat): Vectors {
  if (!Number.isInteger(dimensions) || dimensions <= 0 || values.length % dimensions) throw new Error("Invalid vector dimensions");
  if (values.some(value => !Number.isFinite(value))) throw new Error("Non-finite embedding");
  if (format === "fp32") return values.slice();
  if (format === "int8") return Int8Array.from(values, value => Math.max(-127, Math.min(127, Math.round(value * 127))));
  const stride = Math.ceil(dimensions / 8);
  const output = new Uint8Array(values.length / dimensions * stride);
  for (let row = 0; row < values.length / dimensions; row++) {
    for (let d = 0; d < dimensions; d++) {
      if (values[row * dimensions + d] > 0) output[row * stride + (d >> 3)] |= 1 << (d & 7);
    }
  }
  return output;
}

/** Cosine for fp32/int8; signed-bit agreement for binary. */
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
