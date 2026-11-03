import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { catalog } from "../lib/rank.ts";
import { encodeSparse } from "../lib/sparse.ts";
import type { SparseRow } from "../lib/sparse.ts";
import { loadArtifacts, writeAtomic, writeShard } from "./search-artifacts.ts";
import type { SparseManifest } from "./search-artifacts.ts";

export type Pooling = "max" | "top3";
export type EncodedPassages = { tokens: Uint16Array; weights: Float32Array; offsets: Uint32Array };
export type EncodedCorpus = EncodedPassages & { fingerprint: string; input: string; vocabulary: string[]; idf: number[]; model: string; revision: string };

/**
 * One sparse vector per lecture: each token's value is its highest passage weight (`max`) or the mean of
 * its three highest (`top3`, missing passages count as zero). Keeps the strongest `topK` tokens. A
 * token's offset is the passage where its weight peaked, so the credit it earns points at a real caption.
 */
export function poolLectures(encoded: EncodedPassages, lectures: readonly { first: number; windows: number }[], options: { pooling: Pooling; topK: number }): SparseRow[] {
  const rows: SparseRow[] = [];
  lectures.forEach((lecture, l) => {
    const seen = new Map<number, { a: number; b: number; c: number; offset: number }>();
    for (let offset = 0; offset < lecture.windows; offset++) {
      const id = lecture.first + offset;
      for (let i = encoded.offsets[id]; i < encoded.offsets[id + 1]; i++) {
        const value = encoded.weights[i], token = encoded.tokens[i];
        let item = seen.get(token);
        if (!item) seen.set(token, item = { a: 0, b: 0, c: 0, offset });
        if (value > item.a) { item.c = item.b; item.b = item.a; item.a = value; item.offset = offset; }
        else if (value > item.b) { item.c = item.b; item.b = value; }
        else if (value > item.c) item.c = value;
      }
    }
    const pooled = [...seen].map(([token, item]) => ({ lecture: l, token, offset: item.offset, weight: options.pooling === "max" ? item.a : (item.a + item.b + item.c) / 3 }));
    pooled.sort((x, y) => y.weight - x.weight || x.token - y.token);
    for (const item of pooled.slice(0, options.topK)) rows.push(item);
  });
  return rows;
}

/** Writes the optional sparse shards. Only token ids, weights, lecture slots and passage offsets leave this function. */
export async function publishSparse(encoded: EncodedCorpus, searchFolder: string, outputFolder: string, options: { pooling: Pooling; topK: number }): Promise<SparseManifest> {
  const { manifest, index, meta } = await loadArtifacts(searchFolder);
  if (encoded.fingerprint !== manifest.fingerprint) throw new Error("Sparse corpus fingerprint does not match the keyword index");
  if (encoded.offsets.length !== manifest.documents + 1) throw new Error("Sparse passage count does not match the keyword index");
  const rows = poolLectures(encoded, catalog(index, meta).lectures, options);
  const sparse = encodeSparse(rows, encoded.vocabulary, encoded.idf);
  const output: SparseManifest = {
    version: 1, fingerprint: manifest.fingerprint, lectures: manifest.lectures, input: encoded.input, pooling: options.pooling, topK: options.topK, postings: rows.length,
    model: encoded.model, revision: encoded.revision,
    meta: await writeShard(outputFolder, "sparse-meta", new TextEncoder().encode(JSON.stringify(sparse.meta)), 0, rows.length),
    index: await writeShard(outputFolder, "sparse-index", sparse.bytes, 0, rows.length),
  };
  await writeAtomic(join(outputFolder, "sparse-manifest.json"), JSON.stringify(output, null, 2) + "\n");
  return output;
}

/** Reads what `scripts/encode-sparse.py` wrote for one input form. */
export async function readEncoded(root: string, revision: string, input: string): Promise<EncodedCorpus> {
  const folder = join(root, revision, input);
  const typed = async <T>(name: string, make: (buffer: ArrayBuffer) => T) => {
    const bytes = await readFile(join(folder, name));
    return make(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  };
  const summary = JSON.parse(await readFile(join(folder, "encode.json"), "utf8")) as { fingerprint: string; model: string };
  const words = JSON.parse(await readFile(join(root, revision, "vocabulary.json"), "utf8")) as { vocabulary: string[]; idf: number[] };
  return {
    fingerprint: summary.fingerprint, input, vocabulary: words.vocabulary, idf: words.idf, model: summary.model, revision,
    tokens: await typed("tokens.u16", buffer => new Uint16Array(buffer)),
    weights: await typed("weights.f32", buffer => new Float32Array(buffer)),
    offsets: await typed("offsets.u32", buffer => new Uint32Array(buffer)),
  };
}
