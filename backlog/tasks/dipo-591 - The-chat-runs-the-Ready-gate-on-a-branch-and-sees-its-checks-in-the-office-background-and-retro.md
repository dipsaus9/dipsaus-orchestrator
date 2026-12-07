---
id: DIPO-591
title: >-
  The chat runs the Ready gate on a branch and sees its checks in the office,
  background and retro
status: Refined
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-07 12:32'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
  - DIPO-590
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0024-office-chat.md
  - packages/engine/src/gate-decisions/read.ts
  - packages/engine/src/views/background.ts
  - packages/engine/src/records/retro.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - tools/box-probe/RESULTS.md
priority: medium
type: feature
ordinal: 548000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to run the Ready gate on a story as any branch has it, and to see its running checks where the office's other work shows, so that it tells me whether a draft would pass before it merges and a check never hides as a run.

Why (2026-12-07, maintainer): the second half of wave 5 of ADR 0025 (accepted 2026-12-03). The maintainer answered that a check runs freely, bounded by the limits of 0025; it counts apart from runs.

Change, as 0025 sections 2 and 8 say:

- The tool `gate` (`story`, optional `ref` by S2's resolver), added to `PLANNING_DIPO_TOOLS`: pure code, no box. It reads the ref's task files from git's objects, extracted by `git archive` into a daemon-owned temp folder no worker can write, through the existing `readGateInput` path (packages/engine/src/gate-decisions/read.ts), and never calls `storeGateDecision`, so it records nothing. The result names the ref and its sha.
- A running check shows as a background item of the chat (packages/engine/src/views/background.ts, in memory) with its state, in `office` among the running sessions, and in the retro as a check, not a run; the run slots and `caps.parallelRuns` count as before.
- Decisions: 0024 line 50 and 0025's status line name the tools of this story; with it every tool of 0025 runs.
- Probes: the maintainer runs P10 step 5 for `gate` and P12 by hand at this story's test gate, with DIPO-580's probe script extended for them; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-591/chat-tools-gate"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) gate for a fixture story at a story branch ref evaluates the task files of that tree, names the ref and its sha, and leaves the gate decision table's row count equal"
    - kind: "automated"
      check: "(unit) a running check shows in background and in office with its state, counts as a check and not a run in the retro, and leaves the used run slots unchanged"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P10 step 5 for gate and P12"
      expect: "gate names the ref's sha and records nothing, no card is produced, the check shows in office and background, the seventh start is refused, a killed daemon leaves no box and no row"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 the chat calls gate for a story at a ref and gets the gate's result for that tree with the ref's sha, and no gate decision is stored
- [ ] #2 a running check shows in background and office with its state and counts in the retro as a check, holding no run slot
- [ ] #3 0024's line 50 and 0025's status line name every tool of 0025 as running
- [ ] #4 the story names P10 step 5 for gate and P12 as its probes, recorded in tools/box-probe/RESULTS.md
<!-- AC:END -->
