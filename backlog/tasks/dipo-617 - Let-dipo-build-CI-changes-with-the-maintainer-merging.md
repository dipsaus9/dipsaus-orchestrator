---
id: DIPO-617
title: >-
  A story labelled ci-change may write the CI workflows, with the maintainer
  merging
status: Done
assignee: []
created_date: '2026-11-26 10:04'
updated_date: '2026-12-11 10:39'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - packages/engine/src/story-store/protected.ts
  - packages/engine/src/gate/rules.ts
  - packages/engine/src/story-store/fields/labels.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/box/collisions.ts
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/merge/story-git.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/prompts/contract/review-box.md
  - packages/engine/test/prompts/golden/system-review-box-reviewer.md
  - packages/engine/test/box/parts.test.ts
  - packages/engine/test/box/collisions.test.ts
  - packages/engine/test/gate/pickup-protected.test.ts
  - packages/engine/test/backlog/fields.test.ts
  - scripts/check-ready-gate.test.ts
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0012-story-standard.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0002-review-and-testing.md
modified_files:
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0012-story-standard.md
  - packages/engine/src/box/collisions.ts
  - packages/engine/src/box/parts.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/db/migrations/0029-run-ci-change.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/gate/rules.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/merge/story-git.ts
  - packages/engine/src/prompts/contract/review-box.md
  - packages/engine/src/records/run-records.ts
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/story-store/fields/labels.ts
  - packages/engine/src/story-store/index.ts
  - packages/engine/src/story-store/protected.ts
  - packages/engine/test/backlog/fields.test.ts
  - packages/engine/test/box/collisions.test.ts
  - packages/engine/test/box/parts.test.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/gate/pickup-protected.test.ts
  - packages/engine/test/merge/commands.test.ts
  - packages/engine/test/merge/release-path.test.ts
  - packages/engine/test/prompts/golden/system-review-box-reviewer.md
  - packages/engine/test/prompts/review.test.ts
  - packages/engine/test/run/parts-commit.test.ts
  - packages/engine/test/run/start.test.ts
  - scripts/check-ready-gate.test.ts
type: feature
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to build a story I label as a CI change, with its workflow files opened in the protected-path guard for that story alone and its pull request still ending at my own merge, so that CI work needs no builder while the reviewer and I stay the judges of a changed workflow.

Kind: feature (nothing lets dipo write a workflow today).

Problem: every CI story, such as the close-out light run, needs a builder or the maintainer. dipo refuses any path under .github/ for every story, and a Ready story naming ci.yml turns the CI Ready check red for every PR (DRAFT-32).

Why it occurs: one check, protectedKind, returns ci for any .github/ path (packages/engine/src/story-store/protected.ts:58). Four guards use it: the part scan refuses the part and parks scope-violation (box/parts.ts:464, :1803); the catch-up plan marks a conflict there unwritable and parks conflict (box/collisions.ts:906-908); R31 refuses the story at pickup (gate/rules.ts:345-355); and scripts/check-ready-gate.ts:191 runs the pickup mode, R31 included, on every Ready story.

When seen: 2026-11-26, the maintainer's quick idea (DRAFT-33). On 2026-12-11 the maintainer chose to build it first, before the CI close-out story.

Why it came to be: ADR 0008 section 5 lists CI workflows among the protected files with no opt-in, because a worker that edits ci.yml is judged by its own edited file on its PR.

