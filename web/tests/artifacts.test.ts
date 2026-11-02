import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildArtifacts, loadArtifacts, readPassages } from "../scripts/search-artifacts.ts";
import { canon } from "../lib/analyzer.ts";

const source = (id: number, text: string, course = "123") => ({ id: `en-${course}-${id}`, lang: "en", course_id: course, lesson_id: id, course_title: "Computer Architecture", title: `Lecture ${id}`, youtube_id: "CSkN0wj0zZU", start_s: id * 60 + .5, end_s: id * 60 + 35, text });

test("v2 index round-trips postings, lecture table, lengths and per-course snippets within byte limits", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-index-test-"));
  try {
    const rows = [source(0, "algebra rings " + "fields ".repeat(100)), source(1, "cache coherence protocol caches"), source(2, "cache memory", "456")];
    const manifest = await buildArtifacts(rows, folder, 2000);
    assert.equal(manifest.version, 2);
    assert.equal(manifest.documents, 3);
    assert.equal(manifest.lectures, 3);
    assert.equal(manifest.snippets.length, 2);
    for (const shard of [manifest.meta, manifest.index, ...manifest.snippets]) {
      const bytes = await readFile(join(folder, shard.file));
      assert.ok(bytes.length <= 2000);
      assert.equal(bytes.length, shard.bytes);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), shard.sha256);
    }
    const loaded = await loadArtifacts(folder);
    assert.deepEqual([...loaded.index.postings(canon("cache"))], [1, 2, 2, 1]);
    assert.deepEqual([...loaded.index.lectureOf], [0, 1, 2]);
    assert.equal(loaded.index.lengths[1], 4);
    assert.deepEqual(loaded.meta.lectures.map(lecture => lecture.lesson), ["0", "1", "2"]);
    assert.deepEqual(loaded.meta.courses.map(course => course.id), ["123", "456"]);
    assert.equal(loaded.snippets[1].start, 60.5);
    assert.ok(loaded.snippets[0].snippet.length <= 280);
    assert.ok(!JSON.stringify(loaded.snippets).includes(rows[0].text));
    await writeFile(join(folder, manifest.snippets[1].file), "[]");
    await assert.rejects(loadArtifacts(folder), /checksum|integrity/i);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("build rejects empty data, duplicate IDs, invalid timing, ungrouped courses and oversized files", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-index-test-"));
  try {
    await assert.rejects(buildArtifacts([], folder), /empty/i);
    await assert.rejects(buildArtifacts([source(1, "cache"), source(1, "memory")], folder), /duplicate/i);
    await assert.rejects(buildArtifacts([{...source(1, "cache"), end_s: -1}], folder), /invalid/i);
    await assert.rejects(buildArtifacts([source(1, "cache"), source(2, "memory", "456"), source(3, "disk")], folder), /grouped/i);
    await assert.rejects(buildArtifacts([source(1, "cache")], folder, 20), /limit/i);
    await assert.rejects(readPassages(join(folder, "missing.jsonl")), /ENOENT/);
    const input = join(folder, "input.jsonl");
    await writeFile(input, "\n");
    await assert.rejects(readPassages(input), /empty/i);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("corpus fingerprint detects content and order changes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-index-test-"));
  try {
    const a = source(1, "cache"), b = source(2, "algebra");
    const original = await buildArtifacts([a, b], folder);
    const reordered = await buildArtifacts([b, a], folder);
    const changed = await buildArtifacts([{...a, text: "memory"}, b], folder);
    assert.notEqual(original.fingerprint, reordered.fingerprint);
    assert.notEqual(original.fingerprint, changed.fingerprint);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("a failed rebuild with a smaller cap leaves the previous index readable", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-index-test-"));
  try {
    const rows = Array.from({length: 300}, (_, i) => source(i, "cache"));
    const original = await buildArtifacts(rows, folder);
    await assert.rejects(buildArtifacts(rows, folder, 350), /limit/i);
    const loaded = await loadArtifacts(folder);
    assert.equal(loaded.snippets.length, 300);
    assert.equal(loaded.manifest.fingerprint, original.fingerprint);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
