---
id: DIPO-570
title: A story already done on main can close through its own PR
status: In Progress
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-02 10:46'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - scripts/check-backlog-pr.ts
  - packages/engine/src/backlog/pr/check.ts
  - packages/engine/src/run/verify-commit.ts
  - packages/engine/src/prompts/review.ts
  - packages/engine/src/run/review-launch.ts
  - docs/decisions/0012-story-standard.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0016-ci-release-and-versioning.md
modified_files:
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0016-ci-release-and-versioning.md
  - packages/engine/src/backlog/pr/check.ts
  - packages/engine/src/prompts/contract/review-box.md
  - packages/engine/src/prompts/review.ts
  - packages/engine/src/prompts/task/no-code-change.md
  - packages/engine/src/prompts/templates.ts
  - packages/engine/src/run/reviews.ts
  - packages/engine/test/backlog/pr/story-pr.test.ts
  - packages/engine/test/prompts/golden/system-review-box-reviewer.md
  - packages/engine/test/prompts/review.test.ts
  - packages/engine/test/prompts/task.test.ts
  - packages/engine/test/run/reviews.test.ts
  - scripts/check-backlog-pr.test.ts
  - scripts/check-backlog-pr.ts
priority: high
type: feature
ordinal: 527000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a story whose work is already on main to close through its own PR after review, so that I do not have to drop it by hand after it parks on a check that does not apply.

Why (2026-12-01, maintainer): DIPO-550's worker found every criterion already met on main and changed nothing; dipo opened a PR that changes only the story's task file (packages/engine/src/run/verify-commit.ts commits the In Review status and nothing compares the code tree with the base), CI's changes job classifies by path only and took the light path (.github/workflows/ci.yml), and the 0010 structural check (scripts/check-backlog-pr.ts, packages/engine/src/backlog/pr/check.ts) refused `DIPO-550 moves from Ready to In Review, which a backlog PR may not do (0012)`. The CI cap parked the story and the maintainer dropped it. Old barrier: the structural check refuses any story-lane transition in a planning-lane PR. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- The structural check accepts a story PR's own transitions: the PR's head ref (GITHUB_HEAD_REF, which GitHub Actions sets in every step of a pull_request run) equals the frozen branch in the story's field block on the base, the head repository (pull_request.head.repo.full_name in the event file at GITHUB_EVENT_PATH, also set in every step) is the base repository, the PR changes only that one task file under backlog/tasks, and the transitions are the story-lane rows of 0012 (Ready, In Progress, In Review, Parked, Done). In that file only the status, the park entry of the dipo field block, the Implementation Notes and Final Summary sections and the criteria's check marks may change; every other entry of the field block (branch byte for byte, unknowns, test plan), the Story line and the criteria text may not. When either fact is missing or empty, or the base task has no field block that parses, the script refuses. The pure check (packages/engine/src/backlog/pr/check.ts) gets these as new PrFacts fields, and dipo's own check of planning-lane PRs passes not a story PR. Every other light-path PR keeps the planning-lane rules; this replaces the assumption that every light-path PR is a planning-lane PR.
- ADR 0010 (the structural check reviews backlog-only planning-lane PRs) and ADR 0016 (the light path is for backlog PRs) are rewritten to admit a story PR's own task-only changes, with one Replaced line each. The script reads these from the environment and the event file itself, so the CI workflow does not change and the story stays within what a worker may write (R31).
- At done, dipo compares the story's code tree with the base's; when they are equal it tells the reviewer, in the review task (packages/engine/src/prompts/review.ts, packages/engine/src/run/review-launch.ts), that the story has no code change, so the reviewer checks each criterion on the base. Done still comes only with the merge (0012), after review (0002).

```dipo
branch: "DIPO-570/close-already-done"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a task-only story PR from its frozen branch moving Ready to In Review to Done, or carrying its park, passes the structural check"
    - kind: "automated"
      check: "(unit) old barrier: the same diff from another head ref fails transition, and a planning-lane PR moving a story to In Review still fails"
    - kind: "automated"
      check: "(unit) bypass forms: another task file changed, a fork head, a head ref given with the refs-heads prefix, with a trailing slash, other case or look-alike Unicode, the task moved to completed or archive, or a changed Story line, criterion text or test plan: each is refused"
    - kind: "automated"
      check: "(unit) a missing or empty head ref or head repository, or a base task without a parsable field block, is refused"
    - kind: "automated"
      check: "(unit) a done report whose code tree equals the base's goes to review flagged no code change"
    - kind: "automated"
      check: "(integration) fail closed on the real path: scripts/check-backlog-pr.ts on a fixture git repository refuses a spoofed branch and passes the real one"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The structural check accepts a story PR's own task-only lifecycle changes from its frozen branch and refuses everything else, including missing facts
- [x] #2 Tests cover what the old check caught, the bypass forms and a fail-closed run of the real script
- [x] #3 A done report with no code change reaches the reviewer flagged as such
- [x] #4 ADRs 0010 and 0016 describe the story PR on the light path
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-02 10:29 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 153,209 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
