import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { int4Range, packInt4 } from "../lib/search.ts";
import { loadArtifacts, MAX_SHARD_BYTES, sha256, writeAtomic, writeShard } from "./search-artifacts.ts";
import type { DenseManifest, Shard } from "./search-artifacts.ts";

/**
 * Publish int4 passage vectors (built from the fp32 export) and int8 title vectors, both
 * gzip-stored. int4 halves the dominant artifact with no measured loss: on the v2 benchmark
 * hybrid MRR was dev 0.932 / test 0.882 against int8's 0.933 / 0.875.
 */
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
  const format = build.formats.find((item: { format: string }) => item.format === "fp32");
  if (!format) throw new Error("Dense build does not contain fp32 vectors");
  const dimensions = EMBEDDING_CONFIG.dimensions;
  async function verified(shard: Shard, start: number, width: number) {
    const bytes = await readFile(join(source, shard.file));
    if (shard.start !== start || shard.count <= 0 || bytes.length !== shard.count * width || bytes.length !== shard.bytes || sha256(bytes) !== shard.sha256) throw new Error("Dense shard integrity checksum or count failure");
    return bytes;
  }
  const vectors = new Float32Array(manifest.documents * dimensions);
  let start = 0;
  for (const shard of format.shards as Shard[]) {
    const bytes = await verified(shard, start, dimensions * 4);
    vectors.set(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), start * dimensions);
    start += shard.count;
  }
  if (start !== manifest.documents) throw new Error("Dense document count integrity failure");
  if (build.titles?.count !== manifest.lectures) throw new Error("Dense title count integrity failure");
  const titleBytes = await verified(build.titles, 0, dimensions);
  const range = int4Range(vectors, dimensions);
  const packed = packInt4(vectors, dimensions, range), rowBytes = dimensions / 2;
  const perShard = Math.floor(MAX_SHARD_BYTES / rowBytes), shards: Shard[] = [];
  for (let row = 0; row < manifest.documents; row += perShard) {
    const count = Math.min(perShard, manifest.documents - row);
    shards.push(await writeShard(target, "dense-int4", packed.subarray(row * rowBytes, (row + count) * rowBytes), row, count));
  }
  const titles = await writeShard(target, "dense-titles", new Uint8Array(titleBytes), 0, manifest.lectures);
  const output: DenseManifest = { version: 3, fingerprint: manifest.fingerprint, documents: manifest.documents, lectures: manifest.lectures, dimensions, format: "int4", range, config: EMBEDDING_CONFIG, shards, titles };
  await writeAtomic(join(target, "dense-manifest.json"), JSON.stringify(output, null, 2) + "\n");
  return output;
}
