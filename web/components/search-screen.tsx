"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { canon, isStopword } from "../lib/analyzer.ts";
import type { QueryOptions } from "../lib/query.ts";
import type { Moment, SearchMode, SearchResponse as RuntimeResponse } from "../lib/search-runtime.ts";

type SearchRequest = { type: "search"; id: number; query: string; mode: SearchMode; options: QueryOptions };
type SearchResponse = RuntimeResponse & { type: "results"; id: number };
type Corpus = { documents: number; lectures: number; denseAvailable: boolean; coverage?: {sampledCourses:number;searchableCourses:number;metadataOnlyLectures:number} };
type WorkerResponse =
  | { type: "status"; message: string }
  | ({ type: "ready" } & Corpus)
  | SearchResponse
  | { type: "error"; id?: number; message: string };

const examples = ["cache coherence", "binary search trees", "deadlock prevention"];
const number = new Intl.NumberFormat("en-IN");

function timestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const remainder = String(total % 60).padStart(2, "0");
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}:${remainder}`
    : `${minutes}:${remainder}`;
}

function playbackUrl(youtube: string, moment: Moment): string {
  // The index stores the YouTube video ID, rather than a user-provided destination.
  return `https://www.youtube.com/watch?v=${encodeURIComponent(youtube)}&t=${Math.max(0, Math.floor(moment.start))}s`;
}

