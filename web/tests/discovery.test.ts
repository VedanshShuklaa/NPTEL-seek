import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildDiscovery, findLectures } from "../lib/discovery.ts";
import type { DiscoveryData, LectureSuggestion } from "../lib/discovery.ts";
import { buildDiscoveryArtifacts } from "../scripts/build-discovery.ts";
import { buildArtifacts } from "../scripts/search-artifacts.ts";

const sample = [{ course_id: "106104148" }, { course_id: "partly-covered" }];
const courses = [
  { course_id: "106104148", title: "NOC:Theory of Computation" },
  { course_id: "partly-covered", title: "Computer Architecture" },
  { course_id: "outside-sample", title: "Unsampled course" },
];
const lessons = [
  { course_id: "106104148", lesson_id: 31, title: "Undecidability", youtube_id: "4EsJDKLt7yg", subs: { English: "private-track-url" } },
  { course_id: "partly-covered", lesson_id: 1, title: "Cache coherence", youtube_id: "CSkN0wj0zZU" },
  { course_id: "partly-covered", lesson_id: 2, title: "Memory consistency", youtube_id: "9RGNfWWViaw" },
  { course_id: "outside-sample", lesson_id: 1, title: "Not sampled", youtube_id: "CSkN0wj0zZU" },
];
const passage = { id: "en-partly-covered-1", lang: "en", course_id: "partly-covered", lesson_id: 1, course_title: "Computer Architecture", title: "Cache coherence", youtube_id: "CSkN0wj0zZU", start_s: 0, end_s: 30, text: "private full transcript text about cache coherence protocols here" };

test("discovery includes zero-passage courses and only uncovered lectures in partly covered courses", () => {
  const data = buildDiscovery(sample, courses, lessons, [passage], "saved-corpus");
  assert.deepEqual(data, {
    version: 1,
    corpusFingerprint: "saved-corpus",
    coverage: { sampledCourses: 2, searchableCourses: 1, metadataOnlyLectures: 2 },
    lectures: [
      { id: "106104148/31", courseId: "106104148", course: "NOC:Theory of Computation", title: "Undecidability", youtube: "4EsJDKLt7yg", reason: "no_indexed_transcript" },
      { id: "partly-covered/2", courseId: "partly-covered", course: "Computer Architecture", title: "Memory consistency", youtube: "9RGNfWWViaw", reason: "no_indexed_transcript" },
    ],
  });
  assert.ok(!JSON.stringify(data).includes("private"));
  assert.ok(!JSON.stringify(data).includes("start"));
});

test("discovery excludes invalid video IDs or missing titles and deduplicates lecture keys", () => {
  const extra = [
    lessons[0],
    { ...lessons[0], lesson_id: 33, youtube_id: "https://youtube.com/watch?v=4EsJDKLt7yg" },
    { ...lessons[0], lesson_id: 34, youtube_id: "short" },
    { ...lessons[0], lesson_id: 35, title: " " },
    { ...lessons[0], lesson_id: 36, title: null },
    { ...lessons[0], course_id: "unknown-course", lesson_id: 37 },
  ];
  const data = buildDiscovery([...sample, { course_id: "unknown-course" }], courses, [...lessons, ...extra], [passage], "saved-corpus");
  assert.equal(data.coverage.metadataOnlyLectures, 2);
  assert.deepEqual(data.lectures.map(row => row.id), ["106104148/31", "partly-covered/2"]);
  const noCourseTitle = buildDiscovery(sample, [{ course_id: "106104148", title: null }], lessons, [passage], "saved-corpus");
  assert.deepEqual(noCourseTitle.lectures, []);
});

test("an indexed lecture is excluded even when the lesson ID has a different scalar type", () => {
  const data = buildDiscovery(sample, courses, lessons, [{ ...passage, course_id: "106104148", lesson_id: "31" }], "saved-corpus");
  assert.ok(!data.lectures.some(row => row.id === "106104148/31"));
  assert.equal(data.coverage.searchableCourses, 1);
});

