# Goal 1 Scraper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collect timed English transcripts for all 133 NPTEL courses in the IIITN course map, using the cheapest working source per lecture, and output them in the existing chunk format.

**Architecture:** One SQLite row per lecture drives a resumable job. Separate lanes run side by side for NPTEL, storage and YouTube, and one GPU worker runs only on what is left. Pure parsers stay free of network access, as in `src/seek/nptel.py`.

**Tech Stack:** Python 3.12, existing `httpx` `PoliteClient`, `sqlite3`, `yt-dlp` as a library, `pdftotext` and `ffmpeg` as subprocesses, `faster-whisper` in an optional `gpu` dependency group.

**Spec:** https://claude.ai/artifact/BxcuNqrkYXBNEjYEPWKbRp, sections Source ladder, Scraper design and Time estimates. Benchmark evidence: `reports/goal1-model-benchmark.json`.

**Out of scope, separate plan afterwards:** index build options, keyword-only electives in the ranker, picker UI, syllabus pages, topic-coverage report, external data host, open courses.

## Global Constraints

- Source order per lecture: official captions, official PDF, YouTube auto-captions, local AI on YouTube audio, local AI on NPTEL MP4.
- A lecture with working official captions never touches YouTube, except when sampled for the mismatch check.
- Polite pacing: 3 s per host for NPTEL and storage; YouTube one worker, `sleep_interval` 5, `max_sleep_interval` 10.
- No accounts, cookies, proxies or PO tokens. A block pauses the lane; it is never worked around.
- YouTube block backoff: pause that lane 1 hour, doubling to a 12 hour maximum. Other lanes continue.
- Retries: 3 attempts with growing delay for server errors and timeouts, then move down the ladder.
- Audio lane pauses when free disk is below 10 GB. Each audio file is deleted after transcription. Audio and video are never published.
- GPU settings: `distil-large-v3`, `int8_float16`, `batch_size=16`, `beam_size=1`, `condition_on_previous_text=False`, `without_timestamps=False`. Decode audio with `ffmpeg` to 16 kHz mono float32, because passing a path failed with the installed PyAV (`open() got an unexpected keyword argument 'metadata_errors'`).
- GPU runs need `LD_LIBRARY_PATH` set to the `nvidia/cublas/lib` and `nvidia/cudnn/lib` folders of the `nvidia-cublas-cu12` and `nvidia-cudnn-cu12==9.*` packages. Their `__file__` is `None`, so locate them with `Path(nvidia.cublas.lib.__path__[0])`.
- `yt-dlp` needs `js_runtimes={"node": {}}` on this machine, since deno is not installed.
- All generated data stays under gitignored `data/goal1/`.

## Review Focus

- YouTube starts blocking midway through a long unattended run: the lane pauses, saved work stays, and the next attempt resumes without repeating finished lectures. Test in Task 5.
- A video is removed or private: this is permanent for that lecture, must not trigger the block backoff, and the ladder moves on. Test in Task 4.
- Google Drive returns an HTML page with status 200 instead of a file: treated as a failed fetch and retried, never parsed as a transcript. Test in Task 3.
- A PDF is scanned, empty or has no slide markers: no invented timings; the ladder moves on to YouTube captions. Test in Task 3.
- A video has only non-English captions, or its lecture is spoken in Hindi: never stored as English text. Test in Task 4.

---

### Task 1: Lecture plan and state store

**Files:**
- Create: `src/seek/state.py`, `tests/test_state.py`
- Modify: `src/seek/nptel.py`, `tests/test_nptel.py`, `src/seek/cli.py`
- Uses: `config/goal1-courses.json`, already in the repo. Fixture: save one real `/api/downloads` response per listing shape to `tests/fixtures/`.

