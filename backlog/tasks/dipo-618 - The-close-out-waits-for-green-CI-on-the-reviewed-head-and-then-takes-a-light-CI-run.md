---
id: DIPO-618
title: >-
  The close-out waits for green CI on the reviewed head and then takes a light
  CI run
status: Parked
assignee: []
created_date: '2026-12-11 10:22'
updated_date: '2026-12-11 14:20'
labels:
  - 'tier:L'
  - 'role:developer'
  - ci-change
milestone: m-7
dependencies:
  - DIPO-617
references:
  - packages/engine/src/merge/stories.ts
  - packages/engine/test/merge/stories.test.ts
  - packages/engine/test/merge/close-out.test.ts
  - scripts/ci-light-path.test.ts
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0016-ci-release-and-versioning.md
type: enhancement
ordinal: 572000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want every story's close-out to wait until CI is green on the reviewed head and then get a light CI run, so that each story runs the full CI once, during its review, instead of twice or only after the review ends.

Kind: improvement (CI and the merge work; this removes a second full run and the wait after review).

Problem: PR #963 (DIPO-616) ran the full CI twice, about 15 minutes apart: once on the reviewed head 36cee2c and once on the close-out commit e943aaf, which changed only its task file. A gate decided by rule runs CI once, but only after the review, because the close-out push cancels the reviewed head's run.

Why it occurs:
- packages/engine/src/merge/stories.ts:456 and :463: only a gate that waits for the maintainer holds the close-out until the reviewed head is green. A gate decided by rule closes out at once (file comment, lines 9-12), and the close-out push cancels the reviewed head's run through cancel-in-progress (lines 35-38).
- In .github/workflows/ci.yml, the changes job (lines 55-67) classifies the PR's whole diff against the base. A close-out that changes only the task file, on top of a code diff, gets the full scope, so every heavy job runs again.

When seen: 2026-12-11, the maintainer, on PR #963.

Why it came to be: ADR 0002 (Replaced, 2026-10-30) dropped waiting for green on the reviewed head because CI then ran in full twice. Nothing ever gave the close-out head a light run.

Change (ci.yml is named here only: R31 refuses a .github/ reference until this story carries the ci-change label of DIPO-617, which the maintainer adds before it runs):
- ci.yml, changes job: a third scope, closeout. It applies only to a pull request whose head has exactly one parent, whose head commit changes only regular .md files under backlog/tasks/ (mode 100644 on both sides), and whose parent has a ci workflow run for a pull_request that finished with success. The parent's run is read with gh api and the job's actions: read permission. Anything it cannot prove (a failed read, a run still in progress, cancelled or failed, or no run) gives full. The checkout depth grows so that the head's parent is present.
- On closeout, checks, test-shards, verify, shellcheck, actionlint, dependency-review and smoke skip by design. ready-gate still runs check-ready-gate.ts, and its structural backlog-PR step stays limited to backlog-only. ci-ok accepts those skips on closeout as it does on backlog-only. The light run applies even when main moved since the parent's run (maintainer's choice, 2026-12-11).
- Engine: every merge gate holds the close-out (and the push and auto-merge after it) until the reviewed head's required checks are green, or no CI ran for a box run's head. A gate decided by rule is still decided and recorded at once, and red checks still go to the CI path's fix round.
- scripts/ci-light-path.test.ts runs the new changes step and ci-ok as written, with a stub gh on PATH.

## What it does not do
- Does not put ci.yml in the references: you add the ci-change label after DIPO-617 merges, before this story runs
- Does not change the light path for backlog-only PRs or the task-only story PR path of DIPO-570
- Does not add [skip ci] to any commit, nor change the conflict merge commits, which still run the full CI
- Does not change the concurrency group or cancel-in-progress
- Does not change the push-to-main run: every job still runs after the merge

