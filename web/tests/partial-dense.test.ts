import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { WEAK_SUPPORT } from "../lib/rank.ts";
import { SearchRuntime } from "../lib/search-runtime.ts";
import { buildArtifacts, sha256 } from "../scripts/search-artifacts.ts";
import { coveredRanges, publishDense } from "../scripts/dense-artifacts.ts";

const row = (course: string, lesson: number, id: string, text: string) => ({
  id, lang: "en", course_id: course, lesson_id: lesson, course_title: `Course ${course}`, title: `Lecture ${lesson}`,
  youtube_id: "abcdefghijk", start_s: 0, end_s: 30, text,
});

test("coveredRanges merges neighbours, keeps gaps and rejects rows out of corpus order", () => {
  const all = ["a", "b", "c", "d", "e"];
  assert.deepEqual(coveredRanges(["a", "b", "d"], all), [{ start: 0, count: 2 }, { start: 3, count: 1 }]);
  assert.deepEqual(coveredRanges(all, all), [{ start: 0, count: 5 }]);
  assert.throws(() => coveredRanges(["b", "a"], all), /order/);
  assert.throws(() => coveredRanges(["z"], all), /order/);
});

test("electives without vectors rank on their words in hybrid, and core vectors stay aligned", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-partial-"));
  try {
    const publicDir = join(folder, "public"), denseDir = join(folder, "dense");
    // Course 1 is an elective in the middle of the corpus, so vector rows and passage ids differ.
    const source = [
      row("0", 0, "core-0", "cache coherence protocols keep caches in agreement"),
      row("0", 1, "core-1", "memory consistency orders reads and writes across processors"),
      row("1", 0, "elective-0", "turing machines decide languages and undecidability follows"),
      row("2", 0, "core-2", "pipelines overlap the stages of instruction execution"),
    ];
    const index = await buildArtifacts(source, publicDir);
    const covered = [source[0], source[1], source[3]];
    await mkdir(denseDir);
    const vectors = new Float32Array(3 * 384);
    vectors[0] = 1; vectors[384 + 1] = 1; vectors[768 + 2] = 1;
    const titles = new Int8Array(3 * 384);
    titles[0] = 127; titles[384 + 1] = 127; titles[768 + 2] = 127;
    await writeFile(join(denseDir, "fp32.bin"), new Uint8Array(vectors.buffer));
    await writeFile(join(denseDir, "titles.bin"), titles);
    await writeFile(join(denseDir, "dense-manifest.json"), JSON.stringify({
      fingerprint: "subset", corpusFingerprint: index.fingerprint, documents: 3, sample: false, config: EMBEDDING_CONFIG,
      passageIds: covered.map(item => item.id), lectureKeys: ["0/0", "0/1", "2/0"],
      formats: [{ format: "fp32", shards: [{ file: "fp32.bin", start: 0, count: 3, bytes: 3 * 1536, sha256: sha256(new Uint8Array(vectors.buffer)) }] }],
      titles: { file: "titles.bin", start: 0, count: 3, bytes: 3 * 384, sha256: sha256(new Uint8Array(titles.buffer)) },
    }));
    const manifest = await publishDense(denseDir, publicDir);
    assert.equal(manifest.documents, 4);
    assert.deepEqual(manifest.covered, [{ start: 0, count: 2 }, { start: 3, count: 1 }]);
    assert.deepEqual(manifest.coveredLectures, [{ start: 0, count: 2 }, { start: 3, count: 1 }]);

    const serve = async (url: string | URL | Request) => {
      try { return new Response(await readFile(join(publicDir, String(url).split("/").at(-1)!))); }
      catch { return new Response("missing", { status: 404 }); }
    };
    const axis = (at: number) => async () => ({ embed: async () => { const query = new Float32Array(384); query[at] = 1; return query; }, dispose: async () => {} });

    const runtime = new SearchRuntime(serve, () => {}, axis(2));
    assert.equal((await runtime.initialize("")).denseAvailable, true);
    const elective = await runtime.search("undecidability", "hybrid");
    assert.equal(elective.mode, "hybrid");
    assert.equal(elective.results[0].best.id, "elective-0");
    assert.ok(Number.isFinite(elective.results[0].score));
    assert.ok(Number.isFinite(elective.support));

    // Row 2 of the vectors is passage 3: reading it as passage 2 would credit the elective.
    const core = await runtime.search("processors pipelines", "hybrid");
    assert.equal(core.results[0].best.id, "core-2");

    // A word match that clears the keyword threshold must also clear the hybrid one.
    const keyword = await runtime.search("undecidability", "keyword");
    assert.ok(keyword.support > 0);
    assert.ok(elective.support >= keyword.support * WEAK_SUPPORT.hybrid / WEAK_SUPPORT.keyword - 1e-6);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
