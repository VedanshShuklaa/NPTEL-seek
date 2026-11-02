import { canon, isStopword, respell, words } from "./analyzer.ts";
import { GLOSSARY } from "./glossary.ts";

export type QueryOptions = { literal?: boolean; meaning?: string };
export type Interpretation = { acronym: string; meaning: string; alternatives: string[] };
export type Correction = { from: string; to: string };
/** One reading of the query. `expansion` lists acronym meanings; each counts as one concept. */
export type Variant = { text: string; weight: number; expansion?: string[] };
export type QueryPlan = {
  query: string;
  /** The wording actually searched first, after question stripping and spelling repair. */
  text: string;
  variants: Variant[];
  denseQuery: string;
  corrections: Correction[];
  interpretations: Interpretation[];
};

const LEAD = /^(?:what\s+(?:is|are)\s+(?:an?\s+|the\s+)?|what\s+do\s+you\s+mean\s+by\s+|how\s+(?:do|does|did|can|to|is|are)\s+(?:i\s+|we\s+|you\s+|a\s+|an\s+|the\s+)?|why\s+(?:do|does|is|are)\s+(?:we\s+|a\s+|an\s+|the\s+)?|define\s+|explain\s+|describe\s+|meaning\s+of\s+|definition\s+of\s+|tell\s+me\s+about\s+)/i;
const TRAIL = /\s+(?:work|works|mean|means|meaning|definition|explained|tutorial|lectures?|in\s+detail)\??$/i;
const BST_CONTEXT = /\b(?:clock|clocks|skew|vlsi|synthesis|bounded)\b/i;

/** Removes question wording around the topic; keeps the original if nothing meaningful remains. */
export function stripQuestion(query: string): string {
  const topic = query.trim().replace(/\?+$/, "").replace(LEAD, "").replace(TRAIL, "").trim();
  return topic && words(topic).some(word => !isStopword(word)) ? topic : query.trim();
}

function glossaryKey(word: string): string | null {
  const low = word.toLowerCase();
  if (GLOSSARY[low]) return low;
  return low.length > 3 && low.endsWith("s") && GLOSSARY[low.slice(0, -1)] ? low.slice(0, -1) : null;
}

/** Damerau-Levenshtein distance, or max + 1 once it is certain to exceed max. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = new Array(b.length + 1).fill(0), previous = Array.from({length: b.length + 1}, (_, j) => j), current = new Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let value = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, before[j - 2] + 1);
      current[j] = value;
      best = Math.min(best, value);
    }
    if (best > max) return max + 1;
    [before, previous, current] = [previous, current, before];
  }
  return previous[b.length];
}

/** Corrects rare or unknown query words against the collection's own surface vocabulary. */
export class Speller {
  private candidates: [string, number][];
  private df: (term: string) => number;

  constructor(vocabulary: [string, number][], df: (term: string) => number) {
    this.candidates = vocabulary.filter(([word, count]) => count >= 10 && word.length >= 3 && /^[a-z]+$/.test(word));
    this.df = df;
  }

  correct(word: string): { to: string; replace: boolean } | null {
    if (word.length < 4 || !/^[a-z]+$/.test(word) || isStopword(word)) return null;
    const own = this.df(canon(word));
    if (own >= 40) return null;
    const max = word.length <= 5 ? 1 : 2;
    let best: string | null = null, bestDistance = max + 1, bestDf = 0;
    for (const [candidate, df] of this.candidates) {
      if (candidate === word || Math.abs(candidate.length - word.length) > max || df < Math.max(10, own * 20)) continue;
      const d = distance(word, candidate, max);
      if (d > max) continue;
      if (word.length <= 5) {
        if (candidate[0] !== word[0] || candidate.at(-1) !== word.at(-1) || candidate.length < word.length) continue;
        if (candidate.length === word.length && candidate[1] !== word[1]) continue;
      } else if (candidate[0] !== word[0] && d > 1) continue;
      if (d < bestDistance || (d === bestDistance && df > bestDf)) { best = candidate; bestDistance = d; bestDf = df; }
    }
    return best ? { to: best, replace: own === 0 } : null;
  }
}

const WORD = /[A-Za-z]+/g;

export function planQuery(query: string, options: QueryOptions = {}, speller?: Speller): QueryPlan {
  if (options.literal) return { query, text: query, variants: [{ text: query, weight: 1 }], denseQuery: query, corrections: [], interpretations: [] };
  const corrections: Correction[] = [];
  const stripped = stripQuestion(query).replace(WORD, word => {
    const repaired = respell(word.toLowerCase());
    if (repaired === word.toLowerCase()) return word;
    corrections.push({ from: word, to: repaired });
    return repaired;
  });
  // Unknown words are replaced; rare-but-present words keep their reading and gain a corrected one.
  const decisions: ({ to: string; replace: boolean } | null)[] = [];
  stripped.replace(WORD, word => {
    const decision = glossaryKey(word) ? null : speller?.correct(word.toLowerCase()) ?? null;
    if (decision) corrections.push({ from: word, to: decision.to });
    decisions.push(decision);
    return word;
  });
  let at = 0;
  const text = stripped.replace(WORD, word => { const decision = decisions[at++]; return decision?.replace ? decision.to : word; });
  at = 0;
  const alternate = stripped.replace(WORD, word => decisions[at++]?.to ?? word);
  const hasAlternate = alternate !== text;

  const selected = new Map<string, string[]>();
  const interpretations: Interpretation[] = [];
  for (const match of text.matchAll(/\b[a-z][a-z0-9]*\b/gi)) {
    const low = match[0].toLowerCase(), key = glossaryKey(low);
    if (!key || selected.has(low)) continue;
    const entry = GLOSSARY[key];
    const useAlternate = entry.alt !== undefined && (options.meaning === entry.alt[0] || (key === "bst" && BST_CONTEXT.test(text) && options.meaning !== entry.forms[0]));
    const forms = useAlternate ? entry.alt! : entry.forms;
    selected.set(low, forms);
    interpretations.push({ acronym: key.toUpperCase(), meaning: forms[0], alternatives: entry.alt ? [entry.forms[0], entry.alt[0]].filter(meaning => meaning !== forms[0]) : [] });
  }
  const expanded = text.replace(/\b[a-z][a-z0-9]*\b/gi, word => selected.get(word.toLowerCase())?.[0] ?? word);
  const variants: Variant[] = selected.size
    ? [{ text: expanded, weight: 1, expansion: [...selected.values()].map(forms => forms[0]) }, { text, weight: 0.8 }]
    : [{ text, weight: hasAlternate ? 0.6 : 1 }];
  if (hasAlternate) variants.push({ text: alternate, weight: 1 });
  return { query, text, variants, denseQuery: selected.size ? expanded : hasAlternate ? alternate : text, corrections, interpretations };
}
