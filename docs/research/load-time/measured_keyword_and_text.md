# Measured keyword index and passage text load costs (NPTEL Seek, 6 Nov 2026)

All numbers come from the published files in `data/goal1/search-merged/` (read only) and the live data host. Each one is labelled **measured** or **estimated**, with the script or command that produced it. Scripts and raw outputs are in the scratch folder `/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/` (abbreviated `S/` below). Every script runs with `web/` as the working directory under `choom -n 800 --` on Node 24.10.0 and an i7-12650H laptop. Only the dev split was used: 215 queries from `web/eval/benchmark.txt` (13 of them out of scope) and 67 from `web/eval/benchmark-forum.jsonl`, 282 in all, split by `parseBenchmark` and `parseForumBenchmark`. No test-split query was ranked or scored.

Scope was cut by the coordinator partway through. Browser profiling on production, the prototype reader, and bucket counts other than 1,024 and 4,096 were skipped. The 256 and 16,384 manifest-size estimates below are arithmetic only.

## 1. What is in the keyword index and metadata, part by part

### Takeaway
The 12.41 MB download is almost all postings. The unpacked index is 25.26 MB: 23.59 MB of document-gap and term-frequency varints, plus two 0.84 MB per-passage arrays. There are no positions. One of those arrays, the lecture of each passage, can be rebuilt exactly from 7,471 counts. In the 2.37 MB metadata JSON, the parts that can be rebuilt or shortened are byte offsets (0.55 MB) and repeated JSON keys (0.28 MB).

### Cited Findings
- **Layout, read from code.** The index file is `[Uint16 lectureOf × N][Uint16 length × N][postings]`, with N = 418,974 passages. Each term's postings are `(doc gap, tf)` pairs as LEB128 varints, in sorted term order. There are no positions. The metadata is one JSON object `{courses, lectures, terms, df, offsets, vocabulary}`, gzip level 9, stored as `.bin` — [search-artifacts.ts `buildArtifacts`, lines 84–153](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/scripts/search-artifacts.ts); [search.ts `encodePostings`, `KeywordIndex`, `keywordIndex`](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search.ts)
- **Measured, whole files:** the index is 12,406,512 B stored and 25,261,124 B unpacked. The metadata is 677,575 B stored and 2,369,602 B unpacked — [S/layout.ts → S/layout.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/layout.ts)
- **Measured, `lectureOf`:** 837,948 B raw, 17 KB as gzip -9 on its own. Lecture numbers rise by exactly 0 or 1 from one passage to the next (7,470 steps), so the array can be rebuilt exactly from 7,471 per-lecture passage counts: 7,512 B as varints, 6,190 B gzip — [S/layout.ts](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/layout.ts), [S/struct.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/struct.ts)
- **Measured, document lengths:** 837,948 B raw, 356,942 B gzip on their own. Mean 38.1 tokens, maximum 2,321, and only 18 values are over 255. Entropy is 5.46 bits per value, a bound of about 286 KB. As varints they are 419,079 B raw and 287,100 B gzip — [S/layout.ts](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/layout.ts), [S/struct.ts](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/struct.ts)
- **Measured, postings:** 23,585,228 B raw, 12,032 KB gzip on their own. There are 64,551 terms and 11,111,090 pairs.
  - Doc-gap varints take 12,474,138 B, or 8,549,116 B gzipped alone.
  - Term frequencies take exactly 1 byte per posting (no tf is 128 or more): 11,111,090 B, or 2,118,707 B gzipped alone. 73.3% of term frequencies are 1.
  - Measured with [S/layout.ts](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/layout.ts)
- **Measured, skew:** the largest 1% of terms (646) hold 16.53 MB, or 70%, of postings bytes. The largest 10% hold 22.87 MB (97%).
  - The 235 terms with df ≥ 10,000 hold 11.39 MB.
  - The 32,160 terms with df = 1 hold 126 KB.
  - The largest list, for "now", is 243,801 B.
  - Measured with [S/layout.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/layout.ts)
