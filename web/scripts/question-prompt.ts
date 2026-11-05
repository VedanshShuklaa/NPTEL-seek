/**
 * Inputs and output cleaning for generated student questions. The few-shot examples are deliberately
 * outside computer science so the prompt cannot leak benchmark wording. Changing the prompt changes
 * `PROMPT_VERSION`, which starts a new generation cache.
 */
import { createHash } from "node:crypto";
import { analyze, cleanTitle, fixText } from "../lib/analyzer.ts";
import { lectureKey } from "./corpus.ts";
import type { Passage } from "./search-artifacts.ts";

export const PROMPT_VERSION = "q2";
export const IDEAS_PER_LECTURE = 5;
export const MAX_EXCERPT_CHARS = 5200;
/** Longer text is a pasted course advert, not this lecture's topics. In one course it overflowed the model's context. */
export const MAX_CONCEPT_CHARS = 1000;
const MAX_EXCERPTS = 6;
const MIN_WORDS = 3, MAX_WORDS = 20;
/** Share of a window's terms it may repeat from a window already chosen. */
const MAX_OVERLAP = 0.6;

export type LectureInput = { key: string; course: string; title: string; concepts?: string; excerpts: string[] };

/** Inverse document frequency over windows of the corpus given. */
export function corpusIdf(rows: readonly Passage[]): Map<string, number> {
  const df = new Map<string, number>();
  for (const row of rows) for (const term of new Set(analyze(row.text))) df.set(term, (df.get(term) ?? 0) + 1);
  const idf = new Map<string, number>();
  for (const [term, count] of df) idf.set(term, Math.log(1 + (rows.length - count + 0.5) / (count + 0.5)));
  return idf;
}

/** The lecture's most distinctive windows, greedily, skipping near copies; returned in time order. */
export function selectPassages(windows: readonly Passage[], idf: ReadonlyMap<string, number>, count = MAX_EXCERPTS): Passage[] {
  const scored = windows.map(row => {
    const terms = new Set(analyze(row.text));
    let total = 0;
    for (const term of terms) total += idf.get(term) ?? 0;
    return { row, terms, score: terms.size ? total / Math.sqrt(terms.size) : 0 };
  }).sort((a, b) => b.score - a.score || a.row.start_s - b.row.start_s);
  const chosen: typeof scored = [];
  let characters = 0;
  for (const item of scored) {
    if (chosen.length >= count) break;
    if (characters + item.row.text.length > MAX_EXCERPT_CHARS) continue;
    const repeats = chosen.some(other => [...item.terms].filter(term => other.terms.has(term)).length / (item.terms.size || 1) > MAX_OVERLAP);
    if (repeats) continue;
    chosen.push(item);
    characters += item.row.text.length;
  }
  return chosen.map(item => item.row).sort((a, b) => a.start_s - b.start_s);
}

/** One input per lecture, in corpus order. `concepts` maps "course/lesson" to NPTEL's concepts_covered. */
export function lectureInputs(rows: readonly Passage[], concepts: ReadonlyMap<string, string> = new Map()): LectureInput[] {
  const idf = corpusIdf(rows);
  const lectures = new Map<string, Passage[]>();
  for (const row of rows) {
    const key = lectureKey(row);
    let list = lectures.get(key);
    if (!list) lectures.set(key, list = []);
    list.push(row);
  }
  return [...lectures].map(([key, windows]) => {
    const first = windows[0], listed = concepts.get(key)?.trim();
    const input: LectureInput = {
      key, course: fixText(first.course_title ?? ""), title: cleanTitle(first.title) || fixText(first.title),
      excerpts: selectPassages(windows, idf).map(row => row.text.replace(/\s+/g, " ").trim()),
    };
    if (listed && listed.length <= MAX_CONCEPT_CHARS) input.concepts = listed;
    return input;
  });
}

export function buildPrompt(input: LectureInput): string {
  const lines = [
    `Below are parts of a spoken university lecture. Pick the ${IDEAS_PER_LECTURE} main ideas the excerpts teach: specific concepts, not general topics. For each idea, write 2 things a student might type into a search box when they half remember the idea but cannot recall its proper name.`,
    "",
    "Rules:",
    "- Use only ideas the excerpts actually teach. If the title does not match the excerpts, follow the excerpts.",
    "- Each search must make sense on its own to someone who has not seen the excerpts: say what it is about, using the ordinary words of the subject.",
    "- Never use vague words such as it, this, they, thing, something or stuff.",
    "- Do not use the idea's name or its abbreviation in its searches. Describe what the idea does, what problem it solves, or what goes wrong without it.",
    "- Mix why and how questions with plain descriptions that are not questions.",
    "- 6 to 14 words each. Never mention the lecture, course, teacher, an example from the class, or any person's name.",
    "",
    "Reply in exactly this form and nothing else:",
    "IDEA: <name>",
    "- <search>",
    "- <search>",
    "",
    "Example of the form, from other subjects:",
    "IDEA: photosynthesis",
    "- how do plants make their own food out of sunlight",
    "- green leaves turning carbon dioxide and water into sugar",
    "IDEA: inflation",
    "- why does the same amount of money buy less every year",
    "- prices of everyday goods slowly rising over many years",
    "",
    `Course: ${input.course}`,
    `Lecture title: ${input.title}`,
  ];
  if (input.concepts) lines.push(`Topics listed by the course: ${input.concepts}`);
  lines.push("", "Excerpts:");
  input.excerpts.forEach((excerpt, i) => lines.push(`[${i + 1}] ${excerpt}`));
  return lines.join("\n");
}

const ADMIN = /\b(lecture|lectures|lecturer|professor|instructor|teacher|sir|course|nptel|video|slide|slides|week)\b/i;
const VAGUE = /\b(it|its|this|these|those|they|them|thing|things|something|stuff)\b/i;

/**
 * Usable questions from a model reply. A reply cut off at the token limit loses only its last, partial
 * line. A search that repeats its own idea's whole name is dropped: exact names are already served
 * by the transcript and title, and these questions exist to bridge other wording.
 */
export function parseQuestions(reply: string, truncated = false): { ideas: string[]; questions: string[] } {
  const lines = reply.split("\n");
  if (truncated) lines.pop();
  const ideas: string[] = [], questions: string[] = [], seen = new Set<string>();
  let name = new Set<string>();
  for (const raw of lines) {
    const line = raw.trim();
    const idea = line.match(/^(?:\*\*)?IDEA:\s*(.+?)(?:\*\*)?$/i);
    if (idea) { ideas.push(idea[1].trim()); name = new Set(analyze(idea[1])); continue; }
    if (!line.startsWith("-")) continue;
    const text = line.replace(/^-+\s*/, "").replace(/\s+/g, " ").trim();
    const count = text.split(" ").length;
    if (count < MIN_WORDS || count > MAX_WORDS || ADMIN.test(text) || VAGUE.test(text)) continue;
    const terms = analyze(text);
    if (!terms.length || (name.size && [...name].every(term => terms.includes(term)))) continue;
    const key = terms.join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    questions.push(text);
  }
  return { ideas, questions };
}

/** A fixed sample chosen by hash, so a pilot is reproducible and unrelated to gold labels. */
export function sampleByHash(keys: readonly string[], count: number): string[] {
  const rank = (key: string) => createHash("sha256").update(`seek-pilot-1:${key}`).digest("hex");
  return [...keys].sort((a, b) => (rank(a) < rank(b) ? -1 : 1)).slice(0, count);
}
