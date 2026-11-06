# Faster loading of the query encoder (Transformers.js + ONNX Runtime Web) for NPTEL Seek

Scope note: written 2026-11-06. The coordinator asked to finish early, so sections follow its priority order: (1) load order and the 60 s wait, (2) wasm variants and the plain build, (3) model variants and self-hosting. Custom minimal ORT builds and Web Vitals literature are cut short. "Measured" means I measured it on this machine: Node 24.10.0 (V8), Intel i7-12650H, 16 threads, with scripts in `/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/runtime/`. Raw outputs are in `compress.json` there and in `/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/tasks/b07bgjq7e.output`. Repo line numbers refer to the working tree on branch `feat/goal1-index` as of 6 Nov. No repo file was changed.

## 1. Loading order and the 60 s wait: exact fixes in this repo, with outputs kept identical

### Takeaway
The model starts only after every vector byte has arrived, because `dense()` downloads shards one at a time, then titles, then question vectors, and only then calls the embedder factory. Inside Transformers.js, the wasm download also waits for the model download. Each hybrid search then blocks for up to 60 s and starts a new 60 s timer on top of the same unfinished load. Three changes return every hybrid result unchanged and remove all of this blocking: start the model, wasm and vectors in parallel; post keyword results at once and post the hybrid result for the same request ID when it is ready; drop the deadline.

