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

export async function browserDevice(gpu?: {requestAdapter(): Promise<unknown>}): Promise<"wasm" | "webgpu"> {
  try { return await gpu?.requestAdapter() ? "webgpu" : "wasm"; }
  catch { return "wasm"; }
}

export async function createEmbedder(options: { device?: "cpu" | "wasm" | "webgpu"; cacheDir?: string; localFilesOnly?: boolean } = {}) {
  const { pipeline, env } = await import("@huggingface/transformers");
  if (options.cacheDir) env.cacheDir = options.cacheDir;
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;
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
    session_options: {
      intraOpNumThreads: 4, interOpNumThreads: 1,
      // Keep fallback inside one ORT initialization: Transformers.js serializes
      // initialization promises, so a rejected GPU session poisons later retries.
      ...(options.device === "webgpu" ? {executionProviders: ["webgpu", "wasm"]} : {}),
    },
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
