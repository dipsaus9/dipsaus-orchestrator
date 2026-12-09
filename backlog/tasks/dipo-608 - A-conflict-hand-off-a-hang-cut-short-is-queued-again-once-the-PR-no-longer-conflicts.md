---
id: DIPO-608
title: >-
  A conflict hand-off a hang cut short is queued again once the PR no longer
  conflicts
status: Done
assignee: []
created_date: '2026-12-09 12:51'
updated_date: '2026-12-09 14:36'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/run/fix-rounds.ts
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/create/steps.ts
  - packages/engine/test/merge/two-conflicts.test.ts
  - packages/engine/test/run/fix-rounds.test.ts
modified_files:
  - packages/engine/src/create/compose.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/merge/story-git.ts
  - packages/engine/src/run/fix-rounds.ts
  - packages/engine/test/merge/two-conflicts.test.ts
type: bug
ordinal: 564000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to hand a recorded conflict merge to the worker even after GitHub stops reporting the PR as conflicting, so that a story whose branch holds dipo's merge with conflict markers is never left without a worker and with red CI that nothing fixes.

Why (2026-12-09, maintainer): on 2026-12-08 at 07:34 UTC the auto-merge round merged main into DIPO-596's branch with conflict markers (commit 054620a), recorded it (run step 'conflict: start 1 054620a') and pushed it. The DIPO-606 deadlock then hung the hand-off, so FixRounds.conflict never queued its round: the run has no build phase step after it and no developer session since 2026-12-07. After a rebuilt dipo with DIPO-606 and a daemon restart, nothing picks it up. PR #925's CI is red on 054620a (attempt 1 of 2), and the background board says 'dipo fixes it', but no round starts.

Why nothing picks it up:
- The hand-off is retried only through #cutShort, and #conflict is reached only when GitHub reports the PR as conflicting (packages/engine/src/merge/stories.ts:366, :1032, :1116-1121). Once dipo's merge is pushed, the PR no longer conflicts on GitHub: markers are text.
- FixRounds.recover (packages/engine/src/run/fix-rounds.ts:524-540) only calls consider, which builds review and CI rounds, never a conflict round.
- consider waits when the verdict's commit and the CI head differ in code tree (fix-rounds.ts:304-309). The verdict was on 3203bec and the head is the conflict merge 054620a, so the CI round waits for CI of a head that will never come.

Change:
- A run waiting in review whose latest recorded catch-up is a conflicted merge (catchUpsOf, packages/engine/src/run/conflicts.ts), whose commit is the branch head and for which no feedback is planned for that head, gets its conflict round queued: at the daemon's recovery step and at the auto-merge round's pass over the PR, whether or not GitHub reports it conflicting. The item is built again from git (as #cutShort does), and the round is started without being awaited inside a round (DIPO-606's rule).
- One round per head still holds: a hand-off that did queue its round is never queued twice.

## What it does not do
- Does not change how the conflict merge is made or committed (ADR 0002's hand-off stays as written)
- Does not change the background board's 'dipo fixes it' wording
- Does not touch DIPO-588's leftover state

## ADR lines that change
None.

## Risks and choices
- other: The manual check needs DIPO-596 still stuck: if you unblock it by hand first, only the automated tests cover the live case
- tier: Tier M assumes the fix stays in the recovery step and the merge round; if it needs a new record of which hand-offs were queued, it may be L

```dipo
branch: "DIPO-608/conflict-hand-off-hang-cut-short-is"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a run In Review with a recorded conflicted merge at its branch head, no feedback planned for it and a PR GitHub reports mergeable: the recovery step queues one conflict round and the developer session starts"
    - kind: "automated"
      check: "(unit) the same run seen by the auto-merge round with mergeable not conflicting: the conflict round is queued once, and a second pass queues nothing"
    - kind: "automated"
      check: "(unit) a run whose conflict round was already queued for that head gets no second round at recovery or at the auto-merge round"
    - kind: "automated"
      check: "(unit) red CI on the recorded conflict merge head with an approved verdict on an older commit: the conflict round starts and the CI round does not wait for the older commit's CI"
    - kind: "manual"
      check: "after the merge and a rebuilt dipo, dipo daemon restart in the office where DIPO-596 is stuck on PR #925"
      expect: "DIPO-596 gets a fix round whose message is the conflict of 054620a, and its developer session starts"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A run In Review whose recorded conflicted merge is its branch head and whose round was never queued gets its conflict fix round at the daemon's recovery step, and its developer session starts
- [x] #2 The auto-merge round queues that same round for a PR GitHub reports as mergeable, not only for one it reports conflicting
- [x] #3 A conflict round already queued or delivered for a head is never queued again for that head
- [x] #4 The conflict round is started without being awaited inside the auto-merge round or Places.serialized, and a failure is logged as a warning naming the run
- [x] #5 A red CI head that is the recorded conflict merge takes the conflict round, so the story never waits for CI of the reviewed commit
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-09 14:36 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 107,047 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
