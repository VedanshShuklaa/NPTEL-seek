"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { canon, isStopword } from "../lib/analyzer.ts";
import type { QueryOptions } from "../lib/query.ts";
import type { LectureResult, Moment, SearchMode, SearchResponse as RuntimeResponse } from "../lib/search-runtime.ts";
import { readSearchState, searchQueryString } from "../lib/url-state.ts";
import { ThemeToggle } from "./theme-toggle.tsx";

type SearchRequest = { type: "search"; id: number; query: string; mode: SearchMode; options: QueryOptions };
/** `upgrading`: keyword results shown while hybrid data loads; a hybrid reply with the same ID replaces them. */
type SearchResponse = RuntimeResponse & { type: "results"; id: number; upgrading?: boolean };
type Course = { id: string; title: string };
type Corpus = { documents: number; lectures: number; denseAvailable: boolean; courses?: Course[]; coverage?: {sampledCourses:number;searchableCourses:number;metadataOnlyLectures:number} };
type WorkerResponse =
  | { type: "status"; message: string }
  | ({ type: "ready" } & Corpus)
  | SearchResponse
  | { type: "error"; id?: number; message: string };
/** Whether a search is written to the address bar ("auto") or comes from it (Back, Forward, a shared link). */
type HistoryWrite = "auto" | "none";

const examples = ["cache coherence", "BST", "deadlock prevention"];
const number = new Intl.NumberFormat("en-IN");
const homeTitle = "NPTEL Seek: search lecture moments";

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

/**
 * Sets words whose analyzed form matched in bold, so "sorting" stands out for a "sort" query.
 * Matched words separated only by spaces share one mark, so "binary search tree" reads as a phrase.
 */
