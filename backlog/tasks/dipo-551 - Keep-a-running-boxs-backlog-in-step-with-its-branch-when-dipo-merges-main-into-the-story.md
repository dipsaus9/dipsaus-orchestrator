---
id: DIPO-551
title: >-
  Keep a running box's backlog in step with its branch when dipo merges main
  into the story
status: In Progress
assignee: []
created_date: '2026-12-01 09:50'
updated_date: '2026-12-01 10:30'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-4
dependencies: []
references:
  - packages/engine/src/box/collisions.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/box/lifetime.ts
  - packages/engine/src/run/base-merges.ts
  - packages/engine/src/story-store/protected.ts
  - packages/engine/test/box/collisions.test.ts
modified_files:
  - packages/engine/src/box/collisions.ts
  - packages/engine/src/box/lifetime.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/db/migrations/0021-run-box-view.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/records/index.ts
  - packages/engine/src/records/run-records.ts
  - packages/engine/src/run/base-merges.ts
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/run/resume.ts
  - packages/engine/test/box/collisions.ci.test.ts
  - packages/engine/test/box/collisions.test.ts
  - packages/engine/test/box/lifetime.test.ts
  - packages/engine/test/box/tracker-folder.test.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/db/run-box-view-migration.test.ts
  - packages/engine/test/run/base-merges.test.ts
  - packages/engine/test/run/conflict-resume.test.ts
  - packages/engine/test/run/conflicts.ci.test.ts
priority: high
type: feature
ordinal: 509000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a running box to see the backlog as it is on its story branch after dipo merges main into the story, so that a worker never asks me about stories that exist and a story whose tests read the backlog can pass in its box.

Why (2026-12-01, maintainer): DIPO-535 parked six times in one run and spent about 300k tokens on questions with no answer. Its box was made on 2026-11-30 at 15:32; DIPO-539 to DIPO-549 were filed on main at 18:32 (PR #808). dipo merged main into the story several times, and the branch held every new task file, but the box never got them: a catch-up and the copy of a pending merge (copyPending) write only the paths the merge changed outside the story folders (boxChangesOf in packages/engine/src/box/collisions.ts), and the part view keeps the story folders as the start commit holds them (readViewAt in packages/engine/src/box/parts.ts). 535's gap check reads backlog/tasks, so in the box the owners it was told about did not exist, and dipo's verify in the box failed on it (a loop). Any story whose code or tests read the backlog meets the same wall.

Change: after a merge is copied into the box (a catch-up, or the merge of a moved base before a resumed or fix round session through packages/engine/src/run/base-merges.ts and copyPending), the box's story folders equal the merge's, except the story's own task file. dipo writes the difference between the story folders the box holds now and the merge's (added, changed and removed files, `backlog/config.yml` included), not only this merge's own change, so a box made before this ships also catches up with the task files earlier merges brought. The story's own task file stays as the box holds it: dipo's task-file commits, and a change main makes to this story's task file, never reach the box.

- The view. The story folders of the part view come from a commit the run stores: the last merge copied into the box, set when that copy commits in the box, and the start commit until then. It is stored on the run like `startSha` (a new run column, with its state database migration), so a daemon restart reads the same view, and a merge dipo made but has not copied yet (copyPending) does not count until it is copied. Every place that takes the story folders from the start commit uses it: readView and readViewAt and changedSinceStart in packages/engine/src/box/parts.ts, and deliveredCode in packages/engine/src/box/lifetime.ts, so a rebuilt box holds the same story folders.
- The guard stays. The worker still cannot write the story folders: the protected-file check of a part (protectedKind in packages/engine/src/story-store/protected.ts) is unchanged, and a symlink the merge writes into a story folder still refuses the catch-up.
- The texts. caughtUpText in packages/engine/src/run/base-merges.ts (`The merge changed no file outside the story folders`) and the catch-up notice name the story-folder files the box got, with their goldens.
- One mechanism per goal: the rule that leaves the story folders out of a catch-up is replaced, not kept beside the new one.

```dipo
branch: "DIPO-551/box-backlog-follows-merges"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) a catch-up whose base added another story's task file writes it into the box; the box's story folders then equal the merge's, except the story's own task file"
    - kind: "automated"
      check: "(integration) a box whose branch already holds an earlier merge's task files gets them with the next copied merge, and its next part is not refused"
    - kind: "automated"
      check: "(integration) the merge of a moved base before a resumed session writes the same story-folder changes into the box"
    - kind: "automated"
      check: "(unit) after a copied merge the next part counts none of the story-folder files as the worker's changes; changedSinceStart and a rebuilt box (deliveredCode) use the same view"
    - kind: "automated"
      check: "(unit) after a daemon restart the view is the last copied merge's; a merge not copied yet does not count"
    - kind: "automated"
      check: "(unit) a part that changes any story-folder path is still refused as protected, and a symlink the merge writes into a story folder still refuses the catch-up"
    - kind: "automated"
      check: "(unit) caughtUpText and the catch-up notice name the story-folder files the box got"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After a merge is copied into the box, the box's story folders equal the merge's except the story's own task file, also for a box made before this change
- [x] #2 The part view, changedSinceStart and a rebuilt box take the story folders from the last copied merge, stored on the run so a restart reads the same view
- [x] #3 Files the merge brought into the story folders are never counted as the worker's changes in a part
- [x] #4 A part that changes a story-folder path is still refused as protected, and a symlink into a story folder still refuses the catch-up
- [x] #5 caughtUpText and the catch-up notice name the story-folder files the box got
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 10:20 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 306,658 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
