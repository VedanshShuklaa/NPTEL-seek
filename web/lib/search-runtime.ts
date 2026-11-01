import { buildBM25, rankDense, fuseRanks } from "./search.ts";
import { EMBEDDING_CONFIG } from "./embedding.ts";
import { planQuery, rankQuery } from "./query.ts";
import type { QueryOptions } from "./query.ts";
import { findLectures } from "./discovery.ts";
import type { DiscoveryData, DiscoveryManifest } from "./discovery.ts";
import type { BM25Index } from "./search.ts";
import type { Manifest, SearchDocument, Shard } from "../scripts/search-artifacts.ts";

export type DenseManifest = {
  version: 1; fingerprint: string; documents: number; dimensions: number;
  format: "int8"; config: typeof EMBEDDING_CONFIG; shards: Shard[];
};
type Fetcher = (url: string | URL | Request) => Promise<Response>;
type Embedder = { embed(texts: string[], query?: boolean): Promise<Float32Array>; dispose(): Promise<void> };

async function browserEmbedder(): Promise<Embedder> {
  const { createEmbedder, browserDevice } = await import("./embedding.ts");
  const gpu = typeof navigator !== "undefined" && "gpu" in navigator
    ? navigator.gpu as {requestAdapter(): Promise<unknown>} : undefined;
  return createEmbedder({device: await browserDevice(gpu)});
}

/** Browser and Node use this same loading/scoring path. Document snippets load lazily. */
export class SearchRuntime {
  private fetcher: Fetcher;
  private status: (message: string) => void;
  private embeddingFactory: () => Promise<Embedder>;
  private basePath = "";
  private manifest: Manifest | null = null;
  private denseManifest: DenseManifest | null = null;
  private discovery: DiscoveryData | null = null;
  private index: BM25Index = buildBM25([]);
  private documentCache = new Map<string, Promise<SearchDocument[]>>();
  private densePromise: Promise<{values: Int8Array; embedder: Embedder}> | null = null;
  private modelTimeoutMs: number;

  constructor(fetcher: Fetcher = fetch, status: (message: string) => void = () => {}, embeddingFactory = browserEmbedder, modelTimeoutMs=60_000) {
    this.fetcher = fetcher.bind(globalThis); this.status = status; this.embeddingFactory = embeddingFactory;
    this.modelTimeoutMs=modelTimeoutMs;
  }

  private async download(file: string): Promise<Response> {
    const response = await this.fetcher(`${this.basePath}/search/${file}`);
    if (!response.ok) throw new Error(`Could not download search index (${response.status}). Please try again.`);
    return response;
  }

