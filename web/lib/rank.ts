/**
 * Lecture ranker v2: a small linear model over text, title, course and (optionally) semantic features.
 * Weights come from the design study (docs/superpowers/specs/2026-11-02-search-ranker-v2-design.md)
 * and were fixed before the held-out test run. Do not tune them against the test split.
 */
import { analyze, cleanTitle, fixText } from "./analyzer.ts";
import { questionMatches } from "./questions.ts";
import type { QuestionIndex } from "./questions.ts";
import type { KeywordIndex, SearchMeta } from "./search.ts";
import { sparseMatches } from "./sparse.ts";
import type { SparseIndex } from "./sparse.ts";
import type { Variant } from "./query.ts";

export type Catalog = {
  index: KeywordIndex;
  lectures: { course: number; terms: Set<string>; first: number; windows: number }[];
  courses: { terms: Set<string> }[];
  titleDf: Map<string, number>;
  courseDf: Map<string, number>;
  /** Generated student questions, when published. Ranking signal only. */
  questions?: QuestionIndex;
  /** Learned sparse expansion per lecture, when published. Ranking signal only. */
  sparse?: SparseIndex;
};
export type Semantic = { passages: Float32Array; titles: Float32Array; questions?: Float32Array };
export type RankedLecture = { lecture: number; score: number; best: number; more: number[] };
export type QuestionWeights = { keyword: { text: number; cos: number }; hybrid: { text: number; cos: number } };

/**
 * Weight of the question features per mode, frozen from the dev grid in `scripts/tune-questions.ts`
 * (`reports/questions-tuning-dev.json`). Keyword mode stays off: every dev setting lowered paraphrase MRR.
 */
export const QUESTION_WEIGHTS: QuestionWeights = { keyword: { text: 0, cos: 0 }, hybrid: { text: 0.5, cos: 1 } };

export type SparseWeight = { weight: number; form: "ratio" | "z" };
export type SparseWeights = { keyword: SparseWeight; hybrid: SparseWeight };

/**
 * Weight of sparse expansion per mode, frozen from the dev grid in `scripts/tune-sparse.ts`
 * (`reports/sparse-tuning-dev.json`). Keyword only, by the user's decision: hybrid relies on option C.
 */
export const SPARSE_WEIGHTS: SparseWeights = { keyword: { weight: 0.5, form: "z" }, hybrid: { weight: 0, form: "ratio" } };

/**
 * Weak-match thresholds on support, set as the 5th percentile of answerable dev queries by
 * `npm run search:eval`. Internal signal only; it is not a probability and is never shown.
 */
export const WEAK_SUPPORT = { keyword: 0.331, hybrid: 0.965 };

const W = { lexMax: 1, lexTop: 0.3, title: 2, course: 1, density: 0.1, cos: 1.5, titleCos: 0.5, z0: 2 };
const K1 = 1.2, B = 0.75;

export function catalog(index: KeywordIndex, meta: SearchMeta): Catalog {
  const lectures = meta.lectures.map(lecture => ({ course: lecture.course, terms: new Set(analyze(cleanTitle(lecture.title))), first: -1, windows: 0 }));
  for (let id = 0; id < index.count; id++) {
    const lecture = lectures[index.lectureOf[id]];
    if (lecture.first < 0) lecture.first = id;
    else if (lecture.first + lecture.windows !== id) throw new Error("Search index lecture order integrity failed");
    lecture.windows++;
  }
  const courses = meta.courses.map(course => ({ terms: new Set(analyze(fixText(course.title))) }));
  const titleDf = new Map<string, number>(), courseDf = new Map<string, number>();
  for (const lecture of lectures) {
    for (const term of lecture.terms) titleDf.set(term, (titleDf.get(term) ?? 0) + 1);
    for (const term of courses[lecture.course].terms) courseDf.set(term, (courseDf.get(term) ?? 0) + 1);
  }
  return { index, lectures, courses, titleDf, courseDf };
}

const idf = (count: number, df: number) => Math.log(1 + (count - df + 0.5) / (df + 0.5));