- **Measured, metadata fields** (JSON bytes / gzip -9 of that field alone):

  | Field | Entries | JSON bytes | gzip -9 alone |
  | --- | --- | --- | --- |
  | courses | 161 | 10 KB | 3 KB |
  | lectures | 7,471 | 757 KB | 188 KB |
  | terms | 64,551 | 610 KB | 195 KB |
  | df | 64,551 | 149 KB | 42 KB |
  | offsets | 64,552 | 546 KB | 158 KB |
  | vocabulary | 18,690 | 298 KB | 90 KB |

  - Inside `lectures`, the repeated JSON keys cost 283,895 B.
  - Titles are 308 KB (80 KB gzip).
  - YouTube IDs are 105 KB (69 KB gzip). They are random, so 82,181 B of concatenated IDs still gzip to 61,900 B.
  - 7,146 of the 18,690 vocabulary words are also index terms.
  - Measured with [S/layout.ts](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/layout.ts), [S/partition.json core](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/partition.ts)
- **Read from code, the vocabulary:** it holds surface words (not stems) with their passage counts, filtered at build time to df ≥ 10, `/^[a-z]+$/` and length ≥ 3. `Speller` filters on the same conditions again, which does nothing — [search-artifacts.ts lines 116 and 124](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/scripts/search-artifacts.ts), [query.ts `Speller`, line 60](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/query.ts)

### Inferences
- `offsets` can be dropped. It equals the running sum of per-term list lengths, and those can be found by decoding df pairs per term. All lists decode in about 53 ms in JS (measured, see section 3).
- `lectureOf` can be replaced by window counts. Both changes are lossless for `catalog` and `rankLectures`, which only use per-lecture first passage and passage count.
- Splitting term frequencies from gaps helps because the tf stream is mostly the byte 0x01.

### Gaps
- This measures bytes only. How much each part costs in memory inside the browser was not measured.

## 2. CPU time of cold initialization, with no network

### Takeaway
In Node, the whole `SearchRuntime.initialize` takes about 0.27 s of CPU with every file already in memory. Gunzipping the index through `DecompressionStream` is the largest step, at 0.17 s. Production keyword-ready time is 10–69 s, so on this laptop decoding is under 3% of it, and the time goes to network transfer and round trips. A phone CPU was not measured.

### Cited Findings
- **Measured, Node 24.10.0, 7 fresh processes per step, medians in ms** — [S/cpu.ts → S/cpu.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/cpu.ts):

  | Step | Cold median (min–max) | Warm median |
  | --- | --- | --- |
  | SHA-256 of index (12.4 MB) | 13.2 (12.6–13.6) | 8.3 |
  | SHA-256 of metadata | 1.4 | 0.7 |
  | gunzip index, `DecompressionStream` (runtime path) | 172.3 (167–186) | 124.8 |
  | gunzip index, `zlib.gunzipSync` (reference) | 91.8 | 88.3 |
  | gunzip metadata, `DecompressionStream` | 11.2 | 12.0 |
  | `TextDecoder` + `JSON.parse` of metadata (2.37 MB) | 14.9 | 9.6 |
  | `keywordIndex` | 8.7 | 8.0 |
  | `catalog` | 54.8 | 24.8 |
  | `new Speller` | 1.3 | 1.7 |
  | Discovery: SHA-256 + gunzip + parse | 7.0 | 9.9 |
  | Sparse: SHA-256 + gunzip of two files | 20.1 | 22.0 |
  | Sparse: parse metadata | 2.5 | 2.4 |
  | `decodeSparse` | 29.4 | 34.5 |
  | **`SearchRuntime.initialize` total, in-memory fetcher** | **273.0** (271–290) | **266.7** |

- **Measured, from the production record:** keyword-ready took 10–69 s, at about 1.3 MB/s from Cloudflare — [PROGRESS.md session log, 5 Nov 23:10](/home/vedansh/Desktop/MyProjects/NPTEL-seek/PROGRESS.md)
- **Measured, with curl on this laptop, 6 Nov:** each small request to the data Worker took 0.39–0.73 s to first byte on a reused HTTP/2 connection. The median was about 0.47 s over IPv4 and about 0.62 s over IPv6, 8 requests each. The connection's first request, including TLS, took 1.0–3.7 s. Served from Cloudflare colo SIN, location IN.
  - For comparison, `cloudflare.com/cdn-cgi/trace` took 0.06 s and Vercel 0.056 s on reused connections.
  - Ping to the Worker hostname averaged 296 ms with 40% packet loss in one 5-packet run. Ping to 1.1.1.1 averaged 44 ms with no loss.
  - Commands: `curl -w "%{time_starttransfer}"` with 8 URLs on one connection, `/cdn-cgi/trace`, `ping`.
  - This network may differ from the one the user measured on.

