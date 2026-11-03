import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { analyze } from "../lib/analyzer.ts";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";
import { encodeQuestions } from "../lib/questions.ts";
import { int4Range, packInt4 } from "../lib/search.ts";
import { loadArtifacts, writeAtomic, writeShard } from "./search-artifacts.ts";
import type { QuestionManifest } from "./search-artifacts.ts";

/** One generated question after the embedding pass. `rank` and `anchor` come from the filter pass. */
export type EmbeddedQuestion = {
  lecture: string; text: string;
  /** Position of the closest passage of its own lecture among all passages, 1 is closest. */
  rank: number;
  /** Index of that passage in the search corpus: a real caption with a real timestamp. */
  anchor: number;
};
export type QuestionForm = "bare" | "title" | "prefixed";

/**
 * The closest passage of a lecture to a unit query vector, and how many passages of other lectures
 * beat it, over unit fp32 rows. The lecture occupies `windows` rows from `first`.
 */
export function ownRank(query: Float32Array, passages: Float32Array, dimensions: number, first: number, windows: number): { rank: number; anchor: number } {
  const count = passages.length / dimensions;
  const similarity = (row: number) => {
    let dot = 0;
    for (let d = 0, at = row * dimensions; d < dimensions; d++, at++) dot += query[d] * passages[at];
    return dot;
  };
  let best = -Infinity, anchor = first;
  for (let row = first; row < first + windows; row++) {
    const value = similarity(row);
    if (value > best) { best = value; anchor = row; }
  }
  let above = 0;
  for (let row = 0; row < count; row++) {
    if (row === first) { row += windows - 1; continue; }
    if (similarity(row) > best) above++;
  }
  return { rank: above + 1, anchor };
}

/** Reads an `embedded-*` folder written by embed-questions. The `prefixed` form is the query-side vector. */
export async function readEmbedded(folder: string, form: QuestionForm) {
  const data = JSON.parse(await readFile(join(folder, "questions.json"), "utf8")) as { fingerprint: string; generator: { model: string; prompt: string }; questions: EmbeddedQuestion[] };
  const bytes = await readFile(join(folder, `${form === "prefixed" ? "query" : form}.f32`));
  return { ...data, vectors: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)) };
}

/**
 * Writes the optional question shards next to the index. Questions over `maxRank` are dropped (the
 * Doc2Query-- filter); `null` keeps all. Only terms, lecture slots, anchors and vectors are written.
 * `vectors` is fp32 with one row per entry of `questions`.
 */
export async function publishQuestions(
  input: { questions: EmbeddedQuestion[]; vectors: Float32Array; fingerprint: string; generator: { model: string; prompt: string } },
  searchFolder: string, outputFolder: string, options: { form: QuestionForm; maxRank: number | null },
): Promise<QuestionManifest> {
  const dimensions = EMBEDDING_CONFIG.dimensions;
  if (input.vectors.length !== input.questions.length * dimensions) throw new Error("Question vector count integrity failure");
  const { manifest, meta } = await loadArtifacts(searchFolder);
  if (input.fingerprint !== manifest.fingerprint) throw new Error("Question corpus fingerprint does not match the keyword index");
  const slots = new Map(meta.lectures.map((lecture, l) => [`${meta.courses[lecture.course].id}/${lecture.lesson}`, l]));
  const kept: { row: EmbeddedQuestion; source: number; lecture: number }[] = [];
  input.questions.forEach((row, source) => {
    const lecture = slots.get(row.lecture);
    if (lecture === undefined) throw new Error(`Question for unknown lecture ${row.lecture}`);
    if (options.maxRank === null || row.rank <= options.maxRank) kept.push({ row, source, lecture });
  });
  if (!kept.length) throw new Error("No question survived the filter");
  kept.sort((a, b) => a.lecture - b.lecture || a.source - b.source);
  const { meta: questionMeta, bytes } = encodeQuestions(kept.map(item => ({ lecture: item.lecture, anchor: item.row.anchor, terms: analyze(item.row.text) })));
  const vectors = new Float32Array(kept.length * dimensions);
  kept.forEach((item, i) => vectors.set(input.vectors.subarray(item.source * dimensions, (item.source + 1) * dimensions), i * dimensions));
  const range = int4Range(vectors, dimensions);
  const output: QuestionManifest = {
    version: 1, fingerprint: manifest.fingerprint, questions: kept.length, lectures: manifest.lectures, dimensions, format: "int4", range,
    config: EMBEDDING_CONFIG, form: options.form, maxRank: options.maxRank, generator: input.generator,
    meta: await writeShard(outputFolder, "questions-meta", new TextEncoder().encode(JSON.stringify(questionMeta)), 0, kept.length),
    index: await writeShard(outputFolder, "questions-index", bytes, 0, kept.length),
    vectors: await writeShard(outputFolder, "questions-int4", packInt4(vectors, dimensions, range), 0, kept.length),
  };
  await writeAtomic(join(outputFolder, "questions-manifest.json"), JSON.stringify(output, null, 2) + "\n");
  return output;
}
