---
id: DIPO-611
title: an open story PR whose branch says Done gets its run back for a conflict round
status: Refined
assignee: []
created_date: '2026-12-10 13:48'
updated_date: '2026-12-10 13:49'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/reconcile/done-on-base.ts
  - packages/engine/src/reconcile/reconcile.ts
  - packages/engine/src/worktree/done-check.ts
  - packages/engine/src/records/run-records.ts
  - packages/engine/src/run/fix-rounds.ts
priority: high
type: bug
ordinal: 567000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a story whose branch says Done while its story PR is still open and not merged to get its run back and a conflict round, so that a story PR left red with conflicts never blocks the milestone behind it.

Why (2026-12-10, maintainer): two M7 stories are stuck and DIPO-588 blocks the rest of M7 (590 and 592 wait on it, then 593, 603, 591 and on).

- DIPO-588 (PR #920, branch DIPO-588/chat-tools-git): its branch task file says Done (dipo's own status commit before the merge), the PR conflicts with main (DIRTY) and has auto-merge off, its run ended done at the 2026-12-08 restart, and its claim is live (not released). `dipo run DIPO-588` skips it as not runnable (already claimed).
- DIPO-589 (PR #919, branch DIPO-589/chat-tools-github): the same since 2026-12-07 14:43 UTC: a `status Done` commit on the branch, the PR DIRTY, auto-merge off, the run ended, the claim live.

DIPO-607's reopen (reconcile step 3b, `inReviewNotDone` in packages/engine/src/reconcile/done-on-base.ts) only matches a story whose status is In Review, so it misses both. For a claimed story the status reconcile reads is its branch's (`baseStatusIn`), and `decideDone` (packages/engine/src/worktree/done-check.ts) answers `doneOnBase` for a Done status whatever its open PR says. Find why neither is released as done elsewhere nor reopened today, and make sure the fix never releases them as done elsewhere: that settles the PR and branch.

Change:

- A Done status on the story's own branch while its story PR is open and not merged on the host (the host answered) is not Done: `decideDone` answers not Done for it, so reconcile never releases it as done elsewhere. A story Done on `_base` through another branch (the DIPO-216 case: its own branch not Done or no open PR) keeps today's answer.
- Reconcile reopens such a run as DIPO-607's step 3b does (the `not-done` event, `reopenNotDone`), with its branch status put back to In Review by dipo's own status commit, and the fix rounds then queue its conflict round when the PR conflicts with main (as `unhandedConflict` and the auto-merge round do).
- One mechanism: step 3b's condition is widened to this case, not a second reopen path. Its In Review-only check is replaced.

```dipo
branch: "DIPO-611/open-pr-done-branch"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a claim with a live claim commit, its run ended done, its branch task file Done, its story PR open and not merged on the host and conflicting with main: reconcile reopens the run at In Review once and its conflict round is queued; a second reconcile does nothing; fails on main"
    - kind: "automated"
      check: "(unit) decideDone: a Done status on the claim's branch with its PR open and not merged answers notDone; Done on the base with no open PR of its own still answers doneOnBase; a merged PR still answers merged"
    - kind: "automated"
      check: "(unit) the same claim when the host cannot be asked: nothing is reopened or released this pass"
    - kind: "automated"
      check: "(unit) no done-elsewhere release, PR close or branch deletion happens for a claim whose own PR is open and not merged"
    - kind: "manual"
      check: "after the merge and a rebuilt dipo, dipo daemon restart in the office where DIPO-588 and DIPO-589 are stuck"
      expect: "both runs reopen and get a conflict round that resolves their PRs; their PRs go green and merge through the merge gate"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A Done status on a claimed story's own branch while its story PR is open and not merged on the host is not Done: decideDone answers notDone and reconcile never releases it as done elsewhere
- [ ] #2 Reconcile reopens such an ended run at In Review once, by widening DIPO-607's reopen condition, and its conflict round is queued when its PR conflicts with main
- [ ] #3 Nothing is reopened or released while the host cannot be asked about the PR; a story Done on the base through another branch is still released as today
<!-- AC:END -->
