import { analyze } from "./analyzer.ts";
import { EMBEDDING_CONFIG } from "./embedding.ts";
import { planQuery, Speller } from "./query.ts";
import type { Correction, Interpretation, QueryOptions } from "./query.ts";
import { decodeQuestions } from "./questions.ts";
import type { QuestionMeta } from "./questions.ts";
import { catalog, QUESTION_WEIGHTS, rankLectures, SPARSE_WEIGHTS, WEAK_SUPPORT } from "./rank.ts";
import type { Catalog } from "./rank.ts";
import { cosines, keywordIndex, unpackInt4 } from "./search.ts";
import { decodeSparse } from "./sparse.ts";
import type { SparseMeta } from "./sparse.ts";
import type { SearchMeta, SnippetRecord } from "./search.ts";
import { findLectures } from "./discovery.ts";
import type { DiscoveryData, DiscoveryManifest, LectureSuggestion } from "./discovery.ts";
import type { DenseManifest, Manifest, QuestionManifest, Range, Shard, SparseManifest } from "../scripts/search-artifacts.ts";

type Fetcher = (url: string | URL | Request) => Promise<Response>;
type Embedder = { embed(texts: string[], query?: boolean): Promise<Float32Array>; dispose(): Promise<void> };
export type SearchMode = "keyword" | "hybrid";
export type Moment = SnippetRecord;
/** One lecture, opened at its best moment, with up to two more moments in time order. */
export type LectureResult = { lecture: string; course: string; title: string; youtube: string; score: number; best: Moment; more: Moment[] };
export type SearchResponse = {
  query: string; mode: SearchMode; results: LectureResult[]; suggestions: LectureSuggestion[];
  interpretations: Interpretation[]; corrections: Correction[];
  /** Canonical query tokens, for highlighting words that matched after stemming. */
  terms: string[];
  /** True when no lecture has enough support: results are closest matches, not answers. */
  weak: boolean;
  /** Internal weak-match signal; not a probability and not for display. */
  support: number;
  elapsedMs: number; notice?: string;
};

async function browserEmbedder(): Promise<Embedder> {
  const { createEmbedder, browserDevice } = await import("./embedding.ts");
  const gpu = typeof navigator !== "undefined" && "gpu" in navigator
    ? navigator.gpu as {requestAdapter(): Promise<unknown>} : undefined;
  return createEmbedder({device: await browserDevice(gpu)});
}

const rowsIn = (ranges: Range[] | undefined, total: number) => ranges ? ranges.reduce((sum, range) => sum + range.count, 0) : total;

/** Puts similarities over covered rows at their corpus positions. NaN means this row has no vector. */
function spread(values: Float32Array, ranges: Range[] | undefined, total: number): Float32Array {
  if (!ranges) return values;
  const all = new Float32Array(total).fill(NaN);
  let at = 0;
  for (const { start, count } of ranges) { all.set(values.subarray(at, at + count), start); at += count; }
  return all;
}

/** Browser and Node use this same loading/scoring path. Snippets load lazily per course shown. */
export class SearchRuntime {
  private fetcher: Fetcher;
  private status: (message: string) => void;
  private embeddingFactory: () => Promise<Embedder>;
  private basePath = "";
  private manifest: Manifest | null = null;
  private meta: SearchMeta | null = null;
  private catalog: Catalog | null = null;
  private speller: Speller | null = null;
  private denseManifest: DenseManifest | null = null;
  private discovery: DiscoveryData | null = null;
  private snippetCache = new Map<string, Promise<SnippetRecord[]>>();
  private densePromise: Promise<{passages: Int8Array; titles: Int8Array; questions: Int8Array | null; embedder: Embedder}> | null = null;
  private questionManifest: QuestionManifest | null = null;
  private modelTimeoutMs: number;
  questionWeights = QUESTION_WEIGHTS;
  sparseWeights = SPARSE_WEIGHTS;

  constructor(fetcher: Fetcher = fetch, status: (message: string) => void = () => {}, embeddingFactory = browserEmbedder, modelTimeoutMs = 60_000) {
    this.fetcher = fetcher.bind(globalThis); this.status = status; this.embeddingFactory = embeddingFactory;
    this.modelTimeoutMs = modelTimeoutMs;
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
    if (!shard.encoding) return bytes;
    if (shard.encoding !== "gzip") throw new Error("Unsupported search index encoding. Please reload.");
    const decoded = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    if (decoded.byteLength !== shard.size) throw new Error("Search index integrity checksum failed. Please reload and try again.");
    return decoded;
  }

  private async json<T>(shard: Shard): Promise<T> {
    return JSON.parse(new TextDecoder().decode(await this.bytes(shard))) as T;
  }

