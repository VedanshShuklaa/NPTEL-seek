import { analyze, cleanTitle, fixText } from "./analyzer.ts";

/** Lecture metadata is separate from transcript passages and has no invented timing. */
export type LectureSuggestion = {
  id: string;
  courseId: string;
  course: string;
  title: string;
  youtube: string;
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
    const suggestion: LectureSuggestion = { id, courseId: lesson.course_id, course, title, youtube: lesson.youtube_id, reason: "no_indexed_transcript" };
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

/** Every token in a query variant must occur in the course or lecture title (shared analyzer). */
export function findLectures(data: DiscoveryData, queries: string[], limit = 5): LectureSuggestion[] {
  const variants = queries.map(query => [...new Set(analyze(query))]).filter(tokens => tokens.length);
  const matches = new Map<string, { lecture: LectureSuggestion; titleMatch: number; exact: number }>();
  for (const lecture of data.lectures) {
    const title = new Set(analyze(cleanTitle(lecture.title)));
    const combined = new Set([...title, ...analyze(fixText(lecture.course))]);
    for (const tokens of variants) {
      if (!tokens.every(token => combined.has(token))) continue;
      const titleMatch = tokens.filter(token => title.has(token)).length / tokens.length;
      const exact = Number(titleMatch === 1 && title.size === tokens.length);
      const previous = matches.get(lecture.id);
      if (!previous || titleMatch > previous.titleMatch || (titleMatch === previous.titleMatch && exact > previous.exact)) {
        matches.set(lecture.id, { lecture, titleMatch, exact });
      }
    }
  }
  return [...matches.values()]
    .sort((a, b) => b.titleMatch - a.titleMatch || b.exact - a.exact || a.lecture.id.localeCompare(b.lecture.id, "en"))
    .slice(0, Math.max(0, limit))
    .map(match => match.lecture);
}
