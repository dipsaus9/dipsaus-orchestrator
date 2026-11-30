---
id: DIPO-545
title: >-
  Chat: stream what dipo does while it answers, and stop an answer with
  chat.interrupt
status: Done
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-11-30 18:16'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - docs/design/chat-cli/spec.md
  - packages/contract/src/office.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/workers/claude-cli/interpret.ts
modified_files:
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.test.ts
  - packages/contract/src/work.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/workers/claude-cli/interpret.ts
  - packages/engine/src/workers/claude-cli/schema.ts
  - packages/engine/src/workers/claude-cli/tool-lines.ts
  - packages/engine/src/workers/types.ts
  - packages/engine/test/run/chat-activity.test.ts
  - packages/engine/test/workers/interpret.test.ts
  - scripts/test-timings.json
priority: high
type: feature
ordinal: 503000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to tell the TUI what the chat is doing while it answers, and to stop an answer when I ask, so that I can see it work and interrupt it like the CLI's chat.

The engine streams only the answer's text (`planning.output`) and a state line (`planning.updated`). This story adds, per spec.md Engine and contract additions 1, 2 and 6: `chat.activity` on the office stream (each tool call as it starts and ends: the tool's name, its input as text cut by code, a one-line result summary built by code such as `Read 92 lines` or `Found 4 files`, ok or failed; a thinking marker, never the thinking text (DIPO-105); output tokens and elapsed time), `chat.interrupt` (stops the running answer's session at once; the turn is kept as far as it came and marked interrupted; the thread stays open; a queued message is not sent), and `chat.history` (the office's earlier maintainer messages, newest first, across threads and restarts). The TUI side is the next story.

Design: docs/design/chat-cli/ (spec.md and the screens it names). The mocks win; a cell difference is a bug (DIPO-520). A run short of budget hands what passes and lists the rest (DIPO-534).

```dipo
branch: "DIPO-545/chat-activity-and-interrupt"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a chat answer that reads a file and greps emits chat.activity start and end for each call with the code-built summary, in order"
    - kind: "automated"
      check: "(unit) a thinking block emits the marker and no thinking text reaches any event or stored output"
    - kind: "automated"
      check: "(unit) chat.interrupt during an answer stops the session, keeps the turn so far marked interrupted, leaves the thread open and does not send a queued message"
    - kind: "automated"
      check: "(unit) chat.history lists earlier messages of the office newest first, also after a daemon restart"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 chat.activity carries each tool call's start and end with name, cut input, a code-built result summary and ok or failed, a thinking marker without its text, output tokens and elapsed time
- [x] #2 chat.interrupt stops the running answer at once, keeps what came marked interrupted, and keeps the thread open
- [x] #3 chat.history returns the office's earlier maintainer messages newest first, across threads and restarts
- [x] #4 On chat.interrupt a queued message is not sent: it goes back to the input
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-30 18:16 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 176,381 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