function suggestion(id: string, title: string, course = "Theory of Computation"): LectureSuggestion {
  return { id, courseId: id.split("/")[0], course, title, youtube: "4EsJDKLt7yg", reason: "no_indexed_transcript" };
}

const queryData: DiscoveryData = {
  version: 1,
  corpusFingerprint: "saved-corpus",
  coverage: { sampledCourses: 4, searchableCourses: 0, metadataOnlyLectures: 4 },
  lectures: [
    suggestion("a/1", "Introduction", "Undecidability and Logic"),
    suggestion("b/1", "Examples of Undecidability using Reductions"),
    suggestion("106104148/31", "Undecidability"),
    suggestion("c/1", "Binary Search Trees", "Algorithms"),
  ],
};

test("lecture search requires every meaningful query token across title and course", () => {
  assert.deepEqual(findLectures(queryData, ["Undecidability databases"]), []);
  assert.deepEqual(findLectures(queryData, ["Undecidability computation"]).map(row => row.id), ["106104148/31", "b/1"]);
  // The shared analyzer stems both words to the same term.
  assert.deepEqual(findLectures(queryData, ["undecidable"]).map(row => row.id), ["106104148/31", "b/1", "a/1"]);
  assert.deepEqual(findLectures(queryData, ["the and of", "!!!", ""]), []);
});

test("lecture-title matches outrank course-only matches with deterministic ties and no duplicates", () => {
  assert.deepEqual(findLectures(queryData, ["UNDECIDABILITY", "Undecidability"]).map(row => row.id), ["106104148/31", "b/1", "a/1"]);
  assert.deepEqual(findLectures({ ...queryData, lectures: [...queryData.lectures].reverse() }, ["Undecidability"]).map(row => row.id), ["106104148/31", "b/1", "a/1"]);
  assert.deepEqual(findLectures(queryData, ["BST", "binary search trees"]).map(row => row.id), ["c/1"]);
  assert.equal(findLectures(queryData, ["Undecidability"], 1)[0].id, "106104148/31");
  assert.deepEqual(findLectures(queryData, ["Undecidability"], 0), []);
});

test("NPTEL concepts_covered make untimed lectures findable, below lecture-title matches", () => {
  const data = buildDiscovery([{ course_id: "106106931" }], [{ course_id: "106106931", title: "Functional Programming in Haskell" }], [
    { course_id: "106106931", lesson_id: 23, title: "Recursive data types: 2", youtube_id: "4EsJDKLt7yg", concepts_covered: "Recursive data types -- Trees, AVL trees" },
    { course_id: "106106931", lesson_id: 30, title: "AVL trees in practice", youtube_id: "CSkN0wj0zZU", concepts_covered: null },
  ], [], "saved-corpus");
  assert.equal(data.lectures[0].concepts, "Recursive data types -- Trees, AVL trees");
  assert.equal("concepts" in data.lectures[1], false);
  assert.deepEqual(findLectures(data, ["AVL trees"]).map(row => row.id), ["106106931/30", "106106931/23"]);
});

test("queries of three or more words may miss one word, ranked after full matches", () => {
  const data: DiscoveryData = { ...queryData, lectures: [
    suggestion("d/1", "AVL tree insertion", "Algorithms"),
    suggestion("d/2", "AVL tree insertion with rotation example", "Algorithms"),
  ] };
  assert.deepEqual(findLectures(data, ["AVL tree insertion example"]).map(row => row.id), ["d/2", "d/1"]);
  assert.deepEqual(findLectures(data, ["AVL tree deletion example"]).map(row => row.id), ["d/2"]);
  assert.deepEqual(findLectures(data, ["AVL deletion"]), []);
});

