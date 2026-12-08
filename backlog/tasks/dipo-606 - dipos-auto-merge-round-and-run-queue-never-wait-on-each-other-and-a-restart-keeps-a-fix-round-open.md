---
id: DIPO-606
title: >-
  dipo's auto-merge round and run queue never wait on each other, and a restart
  keeps a fix round open
status: Refined
assignee: []
created_date: '2026-12-08 13:53'
updated_date: '2026-12-08 13:56'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/merge/merger.ts
  - packages/engine/src/merge/guard.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/run/fix-rounds.ts
  - packages/engine/src/run-state/places.ts
  - packages/engine/src/run/base-merges.ts
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/reconcile/reconcile.ts
  - packages/engine/src/run/control-reconcile.ts
  - packages/engine/src/worktree/done-check.ts
priority: high
type: bug
ordinal: 563000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo's auto-merge round and its run queue never to wait on each other, so that two stories conflicting with the base at once cannot freeze every start, review and fix round of the office.

Why (2026-12-08, maintainer): at 07:34 UTC one auto-merge round found PR #920 (DIPO-588) and PR #925 (DIPO-596) conflicting with main. It merged main into 588 and its conflict hand-off queued a fix round and fired the places drain. The drain runs inside `Places.serialized` (packages/engine/src/run-state/places.ts), claimed the place and awaited the fix starter, whose In Progress lift is a guarded write (packages/engine/src/merge/guard.ts), so it waits in the auto-merge queue behind the running round (packages/engine/src/merge/merger.ts). The same round then handed off 596's conflict (packages/engine/src/merge/stories.ts), which awaits `FixRounds.conflict`, `#queue` and `places.serialized` (packages/engine/src/run/fix-rounds.ts) behind the drain. Neither settled: no log line, no warning, and for five hours no review, fix round or other start in the office. On 2026-12-07 588's hand-off alone worked: with one conflict the drain only waits for the round to end. After the restart, reconcile ended 588's reopened fix-round run as `done` because its branch's task file says Done (dipo's own commit before In Review; packages/engine/src/reconcile/reconcile.ts) and left its claim open (packages/engine/src/run/control-reconcile.ts), so `dipo run` and `dipo resume` both refuse it.

Change:

- The auto-merge round's conflict hand-off (packages/engine/src/merge/stories.ts, wired in packages/engine/src/create/runs.ts) no longer awaits the run queue: it starts the fix round's queueing and logs a failure as a warning naming the run. The other fix-round sources (reject, test fail, CI) do not run inside a round and stay as they are.
- No guarded write is awaited inside `Places.serialized`: the fix starter's In Progress lift, the parks of `#strand` and `#parkedForCaps`, and the base catch-up's status restore before a fix round's session (`catchUp`, packages/engine/src/run/base-merges.ts and packages/engine/src/run/conflicts.ts) run outside the serialized step, and the place accounting stays correct while they do: a second drain during an unsettled start never starts more sessions than `caps.parallelRuns` allows.
- Reconcile ends an active run as `done` only when `decideDone` (packages/engine/src/worktree/done-check.ts, as the done-on-base step already uses it) says the story is Done on the base or its PR merged. A run reopened for a fix round or a conflict hand-off whose branch says Done stays open.
- A run that reconcile ends without a merge never leaves its claim open: the claim is released, or the story is parked so `dipo resume` takes it back.
- A place start that has not settled within a named deadline logs one warning naming the run and the start kind; it changes nothing else (the fixes above are the one mechanism against the hang; the warning only makes a future one visible instead of silent).
- The existing comments on `serialized` (places.ts) and `guarded` (merger.ts) gain the cross-queue rule: nothing awaited inside one waits on the other.

```dipo
branch: "DIPO-606/merge-queue-deadlock"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) one auto-merge round that finds two stories In Review conflicting with the base, with real AutoMerge, Places and FixRounds and fake git and host: both fix rounds are queued and both developer sessions start, and every promise settles within the fake clock deadline (this test hangs on main before the fix)"
    - kind: "automated"
      check: "(unit) a fix round whose session start merges a moved base with a task-file conflict (the catch-up status restore) starts while an auto-merge round runs, and a pending review queued behind it starts too"
    - kind: "automated"
      check: "(unit) with caps.parallelRuns 1, a second drain while a start is unsettled starts no second session"
    - kind: "automated"
      check: "(unit) reconcile keeps open a run reopened for a fix round whose branch task file says Done while the base says In Review and the PR is open, and ends it done when the base says Done or the PR merged"
    - kind: "automated"
      check: "(unit) a run reconcile ends without a merge has its claim released or is parked, and dipo run or dipo resume takes the story again"
    - kind: "automated"
      check: "(unit) a place start that does not settle within its deadline logs one warning naming the run and start kind"
    - kind: "manual"
      check: "after the merge and a rebuilt dipo, dipo daemon restart in the office where DIPO-588 and DIPO-596 are stuck"
      expect: "596 gets a fix round that resolves its conflict markers, 600 and 604 get their reviews, and 588 can be resumed or run again"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 One auto-merge round that hands off conflicts of two stories In Review starts both fix rounds, and no promise of the round, the drain or the fix starter waits on another
- [ ] #2 No guarded write (lift, park, strand, catch-up status restore) is awaited inside Places.serialized, and the conflict hand-off inside a round does not await the run queue; a failed hand-off is logged as a warning naming the run
- [ ] #3 A second drain while a start is unsettled never starts more sessions than caps.parallelRuns allows
- [ ] #4 Reconcile ends a run as done only when decideDone says the story is Done on the base or its PR merged; a reopened fix-round or conflict run whose branch says Done stays open
- [ ] #5 A run reconcile ends without a merge never leaves its claim open: the claim is released or the story is parked, so dipo run or dipo resume takes it again
- [ ] #6 A place start that has not settled within its deadline logs one warning naming the run and start kind
<!-- AC:END -->
