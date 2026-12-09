---
id: DIPO-607
title: >-
  a restarted dipo starts waiting work on its own and recovers a fix round a
  hang lost
status: Refined
assignee: []
created_date: '2026-12-09 12:49'
updated_date: '2026-12-09 12:49'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run-state/places.ts
  - packages/engine/src/office/manager.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/run/fix-rounds.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/worktree/done-check.ts
  - packages/engine/src/reconcile/reconcile.ts
  - packages/engine/src/run/control-reconcile.ts
priority: high
type: bug
ordinal: 564000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a restarted dipo to start every waiting review and fix round on its own, and a story whose fix round was lost in a hang to get it back, so that a restart never leaves the office frozen and a red story PR never sits without a round.

Why (2026-12-09, maintainer): after the DIPO-606 fix was built and the daemon restarted (recovered 08:24 UTC), nothing started for 43 minutes. Three causes:

1. The places' load step (`PLACES_STEP`, packages/engine/src/run-state/places.ts `feature`) fires a drain while the office is still loading: the office manager registers the office only after its last load step (packages/engine/src/office/manager.ts, `#instances.set` after the load-step loop). The drain finds no office, deletes the office's state and arms no tick (`#drain`), and `drainAll` after a worker exit then knows no office either. The pending reviews of DIPO-600 and DIPO-604 waited until `dipo daemon resume-starts` fired `onLifted`, which drains the loaded office; within a second both reviews started. The restart of 2026-12-08 12:32 started nothing for the same reason.
2. DIPO-596 (PR #925): approved, phase merge since 2026-12-07 15:10. At 2026-12-08 07:34:36 the auto-merge round merged main with conflict markers, pushed head 054620a74 and wrote the run's `conflict` step (start 1), but the hand-off hung in the deadlock DIPO-606 fixed, so the run never reopened for its conflict round. Its CI on that head is red (a `ci` step at 12:35), the PR conflicts with main again, and after two restarts no fix round starts: not from recovery (`FixRounds.recover`, packages/engine/src/run/fix-rounds.ts), not from the CI result, not from the auto-merge round. The office's mirror of the story says Done (its branch task file says Done, dipo's own commit before the merge) and `dipo watch DIPO-596` says it is Done with no run active; that is the likely gate that skips it, to be confirmed.
3. DIPO-588 (PR #920): the reconcile before DIPO-606 ended its reopened conflict run as `done` at the 2026-12-08 restart and left its claim open. DIPO-606 fixed that for runs still open; this run had already ended, so `dipo run` and `dipo resume` still both refuse it while its PR is red with conflict markers.

Change:

- The places start what waited for a place once the office is loaded and scheduling is on, not from a load step that runs before the office is registered; a drain that finds its office not loaded yet keeps its tick instead of forgetting the office. The early load-step drain is removed (one mechanism).
- A run whose conflict hand-off was written (its `conflict` step) but that never reopened for that round gets its conflict round queued at the next recovery, once, whatever its branch task file says; a story whose branch says Done while `decideDone` (packages/engine/src/worktree/done-check.ts) says it is not Done is treated as In Review by the fix rounds and the auto-merge round.
- A run that ended done while `decideDone` says not Done and whose claim is still live has its claim released with its branch kept, so `dipo run` takes the story again (the same release DIPO-606 gave a run reconcile drops).

```dipo
branch: "DIPO-607/restart-recovery"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) an office loaded with a pending review and a run waiting for a fix round, through the real office manager load steps: both start once the office is loaded and scheduling is on, with no other command (fails on main)"
    - kind: "automated"
      check: "(unit) a drain that finds its office not loaded keeps its tick, and the next tick after the load starts the waiting start"
    - kind: "automated"
      check: "(unit) a run in phase merge with a conflict step on its pushed head, no session after it, a red CI on that head, a branch task file that says Done and a base that says In Review: recovery queues its conflict fix round once, and a second recovery queues none"
    - kind: "automated"
      check: "(unit) a run ended done with a live claim while the base says In Review and its PR is open: reconcile releases the claim with the branch kept, and dipo run takes the story again"
    - kind: "manual"
      check: "after the merge and a rebuilt dipo, dipo daemon restart in the office where DIPO-596 and DIPO-588 are stuck, without dipo daemon resume-starts"
      expect: "waiting reviews and rounds start on their own, 596 gets a fix round that resolves its conflict markers, and dipo run DIPO-588 starts it again"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After a daemon restart, a pending review and a run waiting for a fix round start on their own once the office is loaded, without dipo daemon resume-starts
- [ ] #2 A drain that finds its office not loaded keeps its tick, and the load-step drain that ran before the office was registered is removed
- [ ] #3 A run whose conflict hand-off step was written but never reopened it gets its conflict round at the next recovery, once, even when its branch task file says Done
- [ ] #4 A story whose branch says Done while decideDone says it is not Done is treated as In Review by the fix rounds and the auto-merge round
- [ ] #5 A run ended done with a live claim while decideDone says not Done has its claim released with its branch kept, so dipo run takes the story again
<!-- AC:END -->
