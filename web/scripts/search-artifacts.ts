import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildBM25, snippet } from "../lib/search.ts";
import type { BM25Index } from "../lib/search.ts";

export const MAX_SHARD_BYTES = 25 * 1024 * 1024;
export type Passage = {
  id: string; lang: string; course_id: string; lesson_id: number; course_title: string | null;
  title: string; youtube_id: string; start_s: number; end_s: number; text: string;
};
export type SearchDocument = {
  id: string; course: string; title: string; youtube: string; start: number; end: number; snippet: string;
};
export type Shard = { file: string; bytes: number; sha256: string; start: number; count: number };
export type Manifest = {
  version: 1; fingerprint: string; documents: number; lectures: number;
  averageLength: number; attribution: string; documentShards: Shard[]; postingShards: Shard[]; lengths: Shard;
};

export function sha256(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function fingerprint(rows: Passage[]): string {
  return sha256(JSON.stringify(rows));
}

export async function readPassages(file: string): Promise<Passage[]> {
  const rows = (await readFile(file, "utf8")).split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line) as Passage);
  if (!rows.length) throw new Error("Empty passage corpus");
  return rows;
}

/** Atomic per-file replacement; write the manifest last. */
export async function writeAtomic(file: string, bytes: string | Uint8Array): Promise<void> {
  await writeFile(`${file}.tmp`, bytes);
  await rename(`${file}.tmp`, file);
}

async function writeJSONShards<T>(rows: T[], folder: string, prefix: string, maxBytes: number): Promise<Shard[]> {
  const shards: Shard[] = [];
  let parts: string[] = [], size = 2, start = 0;
  async function flush() {
    if (!parts.length) return;
    const bytes = `[${parts.join(",")}]`;
    const file = `${prefix}-${shards.length.toString().padStart(3, "0")}-${sha256(bytes).slice(0, 16)}.json`;
    await writeAtomic(join(folder, file), bytes);
    shards.push({ file, bytes: Buffer.byteLength(bytes), sha256: sha256(bytes), start, count: parts.length });
    start += parts.length;
    parts = []; size = 2;
  }
  for (const row of rows) {
    const json = JSON.stringify(row), bytes = Buffer.byteLength(json);
    if (bytes + 2 > maxBytes) throw new Error(`${prefix} record exceeds shard byte limit`);
    if (size + bytes + Number(parts.length > 0) > maxBytes) await flush();
    size += bytes + Number(parts.length > 0);
    parts.push(json);
  }
  await flush();
  return shards;
}

export async function buildArtifacts(rows: Passage[], folder: string, maxBytes = MAX_SHARD_BYTES): Promise<Manifest> {
  if (!rows.length) throw new Error("Cannot build an empty passage corpus");
  if (!Number.isInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_SHARD_BYTES) throw new Error("Invalid shard byte limit");
  const ids = new Set<string>();
  for (const row of rows) {
    if (ids.has(row.id)) throw new Error(`Duplicate passage ID: ${row.id}`);
    ids.add(row.id);
    if (!row.id || row.lang !== "en" || !row.text?.trim() || !row.title || !/^[\w-]{11}$/.test(row.youtube_id) || !Number.isFinite(row.start_s) || !Number.isFinite(row.end_s) || row.start_s < 0 || row.end_s <= row.start_s || row.end_s - row.start_s > 60.000001) {
      throw new Error(`Invalid passage: ${row.id}`);
    }
  }
  const index = buildBM25(rows.map(row => `${row.course_title ?? ""} ${row.title} ${row.text}`));
  const documents: SearchDocument[] = rows.map(row => ({ id: row.id, course: row.course_title ?? "NPTEL course", title: row.title, youtube: row.youtube_id, start: row.start_s, end: row.end_s, snippet: snippet(row.text) }));
  await mkdir(folder, { recursive: true });
  // Content-addressed names keep an earlier manifest readable while the new build writes.
  const hash = fingerprint(rows);
  const prefix = hash.slice(0, 16);
  const documentShards = await writeJSONShards(documents, folder, `${prefix}-documents`, maxBytes);
  // Split exceptionally common terms across records so even their postings fit the cap.
  const postingRows: [string, number[]][] = [];
  for (const [term, posting] of Object.entries(index.postings).sort(([a], [b]) => a.localeCompare(b, "en"))) {
    let part: number[] = [];
    const overhead = Buffer.byteLength(JSON.stringify([term, []])) + 2;
    let partBytes = overhead;
    for (let i = 0; i < posting.length; i += 2) {
      const pairBytes = String(posting[i]).length + String(posting[i + 1]).length + 1;
      if (partBytes + pairBytes + Number(part.length > 0) > maxBytes && part.length) {
        postingRows.push([term, part]); part = []; partBytes = overhead;
      }
      partBytes += pairBytes + Number(part.length > 0);
      part.push(posting[i], posting[i + 1]);
    }
    if (part.length) postingRows.push([term, part]);
  }
  const postingShards = await writeJSONShards(postingRows, folder, `${prefix}-postings`, maxBytes);
  const lengthBytes = JSON.stringify(index.lengths);
  if (Buffer.byteLength(lengthBytes) > maxBytes) throw new Error("Document lengths exceed shard byte limit");
  const lengths: Shard = { file: `${prefix}-lengths-${sha256(lengthBytes).slice(0, 16)}.json`, bytes: Buffer.byteLength(lengthBytes), sha256: sha256(lengthBytes), start: 0, count: rows.length };
  await writeAtomic(join(folder, lengths.file), lengthBytes);
  const manifest: Manifest = { version: 1, fingerprint: hash, documents: rows.length, lectures: new Set(rows.map(row => `${row.course_id}/${row.lesson_id}`)).size, averageLength: index.averageLength, attribution: "Lecture content © NPTEL and the respective lecturers. Source: nptel.ac.in", documentShards, postingShards, lengths };
  await writeAtomic(join(folder, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

export async function loadArtifacts(folder: string): Promise<{ manifest: Manifest; documents: SearchDocument[]; index: BM25Index }> {
  const manifest: Manifest = JSON.parse(await readFile(join(folder, "manifest.json"), "utf8"));
  if (manifest.version !== 1) throw new Error("Unsupported search manifest version");
  async function readShard<T>(shard: Shard): Promise<T> {
    const bytes = await readFile(join(folder, shard.file));
    if (bytes.length !== shard.bytes || sha256(bytes) !== shard.sha256) throw new Error(`Shard integrity checksum failed: ${shard.file}`);
    return JSON.parse(bytes.toString("utf8")) as T;
  }
  const documents: SearchDocument[] = [];
  for (const shard of manifest.documentShards) documents.push(...await readShard<SearchDocument[]>(shard));
  const postings: Record<string, number[]> = Object.create(null);
  for (const shard of manifest.postingShards) {
    for (const [term, posting] of await readShard<[string, number[]][]>(shard)) {
      const target = postings[term] ??= [];
      for (const value of posting) target.push(value);
    }
  }
  const lengths = await readShard<number[]>(manifest.lengths);
  if (documents.length !== manifest.documents || lengths.length !== manifest.documents) throw new Error("Document count integrity failure");
  return { manifest, documents, index: { count: manifest.documents, averageLength: manifest.averageLength, lengths, postings } };
}