**Interfaces:**
- Produces: `downloads_url(course_id: str) -> str`; `parse_downloads(payload: dict) -> Downloads`, where `Downloads` holds `transcripts: dict[str, tuple[str, str]]` (lesson ID to language label and URL, English only, `english-Verified` preferred) and `mp4: dict[str, str]`.
- Produces: `LectureStore(path: Path)` with `add(lecture: Lecture) -> None` (idempotent), `next_jobs(lane: str, limit: int, now: float) -> list[Lecture]`, `record(key, source: str, status: str, error: str | None = None, retry_at: float | None = None) -> None`, `counts() -> dict[str, int]`.
- `Lecture` fields: `course_id`, `lesson_id`, `youtube_id`, `title`, `tier`, `vtt_url`, `pdf_url`, `pdf_label`, `mp4_url`, `status`, `source`.

- [ ] **Step 1: Write failing tests** `test_parse_downloads_prefers_verified_english`, `test_parse_downloads_ignores_null_urls_and_other_languages`, `test_add_is_idempotent`, `test_repeated_lesson_ids_with_different_videos_stay_separate` (all-CS has 209 repeats; key is `(course_id, lesson_id, youtube_id)`), `test_next_jobs_skips_done_and_future_retries`, `test_store_survives_reopen`.
- [ ] **Step 2: Run** `.venv/bin/python -m pytest tests/test_state.py tests/test_nptel.py -q`. Expected: FAIL on missing names.
- [ ] **Step 3: Implement** both modules. Use SQLite in WAL mode. Each lane reads only rows its source can serve.
- [ ] **Step 4: Add** `seek goal1 plan --data data/goal1`: read the config's `main` courses, fetch course data and downloads through `PoliteClient`, fill the store, print counts by source. One failing course is recorded and skipped, and the run continues (today `DevalueError` stops the run at `src/seek/pipeline.py:120`). Add `test_plan_continues_after_bad_course`.
- [ ] **Step 5: Run** the tests, then `seek goal1 plan`. Expected counts, within a small margin: 133 courses, 6,995 lectures, 3,493 with captions, 1,251 more with a PDF.
- [ ] **Step 6: Commit** `feat(goal1): add lecture plan and state store`.

### Task 2: Official captions lane

**Files:**
- Create: `src/seek/goal1.py`, `tests/test_goal1.py`
- Reuses: `subtitle_status` and `PoliteClient` from `src/seek/pipeline.py` and `src/seek/client.py`.

**Interfaces:**
- Consumes: `LectureStore`.
- Produces: `fetch_captions_lane(store, client, limit) -> LaneResult`, where `LaneResult` holds `done`, `failed` and `blocked: bool`. Also `write_transcript(root: Path, lecture, cues: list[Cue], source: str, timing: str) -> Path`, saving `data/goal1/transcripts/<course>/<lesson>-<youtube>.json`.