/** NaN marks a row with no vector (a keyword-only course); it counts for nothing here. */
function standardize(values: Float32Array): (value: number) => number {
  let mean = 0, variance = 0, count = 0;
  for (const value of values) if (value === value) { mean += value; count++; }
  mean /= count || 1;
  for (const value of values) if (value === value) variance += (value - mean) ** 2;
  const deviation = Math.sqrt(variance / (count || 1)) || 1;
  return value => (value - mean) / deviation;
}

/** Text feature per window plus title and course features per lecture, max-merged over variants. */
function features(catalog: Catalog, variants: Variant[]) {
  const { index, lectures, courses } = catalog;
  const text = new Float32Array(index.count), title = new Float32Array(lectures.length), course = new Float32Array(lectures.length);
  for (const variant of variants) {
    const tokens = [...new Set(analyze(variant.text))];
    if (!tokens.length) continue;
    const share = new Map<string, number>();
    for (const meaning of variant.expansion ?? []) {
      const parts = [...new Set(analyze(meaning))];
      for (const part of parts) share.set(part, 1 / parts.length);
    }
    let ideal = 0;
    const scores = new Map<number, number>();
    for (const token of tokens) {
      const weight = idf(index.count, index.df(token)) * (share.get(token) ?? 1);
      ideal += weight;
      const postings = index.postings(token);
      for (let i = 0; i < postings.length; i += 2) {
        const id = postings[i], tf = postings[i + 1];
        const norm = K1 * (1 - B + B * index.lengths[id] / (index.averageLength || 1));
        scores.set(id, (scores.get(id) ?? 0) + weight * tf / (tf + norm));
      }
    }
    if (ideal > 0) for (const [id, score] of scores) text[id] = Math.max(text[id], variant.weight * score / ideal);
    const titleWeight = (token: string) => idf(lectures.length, catalog.titleDf.get(token) ?? 0);
    const courseWeight = (token: string) => idf(lectures.length, catalog.courseDf.get(token) ?? 0);
    const titleTotal = tokens.reduce((sum, token) => sum + titleWeight(token), 0) || 1;
    const courseTotal = tokens.reduce((sum, token) => sum + courseWeight(token), 0) || 1;
    lectures.forEach((lecture, l) => {
      let covered = 0, matched = 0, courseCovered = 0;
      const courseTerms = courses[lecture.course].terms;
      for (const token of tokens) {
        if (lecture.terms.has(token)) { covered += titleWeight(token); matched++; }
        if (courseTerms.has(token)) courseCovered += courseWeight(token);
      }
      const coverage = covered / titleTotal, focus = lecture.terms.size ? matched / lecture.terms.size : 0;
      title[l] = Math.max(title[l], variant.weight * coverage * coverage * (0.5 + 0.5 * focus));
      course[l] = Math.max(course[l], variant.weight * (courseCovered / courseTotal) ** 2);
    });
  }
  return { text, title, course };
}

