# Shared agent instructions

Read [PROGRESS.md](PROGRESS.md) before starting. It is the canonical shared continuation
record for all agents, including Claude. Claim tasks/files before editing, respect live
claims, preserve others' edits, and record verification and the next concrete action before
ending a session. Keep done, in progress and outstanding work distinct.

## CodeGraph

When `.codegraph/` exists, use `codegraph_explore` or `codegraph explore "<question>"`
before grep/find/file reads to understand or locate code. New files may not be indexed;
if CodeGraph cannot locate them, inspect the live source. Do not index without user consent.

## Context7

Use Context7 for current library/framework/SDK/API/CLI/cloud-service documentation:
first `resolve-library-id`, then a focused `query-docs` call. Prefer this to web search
for library documentation. This does not apply to business-logic debugging, general
programming concepts, code review or repository documentation edits.