## ADR lines that change
- docs/decisions/0002-review-and-testing.md, 1. The loop: "An approval does not wait for that CI when the merge gate is decided by rule: the close-out push replaces the run, and CI runs once, on the close-out head (step 7)." becomes: The close-out waits for that CI to be green on every gate, so the close-out push never cancels it, and the close-out head takes CI's light closeout run (0016).
- docs/decisions/0002-review-and-testing.md, 4. Verify in the box, required checks last: "and a merge gate that waits for the maintainer opens only once they are green on the reviewed head." becomes: and every close-out waits for them to be green on the reviewed head; a merge gate that waits for the maintainer opens only then.
- docs/decisions/0002-review-and-testing.md, 7. The merge gate: "dipo does not wait for the head's checks, unless they are already red or one of them already failed, because GitHub's auto-merge waits for them on the close-out head (section 8), so CI runs once." becomes: dipo does not wait for the head's checks unless they are already red or one already failed, but the close-out does: it is committed only once they are green on the reviewed head, and the close-out head takes the light closeout run (0016).
- docs/decisions/0002-review-and-testing.md, Replaced: new line: - A by-rule close-out that did not wait for the reviewed head's checks, so CI ran once but only after the review (2026-10-30). Replaced by a close-out held until green on the reviewed head and a light closeout run (2026-12-11).
- docs/decisions/0016-ci-release-and-versioning.md, 1. CI (`.github/workflows/ci.yml`): new line: **A story's close-out takes the closeout path.** A PR head with one parent that changes only .md files under backlog/tasks/, on a parent whose ci run passed, skips the heavy jobs; ready-gate runs and ci-ok passes. Anything unproven is full.
- docs/decisions/0016-ci-release-and-versioning.md, Replaced: new line: - The full CI on a story's close-out commit, which changes only its task file (2026-10-24). Replaced by the closeout path on a parent whose CI passed (2026-12-11).

## Risks and choices
- guard-loosened: The close-out head merges on checks run against main as it was at the reviewed head's run, even if main moved since (your choice); only main's own CI after the merge catches a clash
- guard-loosened: The heavy jobs skip on a head whose code CI tested only on its parent; the proof rests on the GitHub runs API, and anything unproven runs full
- other: A by-rule story now waits on stuck CI as maintainer gates already do: the ci.stuck notice is its only signal
- other: Without the ci-change label, the ci.yml part is refused and the story parks scope-violation, so it fails safe but stops
- tier: Tier L: a workflow scope with an API proof, a gate change and two ADRs; if the CI tests need a new gh stub harness, it grows

