"""``seek`` command line: each pipeline stage on its own, or ``seek run`` for all of week 1."""

import json
import logging
import os
import tempfile
from collections import Counter
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

import typer

from seek import goal1 as goal1_lib
from seek import pipeline
from seek.client import PoliteClient
from seek.mismatch import mismatch_check
from seek.nptel import course_url, parse_course
from seek.state import LectureStore
from seek.transcript_pdf import fetch_pdf_lane, pdf_timing_check
from seek.youtube import YouTubeClient, fetch_youtube_lane

app = typer.Typer(no_args_is_help=True, add_completion=False)
goal1 = typer.Typer(no_args_is_help=True, help="Goal 1: transcripts for the IIITN course map.")
app.add_typer(goal1, name="goal1")

DataDir = Annotated[Path, typer.Option(help="Cache and intermediate files.")]
ReportsDir = Annotated[Path, typer.Option(help="Published reports.")]
Interval = Annotated[float, typer.Option(help="Seconds between requests to one host.")]
Budget = Annotated[int | None, typer.Option(help="Stop after this many network requests.")]


@app.callback()
def main(verbose: bool = False) -> None:
    logging.basicConfig(
        level=logging.DEBUG if verbose else logging.INFO,
        format="%(asctime)s %(message)s",
        datefmt="%H:%M:%S",
    )
    logging.getLogger("httpx").setLevel(logging.DEBUG if verbose else logging.WARNING)


def _setup(data: Path, reports: Path, interval: float, budget: int | None):
    paths = pipeline.Paths(data, reports)
    return paths, PoliteClient(paths.raw, min_interval=interval, max_requests=budget)


def _slice_ids(paths: pipeline.Paths) -> list[str]:
    rows = pipeline.read_jsonl(paths.processed / "slice.jsonl")
    if not rows:
        raise typer.BadParameter("no slice yet; run `seek discover` first")
    return [row["course_id"] for row in rows]


@app.command()
def discover(
    n: int = 50,
    seed: int = 20261031,
    data: DataDir = Path("data"),
    reports: ReportsDir = Path("reports"),
    interval: Interval = 3.0,
) -> None:
    """Fetch the catalogue and pick a seeded random slice of CS video courses."""
    paths, client = _setup(data, reports, interval, None)
    with client:
        pipeline.discover(client, paths, n=n, seed=seed)


@app.command()
def fetch(
    langs: str = "English,Hindi",
    data: DataDir = Path("data"),
    reports: ReportsDir = Path("reports"),
    interval: Interval = 3.0,
    max_requests: Budget = None,
) -> None:
    """Download course JSON and subtitles for the slice. Cached files are skipped."""
    paths, client = _setup(data, reports, interval, max_requests)
    with client:
        pipeline.fetch(client, paths, _slice_ids(paths), langs=tuple(langs.split(",")))


@app.command()
def chunk(
    lang: str = "English", data: DataDir = Path("data"), reports: ReportsDir = Path("reports")
) -> None:
    """Cut downloaded subtitles into 30–60 s windows."""
    paths, client = _setup(data, reports, 0, 0)
    with client:
        pipeline.chunk(client, paths, lang=lang)


@app.command()
def coverage(data: DataDir = Path("data"), reports: ReportsDir = Path("reports")) -> None:
    """Write reports/coverage.md and coverage.json."""
    totals = pipeline.coverage(pipeline.Paths(data, reports))["totals"]
    typer.echo(json.dumps(totals, indent=1))


@app.command()
def run(
    n: int = 50,
    seed: int = 20261031,
    data: DataDir = Path("data"),
    reports: ReportsDir = Path("reports"),
    interval: Interval = 3.0,
    max_requests: Budget = None,
) -> None:
    """Week 1 end to end: discover, fetch, chunk English and Hindi, coverage."""
    paths, client = _setup(data, reports, interval, max_requests)
    with client:
        pipeline.discover(client, paths, n=n, seed=seed)
        pipeline.fetch(client, paths, _slice_ids(paths))
        pipeline.chunk(client, paths, lang="English")
        pipeline.chunk(client, paths, lang="Hindi")
    coverage(data, reports)


Goal1Data = Annotated[Path, typer.Option(help="Goal 1 state, transcripts and chunks.")]
RawCache = Annotated[Path, typer.Option(help="HTTP cache shared with earlier scrapes.")]