### Inferences
- **Estimated:** removing all decode work would save at most about 0.3 s on this laptop. A 4–5× slower phone would be about 1–1.5 s (estimate, not measured).
- The bulk transfer (15.4 MB stored at about 1.3 MB/s is about 12 s, estimated) and the serial request chain (section 6) dominate.
- Switching to `zlib`-speed gunzip, or skipping the SHA-256 of the immutable `.bin` files, saves tens of ms. That is not material.

### Gaps
- Browser and phone CPU profiling on production was skipped at the coordinator's request.
- How much of keyword-ready is CPU in Chrome has not been measured. Node's `DecompressionStream` and V8 timings stand in for it.

## 3. Lossless compression of the startup files

### Takeaway
Changing the codec alone gives Brotli 11 −13% on the startup set: 15.38 MB to 13.40 MB, measured. The best result combines a lossless layout rewrite with Brotli 11, measured on the index and metadata:
- Window counts, varint lengths, the gap stream and the tf stream as one file: 9.93 MB against today's 12.41 MB (−20%).
- Metadata as columns: 0.37 MB against 0.68 MB (−45%).

But Chrome's `DecompressionStream` cannot decode Brotli or Zstandard. Getting those bytes needs host-side `Content-Encoding`, which is unverified on Workers static assets, or a decoder shipped with the page.

### Cited Findings
- **Measured, compressed bytes** of the unpacked files. "Stored" is today's zlib level-9 gzip. Brotli uses quality 11 and lgwin 24. Zstandard uses the CLI, `-19`. Source: [S/compress.ts startup → S/compress-startup.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/compress.ts)

  | File | Unpacked | Stored gzip | gzip -9 CLI | Brotli 11 | zstd 19 | zstd 22 --long | xz -9 |
  | --- | --- | --- | --- | --- | --- | --- | --- |
  | keyword index | 25,261,124 | 12,406,512 | 12,623,152 | **10,782,712** | 11,538,276 | 11,565,945 | 11,091,424 |
  | keyword metadata | 2,369,602 | 677,575 | 679,594 | **504,754** | 534,668 | 534,663 | 492,448 |
  | sparse index | 3,494,457 | 2,008,745 | 2,032,446 | **1,864,532** | 1,932,770 | 1,932,951 | 1,904,556 |
  | sparse metadata | 471,054 | 177,675 | 179,004 | **154,992** | 159,269 | 159,270 | 155,548 |
  | title list (discovery) | 770,178 | 109,597 | 110,139 | **88,228** | 94,967 | 94,872 | 94,156 |
  | 4 manifests, as published | 74,490 | (served zstd, about 19.9 KB) | 20,910 | 16,177 | 17,099 | 17,094 | 17,240 |
  | **Sum of the five `.bin` files** | 32,366,415 | **15,380,104** | 15,624,335 | **13,395,218** | 14,259,950 | — | 13,738,132 |

  Brotli with a large window (lgwin 30) on the index gave 10,790,302 B, no better than lgwin 24.
- **Measured, decode time in Node, median of 5, keyword index:** gzip 88 ms, Brotli 190 ms, zstd 19 45 ms, zstd 22 long 78 ms, xz 489 ms (CLI). Metadata: 6.3 / 7.0 / 4.5 / 3.9 / 36 ms — [S/compress-startup.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/compress.ts)
- **Measured, structure-aware rewrites of the index** — [S/struct.ts → S/struct.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/struct.ts):

  | Variant, one file | Raw | gzip -9 | Brotli 11 | zstd 19 |
  | --- | --- | --- | --- | --- |
  | Current | 25,261,124 | 12,406,512 | 10,782,712 | 11,603,766 |
  | A: window counts, u16 lengths, gap varints, then tf bytes | 24,430,688 | 11,034,076 | 9,988,415 | 10,685,841 |
  | **B: as A, tf−1 and varint lengths** | 24,011,819 | **10,963,459** (−11.6%) | **9,930,597** (−20.0%) | 10,389,512 |
  | C: B with Stream VByte gaps | 26,347,760 | 11,062,031 | 10,023,854 | 10,459,163 |
  | D: B with 128-gap bit packing | 24,932,059 | 12,550,340 | 11,459,994 | 12,047,257 |

  Stream VByte and bit packing compress worse than varints under every codec.