  private async bytes(shard: Shard): Promise<ArrayBuffer> {
    const bytes = await (await this.download(shard.file)).arrayBuffer();
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), value => value.toString(16).padStart(2, "0")).join("");
    if (bytes.byteLength !== shard.bytes || bytes.byteLength > 25 * 1024 * 1024 || digest !== shard.sha256) throw new Error("Search index integrity checksum failed. Please reload and try again.");
    return bytes;
  }

  private async json<T>(shard: Shard): Promise<T> {
    return JSON.parse(new TextDecoder().decode(await this.bytes(shard))) as T;
  }

  async initialize(basePath: string) {
    this.basePath = basePath.replace(/\/$/, "");
    this.status("Downloading the keyword index for this device…");
    const manifest = await (await this.download("manifest.json")).json() as Manifest;
    if (manifest.version !== 1 || !manifest.documents) throw new Error("Unsupported or empty search index. Please reload.");
    const postings: Record<string, number[]> = Object.create(null);
    for (const shard of manifest.postingShards) {
      for (const [term, posting] of await this.json<[string, number[]][]>(shard)) {
        const target = postings[term] ??= [];
        for (const value of posting) target.push(value);
      }
    }
    const lengths = await this.json<number[]>(manifest.lengths);
    if (lengths.length !== manifest.documents) throw new Error("Search index count integrity failed");
    this.index = {count: manifest.documents, averageLength: manifest.averageLength, lengths, postings};
    this.manifest = manifest;
    try {
      const denseResponse = await this.fetcher(`${this.basePath}/search/dense-manifest.json`);
      if (denseResponse.ok) {
        const dense = await denseResponse.json() as DenseManifest;
        if (dense.version === 1 && dense.fingerprint === manifest.fingerprint && dense.documents === manifest.documents && dense.dimensions === 384 && dense.format === "int8" && JSON.stringify(dense.config) === JSON.stringify(EMBEDDING_CONFIG)) this.denseManifest = dense;
      }
    } catch { /* Keyword search remains usable when optional semantic metadata fails. */ }
    try {
      const response=await this.fetcher(`${this.basePath}/search/discovery-manifest.json`);
      if(response.ok) {
        const descriptor=await response.json() as DiscoveryManifest;
        if(descriptor.version===1 && descriptor.fingerprint===manifest.fingerprint) {
          const data=await this.json<DiscoveryData>(descriptor.data);
          if(data.version===1 && data.corpusFingerprint===manifest.fingerprint && data.lectures.length===descriptor.data.count) this.discovery=data;
        }
      }
    } catch { /* Optional title discovery must not break passage search. */ }
    return {documents: manifest.documents, lectures: manifest.lectures, denseAvailable: this.denseManifest !== null,coverage:this.discovery?.coverage};
  }

  private async document(id: number): Promise<SearchDocument> {
    const shard = this.manifest!.documentShards.find(shard => id >= shard.start && id < shard.start + shard.count);
    if (!shard) throw new Error("Search document ID integrity failed");
    let promise = this.documentCache.get(shard.file);
    if (!promise) {
      promise = this.json<SearchDocument[]>(shard).catch(error => { this.documentCache.delete(shard.file); throw error; });
      this.documentCache.set(shard.file, promise);
    }
    const document = (await promise)[id - shard.start];
    if (!document) throw new Error("Search document count integrity failed");
    return document;
  }

  private async dense() {
    if (!this.denseManifest) throw new Error("Semantic index unavailable");
    if (!this.densePromise) {
      this.densePromise = (async () => {
        const manifest = this.denseManifest!;
        this.status("Downloading semantic search data and the language model. This may take a moment…");
        const values = new Int8Array(manifest.documents * manifest.dimensions);
        let expectedStart = 0;
        for (const shard of manifest.shards) {
          if (shard.start !== expectedStart || shard.bytes !== shard.count * manifest.dimensions) throw new Error("Semantic shard count integrity failed");
          values.set(new Int8Array(await this.bytes(shard)), shard.start * manifest.dimensions);
          expectedStart += shard.count;
        }
        if (expectedStart !== manifest.documents) throw new Error("Semantic document count integrity failed");
        return {values, embedder: await this.embeddingFactory()};
      })().catch(error => { this.densePromise = null; throw error; });
    }
    return this.densePromise;
  }

  async search(query: string, requestedMode: "keyword" | "hybrid", options: QueryOptions = {}) {
    if (!this.manifest) throw new Error("Search index is still loading");
    const started = performance.now();
    let mode = requestedMode;
    let notice: string | undefined;
    const plan=planQuery(query,options);
    let ranking = rankQuery(this.index, plan);
    const suggestions=this.discovery ? findLectures(this.discovery,plan.variants) : [];
    if(requestedMode==="hybrid" && !ranking.length && suggestions.length) {
      mode="keyword";
      notice="Lecture titles match, but no transcript words match in this collection. Showing full-lecture suggestions instead of unrelated semantic neighbors.";
    } else if (requestedMode === "hybrid" && query.trim()) {
      try {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const loaded=await Promise.race([
          this.dense(),
          new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("Semantic search load deadline exceeded")),this.modelTimeoutMs);}),
        ]).finally(()=>clearTimeout(timer));
        const {values, embedder} = loaded;
        const embedded = await embedder.embed([plan.denseQuery], true);
        ranking = fuseRanks([ranking, rankDense(embedded, values, 384, "int8")]);
      } catch (error) {
        if (this.denseManifest) console.warn("Semantic search unavailable:", error);
        mode = "keyword";
        notice = "Semantic search could not load. Showing keyword results; you can try semantic search again.";
      }
    }
    const results = await Promise.all(ranking.slice(0, 20).map(async hit => ({...await this.document(hit.id), score: hit.score})));
    return {query, mode, results, suggestions, interpretations:plan.interpretations, elapsedMs: performance.now() - started, notice};
  }
}
