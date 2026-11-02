import assert from "node:assert/strict";
import test from "node:test";
import { passageText, prepareCorpus, titleText } from "../scripts/corpus.ts";
import { EMBEDDING_CONFIG } from "../lib/embedding.ts";

const row = (id: number, text: string, seconds = 30) => ({ id: `p${id}`, lang: "en", course_id: "1", lesson_id: 1, course_title: "Data Structures", title: "Lecture 50: Binary Search Trees", youtube_id: "CSkN0wj0zZU", start_s: id * 60, end_s: id * 60 + seconds, text });

test("index preparation drops short, near-silent and repeated windows and keeps order", () => {
  const words = "one two three four five six seven eight nine ten";
  const result = prepareCorpus([row(0, words), row(1, "one two three four five six seven"), row(2, words, 60), row(3, "  ONE two three four five six seven eight nine   ten "), row(4, words + " eleven")]);
  assert.deepEqual(result.rows.map(item => item.id), ["p0", "p4"]);
  assert.deepEqual(result.dropped, { short: 1, slow: 1, duplicate: 1 });
});

test("passages embed with course and cleaned title; title vectors read title then course", () => {
  assert.equal(passageText(row(0, " t ")), "Data Structures. Binary Search Trees. t");
  assert.equal(passageText({ ...row(0, "t"), title: "Lecture 3" }), "Data Structures. t");
  assert.equal(titleText(row(0, "t")), "Binary Search Trees. Data Structures");
  assert.equal(titleText({ ...row(0, "t"), title: "Lecture 3" }), "Data Structures");
});

test("the pinned encoder is arctic-embed-xs with the retrieval query prefix", () => {
  assert.equal(EMBEDDING_CONFIG.model, "Snowflake/snowflake-arctic-embed-xs");
  assert.equal(EMBEDDING_CONFIG.revision, "d8c86521100d3556476a063fc2342036d45c106f");
  assert.equal(EMBEDDING_CONFIG.queryPrefix, "Represent this sentence for searching relevant passages: ");
  assert.equal(EMBEDDING_CONFIG.dimensions, 384);
});
