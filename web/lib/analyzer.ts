/**
 * One text analyzer for index building and queries, in Node and the browser. Any change here changes
 * index terms, so rebuild the index after editing it.
 */
import { stem } from "./porter2.ts";
import { COMPOUNDS } from "./compounds.ts";

const STOPWORDS = new Set(("a an and are as at be been being but by can could did do does for from had has have he her here him his how i if in into is it its let me more my no not of on or our s she so some than that the their them then there these they this those to us was we were what when where which who will with would you your").split(" "));

/** Reviewed misspellings seen in transcripts and queries. */
const MISSPELLINGS: Record<string, string> = Object.assign(Object.create(null), {
  backpropogation: "backpropagation", propogation: "propagation", dikstra: "dijkstra", djikstra: "dijkstra",
  dijsktra: "dijkstra", euclidian: "euclidean", phising: "phishing", multiplexor: "multiplexer",
  multiplexors: "multiplexers", processer: "processor", complier: "compiler", binay: "binary",
  claassification: "classification",
});

const UK_TO_US: Record<string, string> = Object.assign(Object.create(null), {
  colour: "color", colours: "colors", colouring: "coloring", coloured: "colored", neighbour: "neighbor",
  neighbours: "neighbors", neighbouring: "neighboring", neighbourhood: "neighborhood", behaviour: "behavior",
  behaviours: "behaviors", centre: "center", centres: "centers", labour: "labor", favour: "favor", honour: "honor",
  flavour: "flavor", analyse: "analyze", analysed: "analyzed", analysing: "analyzing", analyser: "analyzer",
  catalogue: "catalog", dialogue: "dialog", analogue: "analog", modelling: "modeling", modelled: "modeled",
  labelled: "labeled", labelling: "labeling", programme: "program", programmes: "programs", defence: "defense",
  licence: "license", grey: "gray", fibre: "fiber", metre: "meter", litre: "liter", travelling: "traveling",
  cancelled: "canceled", tokenise: "tokenize",
});

/**
 * Roots whose -ise spellings fold to -ize (normalise, normalisation). A fixed reviewed list, so index and
 * query analysis agree without shipping the corpus vocabulary; it includes roots whose -iz- form occurs
 * in the transcripts, except caption noise.
 */
const ISE_ROOTS = new Set(("author capital categor central character critic custom digit discret emphas final formal general global " +
  "hypothes initial linear local material maxim memor minim modular normal optim organ parallel parameter parametr " +
  "parenthes penal personal polar priorit quant random raster real recogn regular sanit serial special stabil standard " +
  "summar symbol synchron synthes token unauthor underutil util vector virtual visual").split(" "));

const COMPOUND_TOKENS = new Map(COMPOUNDS.map(([pair, joined]) => [pair, joined]));

/** Reviewed spelling repair for one lowercase word, or the word unchanged. */
export function respell(word: string): string {
  return MISSPELLINGS[word] ?? word;
}

export function isStopword(word: string): boolean {
  return STOPWORDS.has(word);
}

/** Lowercase surface words; possessive 's removed; keeps C++ and C#. */
export function words(text: string): string[] {
  return text.toLowerCase().replace(/[’']s\b/g, "").match(/[a-z0-9]+(?:\+\+|#)?/g) ?? [];
}

function fold(word: string): string {
  if (UK_TO_US[word]) return UK_TO_US[word];
  const match = word.match(/^(.{3,})is(e|es|ed|er|ers|ing|ation|ations|able)$/);
  return match && ISE_ROOTS.has(match[1]) ? `${match[1]}iz${match[2]}` : word;
}

const canonical = new Map<string, string>();
/** Index form of one surface word: misspelling repair, UK→US fold, then Porter2 for alphabetic words. */
export function canon(word: string): string {
  let result = canonical.get(word);
  if (result === undefined) {
    const repaired = fold(MISSPELLINGS[word] ?? word);
    result = /^[a-z]+$/.test(repaired) ? stem(repaired) : repaired;
    if (canonical.size > 200_000) canonical.clear();
    canonical.set(word, result);
  }
  return result;
}

/** Index tokens: canonical non-stopwords, plus one joined token per reviewed compound pair. Repeats kept. */
export function analyze(text: string): string[] {
  const surface = words(text);
  const tokens: string[] = [];
  for (const word of surface) if (!STOPWORDS.has(word)) tokens.push(canon(word));
  for (let i = 0; i + 1 < surface.length; i++) {
    const joined = COMPOUND_TOKENS.get(`${surface[i]} ${surface[i + 1]}`);
    if (joined) tokens.push(canon(joined));
  }
  return tokens;
}

/** Repairs mis-decoded UTF-8 and whitespace in titles. */
export function fixText(text: string): string {
  return text.replace(/â€‹/g, "").replace(/â€“/g, "-").replace(/â€™/g, "'").replace(/â€œ|â€\u009d|â€/g, '"')
    .replace(/​/g, "").replace(/\s+/g, " ").trim();
}

/** Title text used for matching and embedding: repaired, without "Lecture 12:" style prefixes. */
export function cleanTitle(raw: string): string {
  let title = fixText(raw).replace(/\|.*$/, "");
  title = title.replace(/^(?:week\s*\d+\s*:\s*)?(?:lecture|lectuere|lec|tutorial)[\s-]*\d*[a-z]?\s*[:.\-]?\s*/i, "");
  title = title.replace(/\(\s*\d+\s*min\s*\)/i, "").replace(/-\s*week\s*\d+\s*$/i, "").replace(/\(contd\.?\.?\)/i, "");
  title = title.replace(/[?"]+\s*$/, "").replace(/^["\s]+/, "").trim();
  return /^(mod\d+lec\d+|lecture\s*\d*[a-z]?|\d*)$/i.test(title) ? "" : title;
}