function Snippet({ text, terms }: { text: string; terms: string[] }) {
  // A passage cut mid-sentence opens with an ellipsis, as a quotation would.
  const lead = /^[a-z]/.test(text) ? "…" : "";
  const matched = new Set(terms);
  if (!matched.size) return <>{lead}{text}</>;
  const parts = text.split(/([A-Za-z0-9]+(?:\+\+|#)?)/);
  const hit = (index: number) => index % 2 === 1 && !isStopword(parts[index].toLowerCase()) && matched.has(canon(parts[index].toLowerCase()));
  const output: ReactNode[] = [lead];
  for (let index = 0; index < parts.length; index++) {
    if (!hit(index)) { output.push(parts[index]); continue; }
    let end = index;
    while (end + 2 < parts.length && /^ +$/.test(parts[end + 1]) && hit(end + 2)) end += 2;
    output.push(<mark key={index}>{parts.slice(index, end + 1).join("")}</mark>);
    index = end;
  }
  return <>{output}</>;
}

/**
 * About `size` characters of a passage around its first matched word, cut at word boundaries, so
 * each entry quotes the evidence in at most three lines on a phone. The whole passage stays one tap away.
 */
function excerpt(text: string, terms: string[], size = 120): string {
  if (text.length <= size) return text;
  const matched = new Set(terms);
  const first = [...text.matchAll(/[A-Za-z0-9]+(?:\+\+|#)?/g)]
    .find(word => !isStopword(word[0].toLowerCase()) && matched.has(canon(word[0].toLowerCase())));
  const anchor = first?.index ?? 0;
  let start = Math.max(0, anchor - Math.round(size * 0.3));
  if (start > 0) { const space = text.indexOf(" ", start); if (space >= 0 && space < anchor) start = space + 1; }
  let end = Math.min(text.length, start + size);
  if (end < text.length) { const space = text.lastIndexOf(" ", end); if (space > start + size * 0.6) end = space; }
  const body = text.slice(start, end).trim();
  return (start > 0 ? "…" : "") + body + (end < text.length && !/[.?!…]$/.test(body) ? "…" : "");
}

/** The concept as an index headword: typos corrected and acronyms spelled out, unless the student asked for their own wording. */
function headword(response: SearchResponse, literal: boolean): { text: string; typed?: string } {
  if (literal) return { text: response.query };
  let text = response.corrections.reduce((value, item) => value.replace(item.from, item.to), response.query);
  for (const item of response.interpretations) {
    const acronym = item.acronym.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`(^|[^A-Za-z0-9])${acronym}(?![A-Za-z0-9])`, "i"), (_, before: string) => before + item.meaning);
  }
  return { text, typed: response.interpretations.length && text.toLowerCase() !== response.query.toLowerCase() ? response.query : undefined };
}

/** What the entry lists, counted as shown: timed lectures, closest matches and whole lectures without a transcript. */
function entryCount(response: SearchResponse, weak: boolean): ReactNode {
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const timed = response.results.length, whole = response.suggestions.length;
  if (weak && whole) return <><span className="count-part">{plural(timed, "closest match", "closest matches")}</span><span className="count-sep">, </span><span className="count-part">{plural(whole, "whole lecture", "whole lectures")}</span></>;
  if (weak) return plural(timed, "closest match", "closest matches");
  if (!timed && whole) return plural(whole, "whole lecture", "whole lectures");
  return plural(timed, "lecture", "lectures");
}

/** The first letter or digit of a word, for its index tile. */
function initial(text: string): string {
  return (text.match(/[A-Za-z0-9]/)?.[0] ?? "#").toUpperCase();
}

/** Course titles grouped under index letters; two courses can share a title, so each title is listed once with its count. */
function courseIndex(courses: Course[]): [string, [string, number][]][] {
  const counts = new Map<string, number>();
  for (const course of courses) counts.set(course.title, (counts.get(course.title) ?? 0) + 1);
  const groups = new Map<string, [string, number][]>();
  for (const entry of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
    const letter = initial(entry[0]);
    groups.set(letter, [...(groups.get(letter) ?? []), entry]);
  }
  return [...groups];
}

/** True when a key press belongs to a text field, so "/" types a slash there instead of jumping. */
function typingIn(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

export function SearchScreen() {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<SearchMode>("keyword");
  const [options, setOptions] = useState<QueryOptions>({});
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [status, setStatus] = useState("Downloading the search index…");
  const [corpus, setCorpus] = useState<Corpus | null>(null);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [semanticReady, setSemanticReady] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const aboutRef = useRef<HTMLDetailsElement>(null);
  const pendingSignature = useRef<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef(false);
  const requestId = useRef(0);
  const queuedRequest = useRef<SearchRequest | null>(null);
  // The query string this screen last showed or wrote, to tell searches apart from anchor jumps.
  const urlSearch = useRef("");
  // The latest handlers, for listeners registered once (history navigation).
  const searchRef = useRef<typeof search>(null!);
  const resetRef = useRef<typeof reset>(null!);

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
      // The index can live on another host; it is served there under /search/ with CORS allowed.
      worker.postMessage({ type: "init", basePath: process.env.NEXT_PUBLIC_SEARCH_DATA_URL || process.env.NEXT_PUBLIC_BASE_PATH || "" });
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

  // A shared link (?q=…) runs its search; Back and Forward move between searches. In-page anchors
  // (the letter strip, the skip link) also fire popstate, but leave the query string alone.
  useEffect(() => {
    const restore = () => {
      urlSearch.current = window.location.search;
      const state = readSearchState(window.location.search);
      if (state) searchRef.current(state.query, false, state.options, state.mode, "none");
      else resetRef.current();
    };
    const onPopState = () => { if (window.location.search !== urlSearch.current) restore(); };
    urlSearch.current = window.location.search;
    if (readSearchState(window.location.search)) restore();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // "/" jumps to the search field from anywhere on the page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || typingIn(event.target)) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.title = response ? `${response.query} – NPTEL Seek` : homeTitle;
  }, [response]);

  /** A new query adds a history entry; a changed mode or meaning updates the current one. */
  function record(trimmed: string, selectedMode: SearchMode, selectedOptions: QueryOptions) {
    const next = searchQueryString({ query: trimmed, mode: selectedMode, options: selectedOptions });
    if (window.location.search === next) return;
    const current = readSearchState(window.location.search);
    if (current && current.query === trimmed) window.history.replaceState(null, "", next);
    else window.history.pushState(null, "", next);
    urlSearch.current = window.location.search;
  }

  function search(value: string, retry = false, override?: QueryOptions, selectedMode: SearchMode = mode, history: HistoryWrite = "auto") {
    const trimmed = value.trim();
    if (!trimmed && !retry) return;
    const selectedOptions = override ?? (value !== query ? { literal: options.literal } : options);
    const signature = JSON.stringify([trimmed, selectedMode, selectedOptions]);
    if (!retry && pendingSignature.current === signature) return;
    pendingSignature.current = trimmed ? signature : null;
    const request: SearchRequest | null = trimmed
      ? { type: "search", id: ++requestId.current, query: trimmed, mode: selectedMode, options: selectedOptions }
      : null;
    if (request && history === "auto" && !retry) record(trimmed, selectedMode, selectedOptions);
    if (request && trimmed !== response?.query) window.scrollTo({ top: 0 });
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
  searchRef.current = search;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    search(query);
    // On touch screens, close the keyboard so the results are visible.
    if (window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur();
  }

  function changeMode(next: SearchMode) {
    setMode(next);
    if (query.trim() && (response || pendingSignature.current !== null)) search(query, false, options, next);
  }

  /** Returns to the empty search screen and ignores any reply still on its way. */
  function reset() {
    requestId.current += 1;
    queuedRequest.current = null;
    pendingSignature.current = null;
    setQuery("");
    setOptions({});
    setResponse(null);
    setBusy(false);
  }
  resetRef.current = reset;

  function clearSearch() {
    reset();
    if (window.location.search) window.history.pushState(null, "", window.location.pathname);
    urlSearch.current = window.location.search;
    inputRef.current?.focus();
  }

  function goHome(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    clearSearch();
  }

  function openAbout(event: ReactMouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const about = aboutRef.current;
    if (!about) return;
    about.open = true;
    about.scrollIntoView({ block: "start" });
    about.querySelector("summary")?.focus({ preventScroll: true });
  }

  /** Arrow keys move between lectures; Down from the field enters the list and Up from the top returns. */
  function moveThroughResults(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const links = Array.from(listRef.current?.querySelectorAll<HTMLAnchorElement>(".lecture-link") ?? []);
    if (!links.length) return;
    if (event.currentTarget === inputRef.current) {
      if (event.key !== "ArrowDown") return;
      event.preventDefault();
      links[0].focus();
      return;
    }
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (at < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && at === 0) inputRef.current?.focus();
    else links[Math.max(0, Math.min(links.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)))].focus();
  }

  const working = busy || phase === "loading";
  const announcement = error
    ? "Search needs attention."
    : working
      ? status
      : response
        ? `${response.results.length} ${response.results.length === 1 ? "lecture" : "lectures"} for ${response.query}${response.weak && response.results.length ? ", closest matches only" : ""}.`
        : "The index is ready. Enter a concept to search.";

  const showResults = Boolean(response || busy || error);
  const literalAvailable = Boolean(response?.interpretations.length || response?.corrections.length || options.literal);
  const weak = Boolean(response?.weak && response.results.length);
  const suggestions = response?.suggestions ?? [];
  const entry = response ? headword(response, Boolean(options.literal)) : null;
  const home = process.env.NEXT_PUBLIC_BASE_PATH ? `${process.env.NEXT_PUBLIC_BASE_PATH}/` : "/";
  const lectureCount = corpus ? `${number.format(corpus.lectures)} NPTEL lectures` : "NPTEL lectures";

  function locators(result: LectureResult) {
    const moments = [result.best, ...result.more].sort((a, b) => a.start - b.start);
    return <p className="locators">{moments.map((moment, index) => <span key={moment.id}>
      {index > 0 && ", "}
      <a className={moment === result.best ? "locator is-main" : "locator"} href={playbackUrl(result.youtube, moment)} target="_blank" rel="noreferrer"
        aria-label={`${timestamp(moment.start)}${moment === result.best ? ", best match" : ""}: watch ${result.title} on YouTube (opens in a new tab)`}>{timestamp(moment.start)}</a>
    </span>)}</p>;
  }

  const lectureSuggestions = suggestions.length ? (
    <section className="lecture-suggestions" aria-labelledby="suggestions-heading">
      <h3 id="suggestions-heading">Whole lectures</h3>
      <p>These lectures have no searchable transcript, so they open at the start.</p>
      <ul>{suggestions.map(lecture => (
        <li key={lecture.id} className="suggestion-row">
          <a className="suggestion-link" href={`https://www.youtube.com/watch?v=${encodeURIComponent(lecture.youtube)}`} target="_blank" rel="noreferrer">
            <span>{lecture.title}</span><ExternalArrow />
            <span className="sr-only">, open the whole lecture on YouTube (opens in a new tab)</span>
          </a>
          <p className="course-name">{lecture.course}</p>
        </li>
      ))}</ul>
    </section>
  ) : null;

  return (
    <div className="app" data-view={showResults ? "results" : "home"}>
      <a className="skip-link" href="#search-input">Skip to search</a>
      <header className="masthead">
        <a className="wordmark" href={home} onClick={goHome} aria-label="NPTEL Seek, new search">NPTEL Seek</a>
        <div className="masthead-links">
          <a className="index-size" href="#about" onClick={openAbout}>{corpus ? `Index of ${number.format(corpus.lectures)} lectures` : "About"}</a>
          <ThemeToggle />
        </div>
      </header>

      <div className="search-band">
        <h1 id="search-heading" className={showResults ? "sr-only" : "home-title"}>Find the minute a lecture explains it</h1>
        <p id="search-intro" className={showResults ? "sr-only" : "home-intro"}>Searches what {lectureCount} say and opens YouTube at that minute.</p>
        <form className="search-form" onSubmit={submit} role="search" aria-label="Lecture transcripts">
          <label className="sr-only" htmlFor="search-input">Search lecture transcripts</label>
          <div className="query-field">
            <input ref={inputRef} id="search-input" type="search" value={query} onChange={event => {setQuery(event.target.value);setOptions(previous => ({literal:previous.literal}));}} onKeyDown={moveThroughResults} placeholder="Type a concept" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" aria-describedby="search-intro" maxLength={500} />
            {query && <button type="button" className="clear-search" onClick={clearSearch} aria-label="Clear search"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg></button>}
            <button className="search-button" type="submit" disabled={!query.trim() || (busy && pendingSignature.current === JSON.stringify([query.trim(),mode,options]))}>
              {busy && <span className="button-spinner" aria-hidden="true" />}<span className="search-label">Search</span>
            </button>
          </div>
        </form>
      </div>

      <main id="main-content">
        <div className={working && !error ? "engine-status" : "sr-only"} role="status" aria-live="polite" aria-atomic="true">
          {working && !error && <span className="status-spinner" aria-hidden="true" />}<span>{announcement}</span>
          {busy && mode === "hybrid" && <button className="text-button" type="button" onClick={() => search(query,false,options,"keyword")}>Use keyword search</button>}
        </div>

        {!showResults && <section className="home" aria-label="Get started">
          <p className="examples"><span className="examples-label">Try</span><span className="examples-list">{examples.map(example => <button type="button" key={example} onClick={() => search(example)}>{example}</button>)}</span></p>
          {corpus?.courses?.length ? <section className="collection" aria-labelledby="collection-heading">
            <h2 id="collection-heading">Courses in the index</h2>
            <p>{corpus.courses.length} courses have searchable transcripts. Lectures from other courses can still turn up by title, without a time.</p>
            <nav className="thumb-index" aria-label="Jump to courses by letter">{courseIndex(corpus.courses).map(([letter]) => <a key={letter} href={`#courses-${letter}`}>{letter}</a>)}</nav>
            <div className="course-index">{courseIndex(corpus.courses).map(([letter, titles]) => <section key={letter} id={`courses-${letter}`} className="letter-group" aria-label={`Courses under ${letter}`}>
              <span className="letter-tile is-small" aria-hidden="true">{letter}</span>
              <ul>{titles.map(([title, count]) => <li key={title}>{title}{count > 1 && <span className="course-count"> ({count} courses)</span>}</li>)}</ul>
            </section>)}</div>
          </section> : null}
          <p className="shortcuts">Press <kbd>/</kbd> to search from anywhere, and <kbd>↑</kbd> <kbd>↓</kbd> to move through results.</p>
        </section>}

        {showResults && <section className={`results-section${working && response ? " is-stale" : ""}`} aria-labelledby="results-heading" aria-busy={working}>
          <div className="entry-head">
            {entry && <span className="letter-tile" aria-hidden="true">{initial(entry.text)}</span>}
            <div className="entry-meta">
              <p className="result-meta">{response
                ? <>{entryCount(response, weak)}<span className="sr-only"> for “{response.query}” · {response.mode === "hybrid" ? "Hybrid" : "Keyword"} search</span></>
                : "Searching the index"}</p>
              <fieldset className="search-method">
                <legend className="sr-only">Search method</legend>
                <label><input type="radio" name="mode" value="keyword" checked={mode === "keyword"} onChange={() => changeMode("keyword")} /><span>Keyword</span></label>
                <label><input type="radio" name="mode" value="hybrid" aria-label="Hybrid (adds meaning)" aria-describedby="search-help" checked={mode === "hybrid"} disabled={corpus?.denseAvailable === false} onChange={() => changeMode("hybrid")} /><span>Hybrid</span></label>
              </fieldset>
            </div>
            <h2 id="results-heading" className="headword">{entry
              ? <>{entry.text}{entry.typed && <span className="headword-typed"> ({entry.typed})</span>}</>
              : <span className="sr-only">Search results</span>}</h2>
            {mode === "keyword" && corpus?.denseAvailable !== false
              ? <p id="search-help" className="search-help">
                  Keyword matches only the words spoken. If a time looks off or the list runs long,{" "}
                  <button className="text-button" type="button" onClick={() => changeMode("hybrid")}>try Hybrid</button>
                  : it finds closer minutes with more context.
                </p>
              : <p id="search-help" className={mode === "keyword" ? "sr-only" : "search-help"}>{mode === "keyword"
                  ? "Keyword matches the words spoken in the lecture."
                  : semanticReady ? "Hybrid matches words and related concepts, for closer minutes with more context." : "Hybrid adds related concepts, for closer minutes with more context. The first use downloads about 50 MB."}</p>}
            {corpus?.denseAvailable === false && <p className="search-help">Hybrid search is unavailable for this index.</p>}

            {response && literalAvailable && !working && <div className="cross-refs">
              {response.corrections.length > 0 && !options.literal && <p className="cross-ref">
                Corrected from <button className="text-button" type="button" aria-label={`Search “${response.query}” instead`} onClick={() => {const next={literal:true};setOptions(next);search(response.query,false,next);}}>{response.query}</button>
              </p>}
              {response.interpretations.flatMap(item => item.alternatives).map(meaning => <p className="cross-ref" key={meaning}>
                See also <button className="text-button" type="button" aria-label={`Use “${meaning}” instead`} onClick={() => search(response.query,false,{meaning})}>{meaning}</button>
              </p>)}
              <label className="literal-option"><input type="checkbox" checked={Boolean(options.literal)} onChange={event => {
                const next={literal:event.target.checked};setOptions(next);search(response.query,false,next);
              }} /><span>Exact wording</span></label>
            </div>}
          </div>

          <div className="entry-body">
            {error && <div className="error-state" role="alert"><h3>Search couldn’t load</h3><p>Check your connection, then try again.</p><button type="button" className="retry-button" onClick={() => search(query,true)}>Retry search</button></div>}
            {response?.notice && response.results.length > 0 && !working && !error && <p className="search-notice">Hybrid search couldn’t load, so these are keyword matches.</p>}
            {response?.upgrading && !working && !error && <p className="search-notice" role="status">Showing keyword matches while Hybrid search loads. They will update on their own.</p>}

            {response && weak && !working && !error && lectureSuggestions}
            {response && weak && !working && !error && <p className="search-notice weak-notice">Closest matches only: the transcripts may not cover “{response.query}” directly.</p>}

            {response && response.results.length > 0 && <ol ref={listRef} className="result-list" aria-label="Matching lectures" onKeyDown={moveThroughResults}>
              {response.results.map(result => <li key={result.lecture} className="result-row">
                <h3><a className="lecture-link" href={playbackUrl(result.youtube, result.best)} target="_blank" rel="noreferrer" aria-label={`${result.title}, watch from ${timestamp(result.best.start)} on YouTube (opens in a new tab)`}>{result.title}</a></h3>
                <p className="course-name">{result.course}</p>
                {locators(result)}
                <blockquote className="result-snippet"><p><Snippet text={excerpt(result.best.snippet, response.terms)} terms={response.terms} /></p></blockquote>
                {(result.more.length > 0 || excerpt(result.best.snippet, response.terms) !== result.best.snippet) && <details className="more-moments">
                  <summary>{result.more.length ? `All ${result.more.length + 1} passages` : "Full passage"}</summary>
                  <ul>{[result.best, ...result.more].sort((a, b) => a.start - b.start).map(moment => <li key={moment.id}>
                    <a href={playbackUrl(result.youtube, moment)} target="_blank" rel="noreferrer" aria-label={`Watch ${result.title} from ${timestamp(moment.start)} on YouTube (opens in a new tab)`}>{timestamp(moment.start)}</a>
                    <p className="result-snippet"><Snippet text={moment.snippet} terms={response.terms} /></p>
                  </li>)}</ul>
                </details>}
              </li>)}
            </ol>}

            {response && !working && !error && !response.results.length && <div className="empty-state">
              <h3>No passage mentions “{response.query}”</h3><p>{suggestions.length ? "These lectures match by title and open at the start." : "Try fewer words or a broader topic. The index may not cover it yet."}</p>
            </div>}
            {response && !working && !error && !weak && (response.results.length ? lectureSuggestions && <details className="more-lectures"><summary>See also: lectures with matching titles</summary>{lectureSuggestions}</details> : lectureSuggestions)}
          </div>
        </section>}
      </main>

      <footer className="footer" id="about">
        <details ref={aboutRef} className="collection-details"><summary>About this collection</summary><div>
          {corpus?.coverage && <p className="coverage-summary"><strong>{corpus.coverage.searchableCourses} of {corpus.coverage.sampledCourses} sampled courses</strong> have searchable English transcripts. Other lectures may appear as title matches.</p>}
          <p>Times come from NPTEL’s subtitles and can drift from the audio. Your searches stay in this browser.</p>
          <p>Lecture content belongs to <a href="https://nptel.ac.in" target="_blank" rel="noreferrer">NPTEL<span className="sr-only"> (opens in a new tab)</span></a> and its lecturers. NPTEL Seek is an independent project.</p>
        </div></details>
        <a className="source-link" href="https://github.com/VedanshShuklaa/NPTEL-seek" target="_blank" rel="noreferrer">Source<ExternalArrow /><span className="sr-only"> on GitHub (opens in a new tab)</span></a>
      </footer>
    </div>
  );
}

function ExternalArrow() {
  return <svg className="external-arrow" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M6 14 14 6M6 6h8v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
