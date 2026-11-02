import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { buildArtifacts, sha256 } from "../scripts/search-artifacts.ts";
import { publishDense } from "../scripts/dense-artifacts.ts";

test("publishing validates corpus, lecture order and binary integrity; browser executes hybrid retrieval", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-dense-test-"));
  try {
    const publicDir = join(folder, "public"), denseDir = join(folder, "dense");
    const source = ["cache coherence protocol", "memory consistency"].map((text, i) => ({id: `doc-${i}`, lang:"en", course_id:"1", lesson_id:i, course_title:"Architecture", title:"Lecture", youtube_id:"CSkN0wj0zZU", start_s:i*60, end_s:i*60+30, text}));
    const index = await buildArtifacts(source, publicDir);
    await mkdir(denseDir);
    const vectors = new Int8Array(2*384); vectors[0] = 127; vectors[384+1] = 127;
    await writeFile(join(denseDir,"int8.bin"), vectors);
    await writeFile(join(denseDir,"titles.bin"), vectors);
    const digest = sha256(new Uint8Array(vectors.buffer));
    const build = {fingerprint:index.fingerprint, documents:2, sample:false, config:EMBEDDING_CONFIG, passageIds:source.map(row=>row.id), lectureKeys:["1/0","1/1"],
      formats:[{format:"int8",shards:[{file:"int8.bin",start:0,count:2,bytes:768,sha256:digest}]}], titles:{file:"titles.bin",start:0,count:2,bytes:768,sha256:digest}};
    await writeFile(join(denseDir,"dense-manifest.json"), JSON.stringify(build));
    const manifest = await publishDense(denseDir, publicDir);
    assert.equal(manifest.version, 2);
    assert.equal(manifest.titles.count, 2);
    const serve = async (url: string | URL | Request) => {
      try { return new Response(await readFile(join(publicDir,String(url).split("/").at(-1)!))); }
      catch { return new Response("missing",{status:404}); }
    };
    const runtime = new SearchRuntime(serve, ()=>{}, async ()=>({embed:async ()=>{const query=new Float32Array(384);query[1]=1;return query;},dispose:async()=>{}}));
    assert.equal((await runtime.initialize("")).denseAvailable,true);
    const result=await runtime.search("consistency", "hybrid");
    assert.equal(result.mode,"hybrid");
    assert.equal(result.results[0].best.id,"doc-1");
    const stalled=new SearchRuntime(serve,()=>{},()=>new Promise(()=>{}),5);
    await stalled.initialize("");
    const fallback=await stalled.search("cache coherence","hybrid");
    assert.equal(fallback.mode,"keyword");
    assert.equal(fallback.results[0].best.id,"doc-0");
    assert.match(fallback.notice!,/keyword/i);
    await writeFile(join(denseDir,"dense-manifest.json"),JSON.stringify({...build,lectureKeys:["1/1","1/0"]}));
    await assert.rejects(publishDense(denseDir,publicDir),/lecture/i);
    await writeFile(join(denseDir,"dense-manifest.json"),JSON.stringify({...build,titles:{...build.titles,count:1,bytes:384}}));
    await assert.rejects(publishDense(denseDir,publicDir),/count|integrity/i);
    await writeFile(join(denseDir,"dense-manifest.json"),JSON.stringify({...build,sample:true}));
    await assert.rejects(publishDense(denseDir,publicDir),/sample/i);
    await writeFile(join(denseDir,"dense-manifest.json"),JSON.stringify({...build,fingerprint:"stale"}));
    await assert.rejects(publishDense(denseDir,publicDir),/corpus|fingerprint/i);
    await writeFile(join(denseDir,"dense-manifest.json"),JSON.stringify(build));
    await writeFile(join(denseDir,"int8.bin"),new Uint8Array(768));
    await assert.rejects(publishDense(denseDir,publicDir),/checksum|integrity/i);
  } finally { await rm(folder,{recursive:true,force:true}); }
});