  async initialize(basePath: string) {
    this.basePath = basePath.replace(/\/$/, "");
    this.status("Downloading the keyword index for this device…");
    const manifest = await (await this.download("manifest.json")).json() as Manifest;
    if (manifest.version !== 2 || !manifest.documents || manifest.snippets?.length === undefined) throw new Error("Unsupported or empty search index. Please reload.");
    const [meta, bytes] = await Promise.all([this.json<SearchMeta>(manifest.meta), this.bytes(manifest.index)]);
    if (meta.lectures.length !== manifest.lectures || meta.courses.length !== manifest.snippets.length) throw new Error("Search index count integrity failed");
    const index = keywordIndex(meta, new Uint8Array(bytes), manifest.documents, manifest.averageLength);
    this.catalog = catalog(index, meta);
    this.speller = new Speller(meta.vocabulary, term => index.df(term));
    this.meta = meta;
    this.manifest = manifest;
    try {
      const response = await this.fetcher(`${this.basePath}/search/dense-manifest.json`);
      if (response.ok) {
        const dense = await response.json() as DenseManifest;
        if (dense.version === 3 && dense.fingerprint === manifest.fingerprint && dense.documents === manifest.documents && dense.lectures === manifest.lectures && dense.dimensions === EMBEDDING_CONFIG.dimensions && dense.format === "int4" && JSON.stringify(dense.config) === JSON.stringify(EMBEDDING_CONFIG)) this.denseManifest = dense;
      }
    } catch { /* Keyword search remains usable when optional semantic metadata fails. */ }
    try {
      const response = await this.fetcher(`${this.basePath}/search/discovery-manifest.json`);
      if (response.ok) {
        const descriptor = await response.json() as DiscoveryManifest;
        if (descriptor.version === 1 && descriptor.fingerprint === manifest.fingerprint) {
          const data = await this.json<DiscoveryData>(descriptor.data);
          if (data.version === 1 && data.corpusFingerprint === manifest.fingerprint && data.lectures.length === descriptor.data.count) this.discovery = data;
        }
      }
    } catch { /* Optional title discovery must not break passage search. */ }
    try {
      const response = await this.fetcher(`${this.basePath}/search/questions-manifest.json`);
      if (response.ok) {
        const questions = await response.json() as QuestionManifest;
        if (questions.version === 1 && questions.fingerprint === manifest.fingerprint && questions.lectures === manifest.lectures) {
          const [questionMeta, questionBytes] = await Promise.all([this.json<QuestionMeta>(questions.meta), this.bytes(questions.index)]);
          if (questionMeta.count !== questions.questions) throw new Error("Question index count integrity failed");
          this.catalog.questions = decodeQuestions(questionMeta, new Uint8Array(questionBytes), this.catalog.lectures);
          this.questionManifest = questions;
        }
      }
    } catch (error) { console.warn("Generated question index unavailable:", error); /* Optional ranking signal. */ }
    try {
      const response = await this.fetcher(`${this.basePath}/search/sparse-manifest.json`);
      if (response.ok) {
        const sparse = await response.json() as SparseManifest;
        if (sparse.version === 2 && sparse.fingerprint === manifest.fingerprint && sparse.lectures === manifest.lectures) {
          const [sparseMeta, sparseBytes] = await Promise.all([this.json<SparseMeta>(sparse.meta), this.bytes(sparse.index)]);
          this.catalog.sparse = decodeSparse(sparseMeta, new Uint8Array(sparseBytes), this.catalog.lectures);
        }
      }
    } catch (error) { console.warn("Sparse expansion index unavailable:", error); /* Optional ranking signal. */ }
    return {documents: manifest.documents, lectures: manifest.lectures, denseAvailable: this.denseManifest !== null, coverage: this.discovery?.coverage,
      courses: meta.courses.map(course => ({id: course.id, title: course.title}))};
  }

  private async moment(id: number, course: number): Promise<Moment> {
    const shard = this.manifest!.snippets[course];
    if (!shard || id < shard.start || id >= shard.start + shard.count) throw new Error("Search document ID integrity failed");
    let promise = this.snippetCache.get(shard.file);
    if (!promise) {
      promise = this.json<SnippetRecord[]>(shard).then(rows => {
        if (rows.length !== shard.count) throw new Error("Search document count integrity failed");
        return rows;
      }).catch(error => { this.snippetCache.delete(shard.file); throw error; });
      this.snippetCache.set(shard.file, promise);
    }
    return (await promise)[id - shard.start];
  }

