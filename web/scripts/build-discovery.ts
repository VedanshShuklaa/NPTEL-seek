import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDiscovery } from "../lib/discovery.ts";
import type { DiscoveryCourse, DiscoveryLesson, DiscoveryManifest } from "../lib/discovery.ts";
import { fingerprint, MAX_SHARD_BYTES, readPassages, sha256, writeAtomic } from "./search-artifacts.ts";
import { prepareCorpus } from "./corpus.ts";

async function readJSONL<T>(file: string): Promise<T[]> {
  return (await readFile(file, "utf8")).split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line) as T);
}

/** Publish discovery only against the exact passage corpus already published. */
export async function buildDiscoveryArtifacts(processedFolder: string, outputFolder: string): Promise<DiscoveryManifest> {
  const [sample, courses, lessons, passages, searchManifest] = await Promise.all([
    readJSONL<{ course_id: string }>(join(processedFolder, "slice.jsonl")),
    readJSONL<DiscoveryCourse>(join(processedFolder, "courses.jsonl")),
    readJSONL<DiscoveryLesson>(join(processedFolder, "lessons.jsonl")),
    readPassages(join(processedFolder, "chunks_en.jsonl")),
    readFile(join(outputFolder, "manifest.json"), "utf8").then(bytes => JSON.parse(bytes) as { version: number; fingerprint: string }),
  ]);
  const corpusFingerprint = fingerprint(prepareCorpus(passages).rows);
  if (searchManifest.version !== 2 || searchManifest.fingerprint !== corpusFingerprint) throw new Error("Discovery corpus fingerprint does not match the published passage corpus");
  const data = buildDiscovery(sample, courses, lessons, passages, corpusFingerprint);
  const bytes = JSON.stringify(data), size = Buffer.byteLength(bytes);
  if (size > MAX_SHARD_BYTES) throw new Error("Discovery data exceeds the 25 MiB artifact limit");
  const hash = sha256(bytes), file = `discovery-${hash.slice(0, 16)}.json`;
  const manifest: DiscoveryManifest = { version: 1, fingerprint: corpusFingerprint, data: { file, bytes: size, sha256: hash, start: 0, count: data.lectures.length } };
  await writeAtomic(join(outputFolder, file), bytes);
  await writeAtomic(join(outputFolder, "discovery-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const manifest = await buildDiscoveryArtifacts(resolve(process.argv[2] ?? "../data/processed"), resolve(process.argv[3] ?? "public/search"));
  console.log(JSON.stringify(manifest, null, 2));
}
