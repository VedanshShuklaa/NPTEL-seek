import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { catalog, rankLectures, SPARSE_WEIGHTS } from "../lib/rank.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { decodeSparse, encodeSparse, sparseMatches } from "../lib/sparse.ts";
import type { SparseRow } from "../lib/sparse.ts";
import { poolLectures, publishSparse } from "../scripts/sparse-artifacts.ts";
import { buildArtifacts, loadArtifacts } from "../scripts/search-artifacts.ts";
import type { Passage } from "../scripts/search-artifacts.ts";

const ON = { keyword: { weight: 2, form: "ratio" as const }, hybrid: { weight: 2, form: "ratio" as const } };
const OFF = { keyword: { weight: 0, form: "ratio" as const }, hybrid: { weight: 0, form: "ratio" as const } };
const VOCABULARY = ["[UNK]", "guess", "branch", "predictor", "registers", "fetch", "unseen"];
const IDF = [0, 3, 4, 5, 2, 1, 6];

function row(lesson: number, window: number, text: string): Passage {
  return { id: `doc-${lesson}-${window}`, lang: "en", course_id: "1", lesson_id: lesson, course_title: "Architecture", title: `Lecture ${lesson}`, youtube_id: "CSkN0wj0zZU", start_s: window * 60, end_s: window * 60 + 30, text };
}

/** Neither lecture's captions say "branch". Lecture 1's expansion adds it, and lecture 2 merely says "registers". */
const ROWS = [
  row(1, 0, "welcome everyone we start with the fetch stage of the pipeline today"),
  row(1, 1, "the predictor keeps a table of recent outcomes to steer the fetch unit"),
  row(2, 0, "a processor has registers and memory and it holds values for the program"),
  row(2, 1, "registers hold values and memory holds the rest of the program state"),
];
const EXPANSION: SparseRow[] = [
  { lecture: 0, token: 2, weight: 0.9, offset: 1 },
  { lecture: 0, token: 3, weight: 0.5, offset: 1 },
  { lecture: 0, token: 5, weight: 0.3, offset: 0 },
  { lecture: 1, token: 4, weight: 0.8, offset: 0 },
];

async function withIndex(run: (folder: string) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), "seek-sparse-test-"));
  try { await buildArtifacts(ROWS, folder); await run(folder); }
  finally { await rm(folder, { recursive: true, force: true }); }
}

async function catalogs(folder: string, rows = EXPANSION) {
  const { index, meta } = await loadArtifacts(folder);
  const plain = catalog(index, meta);
  const encoded = encodeSparse(rows, VOCABULARY, IDF);
  return { plain, withSparse: { ...plain, sparse: decodeSparse(encoded.meta, encoded.bytes, plain.lectures) } };
}

test("sparse index survives encode and decode, keeping lecture, weight and offset per token", async () => {
  await withIndex(async folder => {
    const { sparse } = (await catalogs(folder)).withSparse;
    const matches = sparseMatches(sparse, [{ text: "branch", weight: 1 }], 2);
    assert.ok(Math.abs(matches.ratio[0] - 0.9) < 0.01);
    assert.equal(matches.ratio[1], 0);
    assert.equal(matches.anchor[0], 1);
    assert.equal(matches.anchor[1], -1);
  });
});

test("decoding rejects a posting outside its own lecture", async () => {
  await withIndex(async folder => {
    const { plain } = await catalogs(folder);
    const { meta, bytes } = encodeSparse([{ lecture: 0, token: 2, weight: 0.9, offset: 2 }], VOCABULARY, IDF);
    assert.throws(() => decodeSparse(meta, bytes, plain.lectures), /offset/i);
    const other = encodeSparse([{ lecture: 2, token: 2, weight: 0.9, offset: 0 }], VOCABULARY, IDF);
    assert.throws(() => decodeSparse(other.meta, other.bytes, plain.lectures), /lecture/i);
  });
});

