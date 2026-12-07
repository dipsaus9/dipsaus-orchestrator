---
id: DIPO-586
title: >-
  The chat reads a story's history, its runs, the background and the office's
  sessions
status: Done
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-07 13:38'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0024-office-chat.md
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/views/background.ts
  - packages/engine/src/records/run-records.ts
  - packages/engine/src/run/usage-alerts.ts
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/records/worker-hosts.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/hosts.ts
  - packages/engine/src/views/history.ts
  - packages/engine/src/views/run-record.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/box/mcp-endpoint.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - packages/engine/test/run/chat-tools-state.test.ts
  - packages/engine/test/run/planning-mcp-init.test.ts
  - packages/engine/test/run/planning-world.ts
  - tools/box-probe/RESULTS.md
  - tools/box-probe/mcp-probe.sh
priority: high
type: feature
ordinal: 543000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to read a story's history, its runs and their stream, the background items and the office's running sessions itself, so that it answers why a run looped or stopped without asking me to look it up.

Why (2026-12-07, maintainer): the first half of wave 2 of ADR 0025 (accepted 2026-12-03): the rest of the state reads of section 1.1. DIPO-581 and DIPO-582 built the endpoint, `emit`, the call record and the tools `story`, `desk`, `queue` and `office`. The wave is split in two to fit tier M; the second half adds `backlog_prs`, `drafts`, `retro` and `why`.

Change, as 0025 sections 1.1, 1.5, 7 and 8 say:

- The tools `history` (`story`), `run` (`run` id, or `story` for its latest run), `run_tail` (`story`, `lines` 1 to 200, default 60) and `background` (none, or `item`) of 0025 section 1.1, on the read path and `emit` in packages/engine/src/run/chat-tools.ts, each added to `PLANNING_DIPO_TOOLS`.
- New views beside packages/engine/src/views/ for `history` (runs with how each ended, park and resume with notes, gate decisions with rule results and hash, review rounds, in time order) and `run` (steps, hosts and agents with claim and exit records, box parts by name, files and verdict and never content, usage, exit; an unclaimed host with its launch deadline). Each view reads only the fields it lists and selects no table that holds a credential.
- `run_tail` keeps the tail (cut from the front) at `CHAT_STREAM_LINES` (200) with phase, health, budget and the last verify output; `background` at 60 lines of log tail.
- The `office` tool's remaining parts that 0025's status line names: the daemon's version, the running sessions (runs, the planning session, audits) with their age, the notices, and the spend and usage alerts.
- 0024 lines 13 and 50 and 0025's status line name the tools this story runs. 0025 section 10 names no 0002 or 0008 line for this wave: those land with the checks. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs P9 step 2 and step 4 (`history`, `run`, `office`), P3 step 1 for `background`, P4 steps 1 and 2 for `run_tail` and `background`, P6 step 1 for `run_tail`, and P8 (the route with the web proxy's variables set and `NO_PROXY` as dipo sets it, the open half of U4) by hand at this story's test gate, with DIPO-580's probe script extended for them; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-586/chat-tools-history"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) history, run, run_tail and background return the facts their views give for a fixture office, each with a first line and as-of time; an unknown story or run is no such story in this office; run lists box parts by name and verdict with no content and an unclaimed host with its deadline"
    - kind: "automated"
      check: "(unit) run_tail keeps the last lines up to 200 and refuses lines 0 and 5000 with -32602; office now names the daemon version, the running sessions with their age, the notices and the usage alerts; tools/list and the system/init check name the new tools"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P9 steps 2 and 4, P3 step 1 for background, P4 for run_tail and background, P6 step 1, and P8 with the web proxy's variables set"
      expect: "each probe prints its expected lines as matched: state and row counts unchanged, no part content and no generated secret in a result, lines refused out of range, and with a web proxy set the request reaches the proxy's address directly and not through the web proxy"
    - kind: "manual"
      check: "ask the chat why a story's last run stopped"
      expect: "the chat shows dipo - history (MCP) and dipo - run (MCP) lines and answers from them"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the chat calls history, run, run_tail and background through dipo's endpoint and each answers with the facts its view gives, cut to 0025's sizes and scrubbed by emit
- [x] #2 run shows box parts by name, files and verdict and never their content, and no view selects a table that holds a credential
- [x] #3 office also names the daemon's version, the running sessions with their age, the notices and the spend and usage alerts
- [x] #4 0024's lines 13 and 50 and 0025's status line name the tools this story runs
- [x] #5 the story says which probes the maintainer runs at its test gate and the builder records them in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-07 13:38 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 242,200 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
