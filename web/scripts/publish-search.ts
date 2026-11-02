import { resolve } from "node:path";
import { publishDense } from "./dense-artifacts.ts";

if (!process.argv[2]) throw new Error("Usage: npm run index:publish -- path/to/embedding/export");
console.log(JSON.stringify(await publishDense(resolve(process.argv[2]),resolve(process.argv[3]??"public/search")),null,2));
