import { analyze, cleanTitle, fixText } from "./analyzer.ts";

/** Lecture metadata is separate from transcript passages and has no invented timing. */
export type LectureSuggestion = {
  id: string;
  courseId: string;
  course: string;
  title: string;
  youtube: string;
  /** NPTEL's own per-lecture concept list, when the course publishes one. */
  concepts?: string;
  reason: "no_indexed_transcript";
};

export type DiscoveryData = {
  version: 1;
  corpusFingerprint: string;
  coverage: { sampledCourses: number; searchableCourses: number; metadataOnlyLectures: number };
  lectures: LectureSuggestion[];
};

export type DiscoveryManifest = {
  version: 1;
  fingerprint: string;
  /** Same shape as a search `Shard`; gzip shards also record the decoded `size`. */
  data: { file: string; bytes: number; sha256: string; start: number; count: number; encoding?: "gzip"; size?: number };
};

export type DiscoveryCourse = { course_id: string; title?: string | null };
export type DiscoveryLesson = {
  course_id: string;
  lesson_id: string | number;
  title?: string | null;
  youtube_id?: string | null;
  concepts_covered?: string | null;
};
export type IndexedLecture = { course_id: string; lesson_id: string | number };

export function buildDiscovery(
  sample: readonly { course_id: string }[],
  courses: readonly DiscoveryCourse[],
  lessons: readonly DiscoveryLesson[],
  passages: readonly IndexedLecture[],
  corpusFingerprint: string,
): DiscoveryData {
  const sampled = new Set(sample.map(row => row.course_id));
  const indexed = new Set(passages.map(row => `${row.course_id}/${row.lesson_id}`));
  const titles = new Map(courses.map(row => [row.course_id, row.title?.trim()]));
  const lectures = new Map<string, LectureSuggestion>();
  for (const lesson of lessons) {
    const id = `${lesson.course_id}/${lesson.lesson_id}`;
    const course = titles.get(lesson.course_id), title = lesson.title?.trim();
    if (!sampled.has(lesson.course_id) || indexed.has(id) || !course || !title || !lesson.youtube_id || !/^[A-Za-z0-9_-]{11}$/.test(lesson.youtube_id)) continue;
    const concepts = fixText(lesson.concepts_covered ?? "").trim();
    const suggestion: LectureSuggestion = { id, courseId: lesson.course_id, course, title, youtube: lesson.youtube_id, ...(concepts ? { concepts } : {}), reason: "no_indexed_transcript" };
    const previous = lectures.get(id);
    if (!previous || JSON.stringify(suggestion) < JSON.stringify(previous)) lectures.set(id, suggestion);
  }
  const rows = [...lectures.values()].sort((a, b) => a.id.localeCompare(b.id, "en"));
  return {
    version: 1,
    corpusFingerprint,
    coverage: { sampledCourses: sample.length, searchableCourses: new Set(passages.map(row => row.course_id)).size, metadataOnlyLectures: rows.length },
    lectures: rows,
  };
}

/**
 * Every meaningful query token must occur in the lecture title, its NPTEL concepts or the
 * course title (shared analyzer); queries of three or more tokens may miss one. Full matches
 * rank first, then by the share of tokens found in the title, an exact title, then the
 * share found in the concepts.
 */
export function findLectures(data: DiscoveryData, queries: string[], limit = 5): LectureSuggestion[] {
  const variants = queries.map(query => [...new Set(analyze(query))]).filter(tokens => tokens.length);
  type Match = { lecture: LectureSuggestion; full: number; titleMatch: number; conceptMatch: number; exact: number };
  const better = (a: Match, b: Match) => a.full - b.full || a.titleMatch - b.titleMatch || a.exact - b.exact || a.conceptMatch - b.conceptMatch;
  const matches = new Map<string, Match>();
  for (const lecture of data.lectures) {
    const title = new Set(analyze(cleanTitle(lecture.title)));
    const concepts = new Set(analyze(lecture.concepts ?? ""));
    const combined = new Set([...title, ...concepts, ...analyze(fixText(lecture.course))]);
    for (const tokens of variants) {
      const missing = tokens.filter(token => !combined.has(token)).length;
      if (missing > (tokens.length >= 3 ? 1 : 0)) continue;
      const titleMatch = tokens.filter(token => title.has(token)).length / tokens.length;
      const match: Match = {
        lecture, full: Number(missing === 0), titleMatch,
        conceptMatch: tokens.filter(token => concepts.has(token)).length / tokens.length,
        exact: Number(titleMatch === 1 && title.size === tokens.length),
      };
      const previous = matches.get(lecture.id);
      if (!previous || better(match, previous) > 0) matches.set(lecture.id, match);
    }
  }
  return [...matches.values()]
    .sort((a, b) => better(b, a) || a.lecture.id.localeCompare(b.lecture.id, "en"))
    .slice(0, Math.max(0, limit))
    .map(match => match.lecture);
}
