import assert from "node:assert/strict";
import test from "node:test";
import { buildPrompt, corpusIdf, lectureInputs, MAX_EXCERPT_CHARS, parseQuestions, sampleByHash, selectPassages } from "../scripts/question-prompt.ts";
import type { Passage } from "../scripts/search-artifacts.ts";

function row(lesson: number, start: number, text: string, title = "Sorting"): Passage {
  return { id: `p-${lesson}-${start}`, lang: "en", course_id: "1", lesson_id: lesson, course_title: "Algorithms", title, youtube_id: "CSkN0wj0zZU", start_s: start, end_s: start + 30, text };
}

const filler = "so now let us see what we are going to do next in this part okay";

test("selectPassages prefers distinctive windows and keeps them in time order", () => {
  const rows = [
    row(1, 0, filler), row(1, 30, "heapify sifts the root down until the heap property holds again"),
    row(1, 60, filler + " right"), row(1, 90, "quicksort partitions around a pivot and recurses on both sides"),
    ...Array.from({ length: 40 }, (_, i) => row(2, i * 30, `${filler} number ${i}`)),
  ];
  const chosen = selectPassages(rows.slice(0, 4), corpusIdf(rows), 2);
  assert.deepEqual(chosen.map(item => item.start_s), [30, 90]);
});

test("selectPassages skips a near copy of a window it already chose", () => {
  const same = "quicksort partitions around a pivot and recurses on both sides of the pivot";
  const rows = [row(1, 0, same), row(1, 30, same + " again"), row(1, 60, "heapify sifts the root down until the heap property holds")];
  const chosen = selectPassages(rows, corpusIdf(rows), 2);
  assert.equal(chosen.length, 2);
  assert.ok(chosen.some(item => item.start_s === 60));
});

test("selectPassages stays under the excerpt cap", () => {
  const long = (i: number) => `topic${i} ` + "word ".repeat(300);
  const rows = Array.from({ length: 10 }, (_, i) => row(1, i * 30, long(i)));
  const total = selectPassages(rows, corpusIdf(rows), 8).reduce((sum, item) => sum + item.text.length, 0);
  assert.ok(total <= MAX_EXCERPT_CHARS, `excerpts were ${total} characters`);
});

test("lectureInputs groups rows per lecture and attaches concepts only when present", () => {
  const rows = [row(1, 0, "alpha beta gamma delta epsilon zeta eta theta"), row(2, 0, "iota kappa lambda mu nu xi omicron pi", "Hashing")];
  const inputs = lectureInputs(rows, new Map([["1/2", "Hash tables"]]));
  assert.deepEqual(inputs.map(input => input.key), ["1/1", "1/2"]);
  assert.equal(inputs[0].concepts, undefined);
  assert.equal(inputs[1].concepts, "Hash tables");
  assert.equal(inputs[1].title, "Hashing");
});

test("lectureInputs ignores concepts too long to be one lecture's topics", () => {
  const rows = [row(1, 0, "alpha beta gamma delta epsilon zeta eta theta")];
  const inputs = lectureInputs(rows, new Map([["1/1", "Check out our program! ".repeat(100)]]));
  assert.equal(inputs[0].concepts, undefined);
});

test("buildPrompt carries course, title, concepts and excerpts", () => {
  const prompt = buildPrompt({ key: "1/2", course: "Algorithms", title: "Hashing", concepts: "Hash tables", excerpts: ["iota kappa"] });
  for (const part of ["Algorithms", "Hashing", "Hash tables", "iota kappa"]) assert.ok(prompt.includes(part), part);
});

test("buildPrompt leaves out the concepts line when a lecture has none", () => {
  const prompt = buildPrompt({ key: "1/1", course: "Algorithms", title: "Sorting", excerpts: ["alpha"] });
  assert.ok(!prompt.includes("Topics listed by the course"));
});

test("parseQuestions reads ideas and searches and drops admin talk, vague words, repeats and bad lengths", () => {
  const { ideas, questions } = parseQuestions([
    "IDEA: heap",
    "- how does a tree keep its smallest item on top?",
    "- how does a tree keep the smallest item on top",
    "- what did the professor say about sorted trees",
    "- short",
    "- one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone",
    "IDEA: quicksort",
    "-   splitting a list around a chosen middle value  ",
    "- why does it get slow on sorted input",
    "some chatter the model added",
  ].join("\n"));
  assert.deepEqual(ideas, ["heap", "quicksort"]);
  assert.deepEqual(questions, ["how does a tree keep the smallest item on top", "splitting a list around a chosen middle value"]);
});

test("parseQuestions drops a search that repeats its idea's whole name, but keeps partial overlap", () => {
  const { questions } = parseQuestions("IDEA: branch prediction\n- how does branch prediction help a pipeline\n- guessing which branch a processor should fetch next");
  assert.deepEqual(questions, ["guessing which branch a processor should fetch next"]);
});

test("parseQuestions discards only the partial last line of a truncated reply", () => {
  const reply = "IDEA: hashing\n- turning a long key into a small table position\n- what happens when two keys land on the";
  assert.equal(parseQuestions(reply, true).questions.length, 1);
  assert.equal(parseQuestions(reply, false).questions.length, 2);
});

test("parseQuestions returns nothing for a reply with no list", () => {
  assert.deepEqual(parseQuestions("I cannot help with that."), { ideas: [], questions: [] });
  assert.deepEqual(parseQuestions(""), { ideas: [], questions: [] });
});

test("sampleByHash is stable and independent of input order", () => {
  const keys = Array.from({ length: 200 }, (_, i) => `1/${i}`);
  const first = sampleByHash(keys, 10);
  assert.equal(first.length, 10);
  assert.deepEqual(sampleByHash([...keys].reverse(), 10), first);
});
