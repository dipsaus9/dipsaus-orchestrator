---
id: DIPO-591
title: >-
  The chat runs the Ready gate on a branch and sees its checks in the office,
  background and retro
status: In Progress
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-11 11:24'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
  - DIPO-590
  - DIPO-603
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0024-office-chat.md
  - packages/engine/src/gate-decisions/read.ts
  - packages/engine/src/views/background.ts
  - packages/engine/src/records/retro.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/create/runs.ts
  - packages/engine/src/gate-decisions/ref-gate.ts
  - packages/engine/src/run/chat-checks.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/views/background.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/run/chat-tools-gate.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - tools/box-probe/RESULTS.md
priority: medium
type: feature
ordinal: 548000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to run the Ready gate on a story as any branch has it, and to see its running checks where the office's other work shows, so that it tells me whether a draft would pass before it merges and a check never hides as a run.

Why (2026-12-07, maintainer): the last of three parts of wave 5 of ADR 0025 (accepted 2026-12-03). The maintainer answered that a check runs freely, bounded by the limits of 0025; it counts apart from runs.

Change, as 0025 sections 2 and 8 say:

- The tool `gate` (`story`, optional `ref` by DIPO-588's resolver), added to `PLANNING_DIPO_TOOLS`: pure code, no box. It reads the ref's task files through one narrow port outside the tool module, which extracts them with DIPO-590's `git archive` helper into a daemon-owned temp folder no worker can write and hands that folder to the existing `readGateInput` path (packages/engine/src/gate-decisions/read.ts), as 0025 section 2 says; it does not read them through DIPO-588's object reader. It never calls `storeGateDecision`, so it records nothing. The result names the ref and its sha.
- A running check shows as a background item of the chat (packages/engine/src/views/background.ts, in memory) with its state, in `office` among the running sessions, and in the retro as a check, never counted as a run; the run slots and `caps.parallelRuns` count as before. The retro reads checks only from DIPO-603's in-memory record (an office's last 5 checks for 1 hour), so it names the checks kept and says when none is kept, never more.
- Decisions: 0024 line 50 and 0025's status line name the tools of this story; with it every tool of 0025 runs. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs P10 step 5 for `gate` and P12 by hand at this story's test gate, with DIPO-580's probe script extended for them; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-591/chat-tools-gate"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) gate for a fixture story at a story branch ref evaluates the task files of that tree, names the ref and its sha, and leaves the gate decision table's row count equal"
    - kind: "automated"
      check: "(unit) a running check shows in background and in office with its state, counts as a check and never as a run in the retro, which says none when no check is kept in memory, and leaves the used run slots unchanged"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P10 step 5 for gate and P12"
      expect: "gate names the ref's sha and records nothing, no card is produced, the check shows in office and background, the seventh start is refused, a killed daemon leaves no box and no row"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the chat calls gate for a story at a ref and gets the gate's result for that tree with the ref's sha, and no gate decision is stored
- [x] #2 a running check shows in background and office with its state and holds no run slot, and the retro shows only the checks kept in memory (last 5, 1 hour), never counted as runs, and says none when none is kept
- [x] #3 0024's line 50 and 0025's status line name every tool of 0025 as running
- [x] #4 the story names P10 step 5 for gate and P12 as its probes, recorded in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 11:11 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 128,424 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
