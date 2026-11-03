import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { sha256, writeAtomic } from "./search-artifacts.ts";

type Identity = { fingerprint: string; documents: number; config: typeof EMBEDDING_CONFIG; batchSize?: number };

function missing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

export async function openCache(folder: string, identity: Identity): Promise<void> {
  await mkdir(folder, { recursive: true });
  const file = join(folder, "identity.json");
  let saved: string;
  try { saved = await readFile(file, "utf8"); }
  catch (error) {
    if (!missing(error)) throw error;
    await writeAtomic(file, JSON.stringify(identity));
    return;
  }
  if (saved !== JSON.stringify(identity)) throw new Error("Incompatible embedding cache: corpus, order, model settings or batch size changed. Use a different cache directory.");
}

export async function readBatch(folder: string, start: number, count: number): Promise<Float32Array | null> {
  let text: string;
  try { text = await readFile(join(folder, `batch-${start}.json`), "utf8"); }
  catch (error) { if (missing(error)) return null; throw error; }
  const meta = JSON.parse(text);
  if (meta.start !== start || meta.count !== count) throw new Error("Incompatible cached batch count");
  const bytes = await readFile(join(folder, meta.file));
  if (bytes.length !== count * EMBEDDING_CONFIG.dimensions * 4 || sha256(bytes) !== meta.sha256) throw new Error("Embedding batch integrity checksum failed");
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

export async function saveBatch(folder: string, start: number, values: Float32Array): Promise<void> {
  if (!values.length || values.length % EMBEDDING_CONFIG.dimensions || values.some(value => !Number.isFinite(value))) throw new Error("Invalid embedding dimensions or values");
  const file = `batch-${start}.f32`;
  const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  await writeAtomic(join(folder, file), bytes);
  await writeAtomic(join(folder, `batch-${start}.json`), JSON.stringify({ file, start, count: values.length / EMBEDDING_CONFIG.dimensions, sha256: sha256(bytes) }));
}
