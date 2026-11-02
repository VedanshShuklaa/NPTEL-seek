import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildArtifacts, loadArtifacts, sha256 } from "../scripts/search-artifacts.ts";
import type { Passage } from "../scripts/search-artifacts.ts";
import { buildDiscovery } from "../lib/discovery.ts";
import { catalog, rankLectures } from "../lib/rank.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";

function row(lesson: number, window: number, text: string, title = `Lecture ${lesson}`, course = "1"): Passage {
  return { id: `doc-${course}-${lesson}-${window}`, lang: "en", course_id: course, lesson_id: lesson, course_title: "Algorithms", title, youtube_id: "CSkN0wj0zZU", start_s: window * 60, end_s: window * 60 + 30, text };
}

const serve = (folder: string, paths: string[] = []) => async (url: string | URL | Request) => {
  const path = String(url); paths.push(path);
  try { return new Response(await readFile(join(folder, path.split("/").at(-1)!))); }
  catch { return new Response("missing", {status: 404}); }
};

async function withIndex(rows: Passage[], run: (folder: string) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), "seek-runtime-test-"));
  try { await buildArtifacts(rows, folder); await run(folder); }
  finally { await rm(folder, {recursive: true, force: true}); }
}

test("runtime loads a project-prefixed index, fetches snippets lazily and returns lecture rows at timestamps", async () => {
  await withIndex([{ ...row(1, 0, "A cache coherence protocol keeps memory consistent."), start_s: 44.5, end_s: 75, title: "Cache Coherence" }], async folder => {
    const paths: string[] = [];
    const fetcher = serve(folder, paths);
    const runtime = new SearchRuntime(async function (this: typeof globalThis, url) {
      assert.equal(this, globalThis, "browser fetch must retain its global receiver");
      assert.ok(String(url).startsWith("/NPTEL-seek/search/"));
      return fetcher(url);
    });
    const ready = await runtime.initialize("/NPTEL-seek");
    assert.equal(ready.documents, 1);
    assert.equal(ready.denseAvailable, false);
    assert.deepEqual(ready.courses, [{ id: "1", title: "Algorithms" }], "the landing screen lists searchable courses");
    assert.ok(!paths.some(path => path.includes("snippets-")));
    const result = await runtime.search("cache coherence", "keyword");
    assert.equal(result.results[0].best.start, 44.5);
    assert.equal(result.results[0].title, "Cache Coherence");
    assert.equal(result.results[0].lecture, "1/1");
    assert.ok(paths.some(path => path.includes("snippets-")));
    assert.deepEqual((await runtime.search("nonexistent", "keyword")).results, []);
    const fallback = await runtime.search("cache coherence", "hybrid");
    assert.equal(fallback.mode, "keyword");
    assert.match(fallback.notice!, /keyword/i);
  });
});

test("runtime reports missing and damaged index assets", async () => {
  const absent = new SearchRuntime(async () => new Response("missing", {status: 404}));
  await assert.rejects(absent.initialize(""), /download|index|404/i);
  const bad = {file: "bad.json", bytes: 2, sha256: "bad", start: 0, count: 1};
  const runtime = new SearchRuntime(async url => String(url).endsWith("manifest.json")
    ? Response.json({version: 2, documents: 1, lectures: 1, averageLength: 1, meta: bad, index: bad, snippets: [bad]})
    : new Response("[]"));
  await assert.rejects(runtime.initialize(""), /checksum|integrity/i);
});

test("one row per lecture: the dedicated lecture leads and extra moments stay in time order", async () => {
  const dedicated = Array.from({length: 10}, (_, i) => row(1, i, `heap property and heap operations, part ${i} of the heap lecture`, "Heaps"));
  await withIndex([...dedicated, row(2, 0, "we briefly mention a heap here before moving on to graphs", "Graphs")], async folder => {
    const runtime = new SearchRuntime(serve(folder));
    await runtime.initialize("");
    const result = await runtime.search("heaps", "keyword");
    assert.deepEqual(result.results.map(lecture => lecture.title), ["Heaps", "Graphs"]);
    const [first] = result.results;
    assert.ok(first.more.length <= 2);
    assert.deepEqual(first.more.map(moment => moment.start), [...first.more.map(moment => moment.start)].sort((a, b) => a - b));
    assert.ok(!result.weak);
  });
});

test("title-only matches open at the lecture's first window; compounds and phrases match", async () => {
  await withIndex([
    row(1, 0, "today we begin with motivation and history"), row(1, 1, "next the formal definition follows here"),
    row(2, 0, "an or gate outputs one if any input is one", "Logic"), row(2, 1, "an and gate outputs one only if both inputs are one", "Logic"),
    row(3, 0, "quicksort partitions the array around a pivot element", "Sorting"),
  ].map((item, i) => i < 2 ? {...item, title: "Pipeline Hazards"} : item), async folder => {
    const runtime = new SearchRuntime(serve(folder));
    await runtime.initialize("");
    const titleOnly = await runtime.search("pipeline hazards", "keyword");
    assert.equal(titleOnly.results[0].title, "Pipeline Hazards");
    assert.equal(titleOnly.results[0].best.start, 0);
    const gate = await runtime.search("or gate", "keyword");
    assert.equal(gate.results[0].best.id, "doc-1-2-0");
    assert.equal((await runtime.search("quick sort", "keyword")).results[0].title, "Sorting");
  });
});

