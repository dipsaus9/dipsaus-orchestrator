---
id: DIPO-612
title: >-
  the Floor's background rows name the story by its id and drop a story PR that
  merged
status: Refined
assignee: []
created_date: '2026-12-10 13:49'
updated_date: '2026-12-10 13:49'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/views/background.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/create/runs.ts
  - packages/tui/src/overview.tsx
priority: medium
type: bug
ordinal: 568000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the Floor's BACKGROUND rows to name each story PR's story by its id and to show what its PR is really doing, so that I can trust what the Floor says the office is busy with.

Why (2026-12-10, maintainer, screenshot of the Floor): BACKGROUND listed `PR #919 sto_01M989DJPSBNHTT7SPND7X50A3 · CI running` and `PR #925 sto_01M989DJPSBNHTT7SPND7X50A9 · CI running`.

- The rows show the story's internal key (`sto_…`) where the maintainer knows the story by its id (DIPO-589, DIPO-596): the subject is built from `fact.key` in packages/engine/src/views/background.ts.
- #925 had merged (DIPO-596, through auto-merge after the maintainer's approve) and still showed CI running.
- #919 (DIPO-589) had no CI running: its PR conflicts with main and its run ended on 2026-12-07; the board still held the running state its CI watch had written. The board is a memory cache the CI watch writes (`rememberPr`), so a PR the watch no longer reads keeps its last state.

Change:

- A story PR's row names the story by its id (`DIPO-589`), as the rest of the Floor does; the key stays the row's ref.
- A story PR that merged, by any path dipo records a merge (the auto-merge round, the PR poll, the Done poll), shows as merged and leaves after the done keep time, as the lane's backlog PR does.
- A story PR whose CI the watch no longer reads (its run ended, or the PR conflicts with main and no CI runs on its head) does not say CI running: it shows what the last read of the host says (CI passed, failed, or conflicts with main), or leaves the list when dipo no longer waits on it. Find which producer should clear or update it, from facts, never an estimate.

```dipo
branch: "DIPO-612/background-pr-rows"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a story PR background item: its subject names the story id, not the story key; fails on main"
    - kind: "automated"
      check: "(unit) a story PR the CI watch saw running, then merged through the auto-merge round: the item shows merged and is dropped after the done keep time"
    - kind: "automated"
      check: "(unit) a story PR the CI watch saw running whose run ended with its PR conflicting and no CI on its head: the item no longer says CI running"
    - kind: "manual"
      check: "the Floor while a story PR merges through auto-merge, and while a story PR conflicts with main after its run ended"
      expect: "the rows name DIPO ids; the merged PR shows merged then leaves; the conflicting PR does not say CI running"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A story PR's BACKGROUND row names its story by its DIPO id, not its internal key
- [ ] #2 A story PR that merged by any recorded path shows merged and leaves after the done keep time
- [ ] #3 A story PR whose CI no longer runs or is no longer watched never shows CI running
<!-- AC:END -->
