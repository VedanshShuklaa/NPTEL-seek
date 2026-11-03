---
name: NPTEL Seek
description: Moment search for NPTEL lectures, typeset as the index at the back of a textbook.
colors:
  page: "#ffffff"
  ink: "#111111"
  ink-quote: "#2a2d33"
  soft: "#5b6068"
  navy: "#23395b"
  navy-hover: "#1a2c47"
  on-navy: "#ffffff"
  tint: "#e9edf3"
  tint-strong: "#dce2eb"
  edge: "#e3e7ee"
  visited: "#6d6584"
  error: "#a3261b"
  page-dark: "#121316"
  ink-dark: "#ecebe7"
  ink-quote-dark: "#d9d8d3"
  soft-dark: "#a3a7ae"
  navy-dark: "#a9bdeb"
  navy-hover-dark: "#c3d1f2"
  on-navy-dark: "#121316"
  tint-dark: "#1d2027"
  tint-strong-dark: "#2a2e37"
  edge-dark: "#262a31"
  visited-dark: "#b4abc9"
  error-dark: "#ff9b8f"
typography:
  display:
    fontFamily: "Martel, Georgia, 'Times New Roman', serif"
    fontSize: "32px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "Martel, Georgia, 'Times New Roman', serif"
    fontSize: "30px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.012em"
  section-title:
    fontFamily: "Martel, Georgia, 'Times New Roman', serif"
    fontSize: "22px"
    fontWeight: 800
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Martel, Georgia, 'Times New Roman', serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.3
  quote:
    fontFamily: "Martel, Georgia, 'Times New Roman', serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
  tile:
    fontFamily: "Martel, Georgia, 'Times New Roman', serif"
    fontSize: "34px"
    fontWeight: 800
    lineHeight: 1
  body:
    fontFamily: "'Martel Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "'Martel Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "15px"
    fontWeight: 600
  meta:
    fontFamily: "'Martel Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
rounded:
  tile: "2px"
  control: "4px"
  field: "6px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  tile-gap: "24px"
  row: "30px"
  gutter: "32px"
  section: "88px"
  footer: "120px"
  column: "760px"
components:
  query-field:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.field}"
    padding: "0 6px 0 18px"
    height: "58px"
  search-button:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-navy}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    width: "104px"
    height: "46px"
  search-button-hover:
    backgroundColor: "{colors.navy-hover}"
  search-button-disabled:
    backgroundColor: "{colors.tint-strong}"
    textColor: "{colors.soft}"
  retry-button:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-navy}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 20px"
    height: "44px"
  letter-tile:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-navy}"
    typography: "{typography.tile}"
    rounded: "{rounded.tile}"
    size: "56px"
  letter-tile-small:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.on-navy}"
    rounded: "{rounded.tile}"
    size: "32px"
  thumb-index-link:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.navy}"
    rounded: "{rounded.tile}"
    height: "34px"
  thumb-index-link-hover:
    backgroundColor: "{colors.tint-strong}"
    textColor: "{colors.ink}"
  method-toggle:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.soft}"
    rounded: "{rounded.field}"
    padding: "3px"
  method-toggle-checked:
    backgroundColor: "{colors.page}"
    textColor: "{colors.navy}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "38px"
  text-button:
    textColor: "{colors.navy}"
    typography: "{typography.label}"
    height: "44px"
  locator:
    textColor: "{colors.navy}"
    typography: "{typography.body}"
  locator-visited:
    textColor: "{colors.visited}"
  quoted-excerpt:
    textColor: "{colors.ink-quote}"
    typography: "{typography.quote}"
    width: "60ch"
  kbd:
    backgroundColor: "{colors.tint-strong}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "24px"
---

# Design System: NPTEL Seek

## Overview

**Creative North Star: "The Back-of-Book Index"**

Results are typeset as the index at the back of a textbook. The concept a student searched for is the headword, set large in a book serif under a navy letter tile; lectures are its sub-entries; timestamps sit where page numbers would, run in on one line in time order, with the principal moment bold and underlined. Acronym expansions and typo corrections read as "See also" and "Corrected from" cross-references, which the student already knows how to follow. The home screen uses the same grammar: the searchable courses are listed as an index under small letter tiles with an A to Z thumb index.