async function discoveryFixture() {
  const folder = await mkdtemp(join(tmpdir(), "seek-discovery-test-"));
  const processed = join(folder, "processed"), output = join(folder, "public");
  await mkdir(processed);
  for (const [file, rows] of [["slice", sample], ["courses", courses], ["lessons", lessons], ["chunks_en", [passage]]] as const) {
    await writeFile(join(processed, `${file}.jsonl`), rows.map(row => JSON.stringify(row)).join("\n") + "\n");
  }
  const index = await buildArtifacts([passage], output);
  return { folder, processed, output, index };
}

test("discovery publishes checksummed content-addressed metadata without changing passage artifacts", async () => {
  const fixture = await discoveryFixture();
  try {
    const indexBefore = await readFile(join(fixture.output, "manifest.json"), "utf8");
    const manifest = await buildDiscoveryArtifacts(fixture.processed, fixture.output);
    assert.equal(manifest.version, 1);
    assert.equal(manifest.fingerprint, fixture.index.fingerprint);
    assert.equal(manifest.data.start, 0);
    assert.equal(manifest.data.count, 2);
    assert.match(manifest.data.file, /^discovery-[a-f0-9]+\.bin$/);
    assert.equal(manifest.data.encoding, "gzip");
    const stored = await readFile(join(fixture.output, manifest.data.file));
    assert.equal(manifest.data.bytes, stored.length);
    assert.equal(manifest.data.sha256, createHash("sha256").update(stored).digest("hex"));
    assert.ok(stored.length <= 25 * 1024 * 1024);
    const bytes = gunzipSync(stored);
    assert.equal(manifest.data.size, bytes.length);
    const data: DiscoveryData = JSON.parse(bytes.toString("utf8"));
    assert.equal(data.corpusFingerprint, fixture.index.fingerprint);
    assert.equal(findLectures(data, ["Undecidability"])[0].youtube, "4EsJDKLt7yg");
    assert.ok(!bytes.toString("utf8").includes("private"));
    assert.equal(await readFile(join(fixture.output, "manifest.json"), "utf8"), indexBefore);
    assert.deepEqual(JSON.parse(await readFile(join(fixture.output, "discovery-manifest.json"), "utf8")), manifest);
    assert.deepEqual(await buildDiscoveryArtifacts(fixture.processed, fixture.output), manifest);
  } finally { await rm(fixture.folder, { recursive: true, force: true }); }
});

test("a stale passage corpus rejects discovery publication and preserves the previous discovery manifest", async () => {
  const fixture = await discoveryFixture();
  try {
    await buildDiscoveryArtifacts(fixture.processed, fixture.output);
    const before = await readFile(join(fixture.output, "discovery-manifest.json"), "utf8");
    await writeFile(join(fixture.processed, "chunks_en.jsonl"), JSON.stringify({ ...passage, text: "changed corpus" }) + "\n");
    await assert.rejects(buildDiscoveryArtifacts(fixture.processed, fixture.output), /fingerprint|corpus/i);
    assert.equal(await readFile(join(fixture.output, "discovery-manifest.json"), "utf8"), before);
    assert.ok(!(await readdir(fixture.output)).some(file => file.endsWith(".tmp")));
  } finally { await rm(fixture.folder, { recursive: true, force: true }); }
});

test("discovery enforces the 25 MiB public artifact cap before publishing a new manifest", async () => {
  const fixture = await discoveryFixture();
  try {
    await buildDiscoveryArtifacts(fixture.processed, fixture.output);
    const before = await readFile(join(fixture.output, "discovery-manifest.json"), "utf8");
    // The cap applies to the stored gzip file, so the oversized title must not compress.
    await writeFile(join(fixture.processed, "lessons.jsonl"), JSON.stringify({ ...lessons[0], title: randomBytes(27 * 1024 * 1024).toString("base64") }) + "\n");
    await assert.rejects(buildDiscoveryArtifacts(fixture.processed, fixture.output), /limit|25 MiB/i);
    assert.equal(await readFile(join(fixture.output, "discovery-manifest.json"), "utf8"), before);
  } finally { await rm(fixture.folder, { recursive: true, force: true }); }
});
