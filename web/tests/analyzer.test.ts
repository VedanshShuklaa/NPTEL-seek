import assert from "node:assert/strict";
import test from "node:test";
import { stem } from "../lib/porter2.ts";
import { analyze, canon, cleanTitle, fixText, words } from "../lib/analyzer.ts";

test("Porter2 conflates inflections and matches Snowball reference outputs", () => {
  const expected: Record<string, string> = {
    running: "run", trees: "tree", sorting: "sort", generalization: "general", undecidability: "undecid",
    undecidable: "undecid", caresses: "caress", ponies: "poni", agreed: "agre", dying: "die", skies: "sky",
    knightly: "knight", hopefulness: "hope", communism: "communism", news: "news",
  };
  for (const [word, root] of Object.entries(expected)) assert.equal(stem(word), root, word);
});

test("canonical forms fold spelling, misspellings and plurals; technical tokens survive", () => {
  assert.equal(canon("normalisation"), canon("normalization"));
  assert.equal(canon("normalize"), canon("normalization"));
  assert.equal(canon("optimise"), canon("optimize"));
  assert.equal(canon("colour"), canon("color"));
  assert.equal(canon("djikstra"), canon("dijkstra"));
  assert.notEqual(canon("precise"), canon("precize"));
  assert.equal(canon("c++"), "c++");
  assert.equal(canon("l1"), "l1");
  assert.deepEqual(words("Dijkstra's C++ cache-coherence, C#."), ["dijkstra", "c++", "cache", "coherence", "c#"]);
});

test("compounds and reviewed phrases keep meaning that stopword removal would erase", () => {
  assert.notDeepEqual(analyze("or gate"), analyze("and gate"));
  assert.ok(analyze("for loop").length > analyze("loop").length);
  const split = new Set(analyze("quick sort"));
  assert.ok(analyze("quicksort").some(token => split.has(token)));
  assert.deepEqual(analyze("the and of"), []);
  assert.deepEqual(analyze("binary search trees"), analyze("Binary Search Tree"));
});

test("titles are repaired and lose lecture-number prefixes", () => {
  assert.equal(cleanTitle("Lecture 12: Bitcoinâ€‹ Basics (contd.)"), "Bitcoin Basics");
  assert.equal(cleanTitle("Lecture 7"), "");
  assert.equal(cleanTitle("Binary Search Trees"), "Binary Search Trees");
  assert.equal(fixText("Câ€™s   pointers"), "C's pointers");
});
