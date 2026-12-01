---
id: DIPO-551
title: >-
  Keep a running box's backlog in step with its branch when dipo merges main
  into the story
status: Refined
assignee: []
created_date: '2026-12-01 09:50'
updated_date: '2026-12-01 09:50'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-4
dependencies: []
references:
  - packages/engine/src/box/collisions.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/run/base-merges.ts
  - packages/engine/src/story-store/protected.ts
  - packages/engine/test/box/collisions.test.ts
priority: high
type: feature
ordinal: 509000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a running box to see the backlog as it is on its story branch after dipo merges main into the story, so that a worker never asks me about stories that exist and a story whose tests read the backlog can pass in its box.

Why (2026-12-01, maintainer): DIPO-535 parked six times in one run and spent about 300k tokens on questions with no answer. Its box was made on 2026-11-30 at 15:32; DIPO-539 to DIPO-549 were filed on main at 18:32 (PR #808). dipo merged main into the story several times, and the branch held every new task file, but the box never got them: a catch-up stages the paths the merge changed outside the story folders only (packages/engine/src/box/collisions.ts, step 2), and the part view keeps the story folders as the start commit holds them (readView in packages/engine/src/box/parts.ts). 535's gap check reads backlog/tasks, so in the box the owners it was told about did not exist, and dipo's verify in the box failed on it (a loop). Any story whose code or tests read the backlog meets the same wall.

Change: a catch-up merge, and the merge of a moved base before a resumed or fix round session (packages/engine/src/run/base-merges.ts), also write into the box the story-folder paths the merge changed (`StoryStore.storyFolders`): added, changed and removed task files of other stories and the Backlog configuration. The story's own task file stays as the box holds it, since dipo's own task-file commits still never reach the box. The part view (readView) then holds the story folders as the box does after that merge, so these files are never counted as the worker's changes. The worker still cannot write the story folders: the protected-file check of a part (protectedKind in packages/engine/src/story-store/protected.ts) is unchanged and keeps refusing a part that changes one, and a symlink the merge writes into a story folder still refuses the catch-up. One mechanism per goal: the rule that leaves the story folders out of a catch-up is replaced, not kept beside the new one.

```dipo
branch: "DIPO-551/box-backlog-follows-merges"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) a catch-up whose base added another story's task file writes it into the box; the box's story folders then equal the merge's, except the story's own task file"
    - kind: "automated"
      check: "(integration) the merge of a moved base before a resumed session writes the same story-folder changes into the box"
    - kind: "automated"
      check: "(unit) after such a merge the next part counts none of those files as the worker's changes"
    - kind: "automated"
      check: "(unit) a part that changes any story-folder path is still refused as protected after the refresh"
    - kind: "automated"
      check: "(unit) a symlink the merge writes into a story folder still refuses the catch-up"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After a catch-up or a base merge before a resumed or fix round session, the box holds the story folders as the merge does, except the story's own task file
- [ ] #2 Files the merge brought into the story folders are never counted as the worker's changes in a part
- [ ] #3 A part that changes a story-folder path is still refused as protected, and a symlink into a story folder still refuses the catch-up
<!-- AC:END -->