- **Measured, structure-aware rewrites of the other files** — same script:
  - Metadata as columns:
    - The lecture table becomes per-course counts, newline lessons and titles, and concatenated YouTube IDs.
    - Terms are newline-joined, df becomes varints, and offsets are dropped.
    - The vocabulary becomes newline words plus varint counts.
    - Result, "meta F": 1,139,714 B raw, **447,929 gzip (−34%), 372,157 Brotli (−45%)**, 392,522 zstd.
    - Keeping per-term byte lengths instead of dropping offsets gives 493,121 / 414,094.
  - Index B and metadata F as one file: 11,412,048 gzip and 10,307,078 Brotli, against 13,084,087 for today's two files (−12.8% and −21.2%).
  - Sparse metadata with IDF as float32 binary: 179,450 gzip, 149,776 Brotli, so almost no gain. `decodeSparse` already turns IDF into `Float32Array`, and all 30,522 values round-trip exactly.
  - The title list as columns (course table, tab-separated rows, no constant `reason`, no repeated course title): 94,026 gzip, 79,963 Brotli, against 109,597.
- **Measured, JS decode of all 11.1 M postings, median of 5:**
  - Current interleaved varints: 53 ms. Gap stream plus tf stream: 62 ms. Stream VByte: 74 ms. Bit packed: 70 ms.
  - Whole-file decode of index B: gunzip 68 ms, Brotli 142 ms (Node zlib).
  - Source: [S/struct.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/struct.ts)
- **Browser decoders:** per MDN browser-compat-data, `DecompressionStream` "brotli" is not supported in Chrome (implementation tracked as crbug 463397980). It is in Firefox 147 and Safari 18.4. "zstd" is supported in neither Chrome nor Safari, and is behind a flag in Firefox 138. "gzip" has worked in Chrome since 80 — [MDN BCD api/DecompressionStream.json](https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/DecompressionStream.json), [MDN DecompressionStream()](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream/DecompressionStream)
- **Measured, on the wire from the data host:**
  - `.bin` files are served exactly as stored, as `application/octet-stream`, `max-age=31536000, immutable`, with no `Content-Encoding`.
  - `.json` files are compressed by Cloudflare on the fly. With `Accept-Encoding: zstd`, manifest.json was 10,611 B and dense-manifest 8,576 B, close to local `zstd -3` (10,561 and 8,578 B). Brotli was 10,333 B, close to local quality 4 (10,301 B). Gzip was 11,424 B.
  - At those on-the-fly levels the index would be 12,610,629 B (zstd 3) or 12,054,316 B (Brotli 4). That is no real gain over the stored gzip -9.
  - Commands: `curl -D -` with each `Accept-Encoding`, then local `zstd -N`, `gzip -6` and Node Brotli on the raw files.
