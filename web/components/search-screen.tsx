"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, FormEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { canon, isStopword } from "../lib/analyzer.ts";
import type { QueryOptions } from "../lib/query.ts";
import type { LectureResult, Moment, SearchMode, SearchResponse as RuntimeResponse } from "../lib/search-runtime.ts";
import { readSearchState, searchQueryString } from "../lib/url-state.ts";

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

const examples = ["BST", "deadlock prevention", "what is overfitting", "cache coherence", "gradient descent"];
const number = new Intl.NumberFormat("en-IN");
const homeTitle = "NPTEL Seek: search lecture moments";

/** Course colours for the slates. Each ink keeps a contrast of 4.5:1 or more on its colour. */
const hues: [string, string][] = [
  ["#e8b10a", "#141414"], ["#c43b30", "#ffffff"], ["#157a69", "#ffffff"], ["#2f6bc4", "#ffffff"],
  ["#c2386b", "#ffffff"], ["#45b562", "#141414"], ["#ef7d22", "#141414"],
];

/** NPTEL discipline codes: the first three digits of a course ID. */
const disciplines: [string, string][] = [
  ["106", "Computer Science and Engineering"],
  ["108", "Electrical Engineering"],
  ["117", "Electronics and Communication Engineering"],
  ["111", "Mathematics"],
  ["102", "Biotechnology"],
];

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
 * each lecture quotes its evidence in a few lines. The whole passage stays one tap away.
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

/** The concept as a headword: typos corrected and acronyms spelled out, unless the student asked for their own wording. */
function headword(response: SearchResponse, literal: boolean): { text: string; typed?: string } {
  if (literal) return { text: response.query };
  let text = response.corrections.reduce((value, item) => value.replace(item.from, item.to), response.query);
  for (const item of response.interpretations) {
    const acronym = item.acronym.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    text = text.replace(new RegExp(`(^|[^A-Za-z0-9])${acronym}(?![A-Za-z0-9])`, "i"), (_, before: string) => before + item.meaning);
  }
  return { text, typed: response.interpretations.length && text.toLowerCase() !== response.query.toLowerCase() ? response.query : undefined };
}

/** What the page lists, counted as shown: timed lectures, closest matches and whole lectures without a transcript. */
function entryCount(response: SearchResponse, weak: boolean): ReactNode {
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const timed = response.results.length, whole = response.suggestions.length;
  if (weak && whole) return `${plural(timed, "closest match", "closest matches")}, ${plural(whole, "whole lecture", "whole lectures")}`;
  if (weak) return plural(timed, "closest match", "closest matches");
  if (!timed && whole) return plural(whole, "whole lecture", "whole lectures");
  return plural(timed, "lecture", "lectures");
}