```dipo
branch: "DIPO-618/close-out-waits-green-ci-reviewed-head"
unknowns:
  - q: "Do you accept the new closeout skip path in ci.yml? On a closeout run, the heavy required jobs (checks, test-shards, verify, shellcheck, actionlint, dependency-review, smoke) skip and ci-ok passes. Criteria #1 to #3 of this story ask for exactly that. The reviewer blocked it because it treats any new skip path for required jobs as weakening CI unless you accept it explicitly. If you accept, the delivered change stands as it is."
    status: "resolved"
    answer: "Yes accept"
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) ci-light-path: the changes step on a temp repo whose head commit changes only backlog/tasks/x.md on a parent with a stubbed successful ci run gives closeout"
    - kind: "automated"
      check: "(unit) ci-light-path: the changes step gives full for a merge-commit head, a head that also changes a .ts file, a mode change, and a parent whose stubbed run is failed, cancelled, in progress, absent or whose read fails"
    - kind: "automated"
      check: "(unit) ci-light-path: ci-ok passes a closeout run with the heavy jobs skipped, fails a full run with one skipped, and the structural step's condition stays backlog-only"
    - kind: "automated"
      check: "(unit) stories: a gate decided by rule with checks pending, stuck, green on another head or not watched records the gate but commits no close-out and arms nothing"
    - kind: "automated"
      check: "(unit) stories: once the reviewed head turns green, the next tick commits the close-out and arms auto-merge for the close-out head, for a by-rule gate and an approved maintainer gate"
    - kind: "automated"
      check: "(unit) stories: red checks on the reviewed head still open no gate and leave the round to the CI path"
    - kind: "manual"
      check: "After the merge, a rebuilt dipo and a daemon restart, let a small story with no ADR change run through review and merge, and watch its PR's CI runs"
      expect: "The reviewed head runs the full CI once during the review. The close-out commit's run has scope closeout, skips the heavy jobs, and ci-ok turns green within minutes"
park:
  reason: "ambiguous-spec"
  from: "In Progress"
  note: "The reviewer has now blocked four rounds on .github/workflows/ci.yml:170. The finding is that the closeout scope skips the heavy jobs, and that ci-ok accepts those skips, so the close-out head's merge with the current main is never fully tested. That is exactly what criteria #1 and #3 ask for. The story also records it twice as your choice from 2026-12-11: the light run applies even when main moved, and the guard-loosened risk line says only main's own CI after the merge catches a clash. The reviewer says only you can clear the finding, because the review has no recorded answer from you. Do you confirm that the close-out head may merge on the closeout scope's skipped heavy jobs, even when main moved since the reviewed head's run? If you want the light run limited to close-outs whose base has not moved since the parent's run, say so and I will add that condition."
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The changes job gives scope closeout for a pull request whose head has one parent, whose head commit changes only regular .md files under backlog/tasks/ with no mode change, and whose parent has a successful pull_request run of the ci workflow
- [x] #2 The changes job gives full when the head is a merge commit, changes any other path or a file mode, the parent has no ci run, its run failed, was cancelled or is still running, or the read of the runs fails
- [x] #3 On a closeout run, checks, test-shards, verify, shellcheck, actionlint, dependency-review and smoke skip, ready-gate runs the Ready gate without the structural backlog-PR step, and ci-ok passes; a job skipped on a full run still fails ci-ok
- [x] #4 A push to main and a pull request with any code change still run every job
- [x] #5 A merge gate decided by rule is still decided and recorded at once, but no close-out is committed and auto-merge stays off while the reviewed head's checks are pending, stuck or not yet watched
- [x] #6 Once the reviewed head's required checks are green, or no CI ran for a box run's head, the next round commits the close-out, pushes it and turns auto-merge on for the close-out head, for gates by rule and gates the maintainer approved alike
- [x] #7 Red checks on the reviewed head still hold the gate and go to the CI path's fix round, as before
- [x] #8 ADR 0002 and ADR 0016 describe the held close-out and the closeout scope, as the ADR lines of this story say
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-11 12:25 UTC: ambiguous-spec
- Detail: Do you accept the new closeout skip path in ci.yml? On a closeout run, the heavy required jobs (checks, test-shards, verify, shellcheck, actionlint, dependency-review, smoke) skip and ci-ok passes. C…
- Run: run_01M9JFW05S1Z4NV2Q2ECMPFT47
- Criteria met: 8 of 8 (as the worker reported them)
- Loops: 0 of 8; CI attempts: 0 of 2
- Review rounds: 1, failed 1 of 3
- Budget used: 225,752 of 2,000,000 tokens; 85 of 300 turns; 10 of 180 minutes
- Last good commit: bb6931dff72b56822d9baba977a9def55d0f5e1e

Resumed 2026-12-11 12:25 UTC; grants: none; note: Yes accept

Parked 2026-12-11 12:56 UTC: worker-failed
- Detail: plan limit (no reset time given)
- Run: run_01M9JFW05S1Z4NV2Q2ECMPFT47
- Criteria met: 8 of 8 (as the worker reported them)
- Loops: 1 of 8; CI attempts: 0 of 2
- Review rounds: 2, failed 2 of 3
- Budget used: 351,611 of 2,000,000 tokens; 110 of 300 turns; 29 of 180 minutes
- Last good commit: 488f7323310702204c50f1feeba08334e758ff9d

Resumed 2026-12-11 13:56 UTC; grants: none; note: none

Parked 2026-12-11 14:00 UTC: review-blocked
- Detail: Review round 3 at c9cfc60 was blocked, the 3 of 3 failed rounds the review allows:
- Run: run_01M9JFW05S1Z4NV2Q2ECMPFT47
- Criteria met: 8 of 8 (as the worker reported them)
- Loops: 1 of 8; CI attempts: 0 of 2
- Review rounds: 3, failed 3 of 3
- Budget used: 419,538 of 2,000,000 tokens; 123 of 300 turns; 33 of 180 minutes
- Last good commit: c9cfc604b34f71ebc050fdf2cb13b854e605e26a

Resumed 2026-12-11 14:17 UTC; grants: +1 review round; note: Tokens are here again

Parked 2026-12-11 14:20 UTC: ambiguous-spec
- Detail: The reviewer has now blocked four rounds on .github/workflows/ci.yml:170. The finding is that the closeout scope skips the heavy jobs, and that ci-ok accepts those skips, so the close-out head's merg…
- Run: run_01M9JFW05S1Z4NV2Q2ECMPFT47
- Criteria met: 8 of 8 (as the worker reported them)
- Loops: 1 of 8; CI attempts: 0 of 2
- Review rounds: 3, failed 3 of 4
- Budget used: 450,852 of 2,000,000 tokens; 126 of 300 turns; 34 of 180 minutes
- Last good commit: 1f64dd45bf2679b9c731ad3851a3574eb689995b
<!-- SECTION:NOTES:END -->
