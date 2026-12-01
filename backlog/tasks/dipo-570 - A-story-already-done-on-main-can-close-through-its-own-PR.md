---
id: DIPO-570
title: A story already done on main can close through its own PR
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
  - scripts/check-backlog-pr.ts
  - packages/engine/src/backlog/pr/check.ts
  - packages/engine/src/run/verify-commit.ts
  - .github/workflows/ci.yml
  - docs/decisions/0012-story-standard.md
priority: high
type: feature
ordinal: 527000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a story whose work is already on main to close through its own PR after review, so that I do not have to drop it by hand after it parks on a check that does not apply.

Why (2026-12-01, maintainer): DIPO-550's worker found every criterion already met on main and changed nothing; dipo opened a PR that changes only the story's task file (packages/engine/src/run/verify-commit.ts commits the In Review status and nothing compares the code tree with the base), CI's changes job classifies by path only and took the light path (.github/workflows/ci.yml), and the 0010 structural check (scripts/check-backlog-pr.ts, packages/engine/src/backlog/pr/check.ts) refused `DIPO-550 moves from Ready to In Review, which a backlog PR may not do (0012)`. The CI cap parked the story and the maintainer dropped it. Old barrier: the structural check refuses any story-lane transition in a planning-lane PR. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- The structural check accepts a story PR's own transitions: the PR's head ref equals the frozen branch in the story's field block on the base, the head repository is the base repository, the PR changes only that one task file, and the transitions are the story-lane rows of 0012 (Ready to In Progress to In Review to Done). Every other light-path PR keeps the planning-lane rules. This replaces the assumption that every light-path PR is a planning-lane PR.
- At done, dipo compares the story's code tree with the base's; when they are equal it tells the reviewer the story has no code change, so the reviewer checks each criterion on the base. Done still comes only with the merge (0012), after review (0002).

```dipo
branch: "DIPO-570/close-already-done"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a task-only story PR from its frozen branch moving Ready to In Review to Done passes the structural check"
    - kind: "automated"
      check: "(unit) old barrier: the same diff from another head ref fails transition, and a planning-lane PR moving a story to In Review still fails"
    - kind: "automated"
      check: "(unit) bypass forms: a story PR that also changes another task file, comes from a fork, or names a branch that differs from the frozen one only in case or a trailing slash is refused"
    - kind: "automated"
      check: "(unit) a done report whose code tree equals the base's goes to review flagged no code change"
    - kind: "automated"
      check: "(integration) fail closed on the real path: scripts/check-backlog-pr.ts on a fixture git repository refuses a spoofed branch and passes the real one"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The structural check accepts a story PR's own task-only transitions from its frozen branch, and nothing else changes for planning-lane PRs
- [ ] #2 Tests cover what the old check caught, the bypass forms and a fail-closed run of the real script
- [ ] #3 A done report with no code change reaches the reviewer flagged as such
<!-- AC:END -->
