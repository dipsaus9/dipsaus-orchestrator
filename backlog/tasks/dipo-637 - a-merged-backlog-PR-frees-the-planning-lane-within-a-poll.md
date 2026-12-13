---
id: DIPO-637
title: a merged backlog PR frees the planning lane within a poll
status: Done
assignee: []
created_date: '2026-12-13 15:12'
updated_date: '2026-12-13 19:19'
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
modified_files:
  - packages/engine/src/story-pr/pr-state.ts
  - packages/engine/test/merge/backlog.test.ts
  - packages/engine/test/story-pr/pr-state.test.ts
priority: high
type: bug
ordinal: 590000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a backlog PR that GitHub merged to free the planning lane within one poll, so that a story I set Ready is offered at once and later ready calls are not held until I restart the daemon.

Why (2026-12-13, field test): the backlog PR #1021 that set DIPO-636 Ready merged at 13:36:19 UTC. The lane never read the merge: for 50 minutes its op stayed `pr`, `dipo run --dry-run DIPO-636` said `a backlog change for it is pending`, NEXT UP never offered it, and every later `dipo ready` was held. The dipo office's change log shows no story-PR, Done or lane activity from 13:51 to 14:24, while the base fetch at 13:51 did land. A `dipo daemon restart` at 14:24 flushed it at once (`merged=1`).

Cause (read from the code, the hung await not proven): the merge of a backlog PR is read only inside an `AutoMerge` round (packages/engine/src/backlog/pr/merge.ts `#pr`, then `#merged` and `lane.flush()`). A round starts from a kick after a flush that was not held (a held flush returns early through `#heldOut` in packages/engine/src/backlog/lane/lane.ts and never kicks), on office load, or from the PR-state poll (packages/engine/src/story-pr/pr-state.ts). That poll arms its next timer only in `.finally` after `round()` settles, and `round()` awaits the story-PR, merge and Done parts with no deadline; the merge part is also skipped while `pending > 0` (packages/engine/src/merge/merger.ts). So one await that never settles stops the office's merge reads for good, without a log line. External calls already have deadlines (gh 60 s, git steps DIPO-314), so the hang is a queued await; this story finds and names it.

Change:

- The PR-state poll keeps a running flag per part (story-pr, merge, done) instead of one per round, and re-arms its timer on every tick. A part still running when it is due again is skipped and logged once (warn, with the part's name); the other parts run.
- A part running past one interval is logged with its name. It is never released or run twice at once, because its git and journal writes must not overlap.
- With that log line, find the queued await that hung on 2026-12-13 (reproduce with a long Done or story-PR part) and fix it in this story when it is in the merge or Done part; otherwise name it in the PR for a follow-up.

```dipo
branch: "DIPO-637/lane-reads-merge"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) fake host and clock, the Done part never resolves: auto-merge on, the PR marked merged, the clock advanced two intervals: the journal has merged and the lane no longer holds; fails on main"
    - kind: "automated"
      check: "(unit) a part still running at the next poll is logged once with its name and skipped; it never runs twice at once"
    - kind: "automated"
      check: "(unit) two merge parts never run at once for one office"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A merged backlog PR frees the lane within two poll intervals even when another part of the poll round never settles, with a test that fails on main
- [x] #2 A part still running at the next poll is logged once with its name and skipped; it never runs twice at once
- [x] #3 Two merge parts never run at once for one office, with a test
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 19:19 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 65,446 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
