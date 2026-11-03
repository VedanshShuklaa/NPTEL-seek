/**
 * BERT uncased WordPiece, the query side of the sparse index, with no model and no dependency. Checked against
 * the Python tokenizer by `tests/fixtures/wordpiece-golden.json`. Adds no special tokens.
 */
const MAX_WORD = 100;
const IGNORED = /[\p{C}\u{FFFD}]/gu;
const SPLIT = /[\p{P}$+<=>^`|~]/u;
const CJK = /[\u{4E00}-\u{9FFF}\u{3400}-\u{4DBF}\u{20000}-\u{2A6DF}\u{2A700}-\u{2B73F}\u{2B740}-\u{2B81F}\u{2B820}-\u{2CEAF}\u{F900}-\u{FAFF}\u{2F800}-\u{2FA1F}]/gu;

function words(text: string): string[] {
  const clean = text.replace(/\s/g, " ").replace(IGNORED, "").replace(CJK, " $& ");
  const plain = clean.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");
  const output: string[] = [];
  for (const chunk of plain.split(/\s+/)) {
    let word = "";
    for (const character of chunk) {
      if (SPLIT.test(character)) {
        if (word) output.push(word);
        output.push(character);
        word = "";
      } else word += character;
    }
    if (word) output.push(word);
  }
  return output;
}

export function wordpiece(text: string, vocab: ReadonlyMap<string, number>): number[] {
  const unknown = vocab.get("[UNK]");
  const output: number[] = [];
  for (const word of words(text)) {
    const characters = Array.from(word), pieces: number[] = [];
    let start = 0, failed = characters.length > MAX_WORD;
    while (!failed && start < characters.length) {
      let end = characters.length, found: number | undefined;
      while (start < end) {
        const piece = (start ? "##" : "") + characters.slice(start, end).join("");
        found = vocab.get(piece);
        if (found !== undefined) break;
        end--;
      }
      if (found === undefined) failed = true;
      else { pieces.push(found); start = end; }
    }
    if (!failed) output.push(...pieces);
    else if (unknown !== undefined) output.push(unknown);
  }
  return output;
}
