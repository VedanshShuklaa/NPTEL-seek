---
name: NPTEL Seek
description: Moment search for NPTEL lectures, shown as lecture title slates you can play from the minute.
colors:
  bg: "#000000"
  surface: "#141414"
  raised: "#222222"
  raised-hover: "#333333"
  quiet-fill: "#2c2c2c"
  quiet-fill-hover: "#3a3a3a"
  footer-bg: "#0b0b0b"
  text: "#ffffff"
  text-pressed: "#dcdcdc"
  quote: "#e6e6e6"
  muted: "#b8b8b8"
  faint: "#959595"
  notice: "#f2c94c"
  notice-bg: "#2a2410"
  error: "#ff8f80"
  course-saffron: "#e8b10a"
  course-brick: "#c43b30"
  course-teal: "#157a69"
  course-blue: "#2f6bc4"
  course-rose: "#c2386b"
  course-green: "#45b562"
  course-orange: "#ef7d22"
  course-ink-dark: "#141414"
  course-ink-light: "#ffffff"
typography:
  display:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "clamp(56px, 6.6vw, 104px)"
    fontWeight: 800
    lineHeight: 0.9
    letterSpacing: "-0.01em"
    fontVariation: "'wdth' 75"
  slate:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "max(13px, 11cqi)"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 75"
  poster:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "27px"
    fontWeight: 800
    lineHeight: 0.98
    fontVariation: "'wdth' 75"
  wordmark:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.005em"
    fontVariation: "'wdth' 75"
  headline:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(34px, 3vw, 46px)"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.01em"
  section-title:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.25
  quote:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.5
  body:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'tnum'"
  button:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 700
  label:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
  meta:
    fontFamily: "'Anek Latin', ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  control: "4px"
  card: "6px"
  pill: "999px"
  round: "50%"
spacing:
  chip-gap: "10px"
  rail-gap: "14px"
  episode-gap: "20px"
  bar-gap: "28px"
  feature-gap: "44px"
  section: "56px"
  footer: "88px"
  side: "40px"
  side-narrow: "16px"
  max: "1680px"
components:
  query-field:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.card}"
    height: "60px"
  search-button:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    width: "104px"
    height: "48px"
  search-button-hover:
    backgroundColor: "{colors.raised-hover}"
  search-button-disabled:
    textColor: "{colors.faint}"
  example-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    padding: "2px 16px 0"
    height: "44px"
  example-chip-hover:
    backgroundColor: "{colors.raised}"
  button-play:
    backgroundColor: "{colors.text}"
    textColor: "{colors.bg}"
    typography: "{typography.button}"
    rounded: "{rounded.card}"
    padding: "2px 24px 0"
    height: "52px"
  button-play-hover:
    backgroundColor: "{colors.text-pressed}"
  button-quiet:
    backgroundColor: "{colors.quiet-fill}"
    textColor: "{colors.text}"
    typography: "{typography.button}"
    rounded: "{rounded.card}"
    padding: "2px 24px 0"
    height: "52px"
  button-quiet-hover:
    backgroundColor: "{colors.quiet-fill-hover}"
  time-pill:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 12px 0"
    height: "36px"
  time-pill-hover:
    backgroundColor: "{colors.raised-hover}"
  time-pill-main:
    backgroundColor: "{colors.text}"
    textColor: "{colors.bg}"
  method-toggle:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "{rounded.card}"
    padding: "3px"
  method-toggle-checked:
    backgroundColor: "{colors.text}"
    textColor: "{colors.bg}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "2px 14px 0"
    height: "38px"
  shelf-arrow:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.round}"
    size: "44px"
  slate:
    backgroundColor: "{colors.course-teal}"
    textColor: "{colors.course-ink-light}"
    typography: "{typography.slate}"
    rounded: "{rounded.card}"
    padding: "7% 7% 6%"
  slate-time-badge:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    padding: "3px 8px 1px"
  poster:
    backgroundColor: "{colors.course-saffron}"
    textColor: "{colors.course-ink-dark}"
    typography: "{typography.poster}"
    rounded: "{rounded.card}"
    padding: "16px 14px 14px"
    width: "200px"
  search-notice:
    backgroundColor: "{colors.notice-bg}"
    textColor: "{colors.notice}"
    typography: "{typography.label}"
    rounded: "{rounded.card}"
    padding: "12px 16px 10px"
  kbd:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "26px"
---

# Design System: NPTEL Seek

## Overview

**Creative North Star: "Lecture Slates"**

