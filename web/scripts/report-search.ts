import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fingerprint, loadArtifacts, MAX_SHARD_BYTES, readPassages, sha256, writeAtomic } from "./search-artifacts.ts";
import { snippet } from "../lib/search.ts";

const root = resolve("..");
const source = await readPassages(join(root, "data/processed/chunks_en.jsonl"));
const {manifest, documents} = await loadArtifacts(resolve("public/search"));
assert.equal(fingerprint(source), manifest.fingerprint);
assert.equal(source.length, documents.length);
source.forEach((row,i)=> {
  const doc = documents[i];
  assert.equal(doc.id,row.id); assert.equal(doc.youtube,row.youtube_id);
  assert.equal(doc.start,row.start_s); assert.equal(doc.end,row.end_s);
  assert.equal(doc.snippet,snippet(row.text)); assert.ok(doc.snippet.length<=280);
});
const dense = JSON.parse(await readFile(resolve("public/search/dense-manifest.json"),"utf8"));
assert.equal(dense.fingerprint,manifest.fingerprint);
for (const shard of dense.shards) {
  const bytes=await readFile(resolve("public/search",shard.file));
  assert.equal(sha256(bytes),shard.sha256); assert.equal(bytes.length,shard.bytes);
  assert.ok(bytes.length<=MAX_SHARD_BYTES);
}
const identity={fingerprint:manifest.fingerprint,documents:manifest.documents,config:dense.config,batchSize:16};
const embeddingFolder=join(root,"data/search-embeddings",sha256(JSON.stringify(identity)).slice(0,24),"export");
const embeddingReport=JSON.parse(await readFile(join(embeddingFolder,"dense-manifest.json"),"utf8"));
let minimumNorm=Infinity,maximumNorm=0,vectorCount=0;
for(const shard of embeddingReport.formats.find((format:{format:string})=>format.format==="fp32").shards) {
  const bytes=await readFile(join(embeddingFolder,shard.file));
  assert.equal(sha256(bytes),shard.sha256);
  assert.equal(bytes.length,shard.count*384*4);
  const vectors=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  for(let i=0;i<vectors.length;i+=384) {
    let squared=0; for(let d=0;d<384;d++) squared+=vectors[i+d]**2;
    const norm=Math.sqrt(squared); assert.ok(Number.isFinite(norm)&&Math.abs(norm-1)<1e-4);
    minimumNorm=Math.min(minimumNorm,norm);maximumNorm=Math.max(maximumNorm,norm);vectorCount++;
  }
}
assert.equal(vectorCount,manifest.documents);
const shards=[...manifest.documentShards,...manifest.postingShards,manifest.lengths,...dense.shards];
const report={
  generated:new Date().toISOString(),passed:true,fingerprint:manifest.fingerprint,
  documents:manifest.documents,lectures:manifest.lectures,
  checks:["All derived snippets and endpoints match the validated source corpus","All public shards verify SHA-256 and stay within 25 MiB","Dense corpus fingerprint agrees with keyword corpus","Full 384-dimensional normalized English embeddings generated"],
  keywordBytes:[...manifest.postingShards,manifest.lengths].reduce((n,s)=>n+s.bytes,0),
  snippetBytes:manifest.documentShards.reduce((n,s)=>n+s.bytes,0),
  denseBytes:dense.shards.reduce((n:number,s:{bytes:number})=>n+s.bytes,0),
  largestShardBytes:Math.max(...shards.map(s=>s.bytes)),
  embedding:{config:dense.config,elapsedSeconds:embeddingReport.elapsedSeconds,resumed:embeddingReport.resumed,minimumNorm,maximumNorm,sameBatchReloadCosine:embeddingReport.reloadCosine,singletonBatchCosine:embeddingReport.singletonBatchCosine,comparison:embeddingReport.comparison,comparisonQueries:embeddingReport.queryTexts},
  note:"Five-query quantization agreement is not a relevance benchmark. Browser/device checks are recorded separately in reports/week2.md.",
};
await writeAtomic(join(root,"reports/week2-search.json"),JSON.stringify(report,null,2)+"\n");
console.log(JSON.stringify(report,null,2));
