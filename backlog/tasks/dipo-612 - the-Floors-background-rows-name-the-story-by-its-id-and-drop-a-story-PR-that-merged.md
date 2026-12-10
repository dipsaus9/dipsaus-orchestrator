---
id: DIPO-612
title: >-
  the Floor's background rows name the story by its id and drop a story PR that
  merged
status: Done
assignee: []
created_date: '2026-12-10 13:49'
updated_date: '2026-12-10 14:48'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/views/background.ts
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/src/worktree/done.ts
  - packages/contract/src/office.ts
  - packages/tui/src/overview.tsx
modified_files:
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/src/views/background.ts
  - packages/engine/test/run/background.test.ts
  - packages/engine/test/story-pr/ci.test.ts
priority: medium
type: bug
ordinal: 568000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the Floor's BACKGROUND rows to name each story PR's story by its id and to say only what its PR is really doing, so that I can trust what the Floor says the office is busy with.

Why (2026-12-10, maintainer, screenshot of the Floor): BACKGROUND listed `PR #919 sto_01M989DJPSBNHTT7SPND7X50A3 · CI running` and `PR #925 sto_01M989DJPSBNHTT7SPND7X50A9 · CI running`.

- The rows show the story's internal key (`sto_…`) where the maintainer knows the story by its id (DIPO-589, DIPO-596): the subject is built from `fact.key` in packages/engine/src/views/background.ts.
- #925 (DIPO-596) had merged through auto-merge after the maintainer's approve and still showed CI running. Both merge recorders already update the board (the PR poll through `finishStoryPr` in packages/engine/src/story-pr/prs.ts, the Done poll through `recordMerged` and `finishedPrEntries` in packages/engine/src/worktree/done.ts), so why this row stayed is not known yet: find it.
- #919 (DIPO-589) had no CI: its PR conflicts with main and no checks run on its head. The CI watch reads no reported checks as pending, and pending shows as running.

Change:

- A story PR's row names the story by its DIPO id (`DIPO-589`) in its subject, as the rest of the Floor does.
- Find why a story PR merged through auto-merge kept its CI running row, and fix that path, so a merged story PR shows merged and leaves after the done keep time.
- A story PR with no checks reported on its head does not say CI running: the row says no checks yet (the `unknown` state, which already exists), not running. No contract change.

```dipo
branch: "DIPO-612/background-pr-rows"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a story PR background item: its subject names the story id, not the story key; fails on main"
    - kind: "automated"
      check: "(unit) the path found for #925: a story PR the CI watch saw running, then merged through auto-merge: the item shows merged and is dropped after the done keep time; fails on main"
    - kind: "automated"
      check: "(unit) a story PR with no checks reported on its head: the item does not say CI running; fails on main"
    - kind: "manual"
      check: "the Floor while a story PR merges through auto-merge, and while a story PR conflicts with main with no checks"
      expect: "the rows name DIPO ids; the merged PR shows merged then leaves; the conflicting PR does not say CI running"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A story PR's BACKGROUND row names its story by its DIPO id, not its internal key
- [x] #2 A story PR merged through auto-merge shows merged and leaves after the done keep time, with the cause of the stale row fixed
- [x] #3 A story PR with no checks reported on its head never shows CI running
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-10 14:48 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 109,046 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