export function rankLectures(catalog: Catalog, variants: Variant[], semantic?: Semantic, limit = 10, weights: QuestionWeights = QUESTION_WEIGHTS, sparseWeights: SparseWeights = SPARSE_WEIGHTS): { lectures: RankedLecture[]; support: number } {
  const { lectures } = catalog;
  const { text, title, course } = features(catalog, variants);
  const passageZ = semantic ? standardize(semantic.passages) : null;
  const titleZ = semantic ? standardize(semantic.titles) : null;
  // A similarity earns credit only once it stands two deviations above this query's corpus average.
  // Written so a NaN, a row with no vector, earns nothing.
  const lift = (z: number) => z > W.z0 ? (z - W.z0) / 10 : 0;
  // Credit a question earned goes to its anchor too, so its lecture opens at a real, related caption.
  const anchorCredit = new Map<number, number>();
  const windowScore = (id: number) => text[id] + (passageZ ? W.cos * lift(passageZ(semantic!.passages[id])) : 0) + (anchorCredit.get(id) ?? 0);
  const scores = new Float64Array(lectures.length);
  let support = 0;
  lectures.forEach((lecture, l) => {
    let a = 0, b = 0, c = 0, hits = 0, cosMax = -Infinity, ca = -Infinity, cb = -Infinity, cc = -Infinity;
    for (let id = lecture.first; id < lecture.first + lecture.windows; id++) {
      const x = text[id];
      if (x > 0) hits++;
      if (x > a) { c = b; b = a; a = x; } else if (x > b) { c = b; b = x; } else if (x > c) c = x;
      if (semantic) {
        const y = semantic.passages[id];
        if (y > cosMax) cosMax = y;
        if (y > ca) { cc = cb; cb = ca; ca = y; } else if (y > cb) { cc = cb; cb = y; } else if (y > cc) cc = y;
      }
    }
    const top3 = (a + b + c) / 3;
    let score = W.lexMax * a + W.lexTop * top3 + W.title * title[l] + W.course * course[l] + (a > 0 ? W.density * Math.sqrt(hits / lecture.windows) : 0);
    let lectureSupport = top3;
    if (semantic) {
      score += W.cos * lift(passageZ!(cosMax)) + W.titleCos * lift(titleZ!(semantic.titles[l]));
      // A lecture with no vectors can only show words, so it is held to the keyword threshold.
      if (ca === -Infinity) lectureSupport *= WEAK_SUPPORT.hybrid / WEAK_SUPPORT.keyword;
      else lectureSupport += [ca, cb, cc].map(value => Number.isFinite(value) ? value : 0).reduce((sum, value) => sum + value, 0) / 3;
    }
    scores[l] = score;
    support = Math.max(support, lectureSupport);
  });
  // Questions and sparse expansion reorder real matches and may add lectures to them. With no real match
  // at all they stay silent, so a query only they contain cannot look answered.
  const matched = scores.some(score => score > 0);
  const credit = (lecture: number, anchor: number, gain: number) => {
    if (gain <= 0) return;
    scores[lecture] += gain;
    anchorCredit.set(anchor, (anchorCredit.get(anchor) ?? 0) + gain);
  };
  if (catalog.sparse && matched) {
    const { weight, form } = semantic ? sparseWeights.hybrid : sparseWeights.keyword;
    if (weight) {
      const { ratio, raw, anchor } = sparseMatches(catalog.sparse, variants, lectures.length);
      const z = form === "z" ? standardize(raw) : null;
      lectures.forEach((lecture, l) => {
        if (anchor[l] >= 0) credit(l, lecture.first + anchor[l], weight * (z ? lift(z(raw[l])) : ratio[l]));
      });
    }
  }
  if (catalog.questions && matched) {
    const { index, anchors } = catalog.questions, weight = semantic ? weights.hybrid : weights.keyword;
    if (weight.text) {
      const matches = questionMatches(catalog.questions, variants, lectures.length);
      matches.score.forEach((value, l) => credit(l, matches.anchor[l], weight.text * value));
    }
    if (weight.cos && semantic?.questions) {
      const similarity = semantic.questions, z = standardize(similarity), closest = new Int32Array(lectures.length).fill(-1);
      for (let id = 0; id < index.count; id++) {
        const l = index.lectureOf[id];
        if (closest[l] < 0 || similarity[id] > similarity[closest[l]]) closest[l] = id;
      }
      closest.forEach((id, l) => { if (id >= 0) credit(l, anchors[id], weight.cos * lift(z(similarity[id]))); });
    }
  }
  const order =Array.from({ length: lectures.length }, (_, l) => l).filter(l => scores[l] > 0)
    .sort((x, y) => scores[y] - scores[x] || x - y).slice(0, Math.max(0, limit));
  return {
    support,
    lectures: order.map(l => {
      const { first, windows } = lectures[l];
      const ids = Array.from({ length: windows }, (_, i) => first + i).filter(id => windowScore(id) > 0)
        .sort((x, y) => windowScore(y) - windowScore(x) || x - y);
      return { lecture: l, score: scores[l], best: ids[0] ?? first, more: ids.slice(1, 3).sort((x, y) => x - y) };
    }),
  };
}
