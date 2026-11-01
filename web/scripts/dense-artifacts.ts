import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import type { DenseManifest } from "../lib/search-runtime.ts";
import { loadArtifacts, MAX_SHARD_BYTES, sha256, writeAtomic } from "./search-artifacts.ts";
import type { Shard } from "./search-artifacts.ts";

/** Publish only the selected representation; fp32 and binary comparisons stay local. */
export async function publishDense(source: string, target: string): Promise<DenseManifest> {
  const build = JSON.parse(await readFile(join(source,"dense-manifest.json"),"utf8"));
  if (build.sample) throw new Error("Cannot publish a sampled dense index over the full corpus");
  const {manifest,documents} = await loadArtifacts(target);
  if (build.fingerprint !== manifest.fingerprint || build.documents !== manifest.documents || build.passageIds?.some((id:string,i:number)=>id!==documents[i]?.id) || build.passageIds?.length !== documents.length) throw new Error("Dense corpus fingerprint or passage order does not match keyword index");
  if (JSON.stringify(build.config)!==JSON.stringify(EMBEDDING_CONFIG)) throw new Error("Incompatible embedding model configuration");
  const format = build.formats.find((item: {format:string})=>item.format==="int8");
  if (!format) throw new Error("Dense build does not contain int8 vectors");
  const pending: {shard:Shard; bytes:Buffer}[] = [];
  let start = 0;
  for (const shard of format.shards as Shard[]) {
    const bytes = await readFile(join(source,shard.file));
    if (shard.start!==start || shard.count<=0 || bytes.length!==shard.count*384 || bytes.length!==shard.bytes || bytes.length>MAX_SHARD_BYTES || sha256(bytes)!==shard.sha256) throw new Error("Dense shard integrity checksum or count failure");
    start += shard.count;
    pending.push({shard:{...shard,file:`dense-${shard.sha256.slice(0,24)}.bin`},bytes});
  }
  if(start!==manifest.documents) throw new Error("Dense document count integrity failure");
  for(const {shard,bytes} of pending) await writeAtomic(join(target,shard.file),bytes);
  const output: DenseManifest={version:1,fingerprint:manifest.fingerprint,documents:manifest.documents,dimensions:384,format:"int8",config:EMBEDDING_CONFIG,shards:pending.map(item=>item.shard)};
  await writeAtomic(join(target,"dense-manifest.json"),JSON.stringify(output,null,2)+"\n");
  return output;
}
