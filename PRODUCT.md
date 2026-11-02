# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Indian engineering students revising a concept, usually shortly before an exam (semester
exams, NPTEL certification exams, GATE). Confirmed by the user on 2 November 2026 as the
primary audience. They are mostly on phones and their visits are short: type a concept,
open the minute of the lecture that explains it, leave. Self-learners browsing on laptops
are a secondary audience.

## Product Purpose

NPTEL Seek is moment search for NPTEL lectures. A student types a concept and gets the
lectures that teach it, each opened at the minute where the matching passage is spoken.
Success means the right minute opens on the first try, and a student can tell from the
passage itself whether it is the right one before pressing play.

## Positioning

A search tool with a benchmark, not a chatbot: every result is a real transcript passage
with its real timestamp, and every benchmark query's timestamp is either right or wrong.
Search runs entirely in the browser over a static index, so queries stay on the device.
NPTEL's own site and YouTube search find whole courses or videos; this finds the minute.

## Operating Context

- NPTEL courses run 4, 8 or 12 weeks with about 2.5 to 3.5 hours of video per week, so a
  student cannot rewatch a course to find one explanation.
- Lectures play on YouTube; results deep-link to `youtube.com/watch?v=…&t=…s`.
- Students know acronyms and syllabus short forms (BST, DAA, COA, TOC) and type them.
- Phones on mobile data are the common device; the optional hybrid mode downloads a
  roughly 50 MB model on first use.

## Capabilities and Constraints

- Static export deployed on Vercel (Hobby plan; the build enforces a 95 MB budget). No
  server, no accounts.
- English transcripts only today. Hindi search is planned for a later version, so type and
  layout choices should not block Devanagari later.
- Keyword search is the default; hybrid (keyword plus meaning) is optional and loads a model
  in the browser.
- Acronyms expand visibly with alternate meanings and an "original wording only" option;
  typo corrections are shown with an undo.
- Results are one row per lecture at its best moment, with up to two more moments.
- Weak matches are flagged as closest matches; the flag is a hint, not a guarantee.
- Lectures without searchable transcripts appear separately as title matches and never get
  an invented timestamp.
- Coverage is partial (currently 47 of 120 sampled courses have searchable English
  transcripts; an all-CS index of 117 courses is in progress).
- Lecture durations are not in the index, so nothing may imply where a moment sits within
  a whole lecture.

## Brand Commitments

- The name "NPTEL Seek" is kept. Everything else visual (colours, fonts, mark, layout) may
  change (user decision, 2 November 2026).
- Lecture content belongs to NPTEL and its lecturers; the site credits NPTEL. It is an
  independent project and must not look like an official NPTEL property or use NPTEL's
  logo (inferred from the README and current site, not separately confirmed).

## Evidence on Hand

- The real corpus and its results: course titles, lecture titles, timestamps and transcript
  passages, viewable through the running app.
- Measured search quality in `reports/search-eval.json` (labels written by Claude from
  lecture titles, so not an independent assessment).
- No testimonials, user counts, press or institutional endorsements exist; none may be
  invented.
- YouTube thumbnails exist for every lecture, but loading them would send the result list
  to Google and cost mobile data; they are not used unless that trade is decided.

## Product Principles

1. The minute is the product: every result leads to a real passage at its real time.
2. Honest about uncertainty: interpretations, corrections, weak matches and missing
   transcripts are visible and reversible, never hidden.
3. Fast on a phone: short visits, keyword search first, heavier features opt-in.
4. Private by default: queries stay in the browser.
5. Credit NPTEL and the lecturers on every result.

## Accessibility & Inclusion

Works from 320px wide with 44px touch targets, full keyboard use, visible focus, WCAG AA
contrast, reduced-motion support and screen-reader announcements of search progress and
results. Many users are on low-end Android phones and slow connections.
