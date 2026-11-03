/**
 * Index over generated student questions: a ranking signal only. It holds analyzed terms, the lecture
 * and the anchor (a real passage of that lecture) per question, never the question text. No Node APIs.
 */
import { analyze } from "./analyzer.ts";
import type { Variant } from "./query.ts";
import { encodePostings, KeywordIndex } from "./search.ts";

export type QuestionMeta = { count: number; terms: string[]; df: number[]; offsets: number[] };
export type QuestionRow = { lecture: number; anchor: number; terms: string[] };
export type QuestionIndex = { index: KeywordIndex; anchors: Uint32Array };

/** Layout: Uint16 lecture and Uint16 distinct-term count per question, Uint32 anchor per question, then postings. */
export function encodeQuestions(rows: readonly QuestionRow[]): { meta: QuestionMeta; bytes: Uint8Array } {
  const postings = new Map<string, number[]>();
  const lengths = rows.map((row, id) => {
    const terms = new Set(row.terms);
    for (const term of terms) { let list = postings.get(term); if (!list) postings.set(term, list = []); list.push(id, 1); }
    return terms.size;
  });
  const meta: QuestionMeta = { count: rows.length, terms: [], df: [], offsets: [0] };
  const encoded: Uint8Array[] = [];
  for (const term of [...postings.keys()].sort()) {
    const list = postings.get(term)!, bytes = encodePostings(list);
    meta.terms.push(term); meta.df.push(list.length / 2); meta.offsets.push(meta.offsets.at(-1)! + bytes.length);
    encoded.push(bytes);
  }
  const head = rows.length * 8, output = new Uint8Array(head + meta.offsets.at(-1)!), view = new DataView(output.buffer);
  rows.forEach((row, i) => {
    view.setUint16(i * 2, row.lecture, true);
    view.setUint16((rows.length + i) * 2, Math.min(lengths[i], 65_535), true);
    view.setUint32(rows.length * 4 + i * 4, row.anchor, true);
  });
  let at = head;
  for (const bytes of encoded) { output.set(bytes, at); at += bytes.length; }
  return { meta, bytes: output };
}

export function decodeQuestions(meta: QuestionMeta, bytes: Uint8Array, lectures: readonly { first: number; windows: number }[]): QuestionIndex {
  const { count } = meta;
  if (bytes.length < count * 8) throw new Error("Question index count integrity failed");
  const lectureOf = new Uint16Array(bytes.slice(0, count * 2).buffer);
  const lengths = new Uint16Array(bytes.slice(count * 2, count * 4).buffer);
  const anchors = new Uint32Array(bytes.slice(count * 4, count * 8).buffer);
  for (let id = 0; id < count; id++) {
    const lecture = lectures[lectureOf[id]];
    if (!lecture || anchors[id] < lecture.first || anchors[id] >= lecture.first + lecture.windows) throw new Error("Question anchor integrity failed");
  }
  return { index: new KeywordIndex({ count, averageLength: 0, lengths, lectureOf, terms: meta.terms, df: meta.df, offsets: meta.offsets, postings: bytes.subarray(count * 8) }), anchors };
}

/**
 * Best keyword match per lecture among its questions, max-merged over variants. A question scores like
 * a lecture title: squared IDF-weighted coverage of the query, scaled by how much of the question the
 * query accounts for. Returns the score and the anchor passage of the winning question.
 */
export function questionMatches(questions: QuestionIndex, variants: readonly Variant[], lectures: number): { score: Float32Array; anchor: Int32Array } {
  const { index, anchors } = questions;
  const score = new Float32Array(lectures), anchor = new Int32Array(lectures).fill(-1);
  const idf = (term: string) => Math.log(1 + (index.count - index.df(term) + 0.5) / (index.df(term) + 0.5));
  for (const variant of variants) {
    const tokens = [...new Set(analyze(variant.text))];
    if (!tokens.length) continue;
    const share = new Map<string, number>();
    for (const meaning of variant.expansion ?? []) {
      const parts = [...new Set(analyze(meaning))];
      for (const part of parts) share.set(part, 1 / parts.length);
    }
    const weight = (token: string) => idf(token) * (share.get(token) ?? 1);
    const total = tokens.reduce((sum, token) => sum + weight(token), 0) || 1;
    const covered = new Map<number, number>(), matched = new Map<number, number>();
    for (const token of tokens) {
      const postings = index.postings(token), value = weight(token);
      for (let i = 0; i < postings.length; i += 2) {
        const id = postings[i];
        covered.set(id, (covered.get(id) ?? 0) + value);
        matched.set(id, (matched.get(id) ?? 0) + 1);
      }
    }
    for (const [id, value] of covered) {
      const coverage = value / total, focus = index.lengths[id] ? matched.get(id)! / index.lengths[id] : 0;
      const result = variant.weight * coverage * coverage * (0.5 + 0.5 * focus), lecture = index.lectureOf[id];
      if (result > score[lecture]) { score[lecture] = result; anchor[lecture] = anchors[id]; }
    }
  }
  return { score, anchor };
}
