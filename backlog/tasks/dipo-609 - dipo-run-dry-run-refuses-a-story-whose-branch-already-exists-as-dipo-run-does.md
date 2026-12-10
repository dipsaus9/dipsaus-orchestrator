---
id: DIPO-609
title: >-
  dipo run --dry-run refuses a story whose branch already exists, as dipo run
  does
status: Refined
assignee: []
created_date: '2026-12-10 09:14'
updated_date: '2026-12-10 09:14'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/worktree/claim.ts
  - packages/engine/src/run/work-run.ts
  - packages/contract/src/work.ts
  - packages/cli/src/run-command.ts
priority: medium
type: bug
ordinal: 565000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want `dipo run --dry-run` to refuse a story whose branch already exists the same way `dipo run` does, so that the dry run never says a story would start when the real start will refuse it.

Why (2026-12-10, maintainer): DIPO-607 sat as next up for 16 hours and never started. The real start skipped it as a claim collision: "DIPO-607 was not claimed: the branch DIPO-607/restart-recovery already exists locally and on origin and dipo did not create it" (`collision` in packages/engine/src/worktree/claim.ts). `dipo run --dry-run DIPO-607` said "none refuse the run" and "would start DIPO-607", with the branch it would create. `work.preview` (packages/engine/src/run/work-run.ts, `preview`) runs the precheck and the pickup gate but never the claim's branch check, so the dry run and the real start disagree.

Change:

- The claim's branch check (a branch that exists locally or on the remote and is not this story's released branch, and a released branch missing locally) becomes one read-only function that the claim and `work.preview` both call. The claim keeps storing its skip and notice; the preview only reads, and stores, fetches and creates nothing.
- `work.preview` reports such a story as skipped with the reason `collision` and the same detail text the claim's skip gives, and moves on to the next candidate as `work.run` does. The CLI prints it with the other skips.
- No second copy of the check: the preview calls the same function the claim calls (one mechanism).

```dipo
branch: "DIPO-609/dry-run-collision"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a Ready story whose branch exists locally and on origin and was not created by dipo: work.preview skips it with reason collision and the claim's detail text, and shows the next startable story; fails on main"
    - kind: "automated"
      check: "(unit) the same for a branch that exists only on origin, and for a released branch that is missing locally"
    - kind: "automated"
      check: "(unit) a story whose released branch exists locally: work.preview still shows it as the story it would start"
    - kind: "automated"
      check: "(unit) work.preview of a colliding story stores no claim, skip or notice and creates no branch or worktree"
    - kind: "manual"
      check: "in an office with a Ready story whose branch already exists, run dipo run --dry-run <id>"
      expect: "the dry run says the story is skipped because its branch already exists, with the same text dipo run gives"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 dipo run --dry-run skips a story whose branch exists locally or on the remote and that dipo did not create or release, with the reason and text the real claim gives
- [ ] #2 dipo run --dry-run skips a story whose released branch is missing locally, as the real claim does
- [ ] #3 The claim and the dry run use one branch check; the dry run stores, fetches and creates nothing
<!-- AC:END -->