/** Highlights words whose analyzed form matched, so "sorting" lights up for a "sort" query. */
function Snippet({ text, terms }: { text: string; terms: string[] }) {
  const matched = new Set(terms);
  if (!matched.size) return <>{text}</>;
  return <>{text.split(/([A-Za-z0-9]+(?:\+\+|#)?)/).map((part, index) => {
    const word = part.toLowerCase();
    return index % 2 && !isStopword(word) && matched.has(canon(word)) ? <mark key={index}>{part}</mark> : part;
  })}</>;
}

function SeekMark() {
  return (
    <svg className="seek-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M4 6h10l3 3h11v18H18l-4-3H4V6Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M14 6v18M20 13l5 3-5 3v-6Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function SearchScreen() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<SearchMode>("keyword");
  const [options,setOptions]=useState<QueryOptions>({});
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [status, setStatus] = useState("Downloading the search index…");
  const [corpus, setCorpus] = useState<Corpus | null>(null);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [semanticReady, setSemanticReady] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingSignature = useRef<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef(false);
  const requestId = useRef(0);
  const queuedRequest = useRef<SearchRequest | null>(null);

  useEffect(() => {
    let worker: Worker;
    let disposed = false;
    readyRef.current = false;
    setSemanticReady(false);

    function fail(message: string) {
      if (disposed) return;
      readyRef.current = false;
      setPhase("error");
      setBusy(false);
      pendingSignature.current = null;
      setError(message);
    }

    try {
      worker = new Worker(new URL("../lib/search-worker.ts", import.meta.url), { type: "module" });
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (disposed) return;
        const message = event.data;
        if (message.type === "status") {
          setStatus(message.message.includes("semantic") ? "Loading related-concept search…" : "Loading lectures…");
        } else if (message.type === "ready") {
          readyRef.current = true;
          setCorpus(message);
          if (!message.denseAvailable) setMode("keyword");
          setPhase("ready");
          setStatus("Search index ready.");
          if (queuedRequest.current) {
            const pending = queuedRequest.current;
            queuedRequest.current = null;
            setStatus(pending.mode === "hybrid" ? "Preparing semantic search…" : "Searching the transcripts…");
            worker.postMessage(pending);
          }
        } else if (message.type === "results") {
          if (message.id !== requestId.current) return;
          setResponse(message);
          setBusy(false);
          setError(null);
          pendingSignature.current = null;
          if (message.mode === "hybrid") setSemanticReady(true);
        } else if (message.type === "error") {
          if (message.id !== undefined && message.id !== requestId.current) return;
          fail(message.message);
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        fail("The search engine could not finish loading. Check your connection and try again.");
      };
      worker.onmessageerror = () => fail("The search engine returned an unreadable response. Please retry.");
      worker.postMessage({ type: "init", basePath: process.env.NEXT_PUBLIC_BASE_PATH || "" });
    } catch {
      fail("The search engine could not start in this browser. Please retry or use another browser.");
    }

    return () => {
      disposed = true;
      readyRef.current = false;
      workerRef.current = null;
      worker?.terminate();
    };
  }, [attempt]);

  function search(value: string, retry = false, override?: QueryOptions, selectedMode: SearchMode = mode) {
    const trimmed = value.trim();
    if (!trimmed && !retry) return;
    const selectedOptions=override??(value!==query ? {literal:options.literal} : options);
    const signature = JSON.stringify([trimmed, selectedMode, selectedOptions]);
    if (!retry && pendingSignature.current === signature) return;
    pendingSignature.current = trimmed ? signature : null;
    const request: SearchRequest | null = trimmed
      ? { type: "search", id: ++requestId.current, query: trimmed, mode: selectedMode, options:selectedOptions }
      : null;
    setQuery(value);
    setMode(selectedMode);
    setOptions(selectedOptions);
    setError(null);
    setBusy(Boolean(request));
    setStatus(selectedMode === "hybrid" ? "Preparing related-concept search…" : "Searching…");
    if (retry || phase === "error") {
      queuedRequest.current = request;
      setPhase("loading");
      setStatus("Loading the search index again…");
      setAttempt((value) => value + 1);
    } else if (readyRef.current && workerRef.current && request) {
      workerRef.current.postMessage(request);
    } else {
      queuedRequest.current = request;
      setStatus("Your search will run when the index is ready…");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(query);
  }

  function changeMode(next: SearchMode) {
    setMode(next);
    if (query.trim() && (response || pendingSignature.current !== null)) search(query, false, options, next);
  }

  function clearSearch() {
    requestId.current += 1;
    queuedRequest.current = null;
    pendingSignature.current = null;
    setQuery("");
    setOptions({});
    setResponse(null);
    setBusy(false);
    inputRef.current?.focus();
  }

  const working = busy || phase === "loading";
  const announcement = error
    ? "Search needs attention."
    : working
      ? status
      : response
        ? `${response.results.length} ${response.results.length === 1 ? "lecture" : "lectures"} for ${response.query}${response.weak && response.results.length ? ", closest matches only" : ""}.`
        : "The index is ready. Enter a concept to search.";

  const showResults = Boolean(response || working || error);
  const literalAvailable = Boolean(response?.interpretations.length || response?.corrections.length || options.literal);
  const weak = Boolean(response?.weak && response.results.length);
  const suggestions = response?.suggestions ?? [];
  const lectureSuggestions = suggestions.length ? (
    <section className="lecture-suggestions" aria-labelledby="suggestions-heading">
      <h3 id="suggestions-heading">Full lectures</h3>
      <p>No searchable transcript. These links open the full lecture.</p>
      <ul>{suggestions.map(lecture => (
        <li key={lecture.id}>
          <p className="course-name">{lecture.course}</p>
          <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(lecture.youtube)}`} target="_blank" rel="noreferrer">
            <span>{lecture.title}</span><ExternalArrow />
            <span className="sr-only"> — open full lecture on YouTube (opens in a new tab)</span>
          </a>
        </li>
      ))}</ul>
    </section>
  ) : null;

  return (
    <div className="site-shell">
      <a className="skip-link" href="#search-input">Skip to search</a>
      <header className="masthead">
        <a className="wordmark" href={process.env.NEXT_PUBLIC_BASE_PATH ? `${process.env.NEXT_PUBLIC_BASE_PATH}/` : "/"} aria-label="NPTEL Seek home">
          <SeekMark /><span>NPTEL <strong>Seek</strong></span>
        </a>
        <span className="collection-language">English lectures</span>
      </header>

      <main id="main-content">
        <section className="search-section" aria-labelledby="search-heading">
          <div className="title-row">
            <h1 id="search-heading">Search the lectures</h1>
            <p className="intro">Find a concept. Open the matching minute.</p>
          </div>
          <form className="search-form" onSubmit={submit} role="search" aria-label="Lecture transcripts">
            <label className="sr-only" htmlFor="search-input">What are you learning?</label>
            <div className="query-row">
              <div className="query-field">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" strokeWidth="1.7" /><path d="m16 16 4.5 4.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
                <input ref={inputRef} id="search-input" type="search" value={query} onChange={event => {setQuery(event.target.value);setOptions(previous => ({literal:previous.literal}));}} placeholder="Try cache coherence or binary search trees" autoComplete="off" enterKeyHint="search" aria-describedby="search-help" maxLength={500} />
                {query && <button type="button" className="clear-search" onClick={clearSearch} aria-label="Clear search"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg></button>}
              </div>
              <button className="search-button" type="submit" disabled={!query.trim() || (busy && pendingSignature.current === JSON.stringify([query.trim(),mode,options]))}>
                {busy ? <span className="button-spinner" aria-hidden="true" /> : null}<span>Search</span>
              </button>
            </div>
            <div className="method-row">
              <fieldset className="search-method">
                <legend className="sr-only">Search method</legend>
                <label><input type="radio" name="mode" value="keyword" checked={mode === "keyword"} onChange={() => changeMode("keyword")} /><span>Keyword</span></label>
                <label><input type="radio" name="mode" value="hybrid" aria-label="Hybrid (adds meaning)" checked={mode === "hybrid"} disabled={corpus?.denseAvailable === false} onChange={() => changeMode("hybrid")} /><span>Hybrid</span></label>
              </fieldset>
              <p id="search-help" className={mode === "keyword" ? "sr-only" : "search-help"}>{mode === "keyword"
                ? "Matches words in the transcript."
                : semanticReady ? "Words and related concepts." : "Adds related concepts. First use: ~50 MB + runtime."}</p>
              {corpus?.denseAvailable === false && <span className="mode-unavailable">Hybrid unavailable</span>}
            </div>
          </form>
          {!response && !busy && <div className="examples"><span>Try</span>{examples.map(example => <button type="button" key={example} onClick={() => search(example)}>{example}</button>)}</div>}
        </section>

        <div className={working && !error ? "engine-status" : "sr-only"} role="status" aria-live="polite" aria-atomic="true">
          {working && !error && <span className="status-spinner" aria-hidden="true" />}<span>{announcement}</span>
          {busy && mode === "hybrid" && <button className="text-button" type="button" onClick={() => search(query,false,options,"keyword")}>Use keyword search</button>}
        </div>

        {showResults && <section className="results-section" aria-labelledby="results-heading" aria-busy={working}>
          {response && <div className="results-heading-row">
            <h2 id="results-heading">Results for <span>“{response.query}”</span></h2>
            <p className="result-meta">{response.results.length} {response.results.length === 1 ? "lecture" : "lectures"} <span aria-hidden="true">·</span> {response.mode === "hybrid" ? "Hybrid" : "Keyword"}</p>
          </div>}
          {!response && <h2 id="results-heading" className="sr-only">Search results</h2>}

          {error && <div className="error-state" role="alert"><h3>Search couldn’t load</h3><p>Check your connection, then try again.</p><button type="button" className="retry-button" onClick={() => search(query,true)}>Retry search</button></div>}
          {response?.notice && response.results.length > 0 && !working && !error && <p className="search-notice">Hybrid search couldn’t load. Showing keyword matches.</p>}

          {response && literalAvailable && !working && <div className="query-refinements">
            {response.corrections.length > 0 && !options.literal && <div className="query-interpretation"><div>
              <p>Showing results for <strong>{response.corrections.reduce((text, item) => text.replace(item.from, item.to), response.query)}</strong>.</p>
              <button className="text-button" type="button" onClick={() => {const next={literal:true};setOptions(next);search(response.query,false,next);}}>Search “{response.query}” instead</button>
            </div></div>}
            {response.interpretations.length > 0 && <div className="query-interpretation">{response.interpretations.map(item => <div key={item.acronym}>
              <p>Interpreting <strong>{item.acronym}</strong> as <strong>{item.meaning}</strong>.</p>
              {item.alternatives.map(meaning => <button className="text-button" type="button" key={meaning} onClick={() => search(response.query,false,{meaning})}>Use “{meaning}” instead</button>)}
            </div>)}</div>}
            <label className="literal-option"><input type="checkbox" checked={Boolean(options.literal)} onChange={event => {
              const next={literal:event.target.checked};setOptions(next);search(response.query,false,next);
            }} /><span>Use original wording only</span></label>
          </div>}

          {response && weak && !working && !error && lectureSuggestions}
          {response && weak && !working && !error && <p className="search-notice weak-notice">Closest matches. This collection may not cover “{response.query}” directly.</p>}

          {response && response.results.length > 0 && <ol className={`result-list${working ? " is-stale" : ""}`} aria-label="Matching lectures">
            {response.results.map(result => <li key={result.lecture} className="result-row">
              <p className="course-name">NPTEL <span aria-hidden="true">/</span> {result.course}</p>
              <h3><a href={playbackUrl(result.youtube, result.best)} target="_blank" rel="noreferrer" aria-label={`Watch ${result.title} at ${timestamp(result.best.start)} on YouTube (opens in a new tab)`}>
                <span className="lecture-title">{result.title}</span>
                <span className="time-link"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m7 5 7 5-7 5V5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg><span>{timestamp(result.best.start)}</span></span>
              </a></h3>
              <p className="result-snippet"><Snippet text={result.best.snippet} terms={response.terms} /></p>
              {result.more.length > 0 && <details className="more-moments">
                <summary>{result.more.length} more {result.more.length === 1 ? "moment" : "moments"}</summary>
                <ul>{result.more.map(moment => <li key={moment.id}>
                  <a href={playbackUrl(result.youtube, moment)} target="_blank" rel="noreferrer" aria-label={`Watch ${result.title} at ${timestamp(moment.start)} on YouTube (opens in a new tab)`}>{timestamp(moment.start)}</a>
                  <p className="result-snippet"><Snippet text={moment.snippet} terms={response.terms} /></p>
                </li>)}</ul>
              </details>}
            </li>)}
          </ol>}

          {response && !working && !error && !response.results.length && <div className="empty-state">
            <h3>No matching transcript passages</h3><p>{suggestions.length ? "You can still open these lectures below." : "Try fewer words or a broader topic. This collection may not cover it yet."}</p>
          </div>}
          {response && !working && !error && !weak && (response.results.length ? lectureSuggestions && <details className="more-lectures"><summary>Other lecture titles</summary>{lectureSuggestions}</details> : lectureSuggestions)}
        </section>}
      </main>

      <footer className="footer">
        <details className="collection-details"><summary>About this collection</summary><div>
          {corpus?.coverage && <p className="coverage-summary"><strong>{corpus.coverage.searchableCourses} of {corpus.coverage.sampledCourses} sampled courses</strong> have searchable English transcripts. Other lectures may appear as title matches.</p>}
          <p>Subtitles may differ from the audio. Queries stay in your browser.</p>
          <p>Lecture content belongs to <a href="https://nptel.ac.in" target="_blank" rel="noreferrer">NPTEL<span className="sr-only"> (opens in a new tab)</span></a> and its lecturers.</p>
        </div></details>
        <a className="source-link" href="https://github.com/VedanshShuklaa/NPTEL-seek" target="_blank" rel="noreferrer">Source<ExternalArrow /><span className="sr-only"> on GitHub (opens in a new tab)</span></a>
      </footer>
    </div>
  );
}

function ExternalArrow() {
  return <svg className="external-arrow" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M6 14 14 6M6 6h8v8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
