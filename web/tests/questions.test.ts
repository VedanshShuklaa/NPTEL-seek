import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { analyze } from "../lib/analyzer.ts";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { decodeQuestions, encodeQuestions } from "../lib/questions.ts";
import { catalog, rankLectures } from "../lib/rank.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { publishDense } from "../scripts/dense-artifacts.ts";
import { ownRank, publishQuestions } from "../scripts/question-artifacts.ts";
import type { EmbeddedQuestion } from "../scripts/question-artifacts.ts";
import { buildArtifacts, loadArtifacts, sha256 } from "../scripts/search-artifacts.ts";
import type { Passage } from "../scripts/search-artifacts.ts";

const DIM = EMBEDDING_CONFIG.dimensions;
const ON = { keyword: { text: 2, cos: 0 }, hybrid: { text: 2, cos: 2 } };

function row(lesson: number, window: number, text: string, title = `Lecture ${lesson}`): Passage {
  return { id: `doc-${lesson}-${window}`, lang: "en", course_id: "1", lesson_id: lesson, course_title: "Architecture", title, youtube_id: "CSkN0wj0zZU", start_s: window * 60, end_s: window * 60 + 30, text };
}

/** Lecture 1 teaches the idea in other words; lecture 2 only says the query's word in passing. */
const ROWS = [
  row(1, 0, "welcome everyone we start with the fetch stage of the pipeline today"),
  row(1, 1, "the predictor keeps a table of recent outcomes to steer the fetch unit"),
  row(2, 0, "a processor has registers and memory and it can guess nothing about those here"),
  row(2, 1, "registers hold values and memory holds the rest of the program state"),
];

const encode = (rows: { lecture: number; anchor: number; text: string }[]) => encodeQuestions(rows.map(item => ({ lecture: item.lecture, anchor: item.anchor, terms: analyze(item.text) })));

async function withIndex(run: (folder: string) => Promise<void>, rows = ROWS) {
  const folder = await mkdtemp(join(tmpdir(), "seek-questions-test-"));
  try { await buildArtifacts(rows, folder); await run(folder); }
  finally { await rm(folder, { recursive: true, force: true }); }
}

async function ranks(folder: string, questions: { lecture: number; anchor: number; text: string }[]) {
  const { index, meta } = await loadArtifacts(folder);
  const plain = catalog(index, meta);
  const { meta: qMeta, bytes } = encode(questions);
  const withQuestions = { ...plain, questions: decodeQuestions(qMeta, bytes, plain.lectures) };
  return { plain, withQuestions };
}

test("question index survives encode and decode, and keeps lecture and anchor per question", async () => {
  await withIndex(async folder => {
    const { withQuestions } = await ranks(folder, [
      { lecture: 0, anchor: 1, text: "why does the processor guess the next instruction" },
      { lecture: 1, anchor: 3, text: "where values live while a program runs" },
    ]);
    const { index, anchors } = withQuestions.questions;
    assert.equal(index.count, 2);
    assert.deepEqual([...index.lectureOf], [0, 1]);
    assert.deepEqual([...anchors], [1, 3]);
    assert.equal(index.df("guess"), 1);
    assert.deepEqual([...index.postings("guess")], [0, 1]);
  });
});

test("decoding rejects a question anchored outside its own lecture", async () => {
  await withIndex(async folder => {
    const { index, meta } = await loadArtifacts(folder);
    const plain = catalog(index, meta);
    const { meta: qMeta, bytes } = encode([{ lecture: 0, anchor: 3, text: "why does the processor guess" }]);
    assert.throws(() => decodeQuestions(qMeta, bytes, plain.lectures), /anchor/i);
  });
});

test("a keyword match in a lecture's questions lifts it above a passing mention", async () => {
  await withIndex(async folder => {
    const { plain, withQuestions } = await ranks(folder, [{ lecture: 0, anchor: 1, text: "why does the processor guess the next instruction" }]);
    const query = [{ text: "processor guess next instruction", weight: 1 }];
    assert.equal(rankLectures(plain, query).lectures[0].lecture, 1, "without questions the passing mention leads");
    assert.equal(rankLectures(withQuestions, query, undefined, 10, ON).lectures[0].lecture, 0);
  });
});