The page is white, the ink is black, and there is one spot colour, an index navy, used for the things a student acts on: times, letter tiles, cross-references and the main action. A pale navy tint carries the quiet surfaces (the field, the method toggle, thumb-index keys). Hierarchy comes from scale and weight in two faces from one family, Martel and Martel Sans, and from space rather than rules or boxes. Density is that of a well-set reference page: a single column, generous gaps between entries, and nothing on screen that is not part of an entry or a control. At night the same index is printed on dark stock: every role swaps to its dark counterpart, and nothing is restyled.

The world rejects the search-engine results page: no blue title links, no grey snippet slabs, no time chips, no result cards.

**Key Characteristics:**
- One 760px column; the letter tile hangs in a left gutter beside the headword on wide screens.
- One spot colour (index navy) on white; a pale navy tint for every quiet surface.
- Martel for everything read as the index (headwords, entries, quotes, tiles); Martel Sans for controls, counts and course names.
- Run-in tabular times with the principal locator bold and underlined.
- Quoted passages with a hanging opening quote and matched words in semibold ink.
- Flat: depth is never used, except the hairline edge of the pinned search bar.
- Light and dark schemes follow the device until the student flips the masthead theme key; choosing the device's own scheme returns to following it.

## Colors

A monochrome book page with a single deep navy spot colour and a navy-tinted grey for surfaces.

### Primary
- **Index Navy** (navy): the spot colour. Letter tiles, the Search and Retry buttons, every timestamp locator, cross-reference and example links, thumb-index letters, the checked search-method segment, the field caret, the checkbox accent and the focus ring. In dark mode it becomes a pale periwinkle (navy-dark) so it reads as the same ink on dark stock.
- **Pressed Navy** (navy-hover): pointer hover on filled navy buttons only.
- **On Navy** (on-navy): text and letters set on navy fills; it is the page colour.

### Neutral
- **Page White** (page): the page; also the checked segment of the method toggle, which reads as paper showing through the tint.
- **Index Ink** (ink): headwords, entry titles, body text, matched words.
- **Quote Ink** (ink-quote): quoted transcript passages, one step softer than ink so the quotation reads as cited rather than authored.
- **Soft Graphite** (soft): course names, counts, help lines, the "Try" label, placeholders, the typed form of a headword, disclosure summaries, the external-link arrow.
- **Field Tint** (tint): the query field, the method toggle track, thumb-index keys.
- **Strong Tint** (tint-strong): hover fills on quiet controls, the disabled Search button, keyboard keys, the scrollbar thumb.
- **Edge** (edge): the hairline under the pinned search bar, and nowhere else.
- **Visited Violet** (visited): visited timestamps, so a student can see which minutes they already opened.
- **Error Red** (error): the error-state heading only.

### Named Rules
**The One Spot Colour Rule.** Navy is the only hue on the page, and it marks what can be acted on (a time, a reference, the main action, a tile that opens a letter). Never use navy for decoration or for text that does nothing.

**The Same Index At Night Rule.** Dark mode is a role swap, not a second design. Every token has its dark counterpart (the `-dark` keys); no component gets dark-only styling.

## Typography

**Display Font:** Martel (with Georgia, "Times New Roman", serif)
**Body Font:** Martel Sans (with ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif)

**Character:** A book serif and its matching sans from one designer, so the index and its controls feel typeset together. Both have Devanagari, which keeps the planned Hindi search open; Martel Sans figures are tabular by default so times align.

Weights loaded: Martel 400, 600, 800; Martel Sans 400, 600. Nothing else is available.

