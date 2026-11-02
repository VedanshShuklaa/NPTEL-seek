// Caption integrity check v1: does each captioned lecture's transcript fit its own lesson
// label (title + NPTEL concepts_covered), compared with the rest of its course?
// A transcript is flagged as a mismatch when all three hold: it ranks outside the top
// quarter of the course's transcripts for its own label; its own label ranks outside the top
// quarter of the course's labels (captioned or not) for this transcript; and its own-label
// fit is under half the course median. This catches shifted captions such as Haskell course
// 106106931, where "Computation as rewriting" carries the AVL-tree lecture. The best-fitting
// other label is reported as evidence only; nothing is re-attached automatically.
import { analyze, cleanTitle, fixText } from "./analyzer.ts";

export type IntegrityLesson = { course_id: string; lesson_id: string | number; title?: string | null; concepts_covered?: string | null };
export type IntegrityPassage = { course_id: string; lesson_id: string | number; text: string };
export type IntegrityFlag = {
  lecture: string; title: string;
  /** Fit of this transcript to its own label, and its rank among the course's transcripts. */
  ownScore: number; ownRank: number;
  bestMatch: string; bestTitle: string;
  /** Fit of this transcript to the other label; it beats that lesson's own transcript by `ratio`. */
  bestScore: number;
  /** Label words of the best match that occur in this transcript, strongest first. */
  evidence: string[];
};
export type IntegrityReport = { checked: number; unchecked: string[]; flagged: IntegrityFlag[] };
export type IntegrityOptions = { ratio?: number; ownTop?: number };

/** `scripts/check-integrity.ts --seeded` measures these on swapped transcripts. */
export const INTEGRITY_DEFAULTS = { ratio: 2, ownTop: 2 };
/** A mismatch must rank outside the top quarter both ways (transcripts per label, labels per transcript). */
const DEPTH = 0.25;

// Words that name a lecture's position or format rather than its topic.
const GENERIC = new Set(analyze("lecture lectures lec module modules week weeks part parts session sessions demo demos introduction introductory continued continuation tutorial tutorials assignment assignments solution solutions recap review overview summary unit chapter topic topics course"));

function label(lesson: IntegrityLesson): Set<string> {
  const text = `${cleanTitle(fixText(lesson.title ?? ""))} ${fixText(lesson.concepts_covered ?? "")}`;
  return new Set(analyze(text).filter(token => !GENERIC.has(token) && !/\d/.test(token)));
}

const key = (row: { course_id: string; lesson_id: string | number }) => `${row.course_id}/${row.lesson_id}`;
const round = (value: number) => Math.round(value * 1000) / 1000;

export function checkIntegrity(lessons: readonly IntegrityLesson[], passages: readonly IntegrityPassage[], options: IntegrityOptions = {}): IntegrityReport {
  const { ratio, ownTop } = { ...INTEGRITY_DEFAULTS, ...options };
  const counts = new Map<string, { tf: Map<string, number>; length: number }>();
  for (const passage of passages) {
    let doc = counts.get(key(passage));
    if (!doc) counts.set(key(passage), doc = { tf: new Map(), length: 0 });
    for (const token of analyze(passage.text)) { doc.tf.set(token, (doc.tf.get(token) ?? 0) + 1); doc.length++; }
  }
  const byCourse = new Map<string, IntegrityLesson[]>();
  for (const lesson of lessons) {
    const list = byCourse.get(lesson.course_id) ?? [];
    if (!list.some(other => key(other) === key(lesson))) list.push(lesson);
    byCourse.set(lesson.course_id, list);
  }
  const report: IntegrityReport = { checked: 0, unchecked: [], flagged: [] };
  for (const [, courseLessons] of [...byCourse].sort(([a], [b]) => a.localeCompare(b))) {
    const captioned = courseLessons.filter(lesson => counts.get(key(lesson))?.length);
    const n = captioned.length;
    // Course-level idf: words every transcript uses (the course's own subject) carry no signal.
    const df = new Map<string, number>();
    for (const lesson of captioned) for (const token of counts.get(key(lesson))!.tf.keys()) df.set(token, (df.get(token) ?? 0) + 1);
    const idf = (token: string) => Math.log((n + 1) / ((df.get(token) ?? 0) + 1));
    const labels = new Map(captioned.map(lesson => [key(lesson), label(lesson)]));
    const group = new Map(captioned.map(lesson => [key(lesson), [...labels.get(key(lesson))!].sort().join(" ")]));
    const usable = captioned.filter(lesson => [...labels.get(key(lesson))!].some(token => idf(token) > 0));
    // Density fit: idf-weighted log term density of the label's words in the transcript.
    const fit = (doc: { tf: Map<string, number>; length: number }, tokens: Set<string>) => {
      let total = 0, matched = 0;
      for (const token of tokens) { const w = idf(token); total += w; matched += w * Math.log1p(1000 * (doc.tf.get(token) ?? 0) / doc.length); }
      return total ? matched / total : 0;
    };
    // Candidate labels include lessons without captions: a caption may belong to their slot.
    const candidates = courseLessons.filter(lesson => [...label(lesson)].some(token => idf(token) > 0));
    for (const lesson of candidates) if (!labels.has(key(lesson))) { labels.set(key(lesson), label(lesson)); group.set(key(lesson), [...labels.get(key(lesson))!].sort().join(" ")); }
    // scores[i][j]: transcript of usable[i] against the label of candidates[j].
    const scores = usable.map(lesson => candidates.map(other => fit(counts.get(key(lesson))!, labels.get(key(other))!)));
    const self = usable.map(lesson => candidates.indexOf(lesson));
    const median = [...usable.map((_, i) => scores[i][self[i]])].sort((a, b) => a - b)[Math.floor(usable.length / 2)] ?? 0;
    for (const lesson of captioned) if (n < 3 || !usable.includes(lesson)) report.unchecked.push(key(lesson));
    if (n < 3) continue;
    for (let i = 0; i < usable.length; i++) {
      report.checked++;
      const lesson = usable[i], own = group.get(key(lesson))!, ownScore = scores[i][self[i]];
      // Column rank: this transcript among the course's transcripts for its own label.
      // Ties count against the lesson: a label none of whose words occur ranks last, not first.
      const ownRank = 1 + usable.filter((other, k) => group.get(key(other)) !== own && scores[k][self[i]] >= ownScore).length;
      // Row rank: its own label among every lesson label for this transcript.
      const labelRank = 1 + candidates.filter((other, j) => group.get(key(other)) !== own && scores[i][j] >= ownScore).length;
      const deep = Math.max(ownTop, Math.ceil(usable.length * DEPTH));
      if (ownRank <= deep || labelRank <= Math.max(ownTop, Math.ceil(candidates.length * DEPTH)) || ownScore * ratio > median) continue;
      let best = -1, bestScore = -Infinity;
      for (let j = 0; j < candidates.length; j++) if (group.get(key(candidates[j])) !== own && scores[i][j] > bestScore) { best = j; bestScore = scores[i][j]; }
      if (best < 0) continue;
      const match = candidates[best], ownTokens = labels.get(key(lesson))!, tf = counts.get(key(lesson))!.tf;
      const evidence = [...labels.get(key(match))!].filter(token => tf.has(token) && !ownTokens.has(token))
        .sort((a, b) => idf(b) - idf(a) || a.localeCompare(b)).slice(0, 8);
      report.flagged.push({
        lecture: key(lesson), title: lesson.title ?? "", ownScore: round(ownScore), ownRank,
        bestMatch: key(match), bestTitle: match.title ?? "", bestScore: round(bestScore), evidence,
      });
    }
  }
  return report;
}