@goal1.command("plan")
def goal1_plan(
    data: Goal1Data = Path("data/goal1"),
    raw: RawCache = Path("data/raw"),
    config: Path = Path("config/goal1-courses.json"),
    interval: Interval = 3.0,
) -> None:
    """Read the course map and fill the state store. Reruns keep recorded progress."""
    courses = goal1_lib.main_courses(json.loads(config.read_text()))
    store = LectureStore(data / "state.sqlite")
    with PoliteClient(raw, min_interval=interval) as client:
        summary = goal1_lib.plan_lectures(store, client, courses)
    typer.echo(json.dumps(summary, indent=1))
    store.close()


def _build_lanes(
    names: str, store: LectureStore, client: PoliteClient, youtube: YouTubeClient, root: Path
) -> dict[str, goal1_lib.Lane]:
    """Lanes in ladder order. Captions and PDFs share one client, as both live on Drive."""
    known: dict[str, goal1_lib.Lane] = {
        "nptel": lambda limit: goal1_lib.fetch_captions_lane(store, client, root, limit),
        "storage": lambda limit: fetch_pdf_lane(store, client, root, limit),
        "youtube": lambda limit: fetch_youtube_lane(store, youtube, root, limit),
    }
    wanted = {name.strip() for name in names.split(",")}
    if unknown := wanted - known.keys():
        raise typer.BadParameter(f"unknown lanes: {sorted(unknown)}")
    return {name: lane for name, lane in known.items() if name in wanted}


@goal1.command("run")
def goal1_run(
    limit: Annotated[int | None, typer.Option(help="Stop after this many lectures.")] = None,
    lanes: str = "nptel,storage,youtube",
    data: Goal1Data = Path("data/goal1"),
    raw: RawCache = Path("data/raw"),
    interval: Interval = 3.0,
) -> None:
    """Fetch transcripts down the source ladder. Resumes from saved state after any stop."""
    store = LectureStore(data / "state.sqlite")
    with PoliteClient(raw, min_interval=interval) as client:
        built = _build_lanes(lanes, store, client, YouTubeClient(), data)
        results = goal1_lib.run_lanes(store, built, limit=limit)
    typer.echo(json.dumps({name: asdict(result) for name, result in results.items()}, indent=1))
    typer.echo(json.dumps(goal1_lib.status_summary(store), indent=1))
    store.close()


@goal1.command("transcribe")
def goal1_transcribe(
    limit: Annotated[int | None, typer.Option(help="Stop after this many lectures.")] = None,
    data: Goal1Data = Path("data/goal1"),
) -> None:
    """Local AI on what is left. Needs `uv sync --group gpu`; runs apart from any Ollama job."""
    from seek import transcribe

    transcribe.ensure_gpu_libraries()
    store = LectureStore(data / "state.sqlite")
    result = transcribe.transcribe_all(
        store, YouTubeClient(), transcribe.Transcriber(), data, limit
    )
    typer.echo(json.dumps(asdict(result), indent=1))
    typer.echo(json.dumps(goal1_lib.status_summary(store), indent=1))
    store.close()


@goal1.command("mismatch-check")
def goal1_mismatch_check(
    sample: int = 200,
    data: Goal1Data = Path("data/goal1"),
    raw: RawCache = Path("data/raw"),
    reports: ReportsDir = Path("reports"),
    interval: Interval = 3.0,
) -> None:
    """List official text that may belong to another lecture, for a person to review."""
    store = LectureStore(data / "state.sqlite")
    with PoliteClient(raw, min_interval=interval) as client:
        report = mismatch_check(store, client, YouTubeClient(), data, sample=sample)
    reports.mkdir(parents=True, exist_ok=True)
    (reports / "goal1-mismatch.json").write_text(json.dumps(report, indent=1))
    typer.echo(json.dumps({k: v for k, v in report.items() if k != "rows"}, indent=1))
    store.close()


@goal1.command("chunk")
def goal1_chunk(
    data: Goal1Data = Path("data/goal1"),
    raw: RawCache = Path("data/raw"),
    quarantine: Path = Path("config/goal1-quarantine.json"),
) -> None:
    """Write chunks_en.jsonl and the listing files the web build reads."""
    store = LectureStore(data / "state.sqlite")
    excluded = goal1_lib.read_quarantine(quarantine, store)
    with PoliteClient(raw, min_interval=0) as client:
        summary = goal1_lib.write_chunks(store, client, data, quarantine=excluded)
    typer.echo(json.dumps(summary, indent=1))
    store.close()