### Hierarchy
- **Display** (Martel 800, 32px, 1.2, -0.015em; 27px under 720px): the home title only, balanced wrap.
- **Headline** (Martel 800, 30px, 1.2, -0.012em; 25px under 720px): the results headword. The typed form follows in parentheses at weight 400 in soft graphite.
- **Section title** (Martel 800, 22px; 20px under 720px): home section heads. Empty-state heads (21px) and title-match heads (18px) use the same 800 serif.
- **Title** (Martel 600, 20px, 1.3; 18px under 720px): lecture sub-entries, with a hanging indent so wrapped lines sit under the first word. Title-match links use the same weight at 19px (17px on phones).
- **Quote** (Martel 400, 16px, 1.6; 15px and 1.55 under 720px): quoted passages, max 60ch.
- **Tile** (Martel 800, 34px, 1; 30px under 720px): the initial in the letter tile.
- **Body** (Martel Sans 400, 16px, 1.55): base text; the intro is 17px (16px on phones) at max 72ch.
- **Label** (Martel Sans 600, 15px): buttons and the checked toggle segment. Cross-reference and example links are set in Martel 600 at 16px (15px for cross-references on phones) because they are index words, not controls.
- **Meta** (Martel Sans 400, 14 to 15px, soft): counts, course names, help lines, disclosure summaries, footer.

### Named Rules
**The Index Words Are Serif Rule.** Anything a student would read as part of the index (headword, entries, referenced terms, example queries, tiles, quotes) is Martel. Anything that is apparatus (buttons, counts, course names, help) is Martel Sans.

**The Bold Is A Locator Rule.** Inside an entry, weight marks the principal: the bold underlined time is the best moment, and semibold ink inside a quote is a matched word. Do not use bold in entries for anything else.

**The No Synthesized Italic Rule.** Martel has no italic, so nothing is set in italic; a printed index's italic "see also" is carried here by soft-graphite apparatus text followed by a navy serif link.

## Layout

A single centred column of 760px plus 32px gutters on each side (16px under 720px). On wide screens the entry head is a two-column grid: a 56px letter tile in a left gutter, a 24px gap, then the count and method row, the headword, the help line and the cross-references; the result list is indented by the tile plus gap so sub-entries align under the headword. Under 720px the tile shrinks to 48px with a 14px gap, the headword and references drop to full width below the tile row, the indent is removed and each sub-entry gets a 16px left indent instead.

After a search, the field row is pinned to the top of the viewport over a page-coloured band and shrinks slightly (52px field, 40px button; 50px field on phones); the masthead scrolls away. The edge of the band fades in over the first 48px of scroll where scroll timelines are supported.

Rhythm: entries are separated by space, never rules. Sub-entries sit 30px apart (26px on phones); the list starts 30px below the head; within an entry, course name, times and quote step down by 3 to 6px. The home index sets in two balanced columns (min 300px, 48px gap) with letter groups 22px apart; major sections are 88px apart (64px on phones) and the footer sits 120px below (88px). Touch targets are at least 44px tall throughout (the method toggle segments are 38px inside a 3px track, the exact-wording row 40px on phones). On phones the weak-state count stacks above the method toggle when they do not fit side by side.

## Elevation & Depth

The system is flat. No surface is lifted; quiet surfaces are distinguished by the pale navy tint, and the checked toggle segment by showing the page colour through the tint. The only depth cue is a 1px hairline under the pinned search bar, which marks where results scroll beneath it.

### Shadow Vocabulary
- **Pinned edge** (`box-shadow: 0 1px 0 var(--edge)`): the bottom edge of the sticky search band in the results view, animated in from transparent over the first 48px of scroll.

### Named Rules
**The Space Not Rules Rule.** Separation comes from space and type scale. No dividers between entries, no card borders, no drop shadows; the pinned bar's hairline is the single exception because something really does pass under it.

## Shapes

Small, near-square corners in three steps: printed-key corners on letter tiles and thumb-index keys (2px), slightly soft corners on buttons, toggle segments and keyboard keys (4px), and the softest corner on the query field and the toggle track (6px). The focus ring is a 2px navy outline offset 3px with a 3px radius. There are no pills, circles (except the spinner) or borders on components; in forced-colors mode tiles and the field gain a solid CanvasText border so they keep their edges. Disclosure markers are drawn as a small rotated chevron from two borders, and the clear and external-link icons are inline SVG strokes in currentColor.

## Components

### Buttons
Few and solid; there is one filled action per state.
- **Shape:** slightly soft corners ({rounded.control}).
- **Primary (Search):** navy fill, on-navy Martel Sans 600 15px, fixed 104 by 46px (92 by 42px on phones) inside the field. A spinner replaces nothing; it sits before the label while a search runs.
- **Hover / Press:** pressed navy on pointer hover; every filled button and the clear button scale to 0.96 on press (140ms, ease-out `cubic-bezier(0.23, 1, 0.32, 1)`).
- **Disabled:** strong tint fill with soft graphite text.
- **Retry:** the same treatment at 44px tall with 20px side padding, in the error state.
- **Text buttons:** navy serif words with a 1px underline at 40% navy that goes full navy on hover; used for cross-references and example queries.

