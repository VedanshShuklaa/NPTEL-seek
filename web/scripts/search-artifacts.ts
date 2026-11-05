import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { analyze, fixText, words } from "../lib/analyzer.ts";
import { encodePostings, keywordIndex, snippet } from "../lib/search.ts";
import type { Int4Range, KeywordIndex, SearchMeta, SnippetRecord } from "../lib/search.ts";
import type { EMBEDDING_CONFIG } from "../lib/embedding.ts";

export const MAX_SHARD_BYTES = 25 * 1024 * 1024;
export type Passage = {
  id: string; lang: string; course_id: string; lesson_id: number | string; course_title: string | null;
  title: string; youtube_id: string; start_s: number; end_s: number; text: string;
  /** Goal 1 only: core courses get full search, electives keyword only. */
  tier?: string;
};
/**
 * `bytes` and `sha256` describe the stored file. A gzip shard also records its decoded
 * `size`; it is stored as `.bin` so no host adds or strips a Content-Encoding.
 */
export type Shard = { file: string; bytes: number; sha256: string; start: number; count: number; encoding?: "gzip"; size?: number };
export type Range = { start: number; count: number };
export type Manifest = {
  version: 2; fingerprint: string; documents: number; lectures: number; averageLength: number; attribution: string;
  meta: Shard; index: Shard;
  /** One shard per course; each covers a contiguous passage range. */
  snippets: Shard[];
};
/** Passage vectors are packed int4 (`range` per dimension); title vectors are int8. Shards are gzip. */
export type DenseManifest = {
  version: 3; fingerprint: string; documents: number; lectures: number; dimensions: number;
  format: "int4"; range: Int4Range; config: typeof EMBEDDING_CONFIG; shards: Shard[]; titles: Shard;
  /** Passage ranges that have vectors, in order. Absent means every passage. Shard rows count covered passages only. */
  covered?: Range[];
  /** The same for title vectors, by lecture slot. */
  coveredLectures?: Range[];
};

