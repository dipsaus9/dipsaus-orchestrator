---
id: DIPO-633
title: a story whose start is in setup can be parked
status: Refined
assignee: []
created_date: '2026-12-13 10:04'
updated_date: '2026-12-13 10:04'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/planning.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/worktree/claim.ts
priority: high
type: bug
ordinal: 586000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to park a story whose start is still in setup, so that I can stop a start I know will fail instead of waiting for its timeout.

Why (2026-12-13, maintainer, field test of a new office): TALK-7, 8 and 9 were in setup, each installing in its box from a base that still downloaded a browser; the fix had just merged, so the maintainer parked them to start again. Every `dipo park TALK-9` (five times between 10:02 and 10:03 UTC) answered `story.notParkable: TALK-9 was claimed meanwhile; send dipo park TALK-9 --note <text> again to park its run.` Sending it again gives the same answer, so the only way out was the install's 15-minute timeout.

Cause: packages/engine/src/run/planning.ts `parkState` sets `hasRun` when the story has an active story run, or a live claim at In Progress or In Review. During setup the claim is live but the story is still Ready (the claim commit comes after the install), and the start's run is not among `activeRuns`, so the park takes the Ready path: `lane.hold` refuses with the live-claim refusal, which `park` turns into `story.notParkable` and the advice to send it again. The advice never comes true while setup lasts.

Change:

- A story with a live claim whose start is in setup parks through run control like a running one: the setup stops (the box is discarded, as a failed launch does in packages/engine/src/run/launch.ts), the claim is released and the story is Parked by the maintainer with the note.
- The refusal `was claimed meanwhile` is only given when the claim appeared between the precheck and the hold, and a second park then succeeds.

Not in this story: cancelling a backlog PR's operations, and setup timeouts.

```dipo
branch: "DIPO-633/park-in-setup"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) park of a Ready story with a live claim whose start is in setup stops the setup, releases the claim and parks the story; fails on main"
    - kind: "automated"
      check: "(unit) a park racing a claim answers notParkable once, and the park sent again parks the run"
    - kind: "manual"
      check: "start a story whose install is slow, then dipo park it while it is in setup"
      expect: "the story is Parked within seconds and its box is gone"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A story whose start is in setup can be parked: its setup stops, its box is discarded, its claim released and it is Parked with the note
- [ ] #2 The send-again refusal is only given for a real race, and the park sent again succeeds
<!-- AC:END -->
