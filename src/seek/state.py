"""SQLite state for the Goal 1 scrape: one row per lecture, so any run can resume.

Each lecture walks a ladder of sources, cheapest first. ``stage`` is the source to try next; a
lane reads only rows whose stage it can serve. A failed source moves the row down the ladder,
skipping sources the lecture does not have.
"""

import json
import sqlite3
import threading
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

OFFICIAL_CAPTIONS = "official_captions"
YOUTUBE_HUMAN = "youtube_human_captions"
OFFICIAL_PDF = "official_pdf"
YOUTUBE_CAPTIONS = "youtube_captions"
YOUTUBE_AUDIO = "youtube_audio"
NPTEL_MP4 = "nptel_mp4"

LADDER = (
    OFFICIAL_CAPTIONS,
    YOUTUBE_HUMAN,
    OFFICIAL_PDF,
    YOUTUBE_CAPTIONS,
    YOUTUBE_AUDIO,
    NPTEL_MP4,
)
LANE_STAGES = {
    "nptel": (OFFICIAL_CAPTIONS,),
    "storage": (OFFICIAL_PDF,),
    "youtube": (YOUTUBE_HUMAN, YOUTUBE_CAPTIONS),  # one lane, so YouTube sees one worker
    "audio": (YOUTUBE_AUDIO, NPTEL_MP4),
}

_SCHEMA = """
CREATE TABLE IF NOT EXISTS lectures (
    course_id TEXT NOT NULL,
    lesson_id TEXT NOT NULL,
    youtube_id TEXT NOT NULL,
    title TEXT,
    tier TEXT,
    week TEXT,
    course_title TEXT,
    vtt_url TEXT,
    pdf_url TEXT,
    pdf_label TEXT,
    mp4_url TEXT,
    status TEXT NOT NULL,
    stage TEXT,
    source TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    retry_at REAL,
    error TEXT,
    history TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (course_id, lesson_id, youtube_id)
);
CREATE INDEX IF NOT EXISTS lectures_stage ON lectures (status, stage, retry_at);
CREATE TABLE IF NOT EXISTS courses (
    course_id TEXT PRIMARY KEY,
    title TEXT,
    tier TEXT,
    status TEXT NOT NULL,
    lessons INTEGER NOT NULL DEFAULT 0,
    error TEXT
);
"""

_INSERT_FIELDS = (
    "course_id",
    "lesson_id",
    "youtube_id",
    "title",
    "tier",
    "week",
    "course_title",
    "vtt_url",
    "pdf_url",
    "pdf_label",
    "mp4_url",
    "status",
    "stage",
    "error",
)

Key = tuple[str, str, str | None]


@dataclass(frozen=True)
class Lecture:
    course_id: str
    lesson_id: str
    youtube_id: str | None = None
    title: str | None = None
    tier: str | None = None
    week: str | None = None
    course_title: str | None = None
    vtt_url: str | None = None
    pdf_url: str | None = None
    pdf_label: str | None = None
    mp4_url: str | None = None
    status: str = "pending"
    stage: str | None = None
    source: str | None = None
    attempts: int = 0
    retry_at: float | None = None
    error: str | None = None
    history: list[dict[str, Any]] = field(default_factory=list)

    @property
    def key(self) -> Key:
        return (self.course_id, self.lesson_id, self.youtube_id)

    def can_serve(self, source: str) -> bool:
        return bool(
            {
                OFFICIAL_CAPTIONS: self.vtt_url,
                YOUTUBE_HUMAN: self.youtube_id,
                OFFICIAL_PDF: self.pdf_url,
                YOUTUBE_CAPTIONS: self.youtube_id,
                YOUTUBE_AUDIO: self.youtube_id,
                NPTEL_MP4: self.mp4_url,
            }[source]
        )

    def next_source(self, after: str | None = None, skip: tuple[str, ...] = ()) -> str | None:
        start = LADDER.index(after) + 1 if after else 0
        for source in LADDER[start:]:
            if source not in skip and self.can_serve(source):
                return source
        return None


