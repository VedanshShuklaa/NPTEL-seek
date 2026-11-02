import assert from "node:assert/strict";
import test from "node:test";
import { checkIntegrity } from "../lib/integrity.ts";

const course = "106106931";
const lessons = [
  { course_id: course, lesson_id: 1, title: "Lists and list comprehension", concepts_covered: "List functions, comprehension syntax" },
  { course_id: course, lesson_id: 2, title: "Recursive data types: trees", concepts_covered: "Binary search trees, AVL trees, balancing" },
  { course_id: course, lesson_id: 3, title: "Computation as rewriting", concepts_covered: "Lazy evaluation, infinite lists, rewriting" },
  { course_id: course, lesson_id: 4, title: "Input and output", concepts_covered: "IO actions, putStrLn, getLine, do block" },
  { course_id: course, lesson_id: 5, title: "Lecture 5", concepts_covered: null },
];
const talk: Record<number, string> = {
  1: "today we look at list comprehension a list comprehension builds a list from another list using generators and filters list functions like map",
  2: "a binary search tree keeps keys ordered an avl tree is a balanced binary search tree after insertion we rebalance the avl tree with rotations",
  3: "haskell uses lazy evaluation so an infinite list is fine because rewriting only evaluates what is needed lazy evaluation and rewriting",
  4: "input output in haskell uses io actions putstrln prints a line getline reads a line and a do block sequences io actions",
  5: "some general remarks about the course and the final exam schedule",
};
const passages = (map: Record<number, string>) => Object.entries(map).map(([lesson, text]) => ({ course_id: course, lesson_id: Number(lesson), text }));

test("captions that fit another lesson far better than their own are flagged with evidence", () => {
  // Lesson 3's video carries lesson 2's transcript, as in the Haskell AVL case.
  const report = checkIntegrity(lessons, passages({ ...talk, 3: talk[2], 2: talk[3] }));
  const flagged = report.flagged.map(row => row.lecture).sort();
  assert.deepEqual(flagged, [`${course}/2`, `${course}/3`]);
  const row = report.flagged.find(item => item.lecture === `${course}/3`)!;
  assert.equal(row.bestMatch, `${course}/2`);
  assert.ok(row.bestScore > row.ownScore);
  assert.ok(row.ownRank > 1);
  assert.ok(row.evidence.length > 0);
});

test("correctly attached captions are not flagged and generic titles are reported as unchecked", () => {
  const report = checkIntegrity(lessons, passages(talk));
  assert.deepEqual(report.flagged, []);
  assert.deepEqual(report.unchecked, [`${course}/5`]);
  assert.equal(report.checked, 4);
});