test("a lecture found only through a question opens at the question's real passage", async () => {
  await withIndex(async folder => {
    const { withQuestions } = await ranks(folder, [{ lecture: 0, anchor: 1, text: "why does the processor guess the next instruction" }]);
    const found = rankLectures(withQuestions, [{ text: "processor guess next instruction", weight: 1 }], undefined, 10, ON).lectures.find(item => item.lecture === 0)!;
    assert.equal(found.best, 1);
  });
});

test("a literal match still beats the anchor for the moment shown", async () => {
  const rows = [row(1, 0, "the predictor steers the fetch unit from a table"), row(1, 1, "we cover branch prediction accuracy and pipeline flushes in depth"), row(2, 0, "registers hold values and memory holds the rest")];
  await withIndex(async folder => {
    const { withQuestions } = await ranks(folder, [{ lecture: 0, anchor: 0, text: "cpu guessing a branch" }]);
    const found = rankLectures(withQuestions, [{ text: "branch prediction accuracy pipeline flushes", weight: 1 }], undefined, 10, ON).lectures[0];
    assert.equal(found.best, 1);
  }, rows);
});

test("a query with no real match stays unmatched even when a question contains its words", async () => {
  await withIndex(async folder => {
    const { withQuestions } = await ranks(folder, [{ lecture: 0, anchor: 1, text: "undecidable halting oracles explained" }]);
    assert.deepEqual(rankLectures(withQuestions, [{ text: "undecidable halting oracles", weight: 1 }], undefined, 10, ON).lectures, []);
  });
});

test("questions never change support, and a lecture without questions scores as before", async () => {
  await withIndex(async folder => {
    const { plain, withQuestions } = await ranks(folder, [{ lecture: 0, anchor: 1, text: "why does the processor guess the next instruction" }]);
    const query = [{ text: "registers memory processor", weight: 1 }];
    const passages = Float32Array.from([.1, .2, .3, .4]), titles = Float32Array.from([.1, .2]);
    const before = rankLectures(plain, query, { passages, titles });
    const after = rankLectures(withQuestions, query, { passages, titles, questions: Float32Array.from([.9]) }, 10, ON);
    assert.equal(after.support, before.support);
    const score = (list: typeof before.lectures, lecture: number) => list.find(item => item.lecture === lecture)!.score;
    assert.equal(score(after.lectures, 1), score(before.lectures, 1));
  });
});

test("zero weights reproduce the ranking without questions", async () => {
  await withIndex(async folder => {
    const { plain, withQuestions } = await ranks(folder, [{ lecture: 0, anchor: 1, text: "why does the processor guess" }]);
    const query = [{ text: "processor guess", weight: 1 }], off = { keyword: { text: 0, cos: 0 }, hybrid: { text: 0, cos: 0 } };
    assert.deepEqual(rankLectures(withQuestions, query, undefined, 10, off), rankLectures(plain, query));
  });
});

test("the closest question vector lifts its lecture only when it stands out, and sets the moment", async () => {
  const rows = Array.from({ length: 30 }, (_, i) => row(i + 1, 0, `shared examples discussed in part ${i} with more words added`));
  await withIndex(async folder => {
    const questions = rows.map((_, i) => ({ lecture: i, anchor: i, text: `question about topic number ${i}` }));
    const { plain, withQuestions } = await ranks(folder, questions);
    const query = [{ text: "shared examples", weight: 1 }];
    const passages = new Float32Array(30), titles = new Float32Array(30);
    const uniform = rankLectures(withQuestions, query, { passages, titles, questions: new Float32Array(30).fill(.5) }, 10, { ...ON, hybrid: { text: 0, cos: 2 } });
    assert.deepEqual(uniform.lectures.map(item => item.lecture), rankLectures(plain, query, { passages, titles }).lectures.map(item => item.lecture));
    const standout = new Float32Array(30); standout[17] = .9;
    const lifted = rankLectures(withQuestions, query, { passages, titles, questions: standout }, 10, { ...ON, hybrid: { text: 0, cos: 2 } });
    assert.equal(lifted.lectures[0].lecture, 17);
  }, rows);
});