/** Optional generated-question shards: ranking signal only, so no question text is stored. */
export type QuestionManifest = {
  version: 1; fingerprint: string; questions: number; lectures: number; dimensions: number;
  format: "int4"; range: Int4Range; config: typeof EMBEDDING_CONFIG;
  form: "bare" | "title" | "prefixed"; maxRank: number | null; generator: { model: string; prompt: string };
  meta: Shard; index: Shard; vectors: Shard;
};
export type SparseManifest = {
  version: 2; fingerprint: string; lectures: number; input: string; pooling: "max" | "top3"; topK: number; postings: number;
  model: string; revision: string; meta: Shard; index: Shard;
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

function validate(rows: Passage[]) {
  if (!rows.length) throw new Error("Cannot build an empty passage corpus");
  const ids = new Set<string>();
  for (const row of rows) {
    if (ids.has(row.id)) throw new Error(`Duplicate passage ID: ${row.id}`);
    ids.add(row.id);
    if (!row.id || row.lang !== "en" || !row.text?.trim() || !row.title || !/^[\w-]{11}$/.test(row.youtube_id) || !Number.isFinite(row.start_s) || !Number.isFinite(row.end_s) || row.start_s < 0 || row.end_s <= row.start_s || row.end_s - row.start_s > 60.000001) {
      throw new Error(`Invalid passage: ${row.id}`);
    }
  }
}

/** Builds the v2 keyword index from rows already filtered by `prepareCorpus`. Writes the manifest last. */
export async function buildArtifacts(rows: Passage[], folder: string, maxBytes = MAX_SHARD_BYTES): Promise<Manifest> {
  validate(rows);
  if (!Number.isInteger(maxBytes) || maxBytes <= 0 || maxBytes > MAX_SHARD_BYTES) throw new Error("Invalid shard byte limit");
  const meta: SearchMeta = { courses: [], lectures: [], terms: [], df: [], offsets: [0], vocabulary: [] };
  const courseSlots = new Map<string, number>(), lectureSlots = new Map<string, number>();
  const lectureOf = new Uint16Array(rows.length), lengths = new Uint16Array(rows.length);
  const postings = new Map<string, number[]>(), vocabulary = new Map<string, number>();
  const courseRanges: { course: number; start: number; count: number }[] = [];
  let total = 0;
  rows.forEach((row, id) => {
    let course = courseSlots.get(row.course_id);
    if (course === undefined) {
      course = meta.courses.push({ id: row.course_id, title: fixText(row.course_title ?? "") || "NPTEL course" }) - 1;
      courseSlots.set(row.course_id, course);
      courseRanges.push({ course, start: id, count: 0 });
    } else if (courseRanges.at(-1)!.course !== course) throw new Error(`Passages are not grouped by course: ${row.id}`);
    courseRanges.at(-1)!.count++;
    const key = `${row.course_id}/${row.lesson_id}`;
    let lecture = lectureSlots.get(key);
    if (lecture === undefined) {
      lecture = meta.lectures.push({ course, lesson: String(row.lesson_id), title: fixText(row.title), youtube: row.youtube_id }) - 1;
      lectureSlots.set(key, lecture);
    } else if (lectureOf[id - 1] !== lecture) throw new Error(`Passages are not grouped by lecture: ${row.id}`);
    if (meta.lectures.length > 65_535) throw new Error("Too many lectures for the index format");
    lectureOf[id] = lecture;
    const tokens = analyze(row.text);
    if (tokens.length > 65_535) throw new Error(`Passage too long for the index format: ${row.id}`);
    lengths[id] = tokens.length;
    total += tokens.length;
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    for (const [token, tf] of counts) { let list = postings.get(token); if (!list) postings.set(token, list = []); list.push(id, tf); }
    for (const word of new Set(words(row.text))) if (word.length >= 3 && /^[a-z]+$/.test(word)) vocabulary.set(word, (vocabulary.get(word) ?? 0) + 1);
  });
  const encoded: Uint8Array[] = [];
  for (const term of [...postings.keys()].sort()) {
    const list = postings.get(term)!, bytes = encodePostings(list);
    meta.terms.push(term); meta.df.push(list.length / 2); meta.offsets.push(meta.offsets.at(-1)! + bytes.length);
    encoded.push(bytes);
  }
  meta.vocabulary = [...vocabulary].filter(([, df]) => df >= 10).sort(([a], [b]) => a < b ? -1 : 1);
  const index = new Uint8Array(rows.length * 4 + meta.offsets.at(-1)!);
  const view = new DataView(index.buffer);
  for (let i = 0; i < rows.length; i++) { view.setUint16(i * 2, lectureOf[i], true); view.setUint16((rows.length + i) * 2, lengths[i], true); }
  let at = rows.length * 4;
  for (const bytes of encoded) { index.set(bytes, at); at += bytes.length; }
  const hash = fingerprint(rows), prefix = hash.slice(0, 16);
  const files: { name: string; bytes: Uint8Array; start: number; count: number }[] = [
    { name: "meta", bytes: new TextEncoder().encode(JSON.stringify(meta)), start: 0, count: meta.lectures.length },
    { name: "index", bytes: index, start: 0, count: rows.length },
    ...courseRanges.map(range => ({
      name: `snippets-${meta.courses[range.course].id}`, start: range.start, count: range.count,
      bytes: new TextEncoder().encode(JSON.stringify(rows.slice(range.start, range.start + range.count).map((row): SnippetRecord => ({ id: row.id, start: row.start_s, end: row.end_s, snippet: snippet(row.text) })))),
    })),
  ];
  await mkdir(folder, { recursive: true });
  // Content-addressed names keep an earlier manifest readable while the new build writes.
  const shards: Shard[] = [];
  for (const file of files) {
    const shard = await writeShard(folder, `${prefix}-${file.name}`, file.bytes, file.start, file.count, maxBytes);
    shards.push(shard);
  }
  const manifest: Manifest = {
    version: 2, fingerprint: hash, documents: rows.length, lectures: meta.lectures.length, averageLength: total / rows.length,
    attribution: "Lecture content © NPTEL and the respective lecturers. Source: nptel.ac.in",
    meta: shards[0], index: shards[1], snippets: shards.slice(2),
  };
  await writeAtomic(join(folder, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

/** Writes one gzip-compressed, content-addressed shard. The byte limit applies to the stored file. */
export async function writeShard(folder: string, stem: string, decoded: Uint8Array, start: number, count: number, maxBytes = MAX_SHARD_BYTES): Promise<Shard> {
  const stored = gzipSync(decoded, { level: 9 });
  if (stored.length > maxBytes) throw new Error(`${stem} exceeds the shard byte limit`);
  const digest = sha256(stored);
  const shard: Shard = { file: `${stem}-${digest.slice(0, 16)}.bin`, bytes: stored.length, sha256: digest, start, count, encoding: "gzip", size: decoded.length };
  await writeAtomic(join(folder, shard.file), stored);
  return shard;
}

/** Verifies the stored file, then returns the decoded bytes. */
export async function readShard(folder: string, shard: Shard): Promise<Buffer> {
  const bytes = await readFile(join(folder, shard.file));
  if (bytes.length !== shard.bytes || sha256(bytes) !== shard.sha256) throw new Error(`Shard integrity checksum failed: ${shard.file}`);
  if (!shard.encoding) return bytes;
  const decoded = gunzipSync(bytes);
  if (decoded.length !== shard.size) throw new Error(`Shard decoded size integrity failed: ${shard.file}`);
  return decoded;
}

export async function loadArtifacts(folder: string): Promise<{ manifest: Manifest; meta: SearchMeta; index: KeywordIndex; snippets: SnippetRecord[] }> {
  const manifest: Manifest = JSON.parse(await readFile(join(folder, "manifest.json"), "utf8"));
  if (manifest.version !== 2) throw new Error("Unsupported search manifest version");
  const meta: SearchMeta = JSON.parse((await readShard(folder, manifest.meta)).toString("utf8"));
  const index = keywordIndex(meta, new Uint8Array(await readShard(folder, manifest.index)), manifest.documents, manifest.averageLength);
  const snippets: SnippetRecord[] = [];
  for (const shard of manifest.snippets) {
    if (shard.start !== snippets.length) throw new Error("Snippet shard range integrity failed");
    snippets.push(...JSON.parse((await readShard(folder, shard)).toString("utf8")) as SnippetRecord[]);
  }
  if (snippets.length !== manifest.documents || meta.lectures.length !== manifest.lectures) throw new Error("Document count integrity failure");
  return { manifest, meta, index, snippets };
}