- **Not resolved:** whether Workers static assets can serve a precompressed Brotli file with `Content-Encoding: br`. Community threads report garbled or uncompressed results, with no clear resolution — [answeroverflow thread](https://www.answeroverflow.com/m/1424150724312567881), [Eleventy on Workers post](https://11ty-v3.pages.dev/blog/2026/02/21/precompressed-html-at-the-edge-eleventy-meets-cloudflare-workers)

### Inferences
- **Estimated:** with today's gzip path (works in every browser, no new decoder), layout B plus metadata F saves about 1.67 MB of 13.08 MB: 11.41 MB in one file. Adding sparse and the title list unchanged gives about 13.71 MB against 15.38 MB.
- **Estimated:** with Brotli the same layout gives about 10.31 MB for index plus metadata.
  - That is only usable if the host serves it with `Content-Encoding: br`, which is unverified.
  - Otherwise a JS or WASM Brotli decoder must ship with the page. Its size was not measured, and it would decode more slowly than the 142 ms measured with native code.
- xz and zstd 22 give nothing usable in a browser.
- The codec matters less than splitting the index (section 4): today every visitor downloads all 12.4 MB, while one query needs tens of KB.

### Gaps
- Sizes of a WASM or JS Brotli or Zstandard decoder were not measured, nor their browser decode speed.
- Whether Workers static assets serve precompressed files was not tested, since nothing may be deployed.
- Elias–Fano and interpolative coding were not tried.

## 4. Term-partitioned buckets: startup core and per-query fetch (dev split, 1,024 and 4,096 buckets)

### Takeaway
Hashing terms into 1,024 or 4,096 gzip files makes the stored total slightly larger: 12.77 MB and 12.92 MB against today's 12.41 MB. But a dev query then fetches about 62 KB or about 27 KB at the median and at most 371 KB or 278 KB, in 3 files at the median and 12 at most.

The core that must still load for identical results is about 0.51 MB gzip without a term dictionary, or 0.74 MB with one. Adding the sparse vocabulary and IDF, the title list and the manifests, keyword-ready drops from about 15.4 MB to roughly 0.9–1.1 MB (estimated as a sum of measured parts).

### Cited Findings
- **Measured, dev queries:** 282, from real `planQuery` with the real `Speller` and `analyze`. Terms were captured from the real `rankLectures` by recording each `df` and `postings` call.
  - Index terms read per query: median 3, p95 8, maximum 12.
  - Raw postings per query: median 33.8 KB, p95 241 KB, maximum 529 KB. The heaviest is "Why mini batch size is better than one single "batch"…".
  - Source: [S/partition.ts → S/partition.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/partition.ts)
- **Measured, bucket files.** The term is hashed with FNV-1a. Each file holds the bucket's term strings, df and byte lengths, then the unchanged varint postings, compressed with gzip -9 per file. Per-query numbers are cold-cache.
  - **Design B** keeps a term-and-df dictionary in the core, so a query needs one round trip.
  - **Design A** keeps df only in buckets. The `Speller` then needs its buckets first, so 80 of 282 queries need a second round trip.
  - Source: [S/partition.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/partition.ts)

  | Buckets | Total gzip | Median / largest file | Per query, median | p95 | Max | Files per query (median / p95 / max) |
  | --- | --- | --- | --- | --- | --- | --- |
  | 1,024 | 12,765,238 | 7.9 KB / 89.4 KB | 61.7 KB (B), 62.4 KB (A) | 202 KB | 371 KB | 3 / 8 / 12 |
  | 4,096 | 12,918,142 | 0.9 KB / 76.8 KB | 26.6 KB (B), 27.1 KB (A) | 119 KB | 278 KB | 3 / 8 / 12 |
  | One file per term (lower bound; 64,551 files exceeds the 20,000 limit) | — | — | 16.1 KB | 104 KB | 214 KB | — |

- **Measured, cumulative bytes over a session.** Design B, median over 50 random orders of the 282 dev queries:
  - 1,024 buckets: 0.06 MB after 1 query, 0.70 MB after 10, 2.79 MB after 50, 4.51 MB after 100, 7.63 MB after all 282.
  - 4,096 buckets: 0.03, 0.37, 1.55, 2.54 and 4.76 MB.
  - Today the 12.41 MB index is paid in full before the first query — [S/partition.json `session`](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/partition.ts)
- **Measured, startup core needed for identical keyword results**, gzip -9 / Brotli 11 per part — [S/partition.json `core`](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/partition.ts):

  | Part | gzip -9 | Brotli 11 |
  | --- | --- | --- |
  | Courses JSON | 2.8 KB | 2.2 KB |
  | Per-course lecture counts | 0.2 KB | 0.2 KB |
  | Lessons | 0.7 KB | 0.6 KB |
  | Lecture titles | 78.5 KB | 64.1 KB |
  | YouTube IDs | 61.9 KB | 61.7 KB |
  | Passage lengths as varints | 287.1 KB | 266.8 KB |
  | Lecture window counts | 6.2 KB | 5.7 KB |
  | Speller words | 52.6 KB | 44.3 KB |
  | Speller counts | 22.1 KB | 21.4 KB |
  | **Total without dictionary** | **512.0 KB** | **467.0 KB** |
  | Optional term dictionary (188.0 / 148.4) + df (37.5 / 32.8) | | |
  | **Total with dictionary** | **737.5 KB** | **648.2 KB** |

  - The bucket table adds 8 bytes of hash prefix plus about 3 bytes of size per file (estimated): about 11 KB for 1,024 buckets and 45 KB for 4,096. With full SHA-256 it would be 36 KB and 143 KB.
- **Measured, sparse index by token.** It has 30,522 WordPiece tokens, 14,902 with postings, and 1,120,650 postings. Wordpiece tokens per matched dev query: median 4, maximum 21.
  - 256 buckets: 2.26 MB in total; per query median 40.2 KB, p95 142 KB, maximum 203 KB.
  - 1,024 buckets: 2.32 MB in total; per query median 12.8 KB, p95 47.7 KB, maximum 65.0 KB, median 4 files.
  - Sparse core, needed for WordPiece tokenization and IDF: vocabulary 109.8 KB gzip (91.8 KB Brotli), IDF as float32 68.7 KB (57.3 KB), per-token counts 17.4 KB.
  - Source: [S/partition.json `sparse`](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/partition.ts)
- **Why results stay identical, read from code:**
  - `features` reads only `index.count`, `index.df(token)`, `index.postings(token)`, `index.lengths[id]` and `index.averageLength`.
  - `catalog` reads `index.count`, `index.lectureOf` and the metadata `lectures` and `courses`.
  - `rankLectures` adds per-lecture `first` and `windows`, titles and course terms, and the sparse index.
  - `Speller` reads the vocabulary and the exact `df(canon(word))`.
  - `sparseMatches` reads the vocabulary and IDF, plus postings only for the WordPiece tokens of each variant's text.
  - So identical bytes for every term a query touches, plus the core above, give identical output.
  - Code: [rank.ts `features`, `catalog`, `rankLectures`](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/rank.ts), [query.ts `Speller`, `planQuery`](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/query.ts), [sparse.ts `sparseMatches`](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/sparse.ts)
- **Measured:** in 5 of 282 dev queries, the `Speller` looks up a term that the ranker never reads — [S/partition.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/partition.ts)

### Inferences
- **Estimated keyword-ready download with buckets:** core 0.51–0.74 MB, sparse core about 0.19 MB, title list 0.11 MB, manifests and bucket table 0.03–0.06 MB, about 0.85–1.1 MB in all, against 15.4 MB today.
- Each search then adds about 27–62 KB of postings plus 13–40 KB of sparse postings at the median, in one extra parallel round trip. The text fetch (section 5) follows after ranking.
- **Design B (dictionary in the core)** costs about 225 KB more at startup. It avoids a second serial round trip on 28% of dev queries (80 of 282). At about 0.5 s per round trip on this link (section 2), B is probably the better trade, but that is not measured.
- **4,096 buckets** gives about half the per-query bytes of 1,024, for 0.15 MB more total and a 34 KB larger bucket table.
- **File count:** 4,096 buckets plus 7,471 per-lecture text files plus a few others is about 11,600 files, under 20,000. 16,384 buckets with per-lecture text would not fit (estimate).
- **Lengths are the biggest piece of the core** (287 KB). They cannot be split by term without being duplicated into the postings.
- **The speller's smallest exact form is 76.5 KB gzip or 65.9 KB Brotli**, against 90 KB as a JSON field (struct.json). It needs the exact df of each query word's canonical form: from the core dictionary in design B, or from that word's bucket in design A.
- **Partitioning cannot be done by first letter for the speller:** a word longer than 5 letters may be corrected to a candidate with a different first letter when the distance is 1 ([query.ts line 77](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/query.ts)).
- To keep the first search identical, the sparse data must be present before it runs: its keyword weight is 0.5 (`SPARSE_WEIGHTS`). So sparse must load with the core or per query, not in the background.

### Gaps
- The prototype reader that checks byte-identical `rankLectures` output was written but not run, at the coordinator's request.
- Async orchestration is untested. Design A needs the speller's buckets before `planQuery`, which today is synchronous.
- The 256 and 16,384 bucket counts were not run for keyword postings, and neither were range or size-balanced blocks.
- Per-query bytes for Brotli buckets were not measured.
- Real per-request latency on phones and Indian carriers was not measured.

## 5. Passage text per search: per-course against per-lecture files, and wasted fields

### Takeaway
A keyword dev search opens 10 lectures in a median of 5 courses. With today's per-course files that costs a median 1.17 MB, p95 2.16 MB and at most 2.81 MB, for 30 passages of about 266 characters each.

Per-lecture files would cut this to a median 62 KB (max 106 KB) in 10 files. Total size grows 15%, from 38.60 to 44.35 MB, in 7,471 files. A leaner columnar record brings the per-lecture total back to 38.50 MB.

In every record, `id` can be rebuilt exactly and `end` is never read by the page.

### Cited Findings
- **Read from code:** `search` takes the top 10 lectures and calls `moment` for the best passage and up to 2 more of each. `moment` downloads and parses the whole course shard — [search-runtime.ts `search` and `moment`](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts)
  - The page uses `start` (`Math.floor` for the YouTube `t=` and the timestamp) and `snippet`.
  - It uses `id` only as a React key. It never reads `end`, which is only checked by `scripts/report-search.ts`.
  - Code: [search-screen.tsx lines 38, 373–377, 492–500](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/components/search-screen.tsx); `grep -rn '\.end\b' web/components web/lib web/app web/qa web/scripts`.
- **Measured, keyword mode, 282 dev queries, cold cache:** each query opened median 10 and maximum 10 lectures, median 5 and maximum 10 courses, and median 30 passages — [S/text.ts → S/text.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/text.ts)
- **Measured, bytes per search,** each file gzip -9 separately — [S/text.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/text.ts):

  | Unit and record format | Files | Total | Per search, median | p95 | Max | Files per search |
  | --- | --- | --- | --- | --- | --- | --- |
  | Per course, as published | 161 | 38.60 MB | 1,171 KB | 2,164 KB | 2,805 KB | 5 / 10 |
  | Per course, JSON without `id` | 161 | 35.95 MB | 1,093 KB | 2,020 KB | 2,613 KB | 5 / 10 |
  | Per course, JSON without `id` and `end` | 161 | 34.14 MB | 1,042 KB | 1,918 KB | 2,484 KB | 5 / 10 |
  | Per course, columnar (start ms deltas as varints + newline-joined snippets) | 161 | 32.36 MB | 989 KB | 1,820 KB | 2,354 KB | 5 / 10 |
  | Per lecture, current JSON | 7,471 | 44.35 MB | 62 KB | 83 KB | 106 KB | 10 / 10 |
  | Per lecture, JSON without `id` and `end` | 7,471 | 39.95 MB | 55 KB | 74 KB | 95 KB | 10 / 10 |
  | Per lecture, columnar | 7,471 | 38.50 MB | 53 KB | 71 KB | 92 KB | 10 / 10 |

- **Measured, record fields:**
  - `id` equals `en-{course}-{lesson}-{round(start×1000)}` in 418,974 of 418,974 records.
  - Every `start` is exact to the millisecond.
  - `end` equals the next `start` in the same lecture for 398,664 of 411,503 pairs (96.9%).
  - Approximate JSON bytes per field: `id` 12.67 MB, `start` 6.49 MB, `end` 5.67 MB, `snippet` 117.80 MB, of 143.45 MB.
  - Snippets average 266 characters (at most 280). 348,755 end in "…". None contains a newline.
  - Source: [S/text.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/text.ts)
- **Measured, all 161 shards today:** 38.6 MB stored, 143.45 MB unpacked — [manifest.json](/home/vedansh/Desktop/MyProjects/NPTEL-seek/data/goal1/search-merged/manifest.json), [PROGRESS.md](/home/vedansh/Desktop/MyProjects/NPTEL-seek/PROGRESS.md)

### Inferences
- **Per-lecture files cut text per search by about 19×** at the median (1,171 to 62 KB). That is about 0.9 s less at 1.3 MB/s (estimated). The trade is 10 parallel requests instead of 5, and 7,471 files, well under the 20,000 limit.
- **The columnar record recovers the per-file compression loss** (38.50 MB against 38.60 MB today) and makes each search 53 KB. To be exact it needs the passage's lecture and position, which the core already has from window counts. The 418,974 IDs can then be rebuilt.
- `end` is unused by the page, but it is also cheap: 0.08 MB of 32.44 MB when kept as a delta from the next start. Dropping it changes the artifact check in `report-search.ts`, not search.
- A per-passage unit would be smaller still, but 418,974 files breaks the limit. Blocks of 32 or 64 passages were planned but cut for time.

### Gaps
- Brotli for the text files was not run, and neither were blocks of K passages.
- Whether HTTP/2 handles 10 small parallel requests better than 5 large ones on this high-latency link was not measured. At about 0.5 s per round trip, both are one serial step after ranking.
- HTTP Range requests on Workers static assets were not tested.

## 6. Other waste at startup

### Takeaway
Keyword-ready waits on 8 serial request stages. On this link each costs about 0.5 s to first byte (measured), so about 3–5 s of keyword-ready is round trips, not bytes (estimated). Among those stages:
- A request for a question manifest that always returns 404.
- A 26.6 KB dense manifest that keyword mode does not need.
- A sparse download that starts only after the 12.4 MB index has finished.

Every load also revalidates the manifests, so a warm reload pays the same chain.

### Cited Findings
- **Read from code, the order of `initialize`:**
  1. `manifest.json`
  2. metadata and index, in parallel
  3. `dense-manifest.json`
  4. `discovery-manifest.json`
  5. discovery data
  6. `questions-manifest.json`
  7. `sparse-manifest.json`
  8. sparse metadata and index, in parallel

  The worker posts `ready` only after all of them — [search-runtime.ts lines 98–151](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-runtime.ts), [search-worker.ts](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/search-worker.ts)
- **Measured, curl:**
  - `questions-manifest.json` returned 0 bytes after about 0.96 s on a reused connection. The status code was not printed. PROGRESS.md records it as the only 404 on production, because the question index is unpublished ([PROGRESS.md](/home/vedansh/Desktop/MyProjects/NPTEL-seek/PROGRESS.md)).
  - `manifest.json` and `dense-manifest.json` are sent `max-age=0, must-revalidate`, so they are revalidated on every load.
- **Measured:** `dense-manifest.json` is 26,603 B pretty-printed (8,576 B zstd on the wire, 18,939 B minified). Keyword mode reads only `denseAvailable` from it. Its 768 int4 range floats, written to 17 digits, are used only by hybrid. `manifest.json` is 46,693 B pretty-printed (10,611 B on the wire); minified it is 35,936 B (9,083 B zstd 19) — [S/compress-startup.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/compress.ts)
- **Read from code:** the sparse index (2.19 MB stored) is needed for the first keyword search, because its keyword weight is 0.5. It is fetched only after the index and four other serial stages — [rank.ts `SPARSE_WEIGHTS`](/home/vedansh/Desktop/MyProjects/NPTEL-seek/web/lib/rank.ts)
- **Measured, data that can be rebuilt or is duplicated:**
  - `offsets`: 158 KB gzip.
  - `lectureOf`: 17 KB gzip, replaceable by 6 KB of counts.
  - Lecture JSON keys: 284 KB raw.
  - In the title list, `reason` is the same constant in 3,597 of 3,597 rows. The course title repeats per row although each of the 87 courses has one title. Every `id` can be rebuilt. Rewritten: 94 KB gzip against 110 KB.
  - Source: [S/layout.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/layout.ts), [S/struct.json](/tmp/claude-1000/-home-vedansh-Desktop-MyProjects-NPTEL-seek/e02f11b1-1fcd-4ee8-9f80-7bbac46c1b1a/scratchpad/opt-measure/keyword/struct.ts)
- **Measured, page scripts.** `web/out/index.html` references:
  - 7 JS chunks: 199 KB on the wire from Vercel, 609 KB unpacked; the two React chunks are 73 KB and 51 KB.
  - 1 CSS file: 6 KB.
  - 5 preloaded woff2 fonts: 52.5 KB.
  - The HTML itself: 2.7 KB.
  - In all, 255 KB on the wire. The worker chunk adds 20 KB.
  - The 540 KB chunk (156 KB on the wire) that holds onnxruntime and transformers is not referenced from `index.html`. It comes only through the hybrid dynamic import in `browserEmbedder`.
  - Commands: `curl -w %{size_download}` with `Accept-Encoding: br, gzip` against https://nptel-seek.vercel.app/, and grep over `web/out`.

### Inferences
- **Fetch all startup files in one parallel stage** after `manifest.json`, or inline the small manifests into `manifest.json`. That removes 5–6 serial stages: about 3 s at 0.5 s each on this link (estimated).
- **Drop the question-manifest request** while questions are unpublished: one round trip.
- **Move the hybrid range floats** out of keyword startup. A boolean in `manifest.json` is enough for `denseAvailable`.
- **Start the sparse download in parallel** with the index rather than after it. That removes idle time, not bytes.
- **Warm reloads:** keyword-ready on a warm reload still pays the manifest revalidations and the serial chain. The immutable `.bin` files should come from cache. Not measured in a browser.
- **The page scripts** (0.26 MB) are about 2% of the keyword-ready download. The text and index changes in sections 3–5 matter far more.

### Gaps
- Production browser timing was skipped at the coordinator's request: per-request start and end times, cold load against warm reload, and network against CPU inside Chrome.
- The roughly 3–5 s latency estimate rests on curl round-trip times from this laptop's network, which showed 40% packet loss to the Worker in one ping run. It is not a browser measurement.
- Whether hosting the data on Vercel, which had a 0.056 s round trip from here, would lower latency is outside the no-change constraint. It was not measured for whole files.
