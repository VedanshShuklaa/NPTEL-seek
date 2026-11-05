/// <reference lib="webworker" />
import { SearchRuntime } from "./search-runtime.ts";
import type { QueryOptions } from "./query.ts";

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
const runtime = new SearchRuntime(fetch, message => scope.postMessage({type: "status", message}));
let ready: Promise<unknown> | null = null;

scope.onmessage = async (event: MessageEvent<
  {type: "init"; basePath: string} | {type: "search"; id: number; query: string; mode: "keyword" | "hybrid"; options?:QueryOptions}
>) => {
  const message = event.data;
  try {
    if (message.type === "init") {
      ready = runtime.initialize(message.basePath);
      scope.postMessage({type: "ready", ...await ready as object});
    } else if (message.type === "search") {
      await ready;
      // Hybrid data can take a while on a slow link. Answer with keyword results at once, then replace
      // them under the same ID. The final ranking is the same as if the search had waited.
      if (message.mode === "hybrid" && runtime.semanticPending) {
        const quick = await runtime.search(message.query, "keyword", message.options);
        scope.postMessage({type: "results", id: message.id, ...quick, upgrading: true});
      }
      const result = await runtime.search(message.query, message.mode, message.options);
      scope.postMessage({type: "results", id: message.id, ...result});
    }
  } catch (error) {
    scope.postMessage({type: "error", id: message.type === "search" ? message.id : undefined, message: error instanceof Error ? error.message : "Search could not load. Please try again."});
  }
};
