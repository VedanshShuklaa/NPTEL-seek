# Week-one validation

Updated 1 November 2026 (India time). Collection, offline quality gates and the fixed
GitHub Actions subtitle-host probe pass. The cloud probe succeeded for all 40 files.

## Reproducible collection

The original seed-20261031 sample of 50 CS video courses yielded 468 English lectures,
below the 1,000-lecture target. Expanding the same seeded selection to 120 courses retained
all 50 originals. Downloading the expanded sample took about 52 minutes, with the existing
three-second per-host interval and cached files reused.

| Measurement | Result |
| --- | ---: |
| Courses examined | 120 |
| Lectures listed | 5,741 |
| English subtitle tracks downloaded | 1,329 |
| Hindi subtitle tracks downloaded | 390 |
| English lectures after quality filtering | 1,328 |
| English passages | 69,890 |
| Hindi lectures after quality filtering | 388 |
| Hindi passages | 19,769 |
| English lecture-duration estimate | 671.7 hours |

Language counts overlap. Hours are estimated from the final retained subtitle endpoint per
English lecture, not uninterrupted caption coverage or independently measured video duration.
The sample and its cached data are local; raw subtitles are excluded from git.

## Missing subtitles and failures

| English source state | Lectures |
| --- | ---: |
| No English subtitle link listed | 4,286 |
| Successfully downloaded | 1,329 |
| HTTP 404 | 124 |
| HTTP 500 after retries | 2 |

All 390 listed Hindi subtitle tracks downloaded successfully; 5,351 lectures listed no
Hindi link. No observed failure in this run establishes a Drive quota issue. The two 500s
remain external server failures; the client retries them and does not cache them. Definite
404s are negatively cached to avoid repeatedly requesting missing files.

## Timing quality

- One English track and two Hindi tracks have decreasing cue start times. The complete
  affected tracks are quarantined rather than reordered or assigned invented timestamps.
- 118 English windows and 97 Hindi windows exceed 60 seconds because of coarse or overlapping
  source captions. They are excluded. This can leave gaps in the searchable transcript.
- Overlapping captions stay in the same window; nested captions preserve the latest endpoint.
- Zero-duration and negative-start cues are dropped. Empty VTT files and HTML download-error
  pages are treated as failures and removed from the response cache for later retry.

Full exclusion records: [English](chunk-quality-en.json), [Hindi](chunk-quality-hi.json).

## Corpus verification

`uv run python scripts/validate_week1.py` checks every emitted passage against its original
downloaded subtitle cues without calling the chunker. It verifies unique IDs, lecture/video
metadata, text, endpoints, chronological non-overlapping windows, positive duration at most
60 seconds, reproducible sampling, the 1,000-lecture target and agreement with coverage totals.
All checks passed for both languages. See [the machine-readable audit](week1-validation.json).

The unit suite has 45 passing tests, including regressions for the real timing problems and
probe reporting. Lint passes.

## Host probe

The [fixed manifest](probe-manifest.json) selects 20 distinct successfully downloaded files
per language with seed 20261031. Both languages use a mixture of the public Drive and GCS
locations supplied by NPTEL. The probe uses a throwaway cache so existing downloads cannot
make a host appear reachable.

- Local result: **20/20 English and 20/20 Hindi succeeded**. [Per-file results](probe-local.json).
- GitHub Actions: **20/20 English and 20/20 Hindi succeeded** on the fixed manifest.
  [Per-file results](probe-actions.json) and
  [workflow run](https://github.com/VedanshShuklaa/NPTEL-seek/actions/runs/41295786133).
  This establishes reachability for this runner/run, not universal future host availability.

## Playback spot checks

Three English passages are sampled with seed 20261101. Their actual YouTube audio at the
recorded timestamps was compared with independent `tiny.en` speech recognition.
No reference subtitle text is supplied as a transcription prompt. This is an automated
audio comparison, not a claim of human listening or a retrieval benchmark. **All three
matched** at passage scale; this does not establish word-level alignment.

| Course and lecture | Sample timestamp | Comparison |
| --- | --- | --- |
| Computer Organization and Architecture: DMA Transfer | [44:23](https://www.youtube.com/watch?v=CSkN0wj0zZU&t=2663s) | Bus access and processor execution during DMA transfer matched |
| Modern Algebra: Rings, Introduction | [10:05](https://www.youtube.com/watch?v=i3nJLK9JImY&t=605s) | The commutative-ring convention and examples matched |
| Computer Architecture: Fundamentals of Pipelining, Part 4 | [30:00](https://www.youtube.com/watch?v=hb7AtQzPdrw&t=1800s) | Repeated misprediction and the one-bit branch predictor matched |

See [the machine-readable spot-check record](playback-checks.json). The 25-second audio clips,
model cache and full comparison transcripts remain under `/tmp` and are not published.