test("ownRank finds the closest own passage and counts only other lectures above it", () => {
  const passages = Float32Array.from([1, 0, 0.9, 0.1, 0, 1, 0.6, 0.8, 0.8, 0.6]);
  const query = Float32Array.from([1, 0]);
  // Rows 2 and 3 are the lecture, best 0.6 at row 3. Rows 0, 1 and 4 of other lectures beat it.
  assert.deepEqual(ownRank(query, passages, 2, 2, 2), { rank: 4, anchor: 3 });
  // A lecture holding the closest row in the corpus ranks first, whatever its other rows score.
  assert.deepEqual(ownRank(query, passages, 2, 0, 2), { rank: 1, anchor: 0 });
});

// ---- Published artifacts and the runtime ----

const QUESTION_TEXT = ["why does the processor guess the next instruction", "where values live while a program runs"];

function embedded(keep = 2): { questions: EmbeddedQuestion[]; vectors: Float32Array } {
  const vectors = new Float32Array(keep * DIM);
  for (let i = 0; i < keep; i++) vectors[i * DIM + i] = 1;
  return {
    questions: [
      { lecture: "1/1", text: QUESTION_TEXT[0], rank: 3, anchor: 1 },
      { lecture: "1/2", text: QUESTION_TEXT[1], rank: 500, anchor: 3 },
    ].slice(0, keep),
    vectors,
  };
}

async function published(run: (folder: string, fetcher: (url: string | URL | Request) => Promise<Response>) => Promise<void>, maxRank: number | null = null) {
  await withIndex(async folder => {
    const { manifest } = await loadArtifacts(folder);
    await publishQuestions({ ...embedded(), fingerprint: manifest.fingerprint, generator: { model: "test", prompt: "q0" } }, folder, folder, { form: "bare", maxRank });
    await run(folder, async url => {
      try { return new Response(await readFile(join(folder, String(url).split("/").at(-1)!))); }
      catch { return new Response("missing", { status: 404 }); }
    });
  });
}

test("publishing filters by rank, keeps the mapping, and ships no question text", async () => {
  await published(async folder => {
    const manifest = JSON.parse(await readFile(join(folder, "questions-manifest.json"), "utf8"));
    assert.equal(manifest.questions, 1, "the question ranked 500 is filtered out");
    assert.equal(manifest.vectors.size, DIM / 2);
    const phrase = QUESTION_TEXT[0];
    for (const file of [manifest.meta.file, manifest.index.file, manifest.vectors.file, "questions-manifest.json"]) {
      const raw = await readFile(join(folder, file));
      const text = (file.endsWith(".json") ? raw : gunzipSync(raw)).toString("latin1");
      assert.ok(!text.includes(phrase), `${file} holds a whole question`);
    }
    assert.ok((await readdir(folder)).includes(manifest.vectors.file));
  }, 100);
});

test("publishing refuses a stale corpus and an unknown lecture", async () => {
  await withIndex(async folder => {
    const { manifest } = await loadArtifacts(folder);
    const generator = { model: "test", prompt: "q0" }, options = { form: "bare" as const, maxRank: null };
    await assert.rejects(publishQuestions({ ...embedded(), fingerprint: "stale", generator }, folder, folder, options), /fingerprint/i);
    const unknown = embedded(1); unknown.questions[0].lecture = "9/9";
    await assert.rejects(publishQuestions({ ...unknown, fingerprint: manifest.fingerprint, generator }, folder, folder, options), /lecture/i);
  });
});