### Cited Findings
- **Serial shard loop.** `dense()` does `for (const shard of manifest.shards) { const packed = new Uint8Array(await this.bytes(shard)); … passages.set(unpackInt4(…), shard.start * dimensions) }`, so each shard waits for the one before it. Writes are positioned by `shard.start`, so finishing out of order would still give the same array. — [web/lib/search-runtime.ts:176-181](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts)
- **Model starts last.** Titles download after all shards (`const titles = new Int8Array(await this.bytes(manifest.titles))`). Then `return {passages, titles, questions: await this.questionVectors(), embedder: await this.embeddingFactory()}` evaluates left to right, so question vectors download before the model factory is even called. — [web/lib/search-runtime.ts:182-184](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts)
- **The 60 s race does not cancel the load.** `search()` races `this.dense()` against `setTimeout(… reject(new Error("Semantic search load deadline exceeded")), this.modelTimeoutMs)` and falls back to keyword with a notice. `densePromise` keeps running and is reset only on error. Each later hybrid search therefore waits up to another 60 s on the same promise. — [web/lib/search-runtime.ts:216-234](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts), with `densePromise` caching and reset at [:169-187](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts) and the default `modelTimeoutMs = 60_000` at [:72](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts).
- **Keyword ranking already exists before the wait.** `let ranked = rankLectures(this.catalog, plan.variants, undefined, 10, …)` runs at line 211, before the hybrid branch. The hybrid path only re-ranks with dense scores at lines 225-229. — [web/lib/search-runtime.ts:209-229](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts)
- **Dense data loads only on the first hybrid search.** `dense()` is called only from `search()`. The page starts in keyword mode (`useState<SearchMode>("keyword")`). — [web/components/search-screen.tsx:126](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/components/search-screen.tsx), [web/lib/search-runtime.ts:220](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts)
- **Optional manifests load in series before "ready".** `initialize()` awaits dense-manifest, discovery (manifest then data), questions (manifest then meta and index) and sparse (manifest then meta and index) one after another before it returns and the worker posts `ready`. — [web/lib/search-runtime.ts:110-151](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts), [web/lib/search-worker.ts:14-16](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-worker.ts)
- **The wasm waits for the model inside Transformers.js 4.3.2.** `constructSessions` awaits `getSession(...)`, which awaits the model bytes, and only then calls `createInferenceSession`. That function begins with `await ensureWasmLoaded()`, which fetches the wasm binary and the `.mjs` factory. — local `web/node_modules/@huggingface/transformers/dist/transformers.web.js:19842-19856` and `:8703-8714`.
- **The UI can already take a second message for the same request.** The `results` handler drops only messages whose `id !== requestId.current`. It then calls `setResponse(message)`, clears busy, and sets `semanticReady` when `message.mode === "hybrid"`. A later message with the same ID would replace the shown results in place. — [web/components/search-screen.tsx:185-191](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/components/search-screen.tsx)
- **The worker handles one result per message today.** `await ready; const result = await runtime.search(...); scope.postMessage({type: "results", id, ...result})` — [web/lib/search-worker.ts:17-20](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-worker.ts)
- **Measured: CPU work after each download is small.** WebCrypto SHA-256 took 2.9 ms on a 3.05 MiB gzip buffer and 9.4 ms on 13.6 MiB. Gunzip through `DecompressionStream("gzip")` took 34 ms for 5 MiB of output and 110 ms for 20 MiB. Data was real high-entropy bytes (the q8 model). At 1.3 MB/s, a 25 MiB shard takes about 20 s to download, so hashing and decompression add under 1%. — measured, `pipeline-costs.mjs`
- **Measured: buffer cost between threads.** `structuredClone` of a 20 MiB ArrayBuffer took 8.3 ms, and with a transfer list about 0 ms. Today no vectors cross threads: the worker posts only result objects. — measured; [web/lib/search-runtime.ts:237-245](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts)
- **Web Vitals and perceived speed, cut short.** INP covers only the delay until the next paint after an interaction, not later network work — [web.dev INP](https://web.dev/articles/inp). Layout shifts within 500 ms of user input are flagged `hadRecentInput` and excluded from CLS; later shifts count — [web.dev CLS](https://web.dev/articles/cls). About 10 s is the limit for holding a user's attention, and longer waits need progress feedback — [NN/g response-time limits](https://www.nngroup.com/articles/response-times-3-important-limits/).

### Inferences
**Proposed changes.** Each is marked IDENTICAL (same final ranking for every query) or NEEDS MEASUREMENT.

1. **IDENTICAL. Parallel `dense()`** (search-runtime.ts:170-185).
   - Call `const embedderP = this.embeddingFactory(); embedderP.catch(() => {});` first in the async block, so the model, tokenizer and wasm start at once on Hugging Face and jsDelivr.
   - Before any download, check shard contiguity from the manifest alone (`start === expected`).
   - Download shards with a small concurrency limit of 2 (each shard can be up to 25 MiB packed plus its unpacked copy, so keep the limit low for phones). Keep `passages.set(unpackInt4(...), shard.start * dimensions)` unchanged.
   - Load `titles` and `questionVectors()` with `Promise.all` alongside the shards.
   - Return `embedder: await embedderP`.
   - The bytes, integrity checks and array positions do not change, so scores do not change.
   - With the per-host speeds in the brief (vectors 42.6 MB at 1.3 MB/s ≈ 33 s; model 23 MB at 4 MB/s ≈ 5.7 s; asyncify wasm 5.55 MB at 4.4 MB/s ≈ 1.3 s), full hybrid readiness drops from about 40 s to about 33 s. The model stops being on the critical path, and the vectors become the whole remaining cost.
   - Whether parallel shard downloads from the same Cloudflare host are faster than serial ones depends on whether the 1.3 MB/s is a per-connection limit, because HTTP/2 multiplexes on one connection. Measure it.
2. **IDENTICAL. Keyword now, hybrid upgrade in place** (search-runtime.ts:216-234, search-worker.ts:17-20).
   - Add `semanticReady(): boolean` and `loadSemantic(): Promise<…>` (the second just returns `this.dense()`).
   - In the worker, for a hybrid request when semantic data is not ready: post `runtime.search(q, "keyword", opts)` at once with the same `id` plus a flag such as `upgrading: true`. Then await `loadSemantic()` with no deadline. Then, only if this `id` is still the latest one the worker received, run `runtime.search(q, "hybrid", opts)` and post it with the same `id`.
   - The final hybrid result comes from the unchanged code at lines 209-245, so it equals today's hybrid result whenever today's call does not time out.
   - Delete `modelTimeoutMs` and the `Promise.race` (lines 68, 72-74, 217-222). A load failure still posts the existing notice and resets `densePromise` (line 185), so the next hybrid search retries.
   - `web/tests/runtime.test.ts` may pass the fourth constructor argument; update it.
3. **IDENTICAL. UI for the upgrade** (search-screen.tsx:185-191).
   - Keep `busy` false after the keyword message, and set `semanticReady` only when `mode === "hybrid"` arrives (already the case).
   - Show one reserved-height status line ("adding related-concept results…") so the swap does not push content down.
   - Because CLS counts shifts more than 500 ms after input, either swap only while the user has not scrolled into the list, or keep the list container's height stable. This is a judgement call, not a ranking change.
4. **IDENTICAL. Start the wasm with the model.** Use the documented `env.fetch` hook ([HF env docs](https://huggingface.co/docs/transformers.js/api/env)).
   - Start `fetch(wasmUrl)` at the same time as `pipeline()`.
   - Set `env.fetch = (url, init) => String(url) === wasmUrl ? wasmPrefetch.then(r => r.clone()) : fetch(url, init)`. `loadAndCacheFile` calls `env.fetch(url)` (transformers.web.js:8494-8527), so the wasm no longer waits for the 23 MB model.
   - The bytes are the same. This saves about 0.6 s with the plain build, or about 1.3 s with asyncify, at 4.4 MB/s.
5. **IDENTICAL. Parallel optional manifests in `initialize()`** (search-runtime.ts:110-148). Each block writes a different field (`denseManifest`, `discovery`, `catalog.questions`, `catalog.sparse`), so `Promise.all` over the four `try` blocks keeps results and removes several round trips before keyword search is ready.
6. **IDENTICAL. Start loading earlier.** Call `loadSemantic()` right after `ready` when the starting mode is hybrid (from URL state), and when the user switches to hybrid (`changeMode`, search-screen.tsx:297-300), instead of waiting for the first hybrid search.
7. **No change needed for hashing or transfers.** Moving to streaming hashing or decompression would save under 1% on these links, so it is not worth it. Keep vectors inside the worker. If they ever have to cross threads, pass them in a transfer list (measured at about 0 ms against 8.3 ms for a 20 MiB clone).

**Background prefetch, cut short.**
- `navigator.connection` exposes `effectiveType`, `downlink`, `rtt`, `saveData` and `type` (including `cellular`), and is available in workers. It has "Limited availability" and is not Baseline — [MDN NetworkInformation](https://developer.mozilla.org/en-US/docs/Web/API/NetworkInformation).
- `fetch(url, {priority: "low"})` is part of Fetch Priority: Chrome 102, Firefox 132, Safari 17.2 — [web.dev Fetch Priority](https://web.dev/articles/fetch-priority).
- Suggested policy: prefetch the model and wasm (about 25.7 MB) only when `connection` exists, `saveData` is false, `effectiveType === "4g"`, `type !== "cellular"`, and keyword search is idle. Prefetch nothing when the API is missing (Safari, Firefox), because the default mode is keyword and many users never switch.
- Hugging Face, jsDelivr and Cloudflare static assets cost nothing extra for this. Bytes served from Vercel count toward its transfer quota.

### Gaps
- I did not measure parallel against serial shard throughput on the Cloudflare Worker, or whether its 1.3 MB/s is a per-connection limit.
- I did not test the in-place upgrade's CLS or screen-reader behaviour in a browser.
- I did not confirm whether Chromium's HTTP cache would merge a parallel prefetch with Transformers.js's own request without the `env.fetch` hook. The hook avoids relying on that.

## 2. Which ONNX Runtime Web wasm variant is needed, its sizes, and how to make Transformers.js v4 use it without WebGPU

### Takeaway
For one short query on a single-threaded CPU, the plain `ort-wasm-simd-threaded.wasm` is enough. It is 14.26 MB raw and 2.70 MB on the wire from jsDelivr, against 26.86 MB and 5.55 MB for asyncify. It gave bit-identical embeddings to asyncify and JSPI on 16 queries. Steady inference was 3.1x faster and first session creation 1.8x faster, and the optimizing compile was 4 to 7.5x cheaper (all measured). Transformers.js 4.3.2 already falls back to it for Safari below 26 without WebGPU. You select it by setting `env.backends.onnx.wasm.wasmPaths` to the plain `.mjs` and `.wasm` and always using device `"wasm"`. WebGPU brings no benefit for one short query.

### Cited Findings
- **Measured sizes**, local `web/node_modules/onnxruntime-web/dist` (onnxruntime-web 1.31.0-dev.20260914-8d85527a0). Node zlib; brotli-11 with lgwin 24; script `measure-compress.mjs`.

| File | Raw bytes | gzip-9 | brotli-5 | brotli-11 | jsDelivr on wire (br), measured |
|---|---|---|---|---|---|
| ort-wasm-simd-threaded.wasm (plain) | 14,264,838 | 3,695,787 | 2,834,398 | 2,307,197 | 2,695,332 |
| ort-wasm-simd-threaded.jspi.wasm | 16,811,691 | 4,149,444 | 3,234,576 | 2,628,418 | not fetched |
| ort-wasm-simd-threaded.asyncify.wasm (loaded today) | 26,861,777 | 6,625,019 | 4,960,734 | 3,883,805 | 5,547,312 |
| ort-wasm-simd-threaded.jsep.wasm | 28,352,885 | 6,670,436 | 4,904,711 | 3,826,029 | not fetched |
| ort-wasm-simd-threaded.mjs (plain glue) | 24,381 | 9,124 | 8,794 | 8,063 | 8,063 |
| ort-wasm-simd-threaded.asyncify.mjs | 53,057 | 19,394 | 18,357 | 16,608 | 19,524 |
| ort.webgpu.bundle.min.mjs (what Transformers.js imports) | 117,929 | 39,360 | 37,211 | 33,980 | n/a |
| ort.wasm.bundle.min.mjs (CPU-only bundle) | 73,123 | 24,661 | 23,533 | 21,682 | n/a |

- **jsDelivr headers (measured, 2026-11-06).** `content-type: application/wasm`, `content-encoding: br`, `cache-control: public, max-age=31536000, s-maxage=31536000, immutable`, `access-control-allow-origin: *`, `timing-allow-origin: *`. jsDelivr compresses less than brotli-11: 2.70 MB against 2.31 MB for the plain wasm. — [jsDelivr plain wasm](https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/ort-wasm-simd-threaded.wasm)
- **Measured: plain, asyncify and JSPI give bit-identical embeddings.** Setup: 16 queries with the arctic query prefix, CPU execution provider, one thread, CLS token, L2-normalised. Result: 0 of 6,144 floats differ. Script `variant-embed.mjs`; the session has inputs `input_ids`, `attention_mask`, `token_type_ids` and one output `last_hidden_state`.
- **Measured: ORT session cost by variant** (Node, single thread, 14-token query):

| Variant | First `InferenceSession.create` incl. wasm init | Second create | First run | Median run | Process RSS |
|---|---|---|---|---|---|
| plain | 206 ms | 45 ms | 30 ms | 6.2 ms | 385 MB |
| asyncify | 381 ms | 69 ms | 37 ms | 19.1 ms | 712 MB |
| jspi | 261 ms | 46 ms | 22 ms | 7.1 ms | 341 MB |

- **Transformers.js always imports the WebGPU bundle.** `import * as ONNX_WEB from "onnxruntime-web/webgpu"`. That export resolves to `dist/ort.webgpu.bundle.min.mjs` by default, while `onnxruntime-web/wasm` resolves to `dist/ort.wasm.bundle.min.mjs`. — local `transformers.web.js:8493`; `onnxruntime-web/package.json` "exports".
- **The default wasm path is asyncify.** Unless `wasmPaths` is already set, Transformers.js sets it to `https://cdn.jsdelivr.net/npm/onnxruntime-web@${version}/dist/ort-wasm-simd-threaded${suffix}.{mjs,wasm}` with `suffix = ".asyncify"`. The suffix is empty only when `IS_SAFARI_BELOW_26 && !IS_WEBGPU_AVAILABLE`. — local `transformers.web.js:8729-8748`; the same code is quoted in [transformers.js#1835](https://github.com/huggingface/transformers.js/issues/1835)
- **An `.mjs` override bypasses the glue built into the bundle.** ORT's loader sets `useEmbeddedModule = embeddedWasmModule && !(urlOverride || prefixOverride)`, so a `wasmPaths.mjs` override dynamically imports that glue instead of the asyncify glue embedded in the bundle. — local `onnxruntime-web/dist/ort.webgpu.mjs:1480-1503`
- **JS and wasm must match.** ORT says the JavaScript bundle and the WebAssembly binaries must come from the same build. — [ORT env flags](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)
- **ORT's own guidance.** Import `onnxruntime-web/wasm` when only the WebAssembly execution provider is used, and serve only the needed `.wasm`. `ort-wasm-simd-threaded.wasm` is the file for plain CPU use. — [ORT Deploying Web](https://onnxruntime.ai/docs/tutorials/web/deploy.html)
- **Why asyncify is bigger.** Asyncify exists for browsers without JSPI and adds "almost 8 MB" (ORT maintainer fs-eire). Minimal builds are much smaller but need preprocessed `.ort` models. — [transformers.js#1521](https://github.com/huggingface/transformers.js/issues/1521)
- **Asyncify memory and speed in Safari.** One user measured, for an LLM on WebGPU in Safari: asyncify tab peak 2,273 MB against 1,543 MB with JSPI, generation about 15% slower, and some functions over 1 MB that Safari's optimizing compiler spends "seconds and hundreds of MB" on. — [transformers.js#1835](https://github.com/huggingface/transformers.js/issues/1835) (open, 2026-10-29)
- **Threads are already off.** The repo sets `env.backends.onnx.wasm.numThreads = 1`. It passes `executionProviders: ["webgpu", "wasm"]` only when the device is `webgpu`. `browserEmbedder()` chooses `webgpu` whenever `navigator.gpu.requestAdapter()` returns an adapter. — [web/lib/embedding.ts:18-44](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/embedding.ts), [web/lib/search-runtime.ts:35-40](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts)
- **ORT drops to one thread outside cross-origin isolation.** When threads are requested without isolation, ORT warns and sets `numThreads = 1`. — local `ort.webgpu.mjs:1707-1717`
- **The bundler emits the asyncify wasm, and the repo deletes it.** `prune-export.ts` removes `_next/static/media/ort-wasm-simd-threaded*.wasm` because "the bundler still emits the 25.6 MB" file while jsDelivr serves the real one. — [web/scripts/prune-export.ts:11-16](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/scripts/prune-export.ts)
- **Next.js alias option.** Next.js Turbopack supports `turbopack.resolveAlias` (like webpack `resolve.alias`) in `next.config`. — [Next.js turbopack config docs](https://github.com/vercel/next.js/blob/canary/docs/01-app/03-api-reference/05-config/01-next-config-js/turbopack.mdx)

### Inferences
- **The change, in `createEmbedder` before `pipeline()`** ([web/lib/embedding.ts:24-26](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/embedding.ts)), browser only, since Node uses onnxruntime-node:
  ```ts
  const v = env.backends.onnx.versions?.web;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${v}/dist/ort-wasm-simd-threaded.mjs`,
    wasm: `https://cdn.jsdelivr.net/npm/onnxruntime-web@${v}/dist/ort-wasm-simd-threaded.wasm`,
  };
  ```
  - Using `versions.web` keeps the glue and wasm on the exact version of the bundled JS.
  - `env.backends.onnx.wasm` is the same object as ORT's `env.wasm`: Transformers.js spreads `ONNX_ENV`, which copies the reference. That is how the repo's existing `numThreads = 1` already takes effect.
  - In `browserEmbedder()` (search-runtime.ts:35-40), always call `createEmbedder({device: "wasm"})` and drop `browserDevice()`. The plain build has no WebGPU execution provider, so the `["webgpu", "wasm"]` path must not be used with it.
  - Same CDN and no hosting change.
  - Gains on the brief's link: −2.85 MB on the wire (about 0.65 s at 4.4 MB/s), about 3x faster inference, about half the first-create time and memory. The bit-identical outputs measured above apply to everyone who runs wasm today.
- **NEEDS MEASUREMENT: users who get WebGPU today.** Browsers with a WebGPU adapter currently embed queries through the WebGPU execution provider, and I could not measure its output here. Dropping WebGPU moves those users onto the wasm result, which is what everyone else already gets. Plan:
  - In Chrome with WebGPU, embed the benchmark queries (the repo's forum benchmark and quality sets) with `device: "webgpu"` and `device: "wasm"`.
  - Record cosine per query and top-10 lecture overlap or rank agreement through `SearchRuntime`.
  - Accept if every top-10 matches, or if the differences are within the noise from native against wasm noted below.
- **Pre-existing mismatch between offline and browser encoders.** All offline scripts embed with `device: "cpu"`, which is onnxruntime-node native. That covers passages and the evaluation scripts. — [web/scripts/embed-search.ts:34,58](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/scripts/embed-search.ts), eval-search.ts:56, check-search-quality.ts:17.
  - Measured on 16 queries, native against wasm query vectors: 5,549 of 6,144 floats differ, max |diff| 7.9e-3, minimum cosine 0.99895.
  - So "identical output" should be judged against today's wasm path. The repo's quality numbers come from native query vectors, not the wasm ones browsers use.
  - Any measurement plan should run queries through onnxruntime-web, for example in Node as `variant-embed.mjs` does.
- **Dropping the WebGPU bundle saves little.** The alias `turbopack.resolveAlias: {"onnxruntime-web/webgpu": "onnxruntime-web/wasm"}` saves about 45 KB raw (about 12 KB brotli; measured file sizes), which is negligible. If used, `wasmPaths` must still be set to the plain files, because Transformers.js would otherwise point the wasm bundle at the asyncify files. It would also make the bundler emit the plain 14.26 MB wasm instead of the 26.86 MB one, and `prune-export.ts` would still delete it. Low value; optional.
- **WebGPU is not worth it for this workload.** Inference is 6.2 ms per query on desktop wasm and is not the bottleneck; downloads are. WebGPU adds an adapter request, device setup and shader compilation, and a numerics change.
- **JSPI is also identical but not needed.** It is bigger than plain and requires `WebAssembly.Suspending`. It exists to pause wasm for asynchronous GPU calls, which CPU-only inference never makes.

### Gaps
- No browser or phone measurements of variant compile and inference times; all numbers are Node desktop.
- I did not verify which WebGPU execution provider kernels the q8 graph's quantised ops use. The WebGPU output difference is unmeasured.
- I did not fetch jsDelivr wire sizes for the JSPI and JSEP variants.

## 3. Model ONNX variants, a smaller query-side variant, graph changes, and q8 compressibility

### Takeaway
At the pinned revision, q8 (`model_quantized.onnx`, byte-identical to `model_int8.onnx`) is the smallest variant at 22.97 MB. q4 (54.6 MB), bnb4 (53.9 MB) and fp16 (45.3 MB) are all larger, and there is no q4f16. So there is no smaller query-side model to use. The graph has only the one output it needs. The only lossless saving is transport compression of about 31 to 33% (measured), which the Hugging Face CDN does not apply.

### Cited Findings
- **Variants at revision `d8c86521100d3556476a063fc2342036d45c106f`** (measured via the HF API on 2026-11-06):
  - `onnx/model.onnx` 90,387,631
  - `model_fp16.onnx` 45,297,886
  - `model_q4.onnx` 54,561,122
  - `model_bnb4.onnx` 53,897,798
  - `model_int8.onnx` 22,972,992 (LFS sha256 `e6aa5e656466…`)
  - `model_quantized.onnx` 22,972,992 (same sha256, so the same bytes)
  - `model_uint8.onnx` 22,972,991 (different sha256 `9295adb7774f…`)
  - Root files: `tokenizer.json` 711,649; `tokenizer_config.json` 1,433; `config.json` 737; `special_tokens_map.json` 695; `vocab.txt` 231,508.
  - — [HF tree API](https://huggingface.co/api/models/Snowflake/snowflake-arctic-embed-xs/tree/d8c86521100d3556476a063fc2342036d45c106f/onnx)
- **Model shape.** `BertModel`, hidden 384, 6 layers, intermediate 1536, vocab 30,522. — local `web/.cache/models/Snowflake/snowflake-arctic-embed-xs/d8c8…/config.json`
- **Measured: q8 compressibility.** 22,972,992 raw; gzip-9 15,808,704 (−31.2%); brotli-5 15,717,981 (−31.6%); brotli-11 15,459,656 (−32.7%). `tokenizer.json`: brotli-11 154,045, and HF served it gzip-encoded at 212,786 bytes (measured).
- **Measured: the HF CDN serves the model uncompressed.** The final model response is `206`, `content-type: application/octet-stream`, `accept-ranges: bytes`, `content-range: bytes 0-0/22972992`, with no `content-encoding`. That matches the brief's 22.97 MB transfer.
- **Measured: the graph's inputs and outputs.** Inputs `input_ids`, `attention_mask`, `token_type_ids`; output `last_hidden_state` only. There are no unused outputs to remove.

### Inferences
- **Why the 4-bit variants are bigger.** The word-embedding table alone is 30,522 × 384 = 11.7M parameters, 46.9 MB in fp32. The about 54 MB size of q4 and bnb4 fits a setup where only MatMul weights are 4-bit and embeddings stay fp32. They are not smaller, so a "smaller query variant" does not exist here.
- **NEEDS MEASUREMENT: uint8 or other variants.** These would change outputs because of different quantisation. Any switch needs the measurement plan above, and none would save bytes anyway.
- **Saving an offline-optimised graph.** ORT applies graph optimisations when it creates the session. Saving a pre-optimised graph would mostly cut session creation, measured at only 45 ms for a repeat create and 206 ms with wasm init on desktop. It is not worth the identity risk. Treat it as NEEDS MEASUREMENT if pursued.
- **IDENTICAL: gzip in transport.** You could store a gzip copy (15.81 MB) on the Cloudflare Worker and decode it with `DecompressionStream` (measured about 110 ms per 20 MiB). The repo's `bytes()` path already does gzip plus SHA-256 checks (search-runtime.ts:83-92). You would then pass the decoded bytes to Transformers.js through `env.fetch` or `env.useCustomCache`/`env.customCache` ([HF env docs](https://huggingface.co/docs/transformers.js/api/env)). On the brief's link this is slower: 15.81 MB at 1.3 MB/s is about 12.2 s, against 22.97 MB at 4 MB/s, about 5.7 s from HF.

### Gaps
- I did not inspect the q4 and bnb4 graphs to confirm the fp32 embedding table; that explanation is inferred from sizes.
- I did not measure whether `uint8` changes rankings, since it is not smaller.

## 4. Serving the model, tokenizer and wasm from the Worker or Vercel: does it remove the 11 lookups, and is it worth it?

### Takeaway
Yes. Pointing `env.remoteHost` and `env.remotePathTemplate` at the Cloudflare Worker, or using `env.localModelPath` with `allowLocalModels = true` and `allowRemoteModels = false`, makes Transformers.js fetch files directly with no 307/302 hops. Some `Range: bytes=0-0` probes would still be sent.

Moving the 23 MB model is slower on the measured link: Cloudflare at 1.3 MB/s against HF at 4 MB/s. Moving the wasm is also slower: Cloudflare 1.3 MB/s against jsDelivr at 4.4 MB/s, and jsDelivr already serves `application/wasm`, brotli and immutable caching.

Cheapest good option: keep the model on HF and the wasm on jsDelivr (plain build). Optionally serve only `config.json`, `tokenizer_config.json` and `tokenizer.json` (about 155 KB brotli) from the Worker through `env.fetch`, to drop most of the redirect hops at no added cost.

### Cited Findings
- **Measured HF redirects (2026-11-06).** Each `huggingface.co/<repo>/resolve/<rev>/<file>` request answers `307` with `location: /api/resolve-cache/models/<repo>/<rev>/<file>?…&etag=…` for `config.json`, `tokenizer_config.json` and `tokenizer.json`. It answers `302` to a signed `us.aws.cdn.hf.co/xet-bridge-us/…` URL for `onnx/model_quantized.onnx`. Redirects carry `cache-control: no-store` and `x-cache: Miss from cloudfront`. One full `tokenizer.json` fetch, including one redirect, took 0.64 s from this machine.
- **Transformers.js 4.3.2 sends probes.** `get_file_metadata` sends a GET with `Range: bytes=0-0` and `cache: "no-store"`. It runs:
  - for tokenizer discovery (`get_tokenizer_files` probes `tokenizer_config.json`);
  - when a response has no `Content-Length` (for example a gzip-encoded one), to size progress;
  - but it returns from the Cache API first if the file is already cached.
  - — local `transformers.web.js:7330-7410`, `:11230-11236`, `:7596-7606`
- **Self-hosting settings are documented.** `env.localModelPath`, `env.allowRemoteModels = false` and `env.backends.onnx.wasm.wasmPaths` for self-hosting — [Transformers.js 4.3.2 README](https://github.com/huggingface/transformers.js/blob/4.3.2/README.md). `remoteHost`, `remotePathTemplate` (default `{model}/resolve/{revision}/`), `fetch`, `useBrowserCache` ("Whether to use Cache API to cache models", default true), `useWasmCache` ("pre-load and cache WASM binaries and the WASM factory (.mjs)", default true when a cache is available), and `cacheKey` (`transformers-cache`) — [HF env docs](https://huggingface.co/docs/transformers.js/api/env)
- **Cloudflare static assets.** Requests to static assets are "free and unlimited". For a `Range` request, a static asset answers `200 OK` with the full file and no `Content-Range`. — [Cloudflare Workers static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- **Cloudflare compression.** The default compressed content types include `application/wasm` but not `application/octet-stream`. The default algorithm on the Free plan is Zstandard. — [Cloudflare compression](https://developers.cloudflare.com/speed/optimization/content/compression/)
- **Repo record of hosting limits.** The data Worker `nptel-seek-data` serves static assets only, with CORS `*`. Cloudflare allows 25 MiB per file — [PROGRESS.md:201,212](/home/vedansh/Desktop/MyProjects/NPTEL-seek/PROGRESS.md). Vercel Hobby gives 100 MB static uploads and 100 GB transfer a month — [PROGRESS.md:230](/home/vedansh/Desktop/MyProjects/NPTEL-seek/PROGRESS.md) (repo record, not rechecked against Vercel's docs). The repo's own deploy budget is 95 MB total and 25 MiB per file — [web/scripts/prune-export.ts:9](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/scripts/prune-export.ts)
- **The 25 MiB limit and asyncify.** The asyncify wasm (25.6 MiB) is over Cloudflare's 25 MiB per-file limit, which was reported upstream — [transformers.js#1521](https://github.com/huggingface/transformers.js/issues/1521). The plain wasm (13.6 MiB) and the model (21.9 MiB) fit.
- **How caching works now.** Transformers.js stores fetched model files in Cache API `transformers-cache`, keyed by URL. It fetches the wasm into an ArrayBuffer and sets `ONNX_ENV.wasm.wasmBinary`, which disables the Emscripten `instantiateStreaming` path. The glue calls `instantiateStreaming` only when `wasmBinary` is unset. — local `transformers.web.js:7209-7230`, `:8652-8701`; `ort-wasm-simd-threaded.mjs`
- **V8's wasm code cache needs streaming.** It works only for `compileStreaming` and `instantiateStreaming`, for modules of at least 128 kB, writes code after TurboFan finishes, is keyed by URL, and requires `application/wasm` — [V8 code caching](https://v8.dev/blog/wasm-code-caching). Chrome caches only TurboFan code — [V8 dynamic tiering](https://v8.dev/blog/wasm-dynamic-tiering). A wrong MIME type makes `instantiateStreaming` reject — [MDN](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/instantiateStreaming_static)
- **Measured compile cost, first compile only.** Later compiles of the same bytes hit V8's in-process cache.

| Mode (Node 24 V8) | plain | jspi | asyncify | jsep |
|---|---|---|---|---|
| Default (lazy) | 17 ms | 21 ms | 29 ms | 33 ms |
| Eager Liftoff, 1 thread | 418 ms | 518 ms | 777 ms | 821 ms |
| Eager TurboFan, 16 threads | 4.9 s | 5.5 s | 37.1 s | 39.2 s |
| Eager TurboFan, 1 thread | 22.2 s | 24.8 s | 87.6 s | 86.8 s |

### Inferences
- **What a second visit costs today.** Model, tokenizer and wasm come from the Cache API with no network and no probes. The wasm is still compiled from an ArrayBuffer on every visit, with no V8 code cache.
- **IDENTICAL: `env.useWasmCache = false`.** ORT would then stream the plain wasm from jsDelivr (correct MIME type, immutable) and allow V8 code caching. Expect only small savings, because lazy compile of the plain module is about 17 ms on desktop. It is optional: measure first, because HTTP-cache eviction differs from the Cache API.
- **How to choose a host.** Measure time-to-ready from real links (jsDelivr sends `timing-allow-origin: *`; Resource Timing works for it) and keep the fastest free host. With the brief's speeds:
  - model on HF: about 5.7 s;
  - model on Cloudflare: about 17.7 s raw or about 12.2 s pre-gzipped;
  - plain wasm on jsDelivr: about 0.6 s;
  - plain wasm on Cloudflare: about 1.8 s even at brotli-11's 2.31 MB.
- **Vercel adds a quota risk.** Each cold hybrid user would add about 23 MB against the 100 GB a month, about 4,300 cold loads.
- **Remaining probes on Cloudflare.** If tokenizer files move to Cloudflare static assets, Transformers.js range probes would get full `200` bodies (Cloudflare ignores `Range`). The code cancels the body, but bytes may already be in flight. Prefer passing the tokenizer and config bytes through `env.fetch`, which removes redirects and probes without a host change.

### Gaps
- I did not measure Vercel's CDN speed for large files.
- I did not count the 11 requests in a real browser trace. The breakdown above comes from source plus curl.
- No phone compile or session measurements.
- Custom minimal ORT builds were skipped at the coordinator's request. Known so far:
  - A minimal build needs `.ort`-format models — [ORT build for web](https://onnxruntime.ai/docs/build/web.html), [ORT custom build](https://onnxruntime.ai/docs/build/custom.html).
  - The maintainer calls it a "significantly dropped" size but a "complicated process" — [transformers.js#1521](https://github.com/huggingface/transformers.js/issues/1521).
  - No published wasm size for a reduced BERT build was found.
  - The upside is capped at the plain build's 2.70 MB on the wire, about 0.6 s at 4.4 MB/s.
