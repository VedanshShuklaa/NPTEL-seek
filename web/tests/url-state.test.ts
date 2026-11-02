import assert from "node:assert/strict";
import test from "node:test";
import { readSearchState, searchQueryString } from "../lib/url-state.ts";

test("a shared link restores query, mode and options", () => {
  assert.deepEqual(readSearchState("?q=BST&mode=hybrid&meaning=bounded+skew+tree"),
    { query: "BST", mode: "hybrid", options: { meaning: "bounded skew tree" } });
  assert.deepEqual(readSearchState("?q=BST&literal=1"), { query: "BST", mode: "keyword", options: { literal: true } });
});

test("missing, blank or unknown values fall back to a keyword search or no search", () => {
  assert.equal(readSearchState(""), null);
  assert.equal(readSearchState("?q=%20%20"), null);
  assert.equal(readSearchState("?mode=hybrid"), null);
  assert.deepEqual(readSearchState("?q=deadlock&mode=semantic&literal=yes"), { query: "deadlock", mode: "keyword", options: {} });
});

test("literal wording wins over an explicit meaning, as in the search form", () => {
  assert.deepEqual(readSearchState("?q=BST&literal=1&meaning=bounded+skew+tree")?.options, { literal: true });
});

test("oversized parameters are clipped to the search field's limits", () => {
  const state = readSearchState(`?q=${"a".repeat(900)}&meaning=${"b".repeat(400)}`);
  assert.equal(state?.query.length, 500);
  assert.equal(state?.options.meaning?.length, 200);
});

test("the query string round-trips and omits defaults", () => {
  assert.equal(searchQueryString({ query: "cache coherence", mode: "keyword", options: {} }), "?q=cache+coherence");
  assert.equal(searchQueryString({ query: "BST", mode: "hybrid", options: { meaning: "bounded skew tree" } }), "?q=BST&mode=hybrid&meaning=bounded+skew+tree");
  assert.equal(searchQueryString({ query: "BST", mode: "keyword", options: { literal: true, meaning: "ignored" } }), "?q=BST&literal=1");
  for (const state of [
    { query: "C++ & pointers?", mode: "hybrid" as const, options: {} },
    { query: "BST", mode: "keyword" as const, options: { literal: true } },
  ]) assert.deepEqual(readSearchState(searchQueryString(state)), state);
});
