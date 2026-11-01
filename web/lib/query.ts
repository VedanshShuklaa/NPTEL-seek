import { rankBM25 } from "./search.ts";
import type { BM25Index, Hit } from "./search.ts";

export type QueryOptions = { literal?: boolean; meaning?: string };
export type Interpretation = { acronym: string; meaning: string; alternatives: string[] };
export type QueryPlan = { query: string; variants: string[]; denseQuery: string; interpretations: Interpretation[] };

// Reviewed, intentionally small glossary. Alternatives are explicit; never invent an
// expansion for an unknown token. Corpus-driven glossary discovery remains future work.
const glossary: Record<string, {forms: string[]; alternate?: string[]}> = {
  bst: {forms:["binary search tree","binary search trees"],alternate:["bounded skew tree","bounded skew trees"]},
  bfs: {forms:["breadth first search"]},
  dfs: {forms:["depth first search"]},
  dp: {forms:["dynamic programming"]},
  dbms: {forms:["database management system","database management systems"]},
};

export function planQuery(query: string, options: QueryOptions = {}): QueryPlan {
  const interpretations: Interpretation[] = [];
  if (options.literal) return {query,variants:[query],denseQuery:query,interpretations};
  const selected = new Map<string, string[]>();
  const contextualBST = /\b(?:clock|clocks|skew|vlsi|synthesis|bounded)\b/i.test(query);
  for (const match of query.matchAll(/\b[a-z][a-z0-9]*\b/gi)) {
    const key=match[0].toLowerCase();
    if (!Object.hasOwn(glossary,key) || selected.has(key)) continue;
    const entry=glossary[key];
    const alternate = entry.alternate && (options.meaning === entry.alternate[0] || (options.meaning !== entry.forms[0] && key === "bst" && contextualBST));
    const forms = alternate ? entry.alternate! : entry.forms;
    selected.set(key,forms);
    interpretations.push({acronym:key.toUpperCase(),meaning:forms[0],alternatives:entry.alternate ? [entry.forms[0],entry.alternate[0]].filter(value=>value!==forms[0]) : []});
  }
  const expand = (plural: boolean) => query.replace(/\b[a-z][a-z0-9]*\b/gi,token=> {
    const forms=selected.get(token.toLowerCase());
    return forms ? forms[plural && forms.length>1 ? 1 : 0] : token;
  });
  const denseQuery=expand(false);
  const variants=Array.from(new Set([denseQuery,expand(true),query]));
  return {query,variants,denseQuery,interpretations};
}

/** Max weighted reciprocal rank, rather than adding a vote per synonymous variant. */
export function mergeVariantRanks(rankings: Hit[][], weights: number[], limit=100): Hit[] {
  const scores=new Map<number,number>();
  rankings.forEach((ranking,variant)=>ranking.forEach((hit,rank)=> {
    const score=(weights[variant]??1)/(60+rank+1);
    scores.set(hit.id,Math.max(scores.get(hit.id)??0,score));
  }));
  return Array.from(scores,([id,score])=>({id,score})).sort((a,b)=>b.score-a.score||a.id-b.id).slice(0,limit);
}

export function rankQuery(index: BM25Index, plan: QueryPlan, limit=100): Hit[] {
  if (!plan.interpretations.length) return rankBM25(index,plan.query,limit);
  return mergeVariantRanks(plan.variants.map(query=>rankBM25(index,query,limit)),plan.variants.map(query=>query===plan.query ? .6 : 1),limit);
}