Lectures are presented like episodes of a series. Every lecture becomes a title slate: its title set in condensed heavy type on a flat block of its course's colour, with the minute it opens at in a small black badge. No thumbnails are loaded; the slate is drawn from the lecture title alone. After a search the best moment leads as a feature (a large slate beside the concept, the lecture title, a quote and a white "Play from 11:19" button), the other lectures follow as a ranked episode list with their minutes as pills, and lectures without a transcript sit at the end as a rail of muted slates. The home page is a hero headline over the search field and example searches, then shelves of course posters grouped by NPTEL discipline.

The page is black and the interface itself is greyscale: white text, three grey steps for fields and quiet surfaces, and white fills for the one primary action in view. The only colour comes from the courses, seven hues assigned by hashing the course title, so a course looks the same on a home poster and in a result. There is one typeface, Anek Latin, used in two widths: condensed 75% at weight 800 for things that are names on a card (slates, posters, the home headline, the wordmark) and normal width for everything that is read. Layout is wide, up to 1680px with 40px margins, and denser than a document: rails scroll sideways, episodes sit 4px apart and are separated by a hover fill rather than rules.

The world is dark only. There is no light scheme and no theme toggle; it was removed on purpose, because the world is built for late-night revision and coloured slates on black.

**Key Characteristics:**
- Black page, greyscale interface; colour belongs only to course slates and posters.
- One typeface (Anek Latin) in two widths: condensed 800 for slates and headlines, normal width for reading.
- Slates are 16:9 title cards whose type scales with their own width (container query units), so one component serves the feature, episodes and the whole-lecture rail.
- White fill marks the primary action: Play, the best time pill, the checked search method.
- Flat surfaces; depth comes from grey steps, not shadows.
- Motion is one rise when a new answer arrives, a short episode cascade, a 0.97 press, and a poster lift on fine pointers; reduced motion removes all of it.

## Colors

A black stage with greyscale chrome and seven saturated course colours that are the only hue on screen.

### Primary
- **Slate White** (text): all primary text, and the fill of the primary action (Play, the best-moment time pill, the checked method segment, the skip link, text selection). Also the focus ring.
- **Pressed White** (text-pressed): hover fill on white buttons and the best time pill.

### Secondary (course hues)
Seven flat colours, each paired with an ink that holds at least 4.5:1 on it. A course's colour is chosen by hashing its title, so it is stable but carries no meaning.
- **Saffron** (course-saffron), **Leaf Green** (course-green) and **Signal Orange** (course-orange): set with the near-black course ink (course-ink-dark).
- **Brick Red** (course-brick), **Deep Teal** (course-teal), **Lecture Blue** (course-blue) and **Rose** (course-rose): set with white ink (course-ink-light).

### Tertiary (state)
- **Notice Amber** (notice on notice-bg): the notice strip for keyword fallback, upgrading and closest-match states.
- **Error Coral** (error): the error-state heading only.

### Neutral
- **Black** (bg): the page and the sticky search band; also the slate time badge.
- **Surface** (surface): example chips, the method toggle track, shelf arrows, the episode hover fill.
- **Raised** (raised): the query field, time pills, keyboard keys, chip hover.
- **Raised Hover** (raised-hover): hover on the clear and Search buttons and on secondary time pills.
- **Quiet Fill** (quiet-fill, hover quiet-fill-hover): the secondary "All moments" button; the hover value also colours the scrollbar thumb.
- **Footer Black** (footer-bg): the footer band, one step off the page.
- **Quote Grey** (quote): quoted transcript passages in the episode list.
- **Muted** (muted): course names, counts, intro text, site links, disclosure summaries.
- **Faint** (faint): placeholder, rank numbers, section counts, help lines, shortcut hints, the footer.

### Named Rules
**The Course Colour Is The Only Colour Rule.** Hue appears only on slates and posters, as each course's assigned colour with its paired ink. Interface controls stay black, grey and white; the amber notice and coral error are state colours, not accents.

**The One Course, One Colour Rule.** A course's colour comes from hashing its title, so its posters and its lecture slates always match. Never colour a slate by rank, match quality or discipline.

**The Dark Only Rule.** There is one scheme (`color-scheme: dark`, theme colour black). New colours need no light counterpart, and no theme toggle returns.

## Typography

**Display Font:** Anek Latin, condensed (wdth 75), with ui-sans-serif, system-ui
**Body Font:** Anek Latin, normal width, with ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif

**Character:** One variable family loaded through next/font with its width axis. Condensed 800 reads like a title card; normal width at 400 to 700 is plain and legible for quotes and controls. Its sibling Anek Devanagari keeps the planned Hindi search open. Figures are tabular across the page so times line up.

