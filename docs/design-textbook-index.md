# Search screen redesign: Textbook Index — 2 November 2026

User brief: use the ECC, Taste, Impeccable, Emil and frontend-design skills; make the frontend
minimal, stylistic but easy to look at, clean and easy to navigate; it felt generic; research
what the new design should be. This replaces the paper/ink/green look recorded in
[design-refinement.md](design-refinement.md). Retrieval behaviour is unchanged.

## Decisions taken with the user

- Primary user: students revising, mostly on phones, in short visits (type a concept, open the
  minute, leave). Recorded in `PRODUCT.md`.
- Keep only the name "NPTEL Seek"; colours, fonts, mark and layout were free to change.
- Ship with the redesign: search state in the URL, a compact search bar that stays reachable,
  keyboard shortcuts, dark mode that follows the device.
- Direction: **Textbook Index**, chosen on Impeccable's decision page over the rolled direction
  (Lecture Ink) and the category standard.

## Research

- Moment-search products group hits per episode or lecture, show the best passage, count the other
  moments and deep-link each to its second: Meilisearch's "Talk with Lex" demo (one result per
  episode with "+N more moments"), Podseen (grouped results, highlighted snippets), MIT's
  Infinite History search (results on per-video timelines). A per-lecture timeline was rejected
  here because the index has no lecture durations, so it would invent positions.
- Calm search pages win on clutter removal and typography rather than chrome: Kagi (no ads, plain
  ranked results; low-vision users report less fatigue), Are.na (one typeface, hierarchy by weight,
  one deep accent colour).
- The audience's own world was listed by resonance: the back-of-book textbook index, the exam
  answer booklet margin, highlighter on photocopied notes, the lecture-hall blackboard, railway
  timetables, the tablet-lecture canvas, the OMR sheet. Impeccable's roll assigned the
  tablet-lecture canvas; the user chose the textbook index, which maps one-to-one onto the
  product: concept → headword, lectures → sub-entries, timestamps → page numbers, the principal
  moment → the bold locator, acronyms and typos → "see also" and "corrected from" references.
- Six catalogue challengers (gate board, type specimen, dance score, transit diagram, fair
  catalogue, dense portal) were declined; their disciplines were kept as raises: tabular times in
  a fixed rhythm, scale contrast, true time spans, deep links, visited moments, no wasted screen.

The decision page payload and the three phone sketches are in `.impeccable/mocks/decision/`; the
direction contract is in `.impeccable/surfaces/web-components-search-screen-tsx.md`.

## What changed

| Before | After | Why |
| --- | --- | --- |
| Arial and Georgia, near-white paper ground, green accent, hairline rules between every block | Martel (book serif) and Martel Sans on white, black ink, one navy spot colour, space instead of rules | A recognisable voice from the subject's own print world; both faces have Devanagari for the planned Hindi search |
| The query repeated as "Results for “BST”" above generic rows | The concept as an index headword under a navy letter tile: "binary search tree (BST)" | The answer to "what did it search for?" is the largest thing on the screen |
| Acronym and typo notes as sentences with buttons | "See also bounded skew tree", "Corrected from djkstra algorithm", and an "Exact wording" checkbox (formerly "Use original wording only") | Index cross-references the student already knows how to read; the same three actions |
| One play-icon time per row; more moments behind "2 more moments" | Run-in times in time order, the best one bold and underlined, each a link to that second; every passage in full behind "All 3 passages" or "Full passage" | Every moment is one tap away; the principal reference reads like a bold page number |
| Full 280-character snippets with green highlight boxes | A quoted excerpt of about 120 characters around the first match, cut at word boundaries, matched words (and phrases) in bold, the opening quote hung in the margin; sized to fit three phone lines, with a four-line clamp only as a guard | Two complete entries fit on a phone's first screen, as in the chosen sketch; the evidence is the part around the match |
| One count for every state | The count says what is listed: "10 lectures", or "2 closest matches, 5 whole lectures" in the weak state | Counts match what the student sees |
| Search form scrolled away with the page | Field row pinned while results scroll; masthead scrolls away | A new search is always one tap away on a phone |
| No address-bar state | `?q=`, `mode`, `literal`, `meaning` in the URL; Back and Forward move between searches; shared links run their search | Revision sessions jump between topics; links can be shared |
| Mouse-only navigation | `/` focuses search; Down from the field enters the results; Up and Down move between lectures | Faster repeated use on laptops; no animation on keyboard actions |
| Light only | Dark scheme follows the device (same index on dark stock) | Late-night revision |
| Empty home screen under the form | Title, field, three examples, then the searchable courses set as an index under letter tiles, with an A–Z thumb index of letter links | The first question ("is my course covered?") is answered with real data, and the long list on a phone is one tap from any letter |
| Book-and-play favicon | Navy letter tile with an S | The tile is the product's mark |

The worker's `ready` message now also carries the searchable course list (`courses: {id,
title}[]`), read from the index metadata it already loads.

## Verification

- `npm test` (from `web/`): 54 tests, 53 pass, 1 model test skipped by default. New:
  `tests/url-state.test.ts` (5 tests) and a `courses` assertion in `tests/runtime.test.ts`.
- `npm run typecheck` and `npm run build` pass; static export 23.1 MB (budget 95 MB).
- Browser, Playwright MCP against a local root build of `web/out`:
  `web/qa/ux-refinement.browser.js` 23 checks pass (adds shared link, URL updates, Back/Forward,
  a letter jump that keeps an unsent query, sticky bar, `/` and arrow keys, dark mode);
  `web/qa/search-quality.browser.js` 12 checks pass, including hybrid search with the real model.
  The quality script now reads the expansion from the headword and cross-references instead of
  the old interpretation sentence, and finds the literal checkbox by its new name.
- Impeccable finish review (fresh reviewer, code-led, the chosen sketch as reference): first
  verdict **fix** with five material items (quote density, navy on the mode toggle, the weak-state
  count, the checkbox row on phones, an orphaned example link). All five were changed and
  recaptured; the verdict on those changes is recorded in `PROGRESS.md`.
- Taste lint: 0 FAIL, 2 WARN (zero-padding inside the mm:ss formatter). Taste inspector `--app`:
  home 0 FAIL 0 WARN; results 0 FAIL, 1 WARN (it measured the visually hidden h1 kept for screen
  readers). Impeccable detector: no findings.
- Limits: not checked on a physical phone. The first hybrid attempt on a cold browser cache fell
  back to keyword after the 60-second model deadline (the model and ORT wasm took about 70 s and
  50 s to download here); the second run used the cached model and passed. Martel has no italic,
  so nothing is set in italic.
