---
id: DIPO-607
title: >-
  a restarted dipo starts waiting work on its own and recovers a fix round a
  hang lost
status: Refined
assignee: []
created_date: '2026-12-09 12:49'
updated_date: '2026-12-09 12:52'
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
Story: As maintainer I want a restarted dipo to start every waiting review and fix round on its own, and a story whose conflict round was lost in a hang to get it back, so that a restart never leaves the office frozen and a red story PR never sits without a round.

Why (2026-12-09, maintainer): after the DIPO-606 fix was built and the daemon restarted (recovered 08:24 UTC), nothing started for 43 minutes. Three causes:

1. The places' load step (`PLACES_STEP`, packages/engine/src/run-state/places.ts `feature`) drains synchronously inside the office manager's load-step loop, before the office is registered (packages/engine/src/office/manager.ts, `#instances.set` after the loop). `#drain` finds no office, deletes the office's state and arms no tick, and `drainAll` after a worker exit then knows no office either. Nothing else drains after a load. The pending reviews of DIPO-600 and DIPO-604 waited until `dipo daemon resume-starts` fired `onLifted`, which drains the loaded office; within a second both reviews started. The restart of 2026-12-08 12:32 started nothing for the same reason.
2. DIPO-596 (PR #925): approved on its old head, phase merge since 2026-12-07 15:10. At 2026-12-08 07:34:36 the auto-merge round merged main with conflict markers, pushed head 054620a74 and recorded the merge with its conflicts (`recordMerge`), but the conflict hand-off hung in the deadlock DIPO-606 fixed, so no conflict round was queued. Since then two gates skip it for good: the fix rounds (`consider`, packages/engine/src/run/fix-rounds.ts) wait for the CI of the verdict's old head because the merge head has another code tree, and that CI never reports again; the auto-merge round (`#story`, packages/engine/src/merge/stories.ts) stops at its approved gate (no verdict for the merge head, red checks) before it reaches its conflict hand-off. Its CI on the merge head is red and the PR conflicts with main again.
3. DIPO-588 (PR #920): the reconcile before DIPO-606 ended its reopened conflict run as `done` at the 2026-12-08 restart and left its claim open, while the base still says In Review and the PR is open with conflict markers. DIPO-606 fixed that for runs still open; this run had already ended, so `dipo run` (In Review is not runnable) and `dipo resume` (not parked) both refuse it.

Change:

- The places start what waited for a place when the office manager reports the office loaded (`onLoaded`, wired in packages/engine/src/create/compose.ts), not from a load step that runs before the office is registered. The load-step drain is removed (one mechanism); a drain while scheduling is off keeps arming its tick as it does now.
- A recorded auto-merge conflict merge whose commit is the PR's head and after which no conflict round was queued is handed off again, before the approved gate: the auto-merge round finishes that hand-off for the story, and the recovery step does the same once per head, so the run reopens for its conflict round even though its verdict is on an older head and its checks are red.
- A run that ended done while `decideDone` (packages/engine/src/worktree/done-check.ts) says the story is not Done, with its claim still live and the base at In Review, is reopened at In Review by reconcile (its end cleared), so the fix rounds and the auto-merge round see it again.

```dipo
branch: "DIPO-607/restart-recovery"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) an office loaded through the real office manager load steps with a pending review and a run waiting for a fix round: both start once the office is loaded and scheduling is on, with no other command (fails on main)"
    - kind: "automated"
      check: "(unit) a run in phase merge with an approved verdict on its old head, a recorded conflicted auto-merge merge whose commit is the PR head, no conflict round queued after it and red CI on that head: the next auto-merge round and the recovery step queue its conflict round once, and a second pass queues none"
    - kind: "automated"
      check: "(unit) a run ended done with a live claim while the base says In Review and its PR is open: reconcile reopens it at In Review, and a recorded conflicted merge on its head then gets its conflict round"
    - kind: "manual"
      check: "after the merge and a rebuilt dipo, dipo daemon restart in the office where DIPO-596 and DIPO-588 are stuck, without dipo daemon resume-starts"
      expect: "waiting reviews and rounds start on their own, and 596 and 588 each get a conflict round that resolves their conflict markers"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After a daemon restart, a pending review and a run waiting for a fix round start on their own once the office manager reports the office loaded, without dipo daemon resume-starts; the load-step drain is removed
- [ ] #2 A recorded auto-merge conflict merge on the PR head with no conflict round queued after it gets its conflict round from the next auto-merge round or recovery, once per head, though its verdict is on an older head and its checks are red
- [ ] #3 A run that ended done while decideDone says not Done, with a live claim and the base at In Review, is reopened at In Review by reconcile
<!-- AC:END -->
