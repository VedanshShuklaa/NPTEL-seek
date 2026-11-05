import assert from "node:assert/strict";
import test from "node:test";
import { canon } from "../lib/analyzer.ts";
import { planQuery, Speller, stripQuestion } from "../lib/query.ts";

test("BST case variants expand to binary search tree; context, meaning and literal choices remain", () => {
  for (const query of ["BST", "bst", "Bst"]) {
    const plan = planQuery(query);
    assert.equal(plan.denseQuery, "binary search tree");
    assert.deepEqual(plan.variants[0].expansion, ["binary search tree"]);
    assert.ok(plan.variants.some(variant => variant.text === query));
    assert.equal(plan.interpretations[0].meaning, "binary search tree");
    assert.ok(plan.interpretations[0].alternatives.includes("bounded skew tree"));
  }
  assert.equal(planQuery("BST clock synthesis").denseQuery, "bounded skew tree clock synthesis");
  assert.equal(planQuery("BST clock synthesis", {meaning: "binary search tree"}).denseQuery, "binary search tree clock synthesis");
  assert.equal(planQuery("BST", {meaning: "bounded skew tree"}).denseQuery, "bounded skew tree");
  assert.equal(planQuery("BSTs").interpretations[0].acronym, "BST");
  const literal = planQuery("BST", {literal: true});
  assert.deepEqual(literal.variants, [{text: "BST", weight: 1}]);
  assert.deepEqual(literal.interpretations, []);
});

test("Indian syllabus short forms expand to subject names, plural forms included", () => {
  const meaning = (query: string) => planQuery(query).interpretations.map(item => item.meaning);
  assert.deepEqual(meaning("DAA greedy"), ["design and analysis of algorithms"]);
  assert.deepEqual(meaning("COA pipelining"), ["computer organization and architecture"]);
  assert.deepEqual(meaning("TOC"), ["theory of computation"]);
  assert.deepEqual(meaning("CN"), ["computer networks"]);
  assert.deepEqual(meaning("OOPs"), ["object oriented programming"]);
  assert.deepEqual(meaning("DSA"), ["data structures and algorithms"]);
  assert.equal(planQuery("DAA greedy").denseQuery, "design and analysis of algorithms greedy");
  // Ambiguous short forms keep their second meaning selectable.
  assert.ok(planQuery("DS").interpretations[0].alternatives.includes("data science"));
  assert.ok(planQuery("DIP").interpretations[0].alternatives.includes("dependency inversion principle"));
});

test("short forms added for the full collection expand, and plain words stay untouched", () => {
  const meaning = (query: string) => planQuery(query).interpretations.map(item => item.meaning);
  assert.deepEqual(meaning("AVL"), ["avl balanced search tree"]);
  assert.deepEqual(meaning("dns"), ["domain name system"]);
  assert.deepEqual(meaning("BCNF decomposition"), ["boyce codd normal form"]);
  assert.deepEqual(meaning("SJF"), ["shortest job first cpu scheduling"]);
  assert.ok(planQuery("PCB").interpretations[0].alternatives.includes("printed circuit board"));
  assert.ok(planQuery("MAC").interpretations[0].alternatives.includes("message authentication code"));
  for (const word of ["and", "get", "map", "arm", "post", "add"]) assert.deepEqual(meaning(word), [], word);
});

test("question wording is stripped around the topic but never to nothing", () => {
  assert.equal(stripQuestion("what is a binary search tree?"), "binary search tree");
  assert.equal(stripQuestion("how does quicksort work"), "quicksort");
  assert.equal(stripQuestion("what is the"), "what is the");
  assert.equal(planQuery("explain deadlock prevention").text, "deadlock prevention");
});

test("typos correct against the collection vocabulary; glossary acronyms and unknown words are left alone", () => {
  const df: Record<string, number> = { dijkstra: 50, amit: 100 };
  const speller = new Speller([["dijkstra", 50], ["amit", 100]], term => df[term] ?? 0);
  const typo = planQuery("djkstra algorithm", {}, speller);
  assert.equal(typo.text, "dijkstra algorithm");
  assert.deepEqual(typo.corrections, [{from: "djkstra", to: "dijkstra"}]);
  assert.deepEqual(planQuery("djikstra", {}, speller).corrections, [{from: "djikstra", to: "dijkstra"}]);
  const acronym = planQuery("amat", {}, speller);
  assert.deepEqual(acronym.corrections, []);
  assert.equal(acronym.interpretations[0].meaning, "average memory access time");
  for (const query of ["XQZ", "bstar", "abstention", "cache coherence"]) {
    const plan = planQuery(query, {}, speller);
    assert.deepEqual(plan.interpretations, []);
    assert.deepEqual(plan.corrections, []);
    assert.deepEqual(plan.variants, [{text: query, weight: 1}]);
  }
});

test("a rare but present word keeps its reading and gains a corrected one", () => {
  const speller = new Speller([["hashing", 900]], term => term === canon("hasing") ? 3 : 0);
  const plan = planQuery("hasing", {}, speller);
  assert.deepEqual(plan.variants.map(variant => variant.text), ["hasing", "hashing"]);
  assert.equal(plan.denseQuery, "hashing");
});
