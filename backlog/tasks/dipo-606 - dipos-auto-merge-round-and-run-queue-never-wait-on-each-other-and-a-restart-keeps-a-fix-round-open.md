---
id: DIPO-606
title: >-
  dipo's auto-merge round and run queue never wait on each other, and a restart
  keeps a fix round open
status: Refined
assignee: []
created_date: '2026-12-08 13:53'
updated_date: '2026-12-08 13:53'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/merge/merger.ts
  - packages/engine/src/merge/guard.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/run/fix-rounds.ts
  - packages/engine/src/run-state/places.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/reconcile/reconcile.ts
  - packages/engine/src/run/reviews.ts
priority: high
type: bug
ordinal: 563000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo's auto-merge round and its run queue never to wait on each other, so that two stories conflicting with the base at once cannot freeze every start, review and fix round of the office.

Why (2026-12-08, maintainer): at 07:34 UTC one auto-merge round found PR #920 (DIPO-588) and PR #925 (DIPO-596) conflicting with main. It merged main into 588, queued its conflict fix round, and the places drain claimed the place and called the fix starter. That starter's In Progress lift is the guarded writer (packages/engine/src/merge/guard.ts), so it waits in the auto-merge queue behind the running round (packages/engine/src/merge/merger.ts `guarded`). The same round then handed off 596's conflict (packages/engine/src/merge/stories.ts `#handOff`), which awaits `FixRounds.conflict`, then `#queue`, then `Places.serialized` (packages/engine/src/run/fix-rounds.ts, packages/engine/src/run-state/places.ts), behind the drain. Neither ever settled: no log line, no warning, for five hours no review, fix round or other start in the office. The 2026-12-07 hand-off of 588 alone worked, because one conflict never reaches the serialized queue from inside the round. After the restart, reconcile ended 588's reopened fix-round run as `done` because its branch's task file says Done (dipo's own commit before In Review; packages/engine/src/reconcile/reconcile.ts), left its claim open, so `dipo run` and `dipo resume` both refuse it, and the office froze again with 596 red and the reviews of DIPO-600 and DIPO-604 never started.

Change:

- No auto-merge round awaits the run queue. Its fix-round hand-offs (conflict, CI, reject, test fail; packages/engine/src/merge/stories.ts and the wiring in packages/engine/src/create/runs.ts) are started without awaiting them, and a failure is logged as a warning naming the run. The fix starter's In Progress lift and every park the drain writes run outside `Places.serialized`, so the drain never holds the serialized queue while it waits for the auto-merge queue.
- Reconcile ends an active run as `done` only when the story is Done on the base or its PR merged, the same done decision the review start uses (`decideDone` in packages/engine/src/run/reviews.ts). A run reopened for a fix round or a conflict hand-off whose branch says Done stays open.
- A run that reconcile ends for any other reason than a merge releases its claim, or is parked so `dipo resume` takes it back; it never leaves a claim with no run.
- A place claimed whose session has not started within a deadline logs a warning naming the run and start kind, and the run waits for its place again (`#requeue`), so a start that never settles cannot hold the drain silently.
- The comments on `serialized` and `guarded` name the rule: nothing inside one may await the other.

```dipo
branch: "DIPO-606/merge-queue-deadlock"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) one auto-merge round that finds two stories In Review conflicting with the base, with real AutoMerge, Places and FixRounds and fake git and host: both fix rounds are queued and both developer sessions start, and every promise settles within the fake clock deadline (this test hangs on 855dcd3)"
    - kind: "automated"
      check: "(unit) a pending review and a CI fix round handed off by a running round both start"
    - kind: "automated"
      check: "(unit) reconcile keeps open a run reopened for a fix round whose branch task file says Done while the base says In Review and the PR is open, and ends it done when the base says Done or the PR merged"
    - kind: "automated"
      check: "(unit) a run reconcile ends without a merge has its claim released or is parked, and dipo run or dipo resume takes the story again"
    - kind: "automated"
      check: "(unit) a place start that does not settle within its deadline logs a warning and the run waits for its place again"
    - kind: "manual"
      check: "after the merge and a rebuilt dipo, dipo daemon restart in the office where DIPO-588 and DIPO-596 are stuck"
      expect: "596 gets a fix round that resolves its conflict markers, 600 and 604 get their reviews, and 588 can be resumed or run again"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 One auto-merge round that hands off conflicts of two stories In Review starts both fix rounds, and no promise of the round, the drain or the fix starter waits on another
- [ ] #2 No code inside an auto-merge round awaits Places.serialized, and no code inside Places.serialized awaits the auto-merge queue; a failed hand-off is logged as a warning naming the run
- [ ] #3 Reconcile ends a run as done only when its story is Done on the base or its PR merged; a reopened fix-round or conflict run whose branch says Done stays open
- [ ] #4 A run reconcile ends without a merge never leaves its claim open: the claim is released or the story is parked, so dipo run or dipo resume takes it again
- [ ] #5 A claimed place whose session does not start within its deadline logs a warning and the run waits for its place again
<!-- AC:END -->
