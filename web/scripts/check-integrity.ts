// Caption integrity report over a processed data root.
// Usage: node scripts/check-integrity.ts [--data ../data/cs-all/processed] [--out ../reports/integrity.json] [--seeded 200]
// --seeded N swaps the transcripts of N random lesson pairs (same course, different labels,
// neither flagged on the real data) and reports how many swapped lectures each threshold
// catches. Seeds measure recall only; precision on real flags needs a human review.
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkIntegrity, INTEGRITY_DEFAULTS } from "../lib/integrity.ts";
import type { IntegrityLesson, IntegrityPassage } from "../lib/integrity.ts";
import { writeAtomic } from "./search-artifacts.ts";

const { values: args } = parseArgs({ options: {
  data: { type: "string", default: "../data/cs-all/processed" },
  out: { type: "string", default: "../reports/integrity.json" },
  seeded: { type: "string", default: "0" },
  seed: { type: "string", default: "7" },
} });

async function jsonl<T>(file: string): Promise<T[]> {
  return (await readFile(file, "utf8")).split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line) as T);
}

const folder = resolve(args.data!);
const [lessons, passages] = await Promise.all([
  jsonl<IntegrityLesson & { youtube_id?: string }>(join(folder, "lessons.jsonl")),
  jsonl<IntegrityPassage & { lang: string }>(join(folder, "chunks_en.jsonl")),
]);
const english = passages.filter(row => row.lang === "en");
const real = checkIntegrity(lessons, english);
const key = (row: { course_id: string; lesson_id: string | number }) => `${row.course_id}/${row.lesson_id}`;

let seeded: Record<string, unknown> | undefined;
const pairs = Number(args.seeded);
if (pairs > 0) {
  let state = Number(args.seed) >>> 0;
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const flaggedReal = new Set(real.flagged.map(row => row.lecture)), unchecked = new Set(real.unchecked);
  const captioned = new Set(english.map(key));
  const byCourse = new Map<string, string[]>();
  for (const lesson of lessons) {
    const id = key(lesson);
    if (!captioned.has(id) || flaggedReal.has(id) || unchecked.has(id)) continue;
    byCourse.set(lesson.course_id, [...byCourse.get(lesson.course_id) ?? [], id]);
  }
  const titles = new Map(lessons.map(lesson => [key(lesson), `${lesson.title ?? ""}|${lesson.concepts_covered ?? ""}`]));
  const courses = [...byCourse].filter(([, ids]) => ids.length >= 4);
  const swap = new Map<string, string>(), used = new Set<string>();
  for (let attempt = 0; swap.size < pairs * 2 && attempt < pairs * 50; attempt++) {
    const [, ids] = courses[Math.floor(random() * courses.length)];
    const a = ids[Math.floor(random() * ids.length)], b = ids[Math.floor(random() * ids.length)];
    if (a === b || used.has(a) || used.has(b) || titles.get(a) === titles.get(b)) continue;
    used.add(a); used.add(b); swap.set(a, b); swap.set(b, a);
  }
  const moved = english.map(row => {
    const target = swap.get(key(row));
    if (!target) return row;
    const [course_id, lesson_id] = target.split("/");
    return { ...row, course_id, lesson_id };
  });
  const thresholds = [1, 1.25, 1.5, 2].map(ratio => {
    const report = checkIntegrity(lessons, moved, { ratio });
    const flagged = new Set(report.flagged.map(row => row.lecture));
    const caught = [...swap.keys()].filter(id => flagged.has(id)).length;
    const other = report.flagged.filter(row => !swap.has(row.lecture) && !flaggedReal.has(row.lecture)).length;
    return { ratio, ownTop: INTEGRITY_DEFAULTS.ownTop, swappedLectures: swap.size, caught, recall: Math.round(caught / swap.size * 1000) / 1000, flaggedOutsideSeeds: other, realFlags: checkIntegrity(lessons, english, { ratio }).flagged.length };
  });
  seeded = { pairs: swap.size / 2, seed: Number(args.seed), thresholds };
}

const report = {
  generated: new Date().toISOString(), data: args.data, defaults: INTEGRITY_DEFAULTS,
  captionedLectures: new Set(english.map(key)).size, checked: real.checked, unchecked: real.unchecked.length,
  flaggedCount: real.flagged.length, seeded,
  note: "A flag means another lesson's title and concepts fit this transcript at least `ratio` times better than its own. Flags are candidates for quarantine; review before trusting precision.",
  flagged: real.flagged, uncheckedLectures: real.unchecked,
};
await writeAtomic(resolve(args.out!), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ...report, flagged: real.flagged.slice(0, 40).map(row => `${row.lecture} "${row.title}" -> ${row.bestMatch} "${row.bestTitle}" own ${row.ownScore} best ${row.bestScore} [${row.evidence.join(" ")}]`), uncheckedLectures: undefined }, null, 2));
