// Merges the Goal 1 corpus with the earlier sample, so nothing searchable today is lost. Goal 1 wins where a
// course is in both. Sample-only courses come after every Goal 1 row and join the `core` tier: they keep full search.
// Usage: node scripts/merge-corpus.ts [--goal1 ../data/goal1/processed] [--sample ../data/processed] [--out ../data/goal1/merged]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({ options: {
  goal1: { type: "string", default: "../data/goal1/processed" },
  sample: { type: "string", default: "../data/processed" },
  out: { type: "string", default: "../data/goal1/merged" },
} });
type Row = { course_id: string; [field: string]: unknown };
const read = async (folder: string, file: string) => (await readFile(resolve(folder, file), "utf8")).split("\n").filter(Boolean).map(line => JSON.parse(line) as Row);
const output = resolve(args.out!);
await mkdir(output, { recursive: true });
const write = (file: string, rows: Row[]) => writeFile(join(output, file), rows.map(row => JSON.stringify(row)).join("\n") + "\n");

const chunks = await read(args.goal1!, "chunks_en.jsonl");
const held = new Set(chunks.map(row => row.course_id));
const added = (await read(args.sample!, "chunks_en.jsonl")).filter(row => !held.has(row.course_id));
await write("chunks_en.jsonl", [...chunks, ...added.map(row => ({ ...row, tier: "core" }))]);

const report: Record<string, number> = { goal1Passages: chunks.length, samplePassages: added.length, sampleCourses: new Set(added.map(row => row.course_id)).size };
for (const file of ["courses.jsonl", "lessons.jsonl", "slice.jsonl"]) {
  const first = await read(args.goal1!, file);
  const known = new Set(first.map(row => row.course_id));
  const rows = [...first, ...(await read(args.sample!, file)).filter(row => !known.has(row.course_id))];
  await write(file, rows);
  report[file] = rows.length;
}
console.log(JSON.stringify(report));