@goal1.command("report")
def goal1_report(
    data: Goal1Data = Path("data/goal1"), reports: ReportsDir = Path("reports")
) -> None:
    """Write reports/goal1-status.json: lecture status per course and what failed."""
    store = LectureStore(data / "state.sqlite")
    report = goal1_lib.build_status_report(store)
    reports.mkdir(parents=True, exist_ok=True)
    (reports / "goal1-status.json").write_text(json.dumps(report, indent=1, ensure_ascii=False))
    typer.echo(json.dumps({k: report[k] for k in ("counts", "coverage", "sources")}, indent=1))
    store.close()


@goal1.command("status")
def goal1_status(data: Goal1Data = Path("data/goal1")) -> None:
    """Print lecture counts, the sources used and failure reasons so far."""
    store = LectureStore(data / "state.sqlite")
    typer.echo(json.dumps(goal1_lib.status_summary(store), indent=1))
    store.close()


@goal1.command("pdf-timing-check")
def goal1_pdf_timing_check(
    sample: int = 50,
    seed: int = 20261104,
    data: Goal1Data = Path("data/goal1"),
    raw: RawCache = Path("data/raw"),
    reports: ReportsDir = Path("reports"),
    interval: Interval = 3.0,
) -> None:
    """Measure how far PDF timing falls from official captions on lectures with both."""
    store = LectureStore(data / "state.sqlite")
    with PoliteClient(raw, min_interval=interval) as client:
        report = pdf_timing_check(store, client, sample=sample, seed=seed)
    reports.mkdir(parents=True, exist_ok=True)
    (reports / "goal1-pdf-timing.json").write_text(json.dumps(report, indent=1))
    typer.echo(json.dumps({k: v for k, v in report.items() if k != "lectures"}, indent=1))
    store.close()


@app.command()
def probe(
    n: Annotated[int, typer.Option(min=1)] = 20,
    where: str = "local",
    data: DataDir = Path("data"),
    reports: ReportsDir = Path("reports"),
    interval: Interval = 3.0,
    manifest: Annotated[
        Path | None,
        typer.Option(
            exists=True, dir_okay=False, readable=True, help="Fixed subtitle sample JSON."
        ),
    ] = None,
) -> None:
    """Download N English and N Hindi subtitles into a throwaway cache; report status counts.

    Answers whether Drive and Cloud Storage serve the files to this machine's IP (e.g. CI).
    """
    paths, client = _setup(data, reports, interval, None)
    wanted: dict[str, list[str]] = {"English": [], "Hindi": []}
    with client:
        if manifest is not None:
            sample = json.loads(manifest.read_text())
            wanted = {
                lang: list(dict.fromkeys(row["url"] for row in sample.get(lang, [])))[:n]
                for lang in wanted
            }
        else:
            for course_id in _slice_ids(paths):
                result = client.get(course_url(course_id))
                if result.status != 200:
                    continue
                for lesson in parse_course(course_id, json.loads(result.body))[1]:
                    for lang, urls in wanted.items():
                        url = lesson["subs"].get(lang)
                        if url and url not in urls and len(urls) < n:
                            urls.append(url)
                if all(len(urls) >= n for urls in wanted.values()):
                    break

    if any(len(urls) < n for urls in wanted.values()):
        raise typer.BadParameter(f"not enough distinct subtitle URLs for {n} files per language")

    counts: dict[str, Counter] = {lang: Counter() for lang in wanted}
    files = []
    with tempfile.TemporaryDirectory() as scratch:
        fresh = PoliteClient(Path(scratch), min_interval=interval)
        with fresh:
            for lang, urls in wanted.items():
                for url in urls:
                    status = pipeline.subtitle_status(fresh, url)
                    counts[lang][status] += 1
                    files.append({"lang": lang, "url": url, "status": status})

    report = {
        "generated": datetime.now(UTC).isoformat(timespec="seconds"),
        "where": where,
        "requested_per_language": n,
        "files": files,
        **{lang: dict(counter) for lang, counter in counts.items()},
    }
    if os.environ.get("GITHUB_ACTIONS") == "true":
        report["run_url"] = (
            f"https://github.com/{os.environ['GITHUB_REPOSITORY']}"
            f"/actions/runs/{os.environ['GITHUB_RUN_ID']}"
        )
    reports.mkdir(parents=True, exist_ok=True)
    (reports / f"probe-{where}.json").write_text(json.dumps(report, indent=1))
    typer.echo(json.dumps(report, indent=1))