/** True when a key press belongs to a text field, so "/" types a slash there instead of jumping. */
function typingIn(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

/** A course keeps one colour wherever its slates appear: on the home shelves and in results. */
function courseColour(course: string): CSSProperties {
  let hash = 0;
  for (const char of course) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const [colour, ink] = hues[hash % hues.length];
  return { "--c": colour, "--k": ink } as CSSProperties;
}

/** Lecture titles often open with their number ("Lec 12: ", "Lecture 3 - "); a slate shows the title alone. */
function slateTitle(title: string): string {
  return title.replace(/^\s*(?:(?:mod(?:ule)?|week)[\s-]*\d+\s*[:.\-–]?\s*)?(?:lec(?:ture)?|l)[\s-]*\d+[a-z]?\s*[:.\-–]\s*/i, "").trim() || title;
}

/** Courses grouped into shelves by NPTEL discipline, each shelf in title order. */
function shelves(courses: Course[]): { name: string; courses: Course[] }[] {
  const named = new Map(disciplines.map(([code, name]) => [code, { name, courses: [] as Course[] }]));
  const other = { name: "Other disciplines", courses: [] as Course[] };
  for (const course of courses) (named.get(course.id.slice(0, 3)) ?? other).courses.push(course);
  return [...named.values(), other]
    .filter(group => group.courses.length)
    .map(group => ({ ...group, courses: [...group.courses].sort((a, b) => a.title.localeCompare(b.title)) }));
}

/** A lecture's title card: its title in condensed type on its course's colour, with the time it opens at. */
function Slate({ title, course, at, muted }: { title: string; course: string; at?: number; muted?: boolean }) {
  return (
    <div className={muted ? "slate is-muted" : "slate"} style={courseColour(course)} aria-hidden="true">
      <span className="slate-title">{slateTitle(title)}</span>
      <span className="slate-course">{course}</span>
      {at !== undefined && <span className="slate-at">at {timestamp(at)}</span>}
    </div>
  );
}

/** The leading lecture: its quote, a play button for the best minute, and its other passages one tap away. */
function BestMoment({ result, terms, weak }: { result: LectureResult; terms: string[]; weak: boolean }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const moments = [result.best, ...result.more].sort((a, b) => a.start - b.start);
  const quote = excerpt(result.best.snippet, terms, 180);
  const hasMore = result.more.length > 0 || quote !== result.best.snippet;
  const watch = `on YouTube (opens in a new tab)`;
  return (
    <article className="result-row best-moment">
      <p className="best-label">{weak ? "Closest moment" : "Best moment"}</p>
      <h3><a className="lecture-link" href={playbackUrl(result.youtube, result.best)} target="_blank" rel="noreferrer"
        aria-label={`${result.title}, watch from ${timestamp(result.best.start)} ${watch}`}>{result.title}</a></h3>
      <p className="course-name">{result.course}</p>
      <blockquote className="result-snippet"><p><Snippet text={quote} terms={terms} /></p></blockquote>
      <div className="actions">
        <a className="btn btn-play" href={playbackUrl(result.youtube, result.best)} target="_blank" rel="noreferrer"
          aria-label={`Play ${result.title} from ${timestamp(result.best.start)} ${watch}`}><PlayIcon />Play from {timestamp(result.best.start)}</a>
        {hasMore && <button className="btn btn-quiet" type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(value => !value)}>
          {open ? "Hide passages" : result.more.length ? `All ${moments.length} moments` : "Full passage"}
        </button>}
      </div>
      {hasMore && <ul className="all-moments" id={listId} hidden={!open}>{moments.map(moment => <li key={moment.id}>
        <a href={playbackUrl(result.youtube, moment)} target="_blank" rel="noreferrer" aria-label={`Watch ${result.title} from ${timestamp(moment.start)} ${watch}`}>{timestamp(moment.start)}</a>
        <p className="result-snippet"><Snippet text={moment.snippet} terms={terms} /></p>
      </li>)}</ul>}
    </article>
  );
}

