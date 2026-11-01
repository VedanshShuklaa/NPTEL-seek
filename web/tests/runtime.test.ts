import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildArtifacts, sha256 } from "../scripts/search-artifacts.ts";
import { buildDiscovery } from "../lib/discovery.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";

test("browser runtime loads a project-prefixed index, fetches result snippets lazily and returns timestamps", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-runtime-test-"));
  try {
    await buildArtifacts([{ id: "one", lang: "en", course_id: "1", lesson_id: 1, course_title: "Architecture", title: "Cache Coherence", youtube_id: "CSkN0wj0zZU", start_s: 44.5, end_s: 75, text: "A cache coherence protocol keeps memory consistent." }], folder);
    const paths: string[] = [];
    const fetcher = async function (this: typeof globalThis, url: string | URL | Request) {
      assert.equal(this, globalThis, "browser fetch must retain its global receiver");
      const path = String(url); paths.push(path);
      assert.ok(path.startsWith("/NPTEL-seek/search/"));
      try { return new Response(await readFile(join(folder, path.split("/").at(-1)!))); }
      catch { return new Response("missing", {status: 404}); }
    };
    const runtime = new SearchRuntime(fetcher);
    const ready = await runtime.initialize("/NPTEL-seek");
    assert.equal(ready.documents, 1);
    assert.equal(ready.denseAvailable, false);
    assert.ok(!paths.some(path => path.includes("documents-")));
    const result = await runtime.search("cache coherence", "keyword");
    assert.equal(result.results[0].start, 44.5);
    assert.equal(result.results[0].title, "Cache Coherence");
    assert.ok(paths.some(path => path.includes("documents-")));
    assert.deepEqual((await runtime.search("nonexistent", "keyword")).results, []);
    const fallback = await runtime.search("cache coherence", "hybrid");
    assert.equal(fallback.mode, "keyword");
    assert.match(fallback.notice!, /keyword/i);
  } finally { await rm(folder, {recursive: true, force: true}); }
});

test("runtime reports missing and damaged index assets", async () => {
  const absent = new SearchRuntime(async () => new Response("missing", {status: 404}));
  await assert.rejects(absent.initialize(""), /download|index|404/i);
  const runtime = new SearchRuntime(async url => {
    if (String(url).endsWith("manifest.json")) return Response.json({version: 1, documents: 1, lectures: 1, averageLength: 1, documentShards: [], postingShards: [], lengths: {file:"bad.json", bytes:2, sha256:"bad"}});
    return new Response("[]");
  });
  await assert.rejects(runtime.initialize(""), /checksum|integrity/i);
});

test("runtime expands BST in keyword search and preserves expansion when hybrid is unavailable", async () => {
  const folder=await mkdtemp(join(tmpdir(),"seek-query-runtime-"));
  try {
    const rows=["Binary Search Trees. A binary search tree stores keys.","BST bounded skew tree clock synthesis"].map((text,i)=>({id:`doc-${i}`,lang:"en",course_id:"1",lesson_id:i,course_title:"CS",title:i===0?"Binary Search Trees":"Clock synthesis",youtube_id:"CSkN0wj0zZU",start_s:60*i,end_s:60*i+30,text}));
    await buildArtifacts(rows,folder);
    const runtime=new SearchRuntime(async url=> {
      try{return new Response(await readFile(join(folder,String(url).split("/").at(-1)!)));}
      catch{return new Response("missing",{status:404});}
    });
    await runtime.initialize("");
    for(const mode of ["keyword","hybrid"] as const) {
      const result=await runtime.search("BST",mode);
      assert.equal(result.results[0].title,"Binary Search Trees");
      assert.equal(result.interpretations[0].meaning,"binary search tree");
    }
    const literal=await runtime.search("BST","keyword",{literal:true});
    assert.equal(literal.results[0].title,"Clock synthesis");
    assert.deepEqual(literal.interpretations,[]);
  } finally{await rm(folder,{recursive:true,force:true});}
});

test("metadata-only title matches are untimed and prevent unrelated hybrid neighbors when no transcript words match", async () => {
  const folder=await mkdtemp(join(tmpdir(),"seek-discovery-runtime-"));
  try {
    const rows=[{id:"cache",lang:"en",course_id:"1",lesson_id:1,course_title:"Architecture",title:"Cache",youtube_id:"CSkN0wj0zZU",start_s:0,end_s:30,text:"cache coherence"}];
    const index=await buildArtifacts(rows,folder);
    const discovery=buildDiscovery([{course_id:"1"},{course_id:"2"}],[{course_id:"1",title:"Architecture"},{course_id:"2",title:"Theory of Computation"}],[{course_id:"2",lesson_id:31,title:"Undecidability",youtube_id:"4EsJDKLt7yg"}],rows,index.fingerprint);
    const bytes=JSON.stringify(discovery);
    await writeFile(join(folder,"discovery.json"),bytes);
    await writeFile(join(folder,"discovery-manifest.json"),JSON.stringify({version:1,fingerprint:index.fingerprint,data:{file:"discovery.json",bytes:Buffer.byteLength(bytes),sha256:sha256(bytes),start:0,count:1}}));
    const fetcher=async (url:string|URL|Request)=> {
      try{return new Response(await readFile(join(folder,String(url).split("/").at(-1)!)));}
      catch{return new Response("missing",{status:404});}
    };
    const runtime=new SearchRuntime(fetcher,()=>{},async()=>{throw new Error("Should not load a model for known missing transcript");});
    const ready=await runtime.initialize("/NPTEL-seek");
    assert.deepEqual(ready.coverage,{sampledCourses:2,searchableCourses:1,metadataOnlyLectures:1});
    for(const mode of ["keyword","hybrid"] as const) {
      const result=await runtime.search("Undecidability",mode);
      assert.deepEqual(result.results,[]);
      assert.equal(result.suggestions[0].title,"Undecidability");
      assert.equal(result.suggestions[0].youtube,"4EsJDKLt7yg");
      assert.ok(!("start" in result.suggestions[0]));
      assert.ok(!("snippet" in result.suggestions[0]));
    }
    await writeFile(join(folder,"discovery.json"),"corrupted");
    const damaged=new SearchRuntime(fetcher);
    assert.equal((await damaged.initialize("")).coverage,undefined);
    assert.equal((await damaged.search("cache","keyword")).results[0].title,"Cache");
  } finally{await rm(folder,{recursive:true,force:true});}
});
