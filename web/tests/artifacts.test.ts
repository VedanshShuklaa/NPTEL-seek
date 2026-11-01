import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildArtifacts, loadArtifacts, readPassages } from "../scripts/search-artifacts.ts";
import { rankBM25 } from "../lib/search.ts";

const source = (id: number, text: string) => ({ id: `en-course-${id}`, lang: "en", course_id: "123", lesson_id: id, course_title: "Computer Architecture", title: `Lecture ${id}`, youtube_id: "CSkN0wj0zZU", start_s: id * 60 + .5, end_s: id * 60 + 35, text });

test("shards round-trip global IDs and metadata within byte limits; snippets stay short", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-index-test-"));
  try {
    const rows = [source(0, "algebra rings " + "fields ".repeat(100)), source(1, "cache coherence protocol"), source(2, "cache memory")];
    const manifest = await buildArtifacts(rows, folder, 650);
    assert.equal(manifest.documents, 3);
    assert.equal(manifest.lectures, 3);
    assert.ok(manifest.documentShards.length > 1);
    for (const shard of [...manifest.documentShards, ...manifest.postingShards, manifest.lengths]) {
      const bytes = await readFile(join(folder, shard.file));
      assert.ok(bytes.length <= 650);
      assert.equal(bytes.length, shard.bytes);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), shard.sha256);
    }
    const loaded = await loadArtifacts(folder);
    assert.equal(rankBM25(loaded.index, "cache coherence")[0].id, 1);
    assert.equal(loaded.documents[1].youtube, "CSkN0wj0zZU");
    assert.equal(loaded.documents[1].start, 60.5);
    assert.ok(loaded.documents[0].snippet.length <= 280);
    assert.ok(!JSON.stringify(loaded.documents).includes(rows[0].text));
    await writeFile(join(folder, manifest.documentShards[0].file), "[]");
    await assert.rejects(loadArtifacts(folder), /checksum|integrity/i);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("build rejects empty data, duplicate source IDs, invalid timing and oversized single records", async () => {
  const folder = await mkdtemp(join(tmpdir(), "seek-index-test-"));
  try {
    await assert.rejects(buildArtifacts([], folder), /empty/i);
    await assert.rejects(buildArtifacts([source(1, "cache"), source(1, "memory")], folder), /duplicate/i);
    await assert.rejects(buildArtifacts([{...source(1, "cache"), end_s: -1}], folder), /invalid/i);
    await assert.rejects(buildArtifacts([source(1, "cache")], folder, 20), /limit|large/i);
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
    assert.equal(loaded.documents.length, 300);
    assert.equal(loaded.manifest.fingerprint, original.fingerprint);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