Change (the maintainer's choices, 2026-12-11):
- A new reserved flag label, ci-change, next to test-before-merge (story-store/fields/labels.ts:11). Only the maintainer sets it; a worker cannot, since the task file is protected.
- For a story with the label, every file under .github/workflows/, release.yml included, is not protected. CODEOWNERS and every other path under .github/ stay protected for every story, as do the other kinds.
- The run carries the flag from the story's labels at claim, as it carries roleKind (create/runs.ts:346). The part scan, the catch-up plan (run/conflicts.ts, merge/story-git.ts) and R31 ask protectedKind with it. A run or plan without the flag keeps the workflows protected (fail-closed).
- The reviewer's contract (prompts/contract/review-box.md) makes a workflow change that removes, skips or weakens a job, a step, a trigger or the required ci-ok check a blocking correctness finding. Examples: continue-on-error, an if that never holds, a dropped test step, a narrowed paths filter. A removal is quoted at the nearest changed line of the head, such as the needs list of ci-ok.
- The merge stays a hand merge: CODEOWNERS gives /.github/ to the maintainer, and the gate never approves or merges such a PR (ADR 0002 section 7, ADR 0016 line 65). Unchanged, held by a test.

## What it does not do
- Does not open .github/CODEOWNERS or any path under .github/ outside workflows/
- Does not add a guard workflow from main (pull_request_target): the maintainer chose the reviewer and the hand merge as the judges
- Does not let a fix carry a workflow reference: fix limit 3 still refuses it, as CODEOWNERS owns .github/
- Does not let a planning proposal set the ci-change label: the maintainer adds it by hand
- Does not build the CI close-out light run: that story follows and depends on this one
- Does not change the merge gate: a CODEOWNERS path already waits for the hand merge

## ADR lines that change
- docs/decisions/0008-worker-adapter.md, 5. Delivery in parts: "**Protected files:** the story's task file, CI workflows, dipo's configuration" becomes: **Protected files:** the story's task file, CI configuration (.github/; for a story labelled ci-change, all but .github/workflows/), dipo's configuration
- docs/decisions/0012-story-standard.md, The gate's rules, R31: "| R31 | (pickup only) No reference names a path the box protects (`protectedKind`, the check the scope-violation park uses), except a link." becomes: | R31 | (pickup only) No reference names a path the box protects (`protectedKind`, the check the scope-violation park uses), except a link, and a file under .github/workflows/ for a story labelled ci-change.
- docs/decisions/0012-story-standard.md, Fields: new line: | F19 | CI change | The story may write .github/workflows/ (0008); set only by the maintainer; its PR still ends at the maintainer's hand merge (0002) | Optional | Label ci-change |
- docs/decisions/0010-backlog-and-git-integration.md, Labels: "tier `tier:S|M|L`, role `role:<name>`, the flag `test-before-merge`, and `slice:<name>`" becomes: tier `tier:S|M|L`, role `role:<name>`, the flags `test-before-merge` and `ci-change`, and `slice:<name>`
- docs/decisions/0002-review-and-testing.md, 6. Conflicts: "A conflict in another protected path (`backlog/`, `.dipo/`, `.github/`, the Claude settings) parks the story `conflict` at once, naming the paths." becomes: A conflict in another protected path (`backlog/`, `.dipo/`, `.github/`, the Claude settings) parks the story `conflict` at once, naming the paths; for a story labelled ci-change a conflict under .github/workflows/ goes to the developer.
- docs/decisions/0002-review-and-testing.md, 3. The reviewer: new line: - **Workflow changes.** A change that removes, skips or weakens a workflow job, step, trigger or required check is a blocking correctness finding, quoted at the nearest changed line of the head.

## Risks and choices
- guard-loosened: A ci-change story's worker may write any workflow, release.yml included; the reviewer and your hand merge are the only stops before main
- guard-loosened: A changed workflow runs on GitHub when dipo pushes, before any merge. Release secrets sit in main-only environments (docs/release.md:28, :34); repository secrets and the GITHUB_TOKEN do not
- other: The reviewer is a model reading the diff. A subtle weakening, or a deleted workflow file with no line left to quote, can pass it, and no check from main catches it
- tier: Tier L: the flag must reach four guards, the run record and the catch-up callers. If the run record needs a migration, it may grow

```dipo
branch: "DIPO-617/story-labelled-ci-change-may-write-ci"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) protectedKind with the ci-change flag returns null for .github/workflows/ci.yml and release.yml, and ci for .github/CODEOWNERS and .github/dependabot.yml; without the flag it returns ci for all four"
    - kind: "automated"
      check: "(unit) bypass forms with the flag: .github/workflows/../CODEOWNERS, a case fold and a fullwidth look-alike of .github/CODEOWNERS, and a link hit under .github/workflows/ stay protected"
    - kind: "automated"
      check: "(unit) R31 at pickup passes a ci-change story naming .github/workflows/ci.yml and fails one without the label, and the CI Ready check passes the first"
    - kind: "automated"
      check: "(integration) fail-closed on the real path: a part changing ci.yml delivered for a run with no flag is refused and parks scope-violation, and for a run with the flag it is taken"
    - kind: "automated"
      check: "(unit) the catch-up plan of a ci-change story with a conflict in ci.yml returns a merge with the conflict for the developer, and for a story without the label returns unwritable"
    - kind: "automated"
      check: "(unit) readLabels reads ci-change as the reserved flag, not as an other label"
    - kind: "automated"
      check: "(unit) the reviewer golden holds the blocking rule for a weakened or removed workflow job, step, trigger or required check"
    - kind: "automated"
      check: "(unit) the merge gate of a ci-change story's PR that changes a workflow file waits for a hand merge and dipo approve refuses it"
    - kind: "manual"
      check: "After the merge and a rebuilt dipo, label a small story that edits a comment in ci.yml with ci-change, set it Ready and let it run"
      expect: "The story runs and its PR opens with the ci.yml change, no scope-violation park, CI green, and the PR waits for your hand merge"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A story labelled ci-change has a part that adds, changes or deletes a file under .github/workflows/, release.yml included, taken by the part scan, and R31 at pickup and the CI Ready check pass a reference to such a file
- [x] #2 The old barrier still catches the rest: for a ci-change story, .github/CODEOWNERS, any other path under .github/ and every other protected kind still refuse the part and fail R31, and a story without the label is refused for every .github/ path as before
- [x] #3 Bypass forms stay refused for a ci-change story: a path that leaves .github/workflows/ through dot-dot segments, a case or look-alike fold naming CODEOWNERS, and a link hit are still protected
- [x] #4 Fail-closed on the real path: a part delivered through the parts delivery for a run whose flag is absent or unreadable is refused for a workflow file and the story parks scope-violation
- [x] #5 A merge from the base that conflicts in a workflow file goes to the developer of a ci-change story as a conflict hand-off, and still parks any other story conflict
- [x] #6 ci-change is a reserved label read by readLabels, and the label grammar accepts it
- [x] #7 The reviewer's contract makes a removed, skipped or weakened workflow job, step, trigger or required check a blocking correctness finding, and the reviewer golden holds that text
- [x] #8 A ci-change story's PR that changes a workflow file still waits for the maintainer's hand merge: dipo approve refuses it and dipo never merges it
- [x] #9 ADR 0008, 0012, 0010 and 0002 describe the ci-change label and what it opens, as the ADR lines below say
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 10:39 UTC
- Criteria met: 9 of 9 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 255,133 of 2,000,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
