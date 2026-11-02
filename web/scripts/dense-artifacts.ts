import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { loadArtifacts, MAX_SHARD_BYTES, sha256, writeAtomic } from "./search-artifacts.ts";
import type { DenseManifest, Shard } from "./search-artifacts.ts";

/** Publish only int8 passage and title vectors; fp32 and binary comparisons stay local. */
export async function publishDense(source: string, target: string): Promise<DenseManifest> {
  const build = JSON.parse(await readFile(join(source, "dense-manifest.json"), "utf8"));
  if (build.sample) throw new Error("Cannot publish a sampled dense index over the full corpus");
  const { manifest, meta, snippets } = await loadArtifacts(target);
  const lectureKeys = meta.lectures.map(lecture => `${meta.courses[lecture.course].id}/${lecture.lesson}`);
  if (build.fingerprint !== manifest.fingerprint || build.documents !== manifest.documents
    || build.passageIds?.length !== snippets.length || build.passageIds.some((id: string, i: number) => id !== snippets[i].id)) {
    throw new Error("Dense corpus fingerprint or passage order does not match keyword index");
  }
  if (build.lectureKeys?.length !== lectureKeys.length || build.lectureKeys.some((key: string, i: number) => key !== lectureKeys[i])) throw new Error("Dense title vectors do not match the lecture table");
  if (JSON.stringify(build.config) !== JSON.stringify(EMBEDDING_CONFIG)) throw new Error("Incompatible embedding model configuration");
  const format = build.formats.find((item: { format: string }) => item.format === "int8");
  if (!format) throw new Error("Dense build does not contain int8 vectors");
  const dimensions = EMBEDDING_CONFIG.dimensions;
  const pending: { shard: Shard; bytes: Buffer }[] = [];
  async function verified(shard: Shard, start: number) {
    const bytes = await readFile(join(source, shard.file));
    if (shard.start !== start || shard.count <= 0 || bytes.length !== shard.count * dimensions || bytes.length !== shard.bytes || bytes.length > MAX_SHARD_BYTES || sha256(bytes) !== shard.sha256) throw new Error("Dense shard integrity checksum or count failure");
    return { shard: { ...shard, file: `dense-${shard.sha256.slice(0, 24)}.bin` }, bytes };
  }
  let start = 0;
  for (const shard of format.shards as Shard[]) { pending.push(await verified(shard, start)); start += shard.count; }
  if (start !== manifest.documents) throw new Error("Dense document count integrity failure");
  const titles = await verified(build.titles, 0);
  if (titles.shard.count !== manifest.lectures) throw new Error("Dense title count integrity failure");
  for (const { shard, bytes } of [...pending, titles]) await writeAtomic(join(target, shard.file), bytes);
  const output: DenseManifest = { version: 2, fingerprint: manifest.fingerprint, documents: manifest.documents, lectures: manifest.lectures, dimensions, format: "int8", config: EMBEDDING_CONFIG, shards: pending.map(item => item.shard), titles: titles.shard };
  await writeAtomic(join(target, "dense-manifest.json"), JSON.stringify(output, null, 2) + "\n");
  return output;
}
