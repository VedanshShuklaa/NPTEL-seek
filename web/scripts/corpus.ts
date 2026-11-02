import { cleanTitle, fixText } from "../lib/analyzer.ts";
import type { Passage } from "./search-artifacts.ts";

/**
 * Index-time filter over the validated source corpus, which itself stays unchanged. Drops windows under
 * 8 words, under 0.25 words per second (mostly silence or caption noise) and exact repeats.
 */
export function prepareCorpus(rows: readonly Passage[]) {
  const seen = new Set<string>();
  const dropped = { short: 0, slow: 0, duplicate: 0 };
  const kept: Passage[] = [];
  for (const row of rows) {
    const count = row.text.trim().split(/\s+/).filter(Boolean).length;
    const key = row.text.toLowerCase().replace(/\s+/g, " ").trim();
    const repeat = seen.has(key);
    seen.add(key);
    if (count < 8) dropped.short++;
    else if (count / (row.end_s - row.start_s) < 0.25) dropped.slow++;
    else if (repeat) dropped.duplicate++;
    else kept.push(row);
  }
  return { rows: kept, dropped };
}

export function lectureKey(row: Pick<Passage, "course_id" | "lesson_id">): string {
  return `${row.course_id}/${row.lesson_id}`;
}

/** Passage embedding text: course. lecture title. text, so a window knows its lecture. */
export function passageText(row: Passage): string {
  return [fixText(row.course_title ?? ""), cleanTitle(row.title), row.text.trim()].filter(Boolean).join(". ");
}

/** Lecture title embedding text: title. course (course alone when the title is only a number). */
export function titleText(row: Passage): string {
  const course = fixText(row.course_title ?? ""), title = cleanTitle(row.title);
  return (title ? `${title}. ${course}` : course) || fixText(row.title);
}
