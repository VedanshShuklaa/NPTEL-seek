// Publishes sparse expansion shards into the search folder with the shape frozen on dev.
// Usage: npm run sparse:publish -- [--input titled] [--pooling top3] [--top-k 150] [--target public/search]
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { publishSparse, readEncoded } from "./sparse-artifacts.ts";
import type { Pooling } from "./sparse-artifacts.ts";

const { values: args } = parseArgs({ options: {
  root: { type: "string", default: "../data/sparse-expansion" },
  revision: { type: "string", default: "babf71f3c48695e2e53a978208e8aba48335e3c0" },
  input: { type: "string", default: "titled" },
  pooling: { type: "string", default: "top3" },
  "top-k": { type: "string", default: "150" },
  target: { type: "string", default: "public/search" },
} });
if (!["passage", "titled"].includes(args.input!)) throw new Error("--input must be passage or titled");
if (!["max", "top3"].includes(args.pooling!)) throw new Error("--pooling must be max or top3");
const topK = Number(args["top-k"]);
if (!(topK > 0)) throw new Error("--top-k must be positive");
const target = resolve(args.target!);
const encoded = await readEncoded(resolve(args.root!), args.revision!, args.input!);
console.log(JSON.stringify(await publishSparse(encoded, target, target, { pooling: args.pooling as Pooling, topK }), null, 2));
