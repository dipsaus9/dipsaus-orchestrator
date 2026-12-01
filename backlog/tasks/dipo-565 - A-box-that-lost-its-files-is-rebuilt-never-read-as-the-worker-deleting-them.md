---
id: DIPO-565
title: 'A box that lost its files is rebuilt, never read as the worker deleting them'
status: Refined
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 15:14'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - packages/engine/src/box/workers.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/box/lifetime.ts
  - packages/engine/src/run/box-runs.ts
  - packages/engine/src/run/resume.ts
priority: high
type: feature
ordinal: 522000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to notice when a story's box no longer holds its files and rebuild it, so that a lost box never parks a finished story as a scope violation I cannot resume.

Why (2026-12-01, maintainer): DIPO-547's resume took a part from its box and found every protected file changed (all of .dipo/, .github/, bunfig.toml and the backlog, capped at 50 paths), parking scope-violation, which only a discard ends; the branch was intact and the box no longer held its working files. BoxWorkers.has (packages/engine/src/box/workers.ts) counts a box as present when its record is not finished and the backend lists its name; boxPartOf (packages/engine/src/run/box-runs.ts) then takes a part, the part archive of an empty /work exits 0 with no files, and comparePart (packages/engine/src/box/parts.ts) reads every missing path as deleted, so protectedHits hits. BoxLifetime.ensure (packages/engine/src/box/lifetime.ts) trusts the same name-only check, and the catch-up runs before it (packages/engine/src/run/resume.ts). Old barrier: the part's protected-file check refuses a worker's change to a protected path. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- BoxWorkers.has is the one presence check and checks what the box holds: the box record stores the box repository's start commit at creation, and has returns ready only when the box is listed and an exec in /work shows a .git whose HEAD descends from that commit; otherwise it returns gone. boxPartOf then takes nothing, and ensure rebuilds the box from the delivered parts and tells the maintainer with boxRebuiltText. This replaces the name-only listing for both callers.
- The part's protected-file check is unchanged: a worker that deletes or changes a protected file in a box that still holds its repository parks scope-violation as today.

```dipo
branch: "DIPO-565/lost-box-rebuilt"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a box listed by name whose /work is empty counts as gone: resume rebuilds it from the delivered parts, tells the maintainer and parks nothing"
    - kind: "automated"
      check: "(unit) a part from a box that lost its repository is never read as deletions of protected files"
    - kind: "automated"
      check: "(unit) old barrier: a worker that deletes or changes one protected file in a box that holds its repository still parks scope-violation"
    - kind: "automated"
      check: "(unit) bypass forms: a worker that deletes /work/.git, empties /work, or replaces .git with a symlink or a file gets no commit and no push; at most its undelivered work is lost"
    - kind: "automated"
      check: "(integration) fail closed on the real path: a real box stopped and started keeps its files and counts as ready, and one whose /work is removed counts as gone (*.ci.test.ts)"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A box counts as present only when it is listed and its /work holds a repository descending from its start commit
- [ ] #2 A box that lost its files is rebuilt from the delivered parts and the maintainer is told; nothing parks
- [ ] #3 Old barrier kept: a worker's change to a protected file still parks scope-violation, with tests for the bypass forms
- [ ] #4 A fail-closed test against a real box
<!-- AC:END -->