test("runtime uses published questions in keyword mode and opens at a real caption", async () => {
  await published(async (_, fetcher) => {
    const runtime = new SearchRuntime(fetcher);
    runtime.questionWeights = ON;
    await runtime.initialize("");
    const result = await runtime.search("processor guess next instruction", "keyword");
    assert.equal(result.results[0].lecture, "1/1");
    assert.equal(result.results[0].best.id, "doc-1-1");
    assert.ok(!JSON.stringify(result).includes(QUESTION_TEXT[0]));
  });
});

test("runtime ignores question artifacts from another corpus", async () => {
  await published(async (folder, fetcher) => {
    const file = join(folder, "questions-manifest.json");
    await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), fingerprint: "other" }));
    const runtime = new SearchRuntime(fetcher);
    runtime.questionWeights = ON;
    await runtime.initialize("");
    assert.equal((await runtime.search("processor guess next instruction", "keyword")).results[0].lecture, "1/2");
  });
});

test("runtime keeps working when a question keyword shard is damaged", async () => {
  await published(async (folder, fetcher) => {
    const manifest = JSON.parse(await readFile(join(folder, "questions-manifest.json"), "utf8"));
    await writeFile(join(folder, manifest.index.file), "broken");
    const runtime = new SearchRuntime(fetcher);
    runtime.questionWeights = ON;
    await runtime.initialize("");
    assert.equal((await runtime.search("processor guess next instruction", "keyword")).results[0].lecture, "1/2");
  });
});

/** Publishes dense vectors so hybrid mode can load. */
async function publishDenseFixture(folder: string) {
  const { manifest, meta, snippets } = await loadArtifacts(folder);
  const denseDir = join(folder, "dense-source");
  await mkdir(denseDir);
  const count = manifest.documents, vectors = new Float32Array(count * DIM), titles = new Int8Array(manifest.lectures * DIM);
  for (let i = 0; i < count; i++) vectors[i * DIM + 300 + i] = 1;
  for (let i = 0; i < manifest.lectures; i++) titles[i * DIM + 350 + i] = 127;
  const fp = new Uint8Array(vectors.buffer), title = new Uint8Array(titles.buffer);
  await writeFile(join(denseDir, "fp32.bin"), fp);
  await writeFile(join(denseDir, "titles.bin"), title);
  await writeFile(join(denseDir, "dense-manifest.json"), JSON.stringify({
    fingerprint: manifest.fingerprint, documents: count, sample: false, config: EMBEDDING_CONFIG, passageIds: snippets.map(item => item.id),
    lectureKeys: meta.lectures.map(lecture => `${meta.courses[lecture.course].id}/${lecture.lesson}`),
    formats: [{ format: "fp32", shards: [{ file: "fp32.bin", start: 0, count, bytes: fp.length, sha256: sha256(fp) }] }],
    titles: { file: "titles.bin", start: 0, count: manifest.lectures, bytes: title.length, sha256: sha256(title) },
  }));
  await publishDense(denseDir, folder);
}

const stubEmbedder = async () => ({ embed: async () => { const query = new Float32Array(DIM); query[0] = 1; return query; }, dispose: async () => {} });

test("hybrid search loads question vectors, and survives losing them", async () => {
  await published(async (folder, fetcher) => {
    await publishDenseFixture(folder);
    const runtime = new SearchRuntime(fetcher, () => {}, stubEmbedder);
    runtime.questionWeights = { keyword: { text: 0, cos: 0 }, hybrid: { text: 0, cos: 3 } };
    await runtime.initialize("");
    const result = await runtime.search("registers memory", "hybrid");
    assert.equal(result.mode, "hybrid");
    assert.ok(result.results.length);
    const manifest = JSON.parse(await readFile(join(folder, "questions-manifest.json"), "utf8"));
    await writeFile(join(folder, manifest.vectors.file), "broken");
    const damaged = new SearchRuntime(fetcher, () => {}, stubEmbedder);
    damaged.questionWeights = runtime.questionWeights;
    await damaged.initialize("");
    const fallback = await damaged.search("registers memory", "hybrid");
    assert.equal(fallback.mode, "hybrid", "losing question vectors must not drop semantic search");
    assert.ok(fallback.results.length);
  });
});
