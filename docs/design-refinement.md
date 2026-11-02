# Search UX refinement — 2 November 2026

> Superseded later on 2 November 2026 by the Textbook Index redesign:
> [design-textbook-index.md](design-textbook-index.md). The behaviour fixes below still apply;
> the paper/ink/green look does not.

User brief: use Impeccable, Taste and Emil; improve design and UX without unnecessary
information. Mode: **Operate**. The screen answers one question: which lecture moment
teaches the concept I searched for?

This is a scoped refinement of the incumbent paper/ink/green identity, not a replacement
visual world. Retained the authored book/play mark, system sans for controls and Georgia
for lecture titles; no new font/image downloads or dependencies. Taste's existing ledger
direction is preserved rather than redrawn. The signature object is the timestamp beside
a real transcript passage, with green reserved primarily for playback and refinements.

## Changes

| Before | After | Why |
| --- | --- | --- |
| Sidebar explains the implementation alongside results | One capped reading column; short collection disclosure in the footer | Search and playback carry the screen; secondary facts remain available. |
| Introductory paragraphs, status, counts and timing repeat the same information | One concise introduction and results heading; success announcements remain accessible but visually hidden | Remove reading work without removing screen-reader feedback. |
| Untimed lecture suggestions precede actual matching moments | Matching moments first; other titles collapsed below them, or visible when no passage matches | The first useful result must not be pushed beneath a fallback. |
| Literal/acronym controls occupy the initial form | Meaning and original-wording controls appear after an interpreted search | Show the control in the context where it changes a decision. |
| No explicit clear action | Clear removes query/results, invalidates pending replies and restores input focus | Repeated searches need a predictable reset. |
| Changing search mode can leave stale results | The selected mode reruns the current/active query, including the first pending request | Selection and displayed results must agree. |
| Duplicate submits can start duplicate jobs | A synchronous pending-signature guard | React's batched state must not admit repeated work. |
| A slow hybrid load leaves the user waiting | A direct keyword-search escape while preserving the query | Keep a useful path available during an optional download. |
| Loading content changes action width; disabled colors interpolate | Fixed action widths; instant state colors with restrained pointer press feedback | Avoid layout movement and low-contrast intermediate states. |

## Verification

- `SEEK_MODEL_TEST=1 npm test`: 31/31 passed, including the cached real encoder.
- UI browser checks: 13 passed, covering clear/focus, first-search mode switching,
  duplicate submits, stable loading widths, keyword escape, stale replies, retry,
  320px layout, reduced motion and 500-character query/title wrapping.
- Existing real-corpus browser checks: 10 passed, including BST, alternate/literal
  meanings, untimed Undecidability suggestions and WASM hybrid search.
- Inspected desktop, tablet and phone views. No horizontal overflow at 320/390/768/1440px.
- Sample foreground/background contrasts: secondary text 5.09:1; primary button 14.66:1;
  disabled button 4.72:1; timestamp 7.02:1.
- Impeccable detector: no findings. Taste lint/inspector: no failures.
- A reviewer found that first-search mode switching was gated on an existing response.
  Added a failing browser case, then fixed switching for pending/queued requests too.

The UI concurrency/error cases use a Worker stub on a separate test page. Retrieval
regressions use the real corpus. No fixture data or test hooks are shipped in the app.
See [the machine-readable result](../reports/ux-refinement.json).

## Bounded visual review

Initial plus one confirmation round; no ongoing polish loop. Search is the dominant
action, playback timestamps remain aligned, and phone views reach the first result
without the former sidebar/metadata preamble. The initial screen deliberately has one
quiet region rather than invented content or promotional copy.

Taste inspector warnings reviewed: initial blank space is the empty search workspace,
closed by the footer; the canvas is centered with equal outer margins; 12px type is
restricted to metadata/helper/footer roles. The inspector's unused-canvas heuristic
does not describe the measured centered layout. Lint's two zero-padding warnings are
legitimate clock formatting. No detector exceptions were added to silence real defects.

Physical-device and assistive-technology validation remain release checks. A passing
browser suite is not a claim of universally perfect UX. Next work remains in
[PROGRESS.md](../PROGRESS.md).