  private async dense() {
    if (!this.denseManifest) throw new Error("Semantic index unavailable");
    if (!this.densePromise) {
      this.densePromise = (async () => {
        const manifest = this.denseManifest!, dimensions = manifest.dimensions;
        this.status("Downloading semantic search data and the language model. This may take a moment…");
        const vectorRows = rowsIn(manifest.covered, manifest.documents), titleRows = rowsIn(manifest.coveredLectures, manifest.lectures);
        const passages = new Int8Array(vectorRows * dimensions);
        let expectedStart = 0;
        for (const shard of manifest.shards) {
          const packed = new Uint8Array(await this.bytes(shard));
          if (shard.start !== expectedStart || packed.length !== shard.count * dimensions / 2) throw new Error("Semantic shard count integrity failed");
          passages.set(unpackInt4(packed, dimensions, manifest.range), shard.start * dimensions);
          expectedStart += shard.count;
        }
        const titles = new Int8Array(await this.bytes(manifest.titles));
        if (expectedStart !== vectorRows || titles.length !== titleRows * dimensions) throw new Error("Semantic document count integrity failed");
        return {passages, titles, questions: await this.questionVectors(), embedder: await this.embeddingFactory()};
      })().catch(error => { this.densePromise = null; throw error; });
    }
    return this.densePromise;
  }

  /** Optional: a failure here costs one ranking feature, never semantic search. */
  private async questionVectors(): Promise<Int8Array | null> {
    const questions = this.questionManifest;
    if (!questions || questions.dimensions !== EMBEDDING_CONFIG.dimensions || questions.format !== "int4" || JSON.stringify(questions.config) !== JSON.stringify(EMBEDDING_CONFIG)) return null;
    try {
      const packed = new Uint8Array(await this.bytes(questions.vectors));
      if (packed.length !== questions.questions * questions.dimensions / 2) throw new Error("Question vector count integrity failed");
      return unpackInt4(packed, questions.dimensions, questions.range);
    } catch (error) {
      console.warn("Generated question vectors unavailable:", error);
      return null;
    }
  }

  async search(query: string, requestedMode: SearchMode, options: QueryOptions = {}): Promise<SearchResponse> {
    if (!this.manifest || !this.catalog || !this.meta) throw new Error("Search index is still loading");
    const started = performance.now();
    let mode = requestedMode;
    let notice: string | undefined;
    const plan = planQuery(query, options, this.speller ?? undefined);
    const terms = [...new Set(plan.variants.flatMap(variant => [variant.text, ...variant.expansion ?? []]).flatMap(text => analyze(text)))];
    let ranked = rankLectures(this.catalog, plan.variants, undefined, 10, this.questionWeights, this.sparseWeights);
    const suggestions = this.discovery ? findLectures(this.discovery, plan.variants.map(variant => variant.text)) : [];
    if (requestedMode === "hybrid" && !ranked.lectures.length && suggestions.length) {
      mode = "keyword";
      notice = "Lecture titles match, but no transcript words match in this collection. Showing full-lecture suggestions instead of unrelated semantic neighbors.";
    } else if (requestedMode === "hybrid" && terms.length) {
      try {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const loaded = await Promise.race([
          this.dense(),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Semantic search load deadline exceeded")), this.modelTimeoutMs); }),
        ]).finally(() => clearTimeout(timer));
        const embedded = await loaded.embedder.embed([plan.denseQuery], true);
        const { dimensions, covered, coveredLectures, documents, lectures } = this.denseManifest!;
        ranked = rankLectures(this.catalog, plan.variants, {
          passages: spread(cosines(embedded, loaded.passages, dimensions), covered, documents),
          titles: spread(cosines(embedded, loaded.titles, dimensions), coveredLectures, lectures),
          questions: loaded.questions ? cosines(embedded, loaded.questions, dimensions) : undefined,
        }, 10, this.questionWeights, this.sparseWeights);
      } catch (error) {
        if (this.denseManifest) console.warn("Semantic search unavailable:", error);
        mode = "keyword";
        notice = "Semantic search could not load. Showing keyword results; you can try semantic search again.";
      }
    } else if (requestedMode === "hybrid") mode = "keyword";
    const meta = this.meta;
    const results = await Promise.all(ranked.lectures.map(async (row): Promise<LectureResult> => {
      const lecture = meta.lectures[row.lecture], course = meta.courses[lecture.course];
      const [best, ...more] = await Promise.all([row.best, ...row.more].map(id => this.moment(id, lecture.course)));
      return {lecture: `${course.id}/${lecture.lesson}`, course: course.title, title: lecture.title, youtube: lecture.youtube, score: row.score, best, more};
    }));
    return {
      query, mode, results, suggestions, interpretations: plan.interpretations, corrections: plan.corrections, terms,
      weak: ranked.support < WEAK_SUPPORT[mode], support: ranked.support, elapsedMs: performance.now() - started, notice,
    };
  }
}