test("the ratio is the IDF-weighted mean, and a query's stronger variant wins", async () => {
  await withIndex(async folder => {
    const { sparse } = (await catalogs(folder)).withSparse;
    const two = sparseMatches(sparse, [{ text: "branch unseen", weight: 1 }], 2);
    assert.ok(Math.abs(two.ratio[0] - 0.9 * 4 / 10) < 0.01);
    const merged = sparseMatches(sparse, [{ text: "branch unseen", weight: 1 }, { text: "branch", weight: 0.8 }], 2);
    assert.ok(Math.abs(merged.ratio[0] - 0.72) < 0.01);
  });
});

test("an expansion-only lecture rises and opens at the passage that earned the token", async () => {
  await withIndex(async folder => {
    const { plain, withSparse } = await catalogs(folder);
    // "registers" is spoken in lecture 2, so there is a real match. Lecture 1 has only its expansion of "branch".
    const variants = [{ text: "branch registers", weight: 1 }];
    assert.deepEqual(rankLectures(plain, variants).lectures.map(item => item.lecture), [1]);
    const lifted = rankLectures(withSparse, variants, undefined, 10, undefined, ON).lectures;
    const lecture = lifted.find(item => item.lecture === 0);
    assert.ok(lecture);
    assert.equal(lecture.best, 1, "opens at the second passage of lecture 1, where the token came from");
  });
});

test("a query with no real match stays empty, whatever the expansion holds", async () => {
  await withIndex(async folder => {
    const { withSparse } = await catalogs(folder);
    assert.deepEqual(rankLectures(withSparse, [{ text: "branch", weight: 1 }], undefined, 10, undefined, ON).lectures, []);
  });
});

test("support is identical with and without sparse features", async () => {
  await withIndex(async folder => {
    const { plain, withSparse } = await catalogs(folder);
    const variants = [{ text: "branch registers", weight: 1 }];
    assert.equal(rankLectures(withSparse, variants, undefined, 10, undefined, ON).support, rankLectures(plain, variants).support);
  });
});

test("weight 0 ranks exactly as without the index", async () => {
  await withIndex(async folder => {
    const { plain, withSparse } = await catalogs(folder);
    const variants = [{ text: "registers fetch", weight: 1 }];
    assert.deepEqual(rankLectures(withSparse, variants, undefined, 10, undefined, OFF), rankLectures(plain, variants));
  });
});

test("by default sparse expansion applies to keyword mode only", async () => {
  assert.deepEqual(SPARSE_WEIGHTS, { keyword: { weight: 0.5, form: "z" }, hybrid: { weight: 0, form: "ratio" } });
  await withIndex(async folder => {
    const { plain, withSparse } = await catalogs(folder);
    const variants = [{ text: "branch registers", weight: 1 }];
    const semantic = { passages: Float32Array.from([0.1, 0.9, 0.2, 0.3]), titles: Float32Array.from([0.1, 0.2]) };
    assert.deepEqual(rankLectures(withSparse, variants, semantic), rankLectures(plain, variants, semantic));
  });
});

test("a query with only unindexed tokens ranks as baseline", async () => {
  await withIndex(async folder => {
    const { plain, withSparse } = await catalogs(folder);
    // Spoken in both lectures, in nothing's expansion, and absent from the vocabulary.
    const variants = [{ text: "program", weight: 1 }];
    assert.deepEqual(rankLectures(withSparse, variants, undefined, 10, undefined, ON), rankLectures(plain, variants));
  });
});

test("the z form credits only lectures well above the corpus average", async () => {
  await withIndex(async folder => {
    const { withSparse } = await catalogs(folder);
    const variants = [{ text: "branch registers", weight: 1 }];
    const z = { keyword: { weight: 2, form: "z" as const }, hybrid: { weight: 2, form: "z" as const } };
    // Two lectures cannot produce a z above 2, so nothing earns credit and only the spoken match remains.
    assert.deepEqual(rankLectures(withSparse, variants, undefined, 10, undefined, z).lectures.map(item => item.lecture), [1]);
  });
});

