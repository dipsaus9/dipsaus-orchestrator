---
id: DIPO-633
title: a story whose start is in setup can be parked
status: Done
assignee: []
created_date: '2026-12-13 10:04'
updated_date: '2026-12-13 10:32'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/planning.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/worktree/claim.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/run/control-endings.ts
modified_files:
  - packages/engine/src/create/stories.ts
  - packages/engine/src/run/planning.ts
  - packages/engine/src/worktree/claim.ts
  - packages/engine/test/box/workers.test.ts
  - packages/engine/test/run/planning.test.ts
  - packages/engine/test/worktree/claim.test.ts
priority: high
type: bug
ordinal: 586000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to park a story whose start is still in setup, so that I can stop a start I know will fail instead of waiting for its timeout.

Why (2026-12-13, maintainer, field test of a new office): TALK-7, 8 and 9 were in setup, each installing in its box from a base that still downloaded a browser; the fix had just merged, so the maintainer parked them to start again. Every `dipo park TALK-9` (five times between 10:02 and 10:03 UTC) answered `story.notParkable: TALK-9 was claimed meanwhile; send dipo park TALK-9 --note <text> again to park its run.` Sending it again gives the same answer, so the only way out was the install's 15-minute timeout.

Cause: packages/engine/src/run/planning.ts `parkState` sets `hasRun` when the story has an active story run, or a live claim at In Progress or In Review. During setup the claim is live but the story is still Ready (the claim commit comes after the install), and the start is only a `run_starts` row: its run row is added after `claimStory` returns (packages/engine/src/run/work-run.ts), so it is not among `activeRuns`, so the park takes the Ready path: `lane.hold` refuses with the live-claim refusal, which `park` turns into `story.notParkable` and the advice to send it again. The advice never comes true while setup lasts.

Change:

- A Ready story with a live claim and a start in setup (a `run_starts` row, no run row) parks without run control (whose `#parkWaiting` would answer `has no run to park`): dipo releases the claim (`finishClaim` in claim.ts then undoes the claim after setup and skips with `claim.releasedDuringSetup`), discards the start's box (`BoxWorkers.discard`) so a running install ends now instead of at its deadline, and writes the hold with the note once the claim is released. The story is Parked, its start ends with one notice that it was parked in setup, and no `setup.failed` notice follows. Nothing cancels a setup today; a test proves the discard ends the install early.
- The refusal `was claimed meanwhile` is only given when the claim appeared between the precheck and the hold, and a second park then succeeds.

Not in this story: cancelling a backlog PR's operations, and setup timeouts.

```dipo
branch: "DIPO-633/park-in-setup"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) park of a Ready story with a live claim whose start is in setup stops the setup, releases the claim and parks the story; fails on main as notParkable"
    - kind: "automated"
      check: "(unit) a park racing a claim answers notParkable once, and the park sent again parks the run"
    - kind: "manual"
      check: "start a story whose install is slow, then dipo park it while it is in setup"
      expect: "the story is Parked within seconds and its box is gone"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A story whose start is in setup can be parked: its setup stops, its box is discarded, its claim released and it is Parked with the note
- [x] #2 The send-again refusal is only given for a real race, and the park sent again succeeds
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 10:32 UTC
- Criteria met: 2 of 2 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 154,166 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
