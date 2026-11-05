/** Keep this configuration identical for offline indexing and browser queries. */
export const EMBEDDING_CONFIG = {
  model: "Snowflake/snowflake-arctic-embed-xs",
  revision: "d8c86521100d3556476a063fc2342036d45c106f",
  dtype: "q8",
  pooling: "cls",
  normalize: true,
  dimensions: 384,
  queryPrefix: "Represent this sentence for searching relevant passages: ",
  /** Documents are embedded with context; changing this template requires a full re-embed. */
  passageText: "course. lecture title. text",
} as const;

export function embeddingText(text: string, query: boolean): string {
  return query ? EMBEDDING_CONFIG.queryPrefix + text : text;
}

/**
 * The plain CPU build of ONNX Runtime Web, from the same release as the bundled JavaScript. Transformers.js
 * otherwise loads the asyncify build, which is twice the download and three times slower per query. Both
 * gave bit-identical embeddings; the plain build has no WebGPU, which one short query does not need.
 */
export function plainWasmPaths(version: string) {
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/ort-wasm-simd-threaded`;
  return { mjs: `${base}.mjs`, wasm: `${base}.wasm` };
}

export async function createEmbedder(options: { device?: "cpu" | "wasm"; cacheDir?: string; localFilesOnly?: boolean } = {}) {
  const { pipeline, env } = await import("@huggingface/transformers");
  if (options.cacheDir) env.cacheDir = options.cacheDir;
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;
  const version = env.backends.onnx.versions?.web;
  if ((options.device ?? "wasm") === "wasm" && env.backends.onnx.wasm && version) env.backends.onnx.wasm.wasmPaths = plainWasmPaths(version);
  if (options.localFilesOnly && !options.cacheDir) throw new Error("Offline model loading requires an absolute cache directory");
  // v4's tokenizer discovery probes the Hub even with local_files_only. Loading the
  // revision's absolute cache directory keeps offline discovery on the filesystem.
  const model = options.localFilesOnly
    ? `${options.cacheDir}/${EMBEDDING_CONFIG.model}/${EMBEDDING_CONFIG.revision}`
    : EMBEDDING_CONFIG.model;
  const extractor = await pipeline("feature-extraction", model, {
    revision: EMBEDDING_CONFIG.revision,
    dtype: EMBEDDING_CONFIG.dtype,
    device: options.device ?? "wasm",
    local_files_only: options.localFilesOnly ?? false,
    session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 },
  });
  let disposed = false;
  return {
    async embed(texts: string[], query = false): Promise<Float32Array> {
      if (!texts.length || texts.some(text => !text.trim())) throw new Error("Embedding requires nonempty text");
      const result = await extractor(texts.map(text => embeddingText(text, query)), {
        pooling: EMBEDDING_CONFIG.pooling,
        normalize: EMBEDDING_CONFIG.normalize,
      });
      const values = Float32Array.from(result.data as Float32Array);
      if (values.length !== texts.length * EMBEDDING_CONFIG.dimensions || values.some(value => !Number.isFinite(value))) throw new Error("Invalid embedding output dimensions or values");
      return values;
    },
    async dispose() {
      if (!disposed) { disposed = true; await extractor.dispose(); }
    },
  };
}
