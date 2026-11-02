import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SearchRuntime } from "../lib/search-runtime.ts";

const {values,positionals}=parseArgs({allowPositionals:true,options:{literal:{type:"boolean",default:false},meaning:{type:"string"}}});
const query = positionals.join(" ").trim();
if (!query) throw new Error('Usage: npm run search -- "cache coherence"');
const runtime=new SearchRuntime(async url=> {
  try{return new Response(await readFile(join(resolve("public/search"),String(url).split("/").at(-1)!)));}
  catch(error){if(error instanceof Error && "code" in error && error.code==="ENOENT")return new Response("missing",{status:404});throw error;}
});
const ready=await runtime.initialize("");
const response=await runtime.search(query,"keyword",{literal:values.literal,meaning:values.meaning});
console.log(JSON.stringify({...response,coverage:ready.coverage,results:response.results.map(lecture=>({...lecture,url:`https://www.youtube.com/watch?v=${lecture.youtube}&t=${Math.floor(lecture.best.start)}s`})),suggestions:response.suggestions.map(lecture=>({...lecture,url:`https://www.youtube.com/watch?v=${lecture.youtube}`}))},null,2));
