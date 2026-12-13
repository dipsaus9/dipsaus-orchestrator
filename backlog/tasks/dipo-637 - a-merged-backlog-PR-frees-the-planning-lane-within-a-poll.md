---
id: DIPO-637
title: a merged backlog PR frees the planning lane within a poll
status: Refined
assignee: []
created_date: '2026-12-13 15:12'
updated_date: '2026-12-13 15:12'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/story-pr/pr-state.ts
  - packages/engine/src/merge/merger.ts
  - packages/engine/src/backlog/pr/merge.ts
  - packages/engine/src/backlog/lane/lane.ts
  - packages/engine/src/create/stories.ts
priority: high
type: bug
ordinal: 590000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a backlog PR that GitHub merged to free the planning lane within one poll, so that a story I set Ready is offered at once and later ready calls are not held until I restart the daemon.

Why (2026-12-13, field test): the backlog PR #1021 that set DIPO-636 Ready merged at 13:36:19 UTC. The lane never read the merge: for 50 minutes its op stayed `pr`, `dipo run --dry-run DIPO-636` said `a backlog change for it is pending`, NEXT UP never offered it, and every later `dipo ready` was held. The dipo office's change log shows no story-PR, Done or lane activity from 13:51 to 14:24, while the base fetch at 13:51 did land. A `dipo daemon restart` at 14:24 flushed it at once (`merged=1`).

Cause (read from the code, the hung await not proven): the merge of a backlog PR is read only inside an `AutoMerge` round (packages/engine/src/backlog/pr/merge.ts `#pr`, then `#merged` and `lane.flush()`). A round starts from a kick after a flush that was not held (a held flush returns early through `#heldOut` in packages/engine/src/backlog/lane/lane.ts and never kicks), on office load, or from the PR-state poll (packages/engine/src/story-pr/pr-state.ts). That poll arms its next timer only in `.finally` after `round()` settles, and `round()` awaits the story-PR, merge and Done parts with no deadline; the merge part is also skipped while `pending > 0` (packages/engine/src/merge/merger.ts). So one await that never settles stops the office's merge reads for good, without a log line.

Change:

- The PR-state poll arms its next timer whatever the round does: a round still running after one interval is logged (warn, with the part that has not settled) and the next round runs its other parts.
- Each part of a round has a deadline; a part past it is logged and released, so `pending` cannot stay up for good.
- A held flush whose PR has not been read within one interval kicks an auto-merge round itself.

```dipo
branch: "DIPO-637/lane-reads-merge"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) fake host and clock, the Done part never resolves: auto-merge on, the PR marked merged, the clock advanced two intervals: the journal has merged and the lane no longer holds; fails on main"
    - kind: "automated"
      check: "(unit) a round part past its deadline writes one warn line naming the part, and the merge part runs again on the next poll"
    - kind: "automated"
      check: "(unit) a held flush whose PR was not read within one interval starts an auto-merge round"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A merged backlog PR frees the lane within two poll intervals even when another part of the poll round never settles, with a test that fails on main
- [ ] #2 A round part past its deadline is logged with its name and released
- [ ] #3 A held flush whose PR was not read within one interval kicks an auto-merge round
<!-- AC:END -->