test("queries that analyze to nothing return no rows and never load the model", async () => {
  await withIndex([row(1, 0, "cache coherence protocols")], async folder => {
    const runtime = new SearchRuntime(serve(folder), () => {}, async () => { throw new Error("model must not load"); });
    await runtime.initialize("");
    for (const query of ["the and of", "???"]) for (const mode of ["keyword", "hybrid"] as const) {
      const result = await runtime.search(query, mode);
      assert.deepEqual(result.results, []);
      assert.equal(result.notice, undefined);
    }
  });
});

test("BST expands in both modes; literal keeps the VLSI meaning", async () => {
  await withIndex([row(0, 0, "Binary Search Trees. A binary search tree stores keys.", "Binary Search Trees"), row(1, 0, "BST bounded skew tree clock synthesis", "Clock synthesis")], async folder => {
    const runtime = new SearchRuntime(serve(folder));
    await runtime.initialize("");
    for (const mode of ["keyword", "hybrid"] as const) {
      const result = await runtime.search("BST", mode);
      assert.equal(result.results[0].title, "Binary Search Trees");
      assert.equal(result.interpretations[0].meaning, "binary search tree");
    }
    const literal = await runtime.search("BST", "keyword", {literal: true});
    assert.equal(literal.results[0].title, "Clock synthesis");
    assert.deepEqual(literal.interpretations, []);
  });
});

test("passing mentions are weak and title suggestions stay untimed; no hybrid neighbors without transcript words", async () => {
  const rows = [row(1, 0, "cache coherence keeps caches consistent", "Cache"), row(2, 0, "this problem is undecidable but we skip it today and move to scheduling", "Scheduling")];
  await withIndex(rows, async folder => {
    const index = await loadArtifacts(folder);
    const discovery = buildDiscovery([{course_id: "1"}, {course_id: "2"}], [{course_id: "1", title: "Algorithms"}, {course_id: "2", title: "Theory of Computation"}], [{course_id: "2", lesson_id: 31, title: "Undecidability", youtube_id: "4EsJDKLt7yg"}], rows, index.manifest.fingerprint);
    const bytes = JSON.stringify(discovery);
    await writeFile(join(folder, "discovery.json"), bytes);
    await writeFile(join(folder, "discovery-manifest.json"), JSON.stringify({version: 1, fingerprint: index.manifest.fingerprint, data: {file: "discovery.json", bytes: Buffer.byteLength(bytes), sha256: sha256(bytes), start: 0, count: 1}}));
    const runtime = new SearchRuntime(serve(folder), () => {}, async () => { throw new Error("no semantic data published"); });
    const ready = await runtime.initialize("/NPTEL-seek");
    assert.deepEqual(ready.coverage, {sampledCourses: 2, searchableCourses: 1, metadataOnlyLectures: 1});
    const result = await runtime.search("Undecidability", "keyword");
    assert.ok(result.weak);
    assert.equal(result.results[0].title, "Scheduling");
    assert.equal(result.suggestions[0].title, "Undecidability");
    assert.ok(!("start" in result.suggestions[0]) && !("snippet" in result.suggestions[0]));
    const titlesOnly = await runtime.search("computation", "hybrid");
    assert.deepEqual(titlesOnly.results, []);
    assert.equal(titlesOnly.suggestions[0].youtube, "4EsJDKLt7yg");
    await writeFile(join(folder, "discovery.json"), "corrupted");
    const damaged = new SearchRuntime(serve(folder));
    assert.equal((await damaged.initialize("")).coverage, undefined);
    assert.equal((await damaged.search("cache", "keyword")).results[0].title, "Cache");
  });
});

test("semantic credit needs a window to stand out from the corpus", async () => {
  const rows = Array.from({length: 30}, (_, i) => row(i, 0, `topic number ${i} discussed at length with examples`, `Topic ${i}`));
  await withIndex(rows, async folder => {
    const { index, meta } = await loadArtifacts(folder);
    const ranks = catalog(index, meta);
    const keyword = rankLectures(ranks, [{text: "examples", weight: 1}]).lectures.map(item => item.lecture);
    const uniform = rankLectures(ranks, [{text: "examples", weight: 1}], {passages: new Float32Array(30).fill(.5), titles: new Float32Array(30).fill(.5)});
    assert.deepEqual(uniform.lectures.map(item => item.lecture), keyword);
    const passages = new Float32Array(30).fill(.1); passages[17] = .9;
    const standout = rankLectures(ranks, [{text: "examples", weight: 1}], {passages, titles: new Float32Array(30)});
    assert.equal(standout.lectures[0].lecture, 17);
  });
});
