---
id: DIPO-587
title: >-
  The chat answers why a story waits in one call, and reads backlog PRs, drafts
  and the retro
status: Done
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-08 07:23'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
  - DIPO-586
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0024-office-chat.md
  - docs/research/2026-12-01-chat-assistant.md
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/overview/desk.ts
  - packages/engine/src/backlog/pr/records.ts
  - packages/engine/src/records/retro.ts
  - packages/engine/src/records/ideas.ts
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/backlog/lane/journal.ts
  - packages/engine/src/backlog/pr/records.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/records/backlog-pr-reads.ts
  - packages/engine/src/records/retro.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/views/backlog-prs.ts
  - packages/engine/src/views/drafts.ts
  - packages/engine/src/views/why.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - packages/engine/test/run/chat-tools-why.test.ts
  - tools/box-probe/RESULTS.md
  - tools/box-probe/mcp-probe.sh
priority: high
type: feature
ordinal: 544000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to answer "why is this story not running" from one digest that code builds in the Desk's order, and to read the backlog PRs, the drafts and the retro, so that its answer names the real cause, such as a ready-decision block, instead of a guess.

Why (2026-12-07, maintainer): the second half of wave 2 of ADR 0025 (accepted 2026-12-03). It removes the guess of the chat-assistant test T2 (docs/research/2026-12-01-chat-assistant.md): a ready-decision block that dipo's structural check recorded on a backlog PR, held in the office database, which no tool reached.

Change, as 0025 sections 1.1, 1.2, 1.5 and 8 say:

- The tools `backlog_prs` (none, or `pr`: the backlog PRs with check state, the stories each blocks, the ready-decision blocks and the structural check's failures, and the lane's journal), `drafts` (none, or `item`: drafts and ideas with audit result and place in the thread that filed it) and `retro` (`period` day, week or month, default week: 0022's retro figures, computed by code), on the read path and `emit`, each added to `PLANNING_DIPO_TOOLS`.
- The digest `why` (`story`) of 0025 section 1.2: a new view beside packages/engine/src/views/ that prints, in the Desk's order and one line per cause with its source and as of when, the verdict with the Desk's reason, the Ready gate's last result with its hash, the chain, the backlog PR blocks and journal entries, the claims, the run slots and next up's confirm, the run, and the story PR's stored checks with the failing one first. A cause that does not apply is not printed; a failed read prints `unknown: <read> failed`; at most 40 lines; no advice.
- The verdict line comes from the derivation the Desk room uses (packages/engine/src/overview/desk.ts), so the chat and the room cannot disagree.
- 0024 lines 13 and 50 and 0025's status line name the tools this story runs. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs P9 steps 1 to 3 (with `why`, `backlog_prs`, `drafts` and `retro`) and P3 step 1 for `drafts` and `backlog_prs` by hand at this story's test gate, with DIPO-580's probe script extended for them; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-587/chat-tools-why"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) why for a fixture story with a ready-decision block on a recorded backlog PR and an unfinished dependency prints both as separate lines with their sources, and its verdict line equals the Desk's reason for that story"
    - kind: "automated"
      check: "(unit) why skips causes that do not apply, prints unknown: <read> failed for a read that throws, and stays within 40 lines; backlog_prs, drafts and retro return their facts with a first line and as-of time, lists cut at CHAT_LIST_MAX"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P9 steps 1 to 3 and P3 step 1 for drafts and backlog_prs"
      expect: "each probe prints its expected lines as matched: the block and the dependency named, state and row counts unchanged, a failed read printed as unknown, no office-b marker"
    - kind: "manual"
      check: "ask the chat why a story with a ready-decision block is not running"
      expect: "the chat shows a dipo - why (MCP) line and names the block and the backlog PR"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 why prints the causes of 0025 in the Desk's order, one line each with its source and as-of time, and its verdict equals the Desk room's reason
- [x] #2 a ready-decision block on a recorded backlog PR shows in why and in backlog_prs with the structural check's failure
- [x] #3 a read that fails shows as unknown: <read> failed and is never guessed, and why stays within 40 lines
- [x] #4 backlog_prs, drafts and retro answer through dipo's endpoint, cut and scrubbed by emit, and 0024's lines 13 and 50 name them
- [x] #5 the story says which probes the maintainer runs at its test gate and the builder records them in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-08 07:23 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 280,121 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