test("pooling keeps a lecture's strongest tokens and anchors each to its highest passage", () => {
  const encoded = {
    tokens: Uint16Array.from([1, 2, 1, 3, 1, 2]),
    weights: Float32Array.from([0.2, 0.9, 0.6, 0.4, 0.4, 0.3]),
    offsets: Uint32Array.from([0, 2, 4, 6]),
  };
  const lectures = [{ first: 0, windows: 3 }];
  const top = (rows: SparseRow[]) => rows.map(item => [item.token, Number(item.weight.toFixed(3)), item.offset]);
  assert.deepEqual(top(poolLectures(encoded, lectures, { pooling: "max", topK: 2 })), [[2, 0.9, 0], [1, 0.6, 1]]);
  assert.deepEqual(top(poolLectures(encoded, lectures, { pooling: "top3", topK: 3 })), [[1, 0.4, 1], [2, 0.4, 0], [3, 0.133, 1]]);
});

async function publish(folder: string, target: string) {
  const { manifest } = await loadArtifacts(folder);
  const encoded = {
    fingerprint: manifest.fingerprint, input: "passage",
    tokens: Uint16Array.from([5, 3, 2, 4, 4]), weights: Float32Array.from([0.3, 0.5, 0.9, 0.8, 0.7]), offsets: Uint32Array.from([0, 1, 3, 4, 5]),
    vocabulary: VOCABULARY, idf: IDF, model: "m", revision: "r",
  };
  return publishSparse(encoded, folder, target, { pooling: "max", topK: 10 });
}

function serve(folder: string, corrupt?: (name: string) => boolean) {
  return async (url: string | URL | Request) => {
    const name = String(url).split("/").at(-1)!;
    if (corrupt?.(name)) return new Response("not the shard");
    try { return new Response(await readFile(join(folder, name))); }
    catch { return new Response("missing", { status: 404 }); }
  };
}
const noModel = async (): Promise<never> => { throw new Error("no model may load in keyword mode"); };
const lectures = async (runtime: SearchRuntime, query: string) => (await runtime.search(query, "keyword")).results.map(result => result.lecture);

test("the runtime uses published shards in keyword mode, with no model, and shards hold no caption text", async () => {
  await withIndex(async folder => {
    const manifest = await publish(folder, folder);
    const runtime = new SearchRuntime(serve(folder), () => {}, noModel);
    await runtime.initialize("");
    runtime.sparseWeights = ON;
    assert.deepEqual((await lectures(runtime, "branch registers")).sort(), ["1/1", "1/2"]);
    const decoded = gunzipSync(await readFile(join(folder, manifest.index.file))).toString("latin1") + gunzipSync(await readFile(join(folder, manifest.meta.file))).toString("utf8");
    assert.ok(!decoded.includes("welcome everyone"));
    assert.ok(!decoded.includes("recent outcomes"));
  });
});

test("publishing rejects embeddings from another corpus", async () => {
  await withIndex(async folder => {
    await assert.rejects(publishSparse({ fingerprint: "other", input: "passage", tokens: new Uint16Array(), weights: new Float32Array(), offsets: new Uint32Array(5), vocabulary: VOCABULARY, idf: IDF, model: "m", revision: "r" }, folder, folder, { pooling: "max", topK: 10 }), /fingerprint/i);
  });
});

test("a stale fingerprint is ignored", async () => {
  await withIndex(async folder => {
    await publish(folder, folder);
    const file = join(folder, "sparse-manifest.json");
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), fingerprint: "stale" }));
    const runtime = new SearchRuntime(serve(folder), () => {}, noModel);
    await runtime.initialize("");
    runtime.sparseWeights = ON;
    assert.deepEqual(await lectures(runtime, "branch registers"), ["1/2"]);
  });
});

test("a damaged or missing shard leaves search working, ranked as baseline", async () => {
  await withIndex(async folder => {
    const manifest = await publish(folder, folder);
    const warn = console.warn;
    console.warn = () => {};
    try {
      const damaged = new SearchRuntime(serve(folder, name => name === manifest.index.file), () => {}, noModel);
      await damaged.initialize("");
      damaged.sparseWeights = ON;
      assert.deepEqual(await lectures(damaged, "branch registers"), ["1/2"]);
      for (const file of (await readdir(folder)).filter(name => name.startsWith("sparse-"))) await rm(join(folder, file));
      const missing = new SearchRuntime(serve(folder), () => {}, noModel);
      await missing.initialize("");
      missing.sparseWeights = ON;
      assert.deepEqual(await lectures(missing, "branch registers"), ["1/2"]);
    } finally { console.warn = warn; }
  });
});
