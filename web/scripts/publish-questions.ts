// Publishes generated-question shards into the search folder with the configuration frozen on dev.
// Usage: npm run questions:publish -- --embedded <folder> --form bare --max-rank 200 (or --max-rank none)
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { publishQuestions, readEmbedded } from "./question-artifacts.ts";
import type { QuestionForm } from "./question-artifacts.ts";

const { values: args } = parseArgs({ options: {
  embedded: { type: "string" },
  form: { type: "string", default: "bare" },
  "max-rank": { type: "string", default: "none" },
  target: { type: "string", default: "public/search" },
} });
if (!args.embedded) throw new Error("--embedded is required");
if (!["bare", "title", "prefixed"].includes(args.form!)) throw new Error("--form must be bare, title or prefixed");
const form = args.form as QuestionForm;
const maxRank = args["max-rank"] === "none" ? null : Number(args["max-rank"]);
if (maxRank !== null && !(maxRank > 0)) throw new Error("--max-rank must be positive or none");
const target = resolve(args.target!);
const { range: _range, ...manifest } = await publishQuestions(await readEmbedded(resolve(args.embedded), form), target, target, { form, maxRank });
console.log(JSON.stringify(manifest, null, 2));
