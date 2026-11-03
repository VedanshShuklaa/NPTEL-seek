// Post-build step for the static export: drop files the browser never requests, then
// enforce the deploy budget. Vercel Hobby rejects static uploads over 100 MB.
// Runs automatically after `npm run build` (npm `postbuild`).
import { readdir, rm, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Default budget leaves headroom under Vercel's 100 MB static upload limit. */
export const DEPLOY_BUDGET = { maxTotalBytes: 95_000_000, maxFileBytes: 25 * 1024 * 1024 };

/**
 * Transformers.js always points onnxruntime-web at jsDelivr for its wasm
 * (`ONNX_ENV.wasm.wasmPaths`, transformers/src/backends/onnx.js), but the bundler still
 * emits the 25.6 MB `ort-wasm-simd-threaded*.wasm` it sees referenced. No page loads it.
 */
const UNUSED = /^_next\/static\/media\/ort-wasm-simd-threaded[^/]*\.wasm$/;

async function files(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile()).map(entry => relative(folder, join(entry.parentPath, entry.name))).sort();
}

export async function pruneExport(folder: string, budget = DEPLOY_BUDGET) {
  const removed: string[] = [];
  for (const file of await files(folder)) {
    if (UNUSED.test(file)) { await rm(join(folder, file)); removed.push(file); }
  }
  const kept = await files(folder);
  let totalBytes = 0;
  for (const file of kept) {
    const { size } = await stat(join(folder, file));
    if (size > budget.maxFileBytes) throw new Error(`${file} is ${size} bytes, over the ${budget.maxFileBytes}-byte per-file limit`);
    totalBytes += size;
  }
  if (totalBytes > budget.maxTotalBytes) throw new Error(`Static export is ${totalBytes} bytes and exceeds the ${budget.maxTotalBytes}-byte deploy budget`);
  return { removed, files: kept.length, totalBytes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await pruneExport(resolve(process.argv[2] ?? "out"));
  console.log(`Pruned ${report.removed.length} unused file(s); export is ${(report.totalBytes / 1e6).toFixed(1)} MB in ${report.files} files (budget ${DEPLOY_BUDGET.maxTotalBytes / 1e6} MB).`);
}
