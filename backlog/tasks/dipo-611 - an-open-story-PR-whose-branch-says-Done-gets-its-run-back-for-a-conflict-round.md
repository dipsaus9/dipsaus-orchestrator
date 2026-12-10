---
id: DIPO-611
title: an open story PR whose branch says Done gets its run back for a conflict round
status: Done
assignee: []
created_date: '2026-12-10 13:48'
updated_date: '2026-12-10 14:12'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/reconcile/done-on-base.ts
  - packages/engine/src/reconcile/reconcile.ts
  - packages/engine/src/stories/index-stories.ts
  - packages/engine/src/worktree/done-check.ts
  - packages/engine/src/run/fix-rounds.ts
  - packages/engine/src/merge/stories.ts
modified_files:
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/reconcile/done-on-base.ts
  - packages/engine/src/reconcile/reconcile.ts
  - packages/engine/test/merge/stories.test.ts
  - packages/engine/test/reconcile/open-pr-done.test.ts
  - packages/engine/test/reconcile/reconcile.ci.test.ts
priority: high
type: bug
ordinal: 567000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a story whose story PR is still open and conflicts with main to get a conflict round, whatever its branch task file says and however its run ended, so that a story PR left red with conflicts never blocks the milestone behind it.

Why (2026-12-10, maintainer): two M7 stories are stuck and DIPO-588 blocks the rest of M7 (590 and 592 wait on it, then 593, 603, 591 and on). On `_base` both read Ready; on their branches both read Done (dipo's close-out commit, which stays on the branch until the merge or a fix round). Both PRs are open, conflict with main, have auto-merge off and no recorded conflicted merge.

- DIPO-588 (PR #920): its run ended `done`, most likely through the reconcile before DIPO-606 (step 3, `reconciledEnding` on a branch Done); its claim is live. `dipo run DIPO-588` skips it as already claimed.
- DIPO-589 (PR #919): its run ended with no ending kind, so it is open at In Review (`openAtInReview`), waiting; nothing starts its round.

Why DIPO-607 missed them: its reopen (reconcile step 3b, `inReviewNotDone` in packages/engine/src/reconcile/done-on-base.ts) requires In Review on `_base`, but `pass.baseStatus` is the `_base` read (packages/engine/src/stories/index-stories.ts), and `_base` stays Ready until the merge; that state does not occur. And no path queues their conflict round: `unhandedConflict` needs a recorded conflicted merge; the auto-merge round reaches `#conflict` only after `#approvedGate` (packages/engine/src/merge/stories.ts), which needs a passed verdict on the head and checks not red (or green while the gate waits for the maintainer), and a conflicting PR gets no CI. `decideDone` already answers not Done for both, so nothing releases them as done elsewhere; that stays as it is.

Change:

- Reconcile step 3b reopens a run that ended `done` when its claim is live and read on its branch, its teardown has not started, `decideDone` answers not Done from the host's answer (no host, or a host that could not be asked, means no reopen: a PR may have merged while the daemon was down), and its story PR is open. This condition replaces the In Review check on `_base` (one reopen path). A story Done on `_base` through another branch still gets `doneOnBase` first and is released as today.
- A run open at In Review whose open story PR the host reports conflicting with main, with no conflicted merge recorded on its head, gets its conflict round once per head, with no passed verdict, green checks or auto-merge needed. Owner: the merge round's `#story` (packages/engine/src/merge/stories.ts): the host's `mergeable === "conflicting"` goes to `#conflict` before `#approvedGate`, after the auto-merge `#watch` return, the head-changed return and `#recordedHandOff`. `#queueConflict` stays started and never awaited (DIPO-606), and `recordMerge` with `handedOff`/`unhandedConflict` keep it once per head. Recovery and the fix rounds have no host mergeable view, so they get no second path. A reopened run (as 588 after the step above) is open at In Review and reaches this the same way as 589. The fix starter lifts the branch to In Progress as now; dipo adds no status commit of its own.
- The 0002 rule holds: no branch write while auto-merge is on; a PR with auto-merge on keeps going through the auto-merge round.

```dipo
branch: "DIPO-611/open-pr-done-branch"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a run ended done, its claim live and read on its branch, the base Ready, the branch Done, its story PR open on the host: reconcile reopens it at In Review once; a second reconcile does nothing; fails on main"
    - kind: "automated"
      check: "(unit) a run open at In Review, branch Done, base Ready, its PR open and conflicting with main, no checks on its head, auto-merge off, no recorded conflicted merge, and its gate blocking on main (no verdict on the head, or waiting for the maintainer without green checks): one conflict round is handed off for that head; a second pass hands none; fails on main"
    - kind: "automated"
      check: "(unit) the same PR with auto-merge on: #watch turns auto-merge off before its own conflict write, and no other branch write happens"
    - kind: "automated"
      check: "(unit) the host cannot be asked: nothing is reopened or handed off this pass; a story Done on the base through another branch is still released as done elsewhere"
    - kind: "manual"
      check: "after the merge and a rebuilt dipo, dipo daemon restart in the office where DIPO-588 and DIPO-589 are stuck"
      expect: "both get a conflict round that resolves their PRs; they go green and merge through the merge gate"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Reconcile reopens a run ended done whose claim is live on its branch, whose story PR is open and that decideDone says is not Done, replacing the In Review check on the base
- [x] #2 A run open at In Review whose open PR conflicts with main and has no recorded conflicted merge on its head gets one conflict round per head, without a passed verdict, green checks or auto-merge, even when its branch task file says Done
- [x] #3 No branch write happens while auto-merge is on, nothing happens while the host cannot be asked, and a story Done on the base through another branch is still released as today
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-10 14:12 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 99,499 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