class LectureStore:
    """Safe to share between lane threads; every statement runs under one lock."""

    def __init__(self, path: Path):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._db = sqlite3.connect(path, timeout=30, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.executescript(_SCHEMA)
        self._db.commit()

    def close(self) -> None:
        with self._lock:
            self._db.close()

    @staticmethod
    def _lecture(row: sqlite3.Row) -> Lecture:
        values = dict(row)
        values["youtube_id"] = values["youtube_id"] or None
        values["history"] = json.loads(values["history"])
        return Lecture(**values)

    def add(self, lecture: Lecture) -> None:
        """Insert a lecture once. A later add fills in new URLs and never touches progress."""
        stage = lecture.next_source()
        values = {
            **{name: getattr(lecture, name) for name in _INSERT_FIELDS},
            "youtube_id": lecture.youtube_id or "",
            "status": "pending" if stage else "failed",
            "stage": stage,
            "error": None if stage else "no_source",
        }
        columns = ", ".join(_INSERT_FIELDS)
        marks = ", ".join(f":{name}" for name in _INSERT_FIELDS)
        with self._lock, self._db:
            self._db.execute(
                f"INSERT INTO lectures ({columns}) VALUES ({marks}) "
                "ON CONFLICT (course_id, lesson_id, youtube_id) DO UPDATE SET "
                "vtt_url = COALESCE(excluded.vtt_url, vtt_url), "
                "pdf_url = COALESCE(excluded.pdf_url, pdf_url), "
                "pdf_label = COALESCE(excluded.pdf_label, pdf_label), "
                "mp4_url = COALESCE(excluded.mp4_url, mp4_url)",
                values,
            )

    def get(self, key: Key) -> Lecture | None:
        with self._lock:
            row = self._db.execute(
                "SELECT * FROM lectures WHERE course_id=? AND lesson_id=? AND youtube_id=?",
                (key[0], key[1], key[2] or ""),
            ).fetchone()
        return self._lecture(row) if row else None

    def require(self, key: Key) -> Lecture:
        lecture = self.get(key)
        if lecture is None:
            raise KeyError(key)
        return lecture

    def lectures(self) -> list[Lecture]:
        with self._lock:
            rows = self._db.execute("SELECT * FROM lectures").fetchall()
        return [self._lecture(row) for row in rows]

    def next_jobs(self, lane: str, limit: int, now: float) -> list[Lecture]:
        stages = LANE_STAGES[lane]
        marks = ", ".join("?" for _ in stages)
        query = f"""
            SELECT * FROM lectures
            WHERE status = 'pending' AND stage IN ({marks})
              AND (retry_at IS NULL OR retry_at <= ?)
            ORDER BY tier = 'core' DESC, course_id, CAST(lesson_id AS INTEGER), youtube_id
            LIMIT ?
        """
        with self._lock:
            rows = self._db.execute(query, (*stages, now, limit)).fetchall()
        return [self._lecture(row) for row in rows]

    def pending_count(self, lanes: Iterable[str]) -> int:
        """Lectures still waiting on any of these lanes, including those waiting to retry."""
        stages = [stage for lane in lanes for stage in LANE_STAGES[lane]]
        if not stages:
            return 0
        marks = ", ".join("?" for _ in stages)
        with self._lock:
            row = self._db.execute(
                f"SELECT COUNT(*) FROM lectures WHERE status = 'pending' AND stage IN ({marks})",
                stages,
            ).fetchone()
        return row[0]

    def next_retry_at(self, lane: str) -> float | None:
        stages = LANE_STAGES[lane]
        marks = ", ".join("?" for _ in stages)
        with self._lock:
            row = self._db.execute(
                f"SELECT MIN(retry_at) FROM lectures WHERE status = 'pending' "
                f"AND stage IN ({marks}) AND retry_at IS NOT NULL",
                stages,
            ).fetchone()
        return row[0]

    def record(
        self,
        key: Key,
        source: str,
        status: str,
        error: str | None = None,
        retry_at: float | None = None,
    ) -> None:
        """Apply one result: ``done``, ``retry``, ``failed``, ``unavailable`` or ``rejected``.

        ``failed`` rules out this source; ``unavailable`` means the video itself is gone, which
        rules out every YouTube source; ``rejected`` ends the ladder, for a lecture no source
        should serve. A result for a source the lecture has already left is ignored, so a late
        worker cannot undo a finished lecture.
        """
        lecture = self.require(key)
        if lecture.status != "pending" or lecture.stage != source:
            return

        entry = {"source": source, "status": status, "error": error}
        history = [*lecture.history, entry]
        updates: dict[str, Any] = {"error": error, "retry_at": None, "attempts": 0}
        if status == "done":
            updates.update(status="done", stage=None, source=source, error=None)
        elif status == "retry":
            updates.update(attempts=lecture.attempts + 1, retry_at=retry_at)
        elif status in ("failed", "unavailable"):
            skip = (
                (YOUTUBE_HUMAN, YOUTUBE_CAPTIONS, YOUTUBE_AUDIO) if status == "unavailable" else ()
            )
            stage = lecture.next_source(after=source, skip=skip)
            updates.update(stage=stage, status="pending" if stage else "failed")
        elif status == "rejected":
            updates.update(stage=None, status="failed")
        else:
            raise ValueError(f"unknown status {status!r}")

        updates["history"] = json.dumps(history)
        assignments = ", ".join(f"{name} = :{name}" for name in updates)
        with self._lock, self._db:
            self._db.execute(
                f"UPDATE lectures SET {assignments} "
                "WHERE course_id = :course_id AND lesson_id = :lesson_id "
                "AND youtube_id = :youtube_id",
                {
                    **updates,
                    "course_id": key[0],
                    "lesson_id": key[1],
                    "youtube_id": key[2] or "",
                },
            )

    def counts(self) -> dict[str, int]:
        with self._lock:
            rows = self._db.execute(
                "SELECT status, COUNT(*) FROM lectures GROUP BY status"
            ).fetchall()
        by_status = {row[0]: row[1] for row in rows}
        return {
            "lectures": sum(by_status.values()),
            "done": by_status.get("done", 0),
            "pending": by_status.get("pending", 0),
            "failed": by_status.get("failed", 0),
        }

    def stage_counts(self) -> dict[str, int]:
        """Pending lectures by the source each will try next."""
        with self._lock:
            rows = self._db.execute(
                "SELECT stage, COUNT(*) FROM lectures WHERE status = 'pending' GROUP BY stage"
            ).fetchall()
        return {row[0]: row[1] for row in rows}

    def record_course(
        self,
        course_id: str,
        status: str,
        *,
        title: str | None = None,
        tier: str | None = None,
        lessons: int = 0,
        error: str | None = None,
    ) -> None:
        with self._lock, self._db:
            self._db.execute(
                "INSERT OR REPLACE INTO courses (course_id, title, tier, status, lessons, error) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (course_id, title, tier, status, lessons, error),
            )

    def courses(self) -> dict[str, dict[str, Any]]:
        with self._lock:
            rows = self._db.execute("SELECT * FROM courses").fetchall()
        return {row["course_id"]: dict(row) for row in rows}
