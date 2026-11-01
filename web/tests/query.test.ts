import assert from "node:assert/strict";
import test from "node:test";
import { buildBM25 } from "../lib/search.ts";
import { planQuery, rankQuery, mergeVariantRanks } from "../lib/query.ts";

test("BST case variants expand to full forms; literal and contextual meanings remain available", () => {
  for (const query of ["BST", "bst", "Bst"]) {
    const plan = planQuery(query);
    assert.equal(plan.denseQuery, "binary search tree");
    assert.ok(plan.variants.includes("binary search trees"));
    assert.ok(plan.variants.includes(query));
    assert.equal(plan.interpretations[0].meaning, "binary search tree");
    assert.ok(plan.interpretations[0].alternatives.includes("bounded skew tree"));
  }
  assert.equal(planQuery("BST clock synthesis").denseQuery, "bounded skew tree clock synthesis");
  assert.equal(planQuery("BST", {meaning:"bounded skew tree"}).denseQuery,"bounded skew tree");
  assert.deepEqual(planQuery("BST",{literal:true}).variants,["BST"]);
  assert.deepEqual(planQuery("BST",{literal:true}).interpretations,[]);
});

test("query expansion preserves context and leaves unknown acronyms and substrings alone", () => {
  assert.equal(planQuery("BST insertion").denseQuery,"binary search tree insertion");
  assert.equal(planQuery("BFS and DFS").denseQuery,"breadth first search and depth first search");
  for (const query of ["XQZ", "bstar", "abstention", "cache coherence", ""]) {
    assert.deepEqual(planQuery(query).interpretations,[]);
    assert.deepEqual(planQuery(query).variants,[query]);
  }
});

test("expanded keyword retrieval finds binary search trees without losing the literal VLSI meaning", () => {
  const index=buildBM25(["Binary Search Trees. A binary search tree organizes keys.","Clock synthesis. BST bounded skew tree in VLSI.","unrelated ring theory"]);
  assert.equal(rankQuery(index,planQuery("BST"))[0].id,0);
  assert.equal(rankQuery(index,planQuery("BST",{literal:true}))[0].id,1);
  assert.equal(rankQuery(index,planQuery("BST clock synthesis"))[0].id,1);
  assert.equal(new Set(rankQuery(index,planQuery("BST")).map(hit=>hit.id)).size,2);
});

test("synonymous variants contribute at most one vote per retriever", () => {
  const first=[{id:1,score:20},{id:2,score:10}];
  assert.deepEqual(mergeVariantRanks([first,first],[1,1]),mergeVariantRanks([first],[1]));
});
