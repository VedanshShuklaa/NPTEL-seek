import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pruneExport } from "../scripts/prune-export.ts";

async function fixture() {
  const folder = await mkdtemp(join(tmpdir(), "seek-prune-test-"));
  await mkdir(join(folder, "_next/static/media"), { recursive: true });
  await mkdir(join(folder, "search"), { recursive: true });
  await writeFile(join(folder, "index.html"), "<html></html>");
  await writeFile(join(folder, "_next/static/media/ort-wasm-simd-threaded.asyncify.abc123.wasm"), new Uint8Array(4000));
  await writeFile(join(folder, "_next/static/media/ort.webgpu.bundle.min.def.mjs"), "export {}");
  await writeFile(join(folder, "search/index.bin"), new Uint8Array(1000));
  return folder;
}

test("removes the bundled ONNX wasm, keeps everything else and reports the remaining size", async () => {
  const folder = await fixture();
  try {
    const report = await pruneExport(folder, { maxTotalBytes: 10_000, maxFileBytes: 5_000 });
    assert.deepEqual(report.removed, ["_next/static/media/ort-wasm-simd-threaded.asyncify.abc123.wasm"]);
    assert.deepEqual((await readdir(join(folder, "_next/static/media"))).sort(), ["ort.webgpu.bundle.min.def.mjs"]);
    assert.equal(report.files, 3);
    assert.equal(report.totalBytes, "<html></html>".length + "export {}".length + 1000);
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test("fails when the export exceeds the total or per-file budget after pruning", async () => {
  const folder = await fixture();
  try {
    await assert.rejects(pruneExport(folder, { maxTotalBytes: 500, maxFileBytes: 5_000 }), /exceeds the 500-byte deploy budget/);
    await assert.rejects(pruneExport(folder, { maxTotalBytes: 10_000, maxFileBytes: 900 }), /search\/index\.bin is 1000 bytes/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
