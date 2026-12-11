---
id: DIPO-609
title: >-
  dipo run --dry-run refuses a story whose branch already exists, as dipo run
  does
status: Done
assignee: []
created_date: '2026-12-10 09:14'
updated_date: '2026-12-11 10:38'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/worktree/claim.ts
  - packages/engine/src/worktree/feature.ts
  - packages/engine/src/run/work-run.ts
  - packages/contract/src/work.ts
  - packages/cli/src/run-command.ts
modified_files:
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/worktree/claim.ts
  - packages/engine/src/worktree/feature.ts
  - packages/engine/src/worktree/index.ts
  - packages/engine/test/run/start.test.ts
  - packages/engine/test/run/work-run.test.ts
  - packages/engine/test/worktree/claim-branch-check.test.ts
priority: medium
type: bug
ordinal: 565000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the dry run of dipo run to tell me when the story it shows will be refused because its branch already exists, so that the dry run never says a story would start when the real start will refuse it.

Why (2026-12-10, maintainer): DIPO-607 sat as next up for 16 hours and never started. The real start skipped it as a claim collision: "DIPO-607 was not claimed: the branch DIPO-607/restart-recovery already exists locally and on origin and dipo did not create it" (`collision` in packages/engine/src/worktree/claim.ts). `dipo run --dry-run DIPO-607` said "none refuse the run" and "would start DIPO-607", with the branch it would create. `work.preview` (packages/engine/src/run/work-run.ts, `preview`) runs the precheck and the pickup gate but never the claim's branch check, so the dry run and the real start disagree.

`work.run` decides which story to start from the base without a branch check (DIPO-456: it answers at once); the collision shows up only later, in the claim, and ends that start without trying another story. The dry run must show that same outcome, not a better one: it keeps the story `work.run` would choose and reports the collision as that story's problem.

Change:

- The detection part of the claim's `collision` (a branch that exists locally or on the remote and is not this story's released branch, and a released branch missing locally) becomes one read-only function that returns the refusal text or null. The claim wraps it and keeps storing its skip and notice (`skip`); the dry run only reads.
- The claims gain a read method for that check, wired in packages/engine/src/worktree/feature.ts, and `work.preview` calls it for the story it would start. When the check finds a collision, the preview keeps that story, still shows its launch, and sets `problem` to the claim's text; `dipo run --dry-run` prints it.
- Cost: the check reads the remote heads with `git ls-remote` (a network call, up to the external step timeout, run in the office's git queue, so it can wait behind a fetch or a claim) and the claim records in the database. It fetches, stores and creates nothing. When `ls-remote` fails, the preview sets `problem` to say the branch could not be checked on the remote and why, and still answers; it never fails the whole dry run.
- No second copy of the check: the claim and the preview call the same function (one mechanism).

Out of scope: next up (packages/engine/src/run/next-up.ts) still offers a story whose branch already exists; that is a separate story if the maintainer wants it.

```dipo
branch: "DIPO-609/dry-run-collision"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a Ready story whose branch exists locally and on origin and was not created by dipo: work.preview shows it as the story a run would choose, with problem set to the text the real claim gives for it; fails on main"
    - kind: "automated"
      check: "(unit) the same for a branch that exists only on origin, and for a released branch that is missing locally"
    - kind: "automated"
      check: "(unit) a story whose released branch exists locally, and a story whose branch does not exist: work.preview shows it with no problem"
    - kind: "automated"
      check: "(unit) git ls-remote fails during work.preview: the preview still answers, with a problem that says the branch could not be checked on the remote"
    - kind: "automated"
      check: "(unit) work.preview of a colliding story stores no claim, skip or notice and creates no branch or worktree"
    - kind: "automated"
      check: "(unit) the claim and work.preview get the same text for the same colliding branch from the shared check"
    - kind: "manual"
      check: "in an office with a Ready story whose branch already exists, run dipo run --dry-run <id>"
      expect: "the dry run shows that story with the same refusal text dipo run gives for it"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 dipo run --dry-run shows the story a run would choose with the real claim's refusal text as its problem when that story's branch exists locally or on the remote and dipo did not create or release it
- [x] #2 dipo run --dry-run shows the same problem for a story whose released branch is missing locally, as the real claim does
- [x] #3 A failed git ls-remote leaves the dry run answering, with a problem that says the branch could not be checked
- [x] #4 The claim and the dry run use one branch check; the dry run fetches, stores and creates nothing
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 10:38 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 63,499 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