### Hierarchy
- **Display** (800, condensed, clamp 56 to 104px, 0.9; clamp 44 to 72px under 960px): the home headline only, balanced wrap.
- **Slate** (800, condensed, max(13px, 11cqi), 0.95, three-line clamp): lecture titles on slates. Course name on a slate is 600 at clamp(11px, 6px + 1.6cqi, 16px).
- **Poster** (800, condensed, 27px, 0.98; 22px under 960px, six-line clamp): course titles on home posters.
- **Wordmark** (800, condensed, 28px; 24px under 960px, 21px in the phone results bar).
- **Headline** (800, normal width, clamp 34 to 46px, 1.02): the concept headword in results. The typed form follows in parentheses at 0.55em, weight 400, faint.
- **Section title** (700, 24px, 1.2): shelf names, "More lectures", "Whole lectures", each followed by a faint 17px count or note.
- **Title** (700, 20px, 1.25; 17px on phones): episode lecture titles. The best-moment title is 22px.
- **Quote** (400, 19px, 1.5, max 52ch): the best-moment passage. Episode quotes are 16px (15px on phones), max 70ch, in quote grey.
- **Body** (400, 17px, 1.5): base text; the home intro is 21px muted at max 36ch (18px under 960px); the query input is 19px (17px in the results bar and on phones).
- **Button** (700, 18px): Play and quiet buttons. Search and links in the bar are 700 and 16px respectively.
- **Label** (600 to 700, 15px): time pills, method segments, notice strips.
- **Meta** (400, 15 to 16px, muted or faint): course names, counts, help lines, disclosures, footer.

### Named Rules
**The Two Widths Rule.** Condensed 75% at 800 is for names shown as cards or titles (slates, posters, the home headline, the wordmark, the empty-state heading). Anything read in sentences, and every control, is normal width.

**The Slate Scales Itself Rule.** Slate type is sized in container query units against the slate's own width, never in fixed pixels, so the same slate works at 760px in the feature and 124px in a phone episode row.

**The Matched Word Rule.** Matched words in a quote are bold with a 3px white underline offset 4px; no highlight background.

## Layout

The content spans up to 1680px with equal outer margins of at least 40px (16px under 960px), honouring safe-area insets. On the home page the header band is a 7:5 grid with a 56px column gap: the bar, headline, field and example chips on the left; the intro and keyboard hint align to the bottom on the right. Under 960px it collapses to one column (bar, headline, intro, field, examples).

After a search the band becomes one sticky bar on black: wordmark and site links on the left, a 440px field on the right (field 48px tall, Search 44px). Under 960px the site links and search icon hide, the field takes the remaining width at 44px and Search narrows to 76px.

Results: the feature is a 7:6 grid with a 44px gap (slate left, headword and best moment right), stacking under 960px. Without a best result it is a single 760px column. "More lectures" starts 56px below (48px on phones). Each episode is a three-column row (28px rank, 232px slate, text) with the quote under the text; on phones it becomes a 124px slate beside the title and times, with the quote full width below, and the rank, slate course name and time badge hidden. Rows sit 4px apart with 16px vertical padding. "Whole lectures" sits 48px below as a horizontal rail, and on phones as a stacked list with 124px slates.

Home shelves: 30px apart, each a head row (discipline name, course count, round arrow buttons) over a scroll-snapping rail of 200px posters with 14px gaps (150px and 10px under 960px). The arrows hide on coarse pointers, where the rail is swiped.

Touch targets are at least 44px (method segments are 38px inside a 3px track; text buttons and disclosures are 40px). The footer sits 88px below the content (64px on phones).

## Elevation & Depth