- [ ] **Step 1: Write failing tests** `test_vtt_ok_marks_done_with_source_official_captions`, `test_http_404_moves_to_next_source`, `test_500_retries_three_times_then_moves_on`, and `test_existing_all_cs_caption_is_reused_from_cache`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** The raw cache already holds 1,301 of these lectures, so point `PoliteClient` at `data/raw`.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(goal1): add official captions lane`.

### Task 3: Official PDF lane

**Files:**
- Create: `src/seek/transcript_pdf.py`, `tests/test_transcript_pdf.py`
- Fixture: extracted text from two real PDFs in `tests/fixtures/`, plus one with no markers.

**Interfaces:**
- Produces: `extract_text(pdf: bytes) -> str` (runs `pdftotext -layout`); `parse_transcript(text: str, duration_s: float | None = None) -> list[Cue]`; `fetch_pdf_lane(store, client, limit) -> LaneResult`.

- [ ] **Step 1: Write failing tests** `test_markers_become_cue_starts` (`(Refer Slide Time: 00:48)` starts at 48 s, and `01:02:03` forms work), `test_header_and_page_numbers_removed`, `test_no_markers_returns_empty`, `test_scanned_pdf_returns_empty`, `test_html_body_with_status_200_is_failed_fetch`, `test_drive_view_url_becomes_download_url`, `test_unverified_label_is_kept`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Text between two markers spreads across that interval by word count. Text after the last marker uses that lecture's measured words per second. Long intervals split so `windows()` still gets cues under 60 s. An empty result moves the lecture to YouTube captions.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Measure** on 50 lectures that have both captions and a PDF: `seek goal1 pdf-timing-check`, writing median and 90th percentile timing error to `reports/goal1-pdf-timing.json`.
- [ ] **Step 6: Commit** `feat(goal1): add official PDF lane`.

### Task 4: YouTube captions and audio

**Files:**
- Create: `src/seek/youtube.py`, `tests/test_youtube.py`
- Modify: `pyproject.toml`: add `yt-dlp` as a dependency.
- Fixture: one real small `json3` file in `tests/fixtures/`.

**Interfaces:**
- Produces: `parse_json3(body: bytes) -> list[Cue]`; `YouTubeClient.captions(video_id: str) -> list[Cue]`; `YouTubeClient.audio(video_id: str, out_dir: Path) -> Path`; exceptions `YouTubeBlocked` and `VideoUnavailable`; `fetch_youtube_lane(store, yt, limit) -> LaneResult`.

- [ ] **Step 1: Write failing tests** `test_json3_uses_word_offsets`, `test_json3_skips_newline_only_segments`, `test_only_english_tracks_requested` (`["en-orig", "en"]`), `test_missing_english_captions_goes_to_audio_queue`, `test_private_video_raises_unavailable_not_blocked`, `test_429_and_content_not_available_raise_blocked`, `test_audio_prefers_139_then_140_then_251`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** with one `YoutubeDL` instance per client and the options from the spec's `yt-dlp` settings. Map `DownloadError` text to the two exceptions. The library form is untested, so run one real video by hand before moving on.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(goal1): add YouTube captions and audio`.

### Task 5: Lane runner

**Files:**
- Modify: `src/seek/goal1.py`, `tests/test_goal1.py`, `src/seek/cli.py`

**Interfaces:**
- Consumes: all lanes above.
- Produces: `run_lanes(store, lanes: dict[str, Lane], *, limit: int | None, clock, sleep) -> dict[str, LaneResult]`; `seek goal1 run [--limit N] [--lanes nptel,storage,youtube]`; `seek goal1 status`.

