---
id: DIPO-565
title: 'A box that lost its files is rebuilt, never read as the worker deleting them'
status: Done
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 20:32'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-1
dependencies:
  - DIPO-564
references:
  - packages/engine/src/box/workers.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/box/lifetime.ts
  - packages/engine/src/run/box-runs.ts
  - packages/engine/src/run/resume.ts
modified_files:
  - packages/engine/src/box/box-git.ts
  - packages/engine/src/box/content.ts
  - packages/engine/src/box/index.ts
  - packages/engine/src/box/lifetime.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/run/box-runs.ts
  - packages/engine/test/box/content.box.test.ts
  - packages/engine/test/box/content.ci.test.ts
  - packages/engine/test/box/content.test.ts
  - packages/engine/test/box/lifetime.test.ts
  - packages/engine/test/create/box-runs.test.ts
  - packages/engine/test/run/parts-commit.test.ts
  - packages/engine/test/run/reattach.test.ts
  - packages/engine/test/run/start.test.ts
priority: high
type: feature
ordinal: 522000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to notice when a story's box no longer holds its files and rebuild it, so that a lost box never parks a finished story as a scope violation I cannot resume.

Why (2026-12-01, maintainer): DIPO-547's resume took a part from its box and found every protected file changed (all of .dipo/, .github/, bunfig.toml and the backlog, capped at 50 paths), parking scope-violation, which only a discard ends; the branch was intact and the box no longer held its working files. BoxWorkers.has (packages/engine/src/box/workers.ts) counts a box as present when its record is not finished and the backend lists its name; boxPartOf (packages/engine/src/run/box-runs.ts) then takes a part, the part archive of an empty /work exits 0 with no files, and comparePart (packages/engine/src/box/parts.ts) reads every missing path as deleted, so protectedHits hits. BoxLifetime.ensure (packages/engine/src/box/lifetime.ts) trusts the same name-only check, and the catch-up runs before it (packages/engine/src/run/resume.ts). It depends on DIPO-564 only because both change packages/engine/src/run/resume.ts. Why DIPO-547's /work was empty is unknown; no dipo code empties /work in a box it keeps. Old barrier: the part's protected-file check refuses a worker's change to a protected path. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- A content check runs right after a box is awake and before any part is taken from it (boxPartOf in packages/engine/src/run/box-runs.ts, the parts taken before a session, at done and at the end in packages/engine/src/box/parts.ts) and after resume wakes the box (the awake call before a session; BoxLifetime.ensure itself does not wake one): dipo reads files through the box backend, never running git in the worker's repository, and checks that /work and /work/.git are real directories, that HEAD resolves to a full commit id (through the ref file or packed-refs), and that the box repository's start commit is still in the repository, as a loose object or listed in a pack index. A packed repository (after git gc) passes. Ancestry is not walked: the protected-file check of the part still judges what the worker changed. That commit is stored on the box record by a second write after initBoxRepository (packages/engine/src/box/workers.ts). BoxWorkers.has keeps listing by name.
- A box that fails the check is gone: no part is taken, ensure rebuilds it from the delivered parts, and boxRebuiltText says why: gone from the backend, or listed with a missing or foreign repository. A box record made before this change has no start commit and passes when /work/.git/HEAD exists. If the check itself fails (the exec errors or times out) dipo does not rebuild: it fails like ensure's `dipo could not see the run's box`, so undelivered work is never thrown away on a glitch.
- The part's protected-file check is unchanged: a worker that deletes or changes a protected file in a box that passes the check parks scope-violation as today.

```dipo
branch: "DIPO-565/lost-box-rebuilt"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a box listed by name whose /work is empty counts as gone: resume rebuilds it from the delivered parts, says why, and parks nothing"
    - kind: "automated"
      check: "(unit) a box whose check exec errors or times out is not rebuilt and the run fails as dipo could not see the run's box"
    - kind: "automated"
      check: "(unit) old barrier: a worker that deletes or changes one protected file in a box that passes the check still parks scope-violation, also when it forged a .git whose HEAD descends from the start commit"
    - kind: "automated"
      check: "(unit) bypass forms: /work/.git deleted, replaced by a gitfile, a symlink or a plain file, /work emptied or replaced by a symlink: the box counts as gone, gets no commit and no push, and boxRebuiltText names the cause"
    - kind: "automated"
      check: "(unit) a box record without a start commit passes when /work/.git/HEAD exists"
    - kind: "automated"
      check: "(unit) a repository after git gc, with packed objects and packed refs, passes the check"
    - kind: "automated"
      check: "(integration) fail closed on the real path: a real box stopped and started passes the check, and one whose /work is removed counts as gone (*.ci.test.ts)"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Before any part is taken, a box must hold a real /work/.git whose HEAD resolves and which still holds its stored start commit, loose or packed, read without running git
- [x] #2 A box that fails is rebuilt from the delivered parts and the maintainer is told why; a check that cannot run rebuilds nothing
- [x] #3 Old barrier kept: a worker's change to a protected file still parks scope-violation, with tests for the bypass forms
- [x] #4 A fail-closed test against a real box
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 20:32 UTC
- Criteria met: 3 of 4, 1 shown by CI (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 202,977 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