/** One more lecture, as an episode in a series: rank, slate, title, its moments and a quote. */
function Episode({ result, rank, terms }: { result: LectureResult; rank: number; terms: string[] }) {
  const moments = [result.best, ...result.more].sort((a, b) => a.start - b.start);
  const quote = excerpt(result.best.snippet, terms, 150);
  const watch = `on YouTube (opens in a new tab)`;
  return (
    <li className="result-row episode" style={{ "--i": rank - 2 } as CSSProperties}>
      <span className="episode-rank" aria-hidden="true">{rank}</span>
      <a className="episode-art" href={playbackUrl(result.youtube, result.best)} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true">
        <Slate title={result.title} course={result.course} at={result.best.start} />
      </a>
      <div className="episode-info">
        <h3><a className="lecture-link" href={playbackUrl(result.youtube, result.best)} target="_blank" rel="noreferrer"
          aria-label={`${result.title}, watch from ${timestamp(result.best.start)} ${watch}`}>{result.title}</a></h3>
        <p className="course-name">{result.course}</p>
        <ul className="times" aria-label="Moments">{moments.map(moment => <li key={moment.id}>
          <a className={moment === result.best ? "locator is-main" : "locator"} href={playbackUrl(result.youtube, moment)} target="_blank" rel="noreferrer"
            aria-label={`${timestamp(moment.start)}${moment === result.best ? ", best match" : ""}: watch ${result.title} ${watch}`}>
            {moment === result.best && <PlayIcon />}{timestamp(moment.start)}
          </a>
        </li>)}</ul>
      </div>
      <div className="episode-quote">
        <blockquote className="result-snippet"><p><Snippet text={quote} terms={terms} /></p></blockquote>
        {(result.more.length > 0 || quote !== result.best.snippet) && <details className="more-moments">
          <summary>{result.more.length ? `All ${moments.length} passages` : "Full passage"}</summary>
          <ul>{moments.map(moment => <li key={moment.id}>
            <a href={playbackUrl(result.youtube, moment)} target="_blank" rel="noreferrer" aria-label={`Watch ${result.title} from ${timestamp(moment.start)} ${watch}`}>{timestamp(moment.start)}</a>
            <p className="result-snippet"><Snippet text={moment.snippet} terms={terms} /></p>
          </li>)}</ul>
        </details>}
      </div>
    </li>
  );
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
  const resultsRef = useRef<HTMLElement>(null);
  const aboutRef = useRef<HTMLDetailsElement>(null);
  const pendingSignature = useRef<string | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const readyRef = useRef(false);
  const requestId = useRef(0);
  const queuedRequest = useRef<SearchRequest | null>(null);
  // The query string this screen last showed or wrote, to tell searches apart from anchor jumps.
  const urlSearch = useRef("");
  // Set when "Courses" is chosen from the results, so the shelves scroll into view once home renders.
  const scrollToCourses = useRef(false);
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
  // (the Courses link, the skip link) also fire popstate, but leave the query string alone.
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

  const showResults = Boolean(response || busy || error);

  useEffect(() => {
    if (showResults || !scrollToCourses.current) return;
    scrollToCourses.current = false;
    document.getElementById("courses")?.scrollIntoView({ block: "start" });
  }, [showResults]);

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

  /** Returns to the home page and ignores any reply still on its way. */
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

  /** Leaves the results for the home page, as a new history entry. */
  function leaveResults() {
    reset();
    if (window.location.search) window.history.pushState(null, "", window.location.pathname);
    urlSearch.current = window.location.search;
  }

  function clearSearch() {
    leaveResults();
    inputRef.current?.focus();
  }

  const plainClick = (event: ReactMouseEvent<HTMLAnchorElement>) => !(event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0);

  function goHome(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (!plainClick(event)) return;
    event.preventDefault();
    clearSearch();
  }

  /** On the home page "Courses" is a plain anchor; from the results it goes home first. */
  function openCourses(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (!showResults || !plainClick(event)) return;
    event.preventDefault();
    scrollToCourses.current = true;
    leaveResults();
  }

  function openAbout(event: ReactMouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const about = aboutRef.current;
    if (!about) return;
    about.open = true;
    about.scrollIntoView({ block: "start" });
    about.querySelector("summary")?.focus({ preventScroll: true });
  }

  function scrollShelf(id: string, direction: number) {
    const rail = document.getElementById(id);
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    rail?.scrollBy({ left: direction * rail.clientWidth * 0.8, behavior: smooth ? "smooth" : "auto" });
  }

  /** Arrow keys move between lectures; Down from the field enters the list and Up from the top returns. */
  function moveThroughResults(event: ReactKeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const links = Array.from(resultsRef.current?.querySelectorAll<HTMLAnchorElement>(".lecture-link") ?? []);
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

  const literalAvailable = Boolean(response?.interpretations.length || response?.corrections.length || options.literal);
  const weak = Boolean(response?.weak && response.results.length);
  const suggestions = response?.suggestions ?? [];
  const entry = response ? headword(response, Boolean(options.literal)) : null;
  const home = process.env.NEXT_PUBLIC_BASE_PATH ? `${process.env.NEXT_PUBLIC_BASE_PATH}/` : "/";
  const lectureCount = corpus ? `${number.format(corpus.lectures)} NPTEL lectures` : "NPTEL lectures";
  const [best, ...rest] = response?.results ?? [];
  const settled = Boolean(response && !working && !error);

  return (
    <div className="app" data-view={showResults ? "results" : "home"}>
      <a className="skip-link" href="#search-input">Skip to search</a>

      <header className="search-band">
        <div className="bar">
          <a className="wordmark" href={home} onClick={goHome} aria-label="NPTEL Seek, new search">NPTEL Seek</a>
          <nav className="site-nav" aria-label="Site">
            <a href={`${home}#courses`} onClick={openCourses}>Courses</a>
            <a href="#about" onClick={openAbout}>About</a>
          </nav>
        </div>
        <h1 id="search-heading" className={showResults ? "sr-only" : "home-title"}>Find the minute a lecture explains it</h1>
        <div className={showResults ? "sr-only" : "hero-aside"}>
          <p id="search-intro" className="home-intro">{lectureCount}, searched by what is said in them. Press play and the video starts at that minute.</p>
          {!showResults && <p className="shortcuts">Press <kbd>/</kbd> to search from anywhere, and <kbd>↑</kbd> <kbd>↓</kbd> to move through results.</p>}
        </div>
        <form className="search-form" onSubmit={submit} role="search" aria-label="Lecture transcripts">
          <label className="sr-only" htmlFor="search-input">Search lecture transcripts</label>
          <div className="query-field">
            <svg className="search-icon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="m13 13 4 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            <input ref={inputRef} id="search-input" type="search" value={query} onChange={event => {setQuery(event.target.value);setOptions(previous => ({literal:previous.literal}));}} onKeyDown={moveThroughResults} placeholder="Search a concept, like BST" autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" aria-describedby="search-intro" maxLength={500} />
            {query && <button type="button" className="clear-search" onClick={clearSearch} aria-label="Clear search"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg></button>}
            <button className="search-button" type="submit" disabled={!query.trim() || (busy && pendingSignature.current === JSON.stringify([query.trim(),mode,options]))}>
              {busy && <span className="button-spinner" aria-hidden="true" />}<span className="search-label">Search</span>
            </button>
          </div>
        </form>
        {!showResults && <ul className="examples" aria-label="Try a search">{examples.map(example => <li key={example}><button type="button" onClick={() => search(example)}>{example}</button></li>)}</ul>}
      </header>

      <main id="main-content">
        <div className={working && !error ? "engine-status" : "sr-only"} role="status" aria-live="polite" aria-atomic="true">
          {working && !error && <span className="status-spinner" aria-hidden="true" />}<span>{announcement}</span>
          {busy && mode === "hybrid" && <button className="text-button" type="button" onClick={() => search(query,false,options,"keyword")}>Use keyword search</button>}
        </div>

        {!showResults && corpus?.courses?.length ? <section id="courses" className="shelves" aria-label="Courses in the index">
          {shelves(corpus.courses).map((shelf, index) => <section key={shelf.name} className="shelf" aria-labelledby={`shelf-${index}`}>
            <div className="shelf-head">
              <h2 id={`shelf-${index}`}>{shelf.name}<span>{shelf.courses.length} {shelf.courses.length === 1 ? "course" : "courses"}</span></h2>
              <div className="shelf-nav">
                <button type="button" onClick={() => scrollShelf(`rail-${index}`, -1)} aria-label={`Scroll ${shelf.name} back`}><Chevron back /></button>
                <button type="button" onClick={() => scrollShelf(`rail-${index}`, 1)} aria-label={`Scroll ${shelf.name} forward`}><Chevron /></button>
              </div>
            </div>
            <ul className="rail" id={`rail-${index}`}>{shelf.courses.map(course => <li key={course.id}>
              <a className="poster" style={courseColour(course.title)} href={`https://nptel.ac.in/courses/${encodeURIComponent(course.id)}`} target="_blank" rel="noreferrer">
                <b>{course.title}</b><span>Course {course.id}<span className="sr-only">, open on NPTEL (opens in a new tab)</span></span>
              </a>
            </li>)}</ul>
          </section>)}
          <p className="shelves-note">Posters open the course on NPTEL. Lectures from other courses can still turn up by title, without a time.</p>
        </section> : null}

        {showResults && <section ref={resultsRef} className={`results-section${working && response ? " is-stale" : ""}`} aria-labelledby="results-heading" aria-busy={working} onKeyDown={moveThroughResults}>
          <div className={best ? "feature has-art" : "feature"} key={response?.query}>
            {best && <a className="feature-art" href={playbackUrl(best.youtube, best.best)} target="_blank" rel="noreferrer" tabIndex={-1} aria-hidden="true">
              <Slate title={best.title} course={best.course} at={best.best.start} />
            </a>}
            <div className="feature-info">
              <h2 id="results-heading" className="headword">{entry
                ? <>{entry.text}{entry.typed && <span className="headword-typed"> ({entry.typed})</span>}</>
                : <span className="sr-only">Search results</span>}</h2>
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

              {error && <div className="error-state" role="alert"><h3>Search couldn’t load</h3><p>Check your connection, then try again.</p><button type="button" className="btn btn-play retry-button" onClick={() => search(query,true)}>Retry search</button></div>}
              {response?.notice && response.results.length > 0 && settled && <p className="search-notice">Hybrid search couldn’t load, so these are keyword matches.</p>}
              {response?.upgrading && settled && <p className="search-notice" role="status">Showing keyword matches while Hybrid search loads. They will update on their own.</p>}
              {weak && settled && <p className="search-notice weak-notice">Closest matches only: the transcripts may not cover “{response?.query}” directly.</p>}

              {response && best && <BestMoment key={best.lecture} result={best} terms={response.terms} weak={weak} />}

              {response && literalAvailable && !working && <div className="cross-refs">
                {response.interpretations.length > 0 && !options.literal && response.interpretations.map(item => <span key={item.acronym}>Showing {item.acronym} as {item.meaning}.</span>)}
                {response.interpretations.flatMap(item => item.alternatives).map(meaning => <button key={meaning} className="text-button" type="button" aria-label={`Use “${meaning}” instead`} onClick={() => search(response.query,false,{meaning})}>Try {meaning}</button>)}
                {response.corrections.length > 0 && !options.literal && <span className="cross-ref">
                  Corrected from <button className="text-button" type="button" aria-label={`Search “${response.query}” instead`} onClick={() => {const next={literal:true};setOptions(next);search(response.query,false,next);}}>{response.query}</button>
                </span>}
                <label className="literal-option"><input type="checkbox" checked={Boolean(options.literal)} onChange={event => {
                  const next={literal:event.target.checked};setOptions(next);search(response.query,false,next);
                }} /><span>Exact wording</span></label>
              </div>}

              {response && settled && !response.results.length && <div className="empty-state">
                <h3>No passage mentions “{response.query}”</h3>
                <p>{suggestions.length ? "These lectures match by title and play from the start." : "Try fewer words or a broader topic. The index may not cover it yet."}</p>
              </div>}
            </div>
          </div>

          {response && rest.length > 0 && <section className="episodes" aria-labelledby="more-heading">
            <div className="section-head"><h2 id="more-heading">More lectures</h2><span>{rest.length} in order of match</span></div>
            <ol className="result-list" aria-label="More matching lectures">{rest.map((result, index) => <Episode key={result.lecture} result={result} rank={index + 2} terms={response.terms} />)}</ol>
          </section>}

          {settled && suggestions.length > 0 && <section className="lecture-suggestions" aria-labelledby="suggestions-heading">
            <div className="section-head"><h2 id="suggestions-heading">Whole lectures</h2><span>No searchable transcript, so they play from the start</span></div>
            <ul className="rail whole-rail">{suggestions.map(lecture => <li key={lecture.id}>
              <a className="whole-lecture" href={`https://www.youtube.com/watch?v=${encodeURIComponent(lecture.youtube)}`} target="_blank" rel="noreferrer">
                <Slate title={lecture.title} course={lecture.course} muted />
                <span className="whole-title">{lecture.title}<span className="sr-only">, open the whole lecture on YouTube (opens in a new tab)</span></span>
                <span className="course-name">{lecture.course}</span>
              </a>
            </li>)}</ul>
          </section>}
        </section>}
      </main>

      <footer className="footer" id="about">
        <details ref={aboutRef} className="collection-details"><summary>About this collection</summary><div>
          {corpus?.coverage && <p className="coverage-summary"><strong>{corpus.coverage.searchableCourses} of {corpus.coverage.sampledCourses} sampled courses</strong> have searchable English transcripts. Other lectures may appear as title matches.</p>}
          <p>Times come from NPTEL’s subtitles and can drift from the audio. Your searches stay in this browser. Slates are drawn from each lecture’s title; no thumbnails are loaded.</p>
          <p>Lecture content belongs to <a href="https://nptel.ac.in" target="_blank" rel="noreferrer">NPTEL<span className="sr-only"> (opens in a new tab)</span></a> and its lecturers. NPTEL Seek is an independent project.</p>
        </div></details>
        <a className="source-link" href="https://github.com/VedanshShuklaa/NPTEL-seek" target="_blank" rel="noreferrer">Source<ExternalArrow /><span className="sr-only"> on GitHub (opens in a new tab)</span></a>
      </footer>
    </div>
  );
}

function PlayIcon() {
  return <svg className="play-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor" /></svg>;
}

function Chevron({ back }: { back?: boolean }) {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path d={back ? "M10 3 5 8l5 5" : "m6 3 5 5-5 5"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function ExternalArrow() {
  return <svg className="external-arrow" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M6 14 14 6M6 6h8v8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
