import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { wordpiece } from "../lib/wordpiece.ts";

type Golden = { vocab: Record<string, number>; cases: { text: string; ids: number[] }[] };
const golden = JSON.parse(await readFile(new URL("./fixtures/wordpiece-golden.json", import.meta.url), "utf8")) as Golden;
const vocab = new Map(Object.entries(golden.vocab));

test("wordpiece matches the Python tokenizer at the pinned model revision on every fixture case", () => {
  assert.ok(golden.cases.length > 400);
  for (const { text, ids } of golden.cases) assert.deepEqual(wordpiece(text, vocab), ids, text);
});

test("wordpiece splits punctuation, strips accents and marks an overlong word unknown", () => {
  const small = new Map([["c", 1], ["+", 2], ["naive", 3], ["[UNK]", 4], ["play", 5], ["##ing", 6]]);
  assert.deepEqual(wordpiece("C++", small), [1, 2, 2]);
  assert.deepEqual(wordpiece("naïve", small), [3]);
  assert.deepEqual(wordpiece("playing", small), [5, 6]);
  assert.deepEqual(wordpiece("zebra", small), [4]);
  assert.deepEqual(wordpiece("a".repeat(101), new Map([["a", 1], ["##a", 2], ["[UNK]", 4]])), [4]);
});
