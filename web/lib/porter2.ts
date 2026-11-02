/** Snowball English (Porter2) stemmer. Input: one lowercase alphabetic word. */
const isVowel = (c: string) => "aeiouy".includes(c);
const DOUBLES = new Set(["bb", "dd", "ff", "gg", "mm", "nn", "pp", "rr", "tt"]);
const LI_ENDING = "cdeghkmnrt";
const EXCEPTIONS: Record<string, string> = Object.assign(Object.create(null), {
  skis: "ski", skies: "sky", dying: "die", lying: "lie", tying: "tie", idly: "idl", gently: "gentl",
  ugly: "ugli", early: "earli", only: "onli", singly: "singl", sky: "sky", news: "news", howe: "howe",
  atlas: "atlas", cosmos: "cosmos", bias: "bias", andes: "andes",
});
const AFTER_STEP_1A = new Set(["inning", "outing", "canning", "herring", "earring", "proceed", "exceed", "succeed"]);
const STEP_2: [string, string][] = [["ization", "ize"], ["ational", "ate"], ["fulness", "ful"], ["ousness", "ous"], ["iveness", "ive"], ["tional", "tion"], ["biliti", "ble"], ["lessli", "less"], ["entli", "ent"], ["ation", "ate"], ["alism", "al"], ["aliti", "al"], ["ousli", "ous"], ["iviti", "ive"], ["fulli", "ful"], ["enci", "ence"], ["anci", "ance"], ["abli", "able"], ["izer", "ize"], ["ator", "ate"], ["alli", "al"], ["bli", "ble"], ["ogi", "og"], ["li", ""]];
const STEP_3: [string, string][] = [["ational", "ate"], ["tional", "tion"], ["alize", "al"], ["icate", "ic"], ["iciti", "ic"], ["ative", ""], ["ical", "ic"], ["ness", ""], ["ful", ""]];
const STEP_4 = ["ement", "ance", "ence", "able", "ible", "ment", "ant", "ent", "ism", "ate", "iti", "ous", "ive", "ize", "ion", "al", "er", "ic"];

function regions(w: string): [number, number] {
  let r1 = w.length, r2 = w.length;
  if (w.startsWith("gener") || w.startsWith("arsen")) r1 = 5;
  else if (w.startsWith("commun")) r1 = 6;
  else for (let i = 1; i < w.length; i++) if (!isVowel(w[i]) && isVowel(w[i - 1])) { r1 = i + 1; break; }
  for (let i = r1 + 1; i < w.length; i++) if (!isVowel(w[i]) && isVowel(w[i - 1])) { r2 = i + 1; break; }
  return [r1, r2];
}

function shortSyllable(w: string, end = w.length): boolean {
  if (end === 2) return isVowel(w[0]) && !isVowel(w[1]);
  if (end < 3) return false;
  const [a, b, c] = [w[end - 3], w[end - 2], w[end - 1]];
  return !isVowel(a) && isVowel(b) && !isVowel(c) && !"wxY".includes(c);
}

export function stem(word: string): string {
  if (word.length <= 2) return word;
  if (EXCEPTIONS[word]) return EXCEPTIONS[word];
  let w = word.startsWith("'") ? word.slice(1) : word;
  if (w[0] === "y") w = "Y" + w.slice(1);
  w = w.replace(/([aeiouy])y/g, "$1Y");
  const [r1, r2] = regions(w);
  // Step 0 and 1a
  w = w.replace(/('s'|'s|')$/, "");
  if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (/(ied|ies)$/.test(w)) w = w.length > 4 ? w.slice(0, -2) : w.slice(0, -1);
  else if (/(us|ss)$/.test(w)) { /* unchanged */ }
  else if (w.endsWith("s") && /[aeiouy]/.test(w.slice(0, -2))) w = w.slice(0, -1);
  if (AFTER_STEP_1A.has(w)) return w.replace(/Y/g, "y");
  // Step 1b
  const eed = w.match(/(eedly|eed)$/);
  if (eed) { if (w.length - eed[1].length >= r1) w = w.slice(0, -eed[1].length) + "ee"; }
  else {
    const ed = w.match(/(ingly|edly|ing|ed)$/);
    if (ed) {
      const base = w.slice(0, -ed[1].length);
      if (/[aeiouy]/.test(base)) {
        w = base;
        if (/(at|bl|iz)$/.test(w)) w += "e";
        else if (DOUBLES.has(w.slice(-2))) w = w.slice(0, -1);
        else if (r1 >= w.length && shortSyllable(w)) w += "e";
      }
    }
  }
  // Step 1c
  if (/[^aeiouy][yY]$/.test(w) && w.length > 2) w = w.slice(0, -1) + "i";
  // Step 2
  for (const [suffix, replacement] of STEP_2) if (w.endsWith(suffix)) {
    const at = w.length - suffix.length;
    if (at >= r1 && !(suffix === "ogi" && w[at - 1] !== "l") && !(suffix === "li" && !LI_ENDING.includes(w[at - 1]))) w = w.slice(0, at) + replacement;
    break;
  }
  // Step 3
  for (const [suffix, replacement] of STEP_3) if (w.endsWith(suffix)) {
    const at = w.length - suffix.length;
    if (at >= r1 && (suffix !== "ative" || at >= r2)) w = w.slice(0, at) + replacement;
    break;
  }
  // Step 4
  for (const suffix of STEP_4) if (w.endsWith(suffix)) {
    const at = w.length - suffix.length;
    if (at >= r2 && (suffix !== "ion" || "st".includes(w[at - 1]))) w = w.slice(0, at);
    break;
  }
  // Step 5
  if (w.endsWith("e")) { const at = w.length - 1; if (at >= r2 || (at >= r1 && !shortSyllable(w, at))) w = w.slice(0, -1); }
  else if (w.endsWith("l") && w.length - 1 >= r2 && w[w.length - 2] === "l") w = w.slice(0, -1);
  return w.replace(/Y/g, "y");
}
