---
id: DIPO-623
title: dipo's story index follows the base every time a fetch moves it
status: Done
assignee: []
created_date: '2026-12-11 15:12'
updated_date: '2026-12-11 17:33'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/git/office.ts
  - packages/engine/src/stories/feature.ts
  - packages/engine/src/backlog/lane/lane.ts
  - packages/engine/src/backlog/lane/planning.ts
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/create/commands.ts
modified_files:
  - packages/engine/src/backlog/lane/lane.ts
  - packages/engine/src/commands/execute.ts
  - packages/engine/src/commands/registry.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/git/office.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/stories/feature.ts
  - packages/engine/test/backlog/lane/follow.test.ts
  - packages/engine/test/backlog/lane/lane.ci.test.ts
  - packages/engine/test/commands/execute.test.ts
  - packages/engine/test/reconcile/helpers.ts
  - packages/engine/test/run/work-run.test.ts
  - packages/engine/test/stories/follow-base.test.ts
  - packages/engine/test/stories/follow-next-up.test.ts
priority: high
type: bug
ordinal: 576000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo's story index to follow the base every time a fetch moves it, so that what dipo offers, starts and edits agrees with the base it just fetched and I never have to wait up to five minutes and try again.

Why (2026-12-11, maintainer, field test of a new office), twice in one afternoon:

- NEXT UP offered TALK-2 ("waiting on TALK-1") right after TALK-1's story PR #5 merged at 15:04:28 UTC, and the confirm failed with `run.notStarted: a dependency is not Done on the base`. It started after the next poll.
- A planning edit of TALK-5, filed by the same session through backlog PR #10 (merged 14:59 UTC), was refused with `planning.storyUnknown: This office has no task TALK-5 to edit`.

Cause: many paths fetch and move `_base` (`OfficeGit.fetch`, packages/engine/src/git/office.ts): the poll and the DIPO-104 refresh (packages/engine/src/stories/feature.ts), but also the backlog lane's flush (packages/engine/src/backlog/lane/lane.ts), the merger, the base merges, the conflict rounds, the claim, the scan and the backlog PR feature. Only the poll and the refresh run an index pass after it. So:

- next up reads dependencies live from `_base` (packages/engine/src/run/next-up.ts, `openDependencies` on its base read), while `work.run` decides from its snapshot, which follows the index's commit (packages/engine/src/run/work-run.ts): after another path's fetch they disagree until the next pass (the TALK-2 case);
- after the lane's own fetch, `#refreshMerged` (DIPO-360) re-reads only the merged operations that have a story key, and a `file` operation is journaled without one (packages/engine/src/backlog/lane/planning.ts), so a newly filed story stays unknown (the TALK-5 case).

Change:

- When a fetch moves `_base` (`OfficeGit.fetch` reports it moved), the office's story index runs one pass on the new commit, serialized with its other passes and shared with one already queued. One mechanism for every fetch path: the poll and the DIPO-104 refresh keep their own pass and do not run a second. The index is given to the office's git (or to the fetch's callers) as a port, as `WorkRun` is given `refresh` today; no path calls a registry.
- `#refreshMerged` keeps only its re-read of failed operations' stories (DIPO-401), where the base usually did not move; merged operations are covered by the pass.
- `work.run` and `nextUp.confirm` await a pass that is under way before deciding, so a confirm right after a fetch decides from the moved base.
- A pass that fails logs one warning per pass and leaves the poll as it is.

Not in this story: a merge on the host that no fetch has seen yet (the poll still finds it), and the poll interval.

```dipo
branch: "DIPO-623/index-follows-base"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a fetch outside the poll (e.g. the lane's flush or the merger) moves _base: the index runs one pass, and a story whose dependency became Done on the new base is offered by next up and started by its confirm; fails on main"
    - kind: "automated"
      check: "(unit) next up never offers a story that work.run would skip for a dependency, after any fetch; fails on main"
    - kind: "automated"
      check: "(unit) the lane files a story and its backlog PR merges: after the flush's fetch the index knows the new story, and a planning edit of it is accepted; fails on main"
    - kind: "automated"
      check: "(unit) a failed lane operation's story view shows the base state as before (DIPO-401), and a claimed story is still read on its branch after the pass"
    - kind: "automated"
      check: "(unit) a confirm while a pass is under way waits for it; two fetches that move the base in a burst run one queued pass; a failing pass logs one warning"
    - kind: "manual"
      check: "in an office, let dipo merge a story PR that another Ready story depends on, then confirm the dependent from NEXT UP within a minute"
      expect: "it starts at once, without waiting for the next poll"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every fetch that moves _base is followed by one index pass, through one mechanism for every fetch path
- [x] #2 Next up and work.run agree after any fetch: a story whose dependency dipo just merged starts on its first confirm, and a planning edit of a story the lane just filed is accepted
- [x] #3 Failed operations' stories and claimed stories read as before, a confirm waits for a pass under way, and a failing pass logs one warning
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-11 16:34 UTC: verify-failing
- Detail: required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.
- Run: run_01M9JWNXJ30AEHZNEFWRTQKT75
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 2 of 2
- Review rounds: 2, failed 1 of 3
- Budget used: 304,745 of 800,000 tokens; 127 of 200 turns; 29 of 90 minutes
- Last good commit: d4592b0c59fbe26f749d59598743031d4ae78d68

Resumed 2026-12-11 16:55 UTC; grants: +1 CI attempt; note: Two of your new tests fail on Linux CI (both pushed heads) but pass in the box: 'the story index follows the base (DIPO-623) > runs one pass after a fetch outside the poll moved the base' (expect(out…

Parked 2026-12-11 17:13 UTC: budget-exceeded
- Detail: wrap-up sent at 80% of the turn cap: the worker reported blocked with what is left
- Run: run_01M9JWNXJ30AEHZNEFWRTQKT75
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 3 of 3
- Review rounds: 3, failed 1 of 3
- Budget used: 419,582 of 800,000 tokens; 169 of 200 turns; 21 of 90 minutes
- Last good commit: 41cc21f231e9307fdfbdf5ad35893ce45e57cd19

Resumed 2026-12-11 17:30 UTC; grants: budget +400,000 tokens, +100 turns, +45 minutes; note: Your fix worked: verify (1-3) and checks are green on 41cc21f. Only smoke (darwin-arm64) was cancelled without running (no macOS runner); the maintainer side reran it. Finish your report and close ou…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 17:33 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 1; CI attempts: 3 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 4, failed 1
- Budget used: 447,817 of 1,200,000 tokens
- Runs: 1; resumes: 2
- Parks: 2
  - 2026-12-11 16:34 UTC verify-failing: required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.
  - 2026-12-11 17:13 UTC budget-exceeded: wrap-up sent at 80% of the turn cap: the worker reported blocked with what is left
- Grants: 2
  - 2026-12-11 16:55 UTC +1 CI attempt
  - 2026-12-11 17:31 UTC budget +400,000 tokens, +100 turns, +45 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