### Chips
Not used. The method toggle and thumb-index keys are the only small filled controls.

### Inputs / Fields
- **Style:** a borderless 58px field (54px on phones) on the pale tint with 6px corners; the input is transparent inside it at 18px (17px on phones), with a navy caret and soft placeholder. The Search button and a 44px clear button sit inside the field's right end.
- **Focus:** a 2px navy outline offset 2px around the whole field.
- **Exact wording:** a native checkbox at 17px with navy accent and a soft 15px label.

### Navigation
- **Masthead:** the wordmark "NPTEL Seek" in Martel 800 20px on the left, the index size in soft Martel Sans 15px on the right, both 44px tall; soft items darken to ink on hover. At the far right, a 44px theme key styled like the clear button (soft stroke icon, strong-tint hover, 0.96 press) shows a moon on the light page and a sun on the dark one; the icons cross-fade through a 2px blur with a small rotation (200 to 260ms ease-out).
- **Thumb index:** a wrapping row of 34px tinted keys (38px on phones) with navy serif letters, linking to letter groups in the home index; hover fills strong tint with ink.
- **Keyboard:** `/` focuses search, arrow keys move through results; the shortcut line with tinted keys shows only on fine pointers.

### Search Method Toggle
A segmented control on a tinted 3px track with 6px corners. Unchecked segments are soft Martel Sans 15px (14px on phones); the checked segment shows the page colour with navy semibold text. It shares the entry's count row, right-aligned.

### Letter Tile (signature)
A navy square with a 2px corner and the headword's initial in Martel 800 on-navy. 56px beside a results headword (48px on phones), 32px with a 19px letter beside a home letter group. The favicon is the same tile with an S. The tile is the product's mark: it appears once per entry and never as decoration.

### Index Entry and Sub-entries (signature)
The head: tile, count and method row in meta, headword, help line, then cross-references ("See also", "Corrected from") as soft apparatus words followed by navy serif links. Each sub-entry: the lecture title in Martel 600 with a hanging indent and underline on hover, the course name in soft meta, then the run-in locators in navy tabular figures, the principal one semibold with a 1.5px underline, visited ones in violet. Below it, the quoted excerpt.

### Quoted Excerpt (signature)
About 120 characters of transcript centred on the first match, in quote ink Martel at 16px, max 60ch, with the opening quotation mark hung into the margin and matched words in semibold ink (underlined in forced colors). A four-line clamp guards the narrowest screens. The full passage and up to two more moments sit behind a soft disclosure with a rotating chevron (180ms ease-out), each extra moment a navy time in a 52px column beside its passage. A stale result set fades to 45% while a new search runs.

## Do's and Don'ts

### Do:
- **Do** set the searched concept as the headword under a navy letter tile, and lectures as sub-entries beneath it.
- **Do** run timestamps in on one line in time order, in tabular figures, with only the principal moment bold and underlined.
- **Do** express acronym expansions and corrections as "See also" and "Corrected from" cross-references the student can follow or undo.
- **Do** keep navy for actionable things only: times, references, tiles, the main action, focus.
- **Do** separate entries with space (30px between sub-entries, 26px on phones), not lines.
- **Do** give every touch target at least 44px of height and keep the 2px navy focus ring visible.
- **Do** give every new colour a dark counterpart and let the device setting choose the scheme.

### Don't:
- **Don't** style results as a search-engine page: no blue underlined title links, no grey snippet blocks, no time chips, no result cards.
- **Don't** add a second accent hue; the visited violet and error red are state colours, not accents.
- **Don't** add dividers, card borders or drop shadows; the pinned bar's 1px edge is the only one.
- **Don't** set anything in italic or in weights that are not loaded (Martel 400/600/800, Martel Sans 400/600).
- **Don't** imply where a moment sits within a whole lecture (no progress bars or timelines); the index has no lecture durations.
- **Don't** use pill shapes or radii above 6px.