- [ ] **Step 1: Write failing tests** using fake lanes and a fake clock: `test_block_pauses_only_that_lane`, `test_backoff_doubles_to_twelve_hours`, `test_resume_after_block_skips_finished_lectures`, `test_crash_in_one_lecture_is_recorded_and_run_continues`, `test_limit_is_shared_across_lanes`, `test_ctrl_c_saves_state`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** with one thread per lane. Each lane owns its own `PoliteClient`, and SQLite writes go through the store. The existing per-host throttle stays the only pacing for NPTEL and storage.
- [ ] **Step 4: Run** the tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(goal1): add resumable lane runner`.

### Task 6: GPU worker

**Files:**
- Create: `src/seek/transcribe.py`, `tests/test_transcribe.py`
- Modify: `pyproject.toml`: optional group `gpu` with `faster-whisper`, `nvidia-cublas-cu12`, `nvidia-cudnn-cu12==9.*`; `src/seek/cli.py`.

**Interfaces:**
- Consumes: `YouTubeClient.audio`, `LectureStore`, `write_transcript`.
- Produces: `decode_audio(path: Path) -> np.ndarray`; `hotwords_for(lecture) -> str`; `Transcriber.transcribe(audio, hotwords) -> list[Cue]`; `seek goal1 transcribe [--limit N]`.

- [ ] **Step 1: Write failing tests** with a fake model: `test_segments_become_cues`, `test_audio_deleted_after_success_and_failure`, `test_low_disk_pauses_before_download`, `test_mp4_used_when_youtube_blocked`, `test_hotwords_from_course_and_lecture_title`. Add `test_real_model` guarded by `SEEK_MODEL_TEST=1`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** using the Global Constraints settings. A background thread decodes the next file so the GPU stays busy.
- [ ] **Step 4: Run** the tests, then `SEEK_MODEL_TEST=1`. Expected: PASS, with `distil-large-v3` loaded from the existing Hugging Face cache.
- [ ] **Step 5: Commit** `feat(goal1): add GPU transcription worker`.

### Task 7: Chunks, mismatch check and status report

**Files:**
- Create: `src/seek/mismatch.py`, `tests/test_mismatch.py`
- Modify: `src/seek/goal1.py`, `src/seek/cli.py`

**Interfaces:**
- Produces: `overlap(official: str, captions: str) -> float`; `seek goal1 mismatch-check --sample 200`, writing `reports/goal1-mismatch.json`; `seek goal1 chunk`, writing `data/goal1/processed/chunks_en.jsonl`, `courses.jsonl`, `lessons.jsonl` and `slice.jsonl`; `seek goal1 report`, writing `reports/goal1-status.json`.
- Chunk rows keep today's fields (`id`, `lang`, `course_id`, `lesson_id`, `start_s`, `end_s`, `text`, `youtube_id`, `title`, `week`, `course_title`) and add `source`, `timing`, `tier`.

- [ ] **Step 1: Write failing tests** `test_same_lecture_overlaps_high`, `test_different_lecture_overlaps_low`, `test_known_shifted_haskell_lesson_is_flagged` (course `106106931`, lesson 19 against its video), `test_chunk_ids_unique_with_repeated_lesson_ids`, `test_chunk_rows_keep_existing_fields`, `test_quarantined_lectures_not_chunked`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** Reuse `windows()` from `src/seek/chunk.py`. Set the overlap threshold from the measured gap between the sample and the known bad lessons, and record it in the report. Quarantine courses, or lessons, only after a person looks at the flags.
- [ ] **Step 4: Run** the tests, then confirm `web/scripts/build-search.ts ../data/goal1/processed/chunks_en.jsonl` accepts the output on a small sample.
- [ ] **Step 5: Commit** `feat(goal1): add chunks, mismatch check and status report`.

### Task 8: 50-lecture pilot

**Files:**
- Create: `reports/goal1-pilot.json`
- Modify: `PROGRESS.md`

- [ ] **Step 1: Pick** a seeded mix: 15 captions, 10 PDF, 20 YouTube-only, 5 with listed captions known to fail.
- [ ] **Step 2: Run** `seek goal1 run --limit 50`, then `seek goal1 transcribe --limit 5`.
- [ ] **Step 3: Record** seconds per lecture by lane, failures by reason, any YouTube block, GPU speed, and word error against official text where it exists.
- [ ] **Step 4: Compare** with the spec's estimates, and update the spec's Time estimates section if any lane differs by more than 25%.
- [ ] **Step 5: Stop and report** to the user. Do not start the full scrape until they have seen the pilot numbers.
- [ ] **Step 6: Commit** `docs(goal1): record pilot results`.

### Task 9: Full scrape

**Files:**
- Modify: `reports/goal1-status.json`, `PROGRESS.md`

- [ ] **Step 1: Update** `yt-dlp`, confirm at least 10 GB of free disk, and start `seek goal1 run` in the background. Expected duration: about 13 hours.
- [ ] **Step 2: Run** `seek goal1 transcribe` on what remains, separately from any Ollama job.
- [ ] **Step 3: Run** `seek goal1 mismatch-check --sample 200`, have a person review the flags, then run `seek goal1 chunk` and `seek goal1 report`.
- [ ] **Step 4: Verify** at least 95% of mapped lectures have timed text, listing the rest by reason.
- [ ] **Step 5: Commit** `docs(goal1): record full scrape results`, then write the separate index and release plan.