The system is flat and uses no shadows. Depth is tonal: black page, surface (#141414), raised (#222222) and raised hover (#333333) step upward in lightness for chips, fields and hovers. The sticky search band has a black background and no edge. On fine pointers a hovered poster or whole-lecture slate scales to 1.045 while its rail neighbours drop to 50% opacity; that is the only lift. Stale results fade to 45% while a new search runs. In forced-colors mode slates, posters, the field, pills and buttons gain a 1px CanvasText border.

### Named Rules
**The Tone Not Shadow Rule.** A surface reads as higher by being lighter grey, never by a shadow or border.

## Shapes

Gently rounded rectangles throughout: 6px on slates, posters, the field, example chips, buttons, the method track, notices and episode hover fills; 4px on smaller inner controls (Search, clear, method segments, keyboard keys, the slate time badge). Time pills are full pills (999px) and the shelf arrows are 44px circles. Slates are fixed 16:9, posters 3:4. Icons are inline SVG strokes or fills in currentColor (search, clear, play triangle, chevrons, external arrow); disclosure markers are a rotated two-border chevron. The focus ring is a 3px white outline offset 3px (2px on the field and method segments).

## Components

### Buttons
Solid, wide and few: one white action per feature.
- **Shape:** 6px corners, 52px tall, 24px side padding, 700 18px.
- **Play:** white fill, black text, a 16px play triangle before "Play from m:ss". Hover fills pressed white. On phones the action buttons share the row.
- **Quiet:** quiet-fill grey with white text ("All 5 moments", "Full passage"); hover lightens one step.
- **Press:** every pressable control scales to 0.97 (160ms, `cubic-bezier(0.23, 1, 0.32, 1)`).
- **Search:** a text button inside the field's right end, transparent at rest, raised-hover on hover, faint when disabled; a spinner precedes the label while searching.
- **Text buttons:** white 600 words with a 1.5px underline at 45% white that goes full white on hover ("try Hybrid", "Try ...", "Corrected from ...").
- **Retry:** the Play treatment.

### Chips
- **Example searches:** surface fill, 6px corners, 44px tall, 16px text, 10px gaps; hover raised.
- **Time pills:** raised pills 36px tall, 700 15px; the best moment's pill is white with a play triangle. Times are listed in time order.

### Cards / Containers
- **Episode row:** no fill at rest; surface fill on hover with 6px corners. No borders.
- **Notice strip:** amber 600 15px text on dark amber, 6px corners, max 64ch.
- **Internal Padding:** episodes 16px 16px 18px 8px; notices 12px 16px 10px.

### Inputs / Fields
- **Style:** borderless raised field, 6px corners, 60px tall (56px under 960px, 48px in the results bar, 44px on phones), a muted 20px search icon, white caret, faint placeholder, a 44px clear button.
- **Focus:** 3px white outline offset 2px around the whole field.
- **Exact wording:** native 18px checkbox with white accent.

### Navigation
- **Bar:** condensed wordmark, then "Courses" and "About" in muted 16px that turn white on hover. In the results the bar is sticky and the links hide on phones.
- **Shelf arrows:** 44px surface circles with chevrons, fine pointers only; they scroll a rail by 80% of its width.
- **Keyboard:** `/` focuses search; arrow keys move between lecture links. The hint with keycaps shows only on fine pointers.

### Search Method Toggle
A segmented control on a surface track (3px padding, 6px corners). Unchecked segments are muted 600 15px; the checked one is white with black text; disabled segments drop to 50%.

### Lecture Slate (signature)
A 16:9 block in the course colour with its paired ink: the title (lecture number prefixes stripped) in condensed 800 at top, the course name at the bottom, and "at m:ss" in a black badge at top right when it opens at a moment. Used as the feature art, the episode art and, desaturated (saturate 0.45, brightness 0.8), for whole lectures without a transcript. It is decorative (aria-hidden); the adjacent title link carries the meaning.

### Course Poster (signature)
A 3:4 block in the course colour with its title in condensed 800 and "Course 106106126" at the bottom in 600 13px. It opens the course on NPTEL. On fine pointers the poster under the pointer lifts to 1.045 and its rail neighbours dim to 50%.

### Motion
A new answer rises once (10px, 320ms ease-out; the feature text follows 40ms later); episodes cascade at 40ms steps from 80ms, capped at the seventh. Keyword-to-hybrid upgrades reuse elements and do not move. Disclosure chevrons rotate in 180ms. Hover effects run only under `(hover: hover) and (pointer: fine)`. `prefers-reduced-motion` removes all animation and transition.

## Do's and Don'ts

### Do:
- **Do** draw every lecture as a slate from its title and course colour; never load a thumbnail.
- **Do** keep a course's colour identical everywhere by hashing its title into the seven-hue set, and pair each hue with an ink of 4.5:1 or more.
- **Do** lead results with the best moment and one white "Play from m:ss" button that opens the video at that minute.
- **Do** set slates, posters and the home headline in Anek Latin condensed 800, and everything read in normal width.
- **Do** size slate type in container units so a slate works at any width.
- **Do** keep touch targets at 44px and the 3px white focus ring visible.
- **Do** restrict hover effects to fine pointers and remove all motion under reduced motion.

### Don't:
- **Don't** add a light scheme or a theme toggle; the world is dark only.
- **Don't** use colour on interface controls; hue belongs to course slates and posters.
- **Don't** give course colours meaning (rank, relevance, discipline).
- **Don't** add drop shadows or borders to lift surfaces; use the grey steps (forced-colors borders are the exception).
- **Don't** set fixed pixel sizes on slate titles.
- **Don't** load a second typeface; width and weight of Anek Latin carry the hierarchy.
