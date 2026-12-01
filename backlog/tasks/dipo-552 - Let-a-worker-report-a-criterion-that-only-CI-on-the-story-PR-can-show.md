---
id: DIPO-552
title: Let a worker report a criterion that only CI on the story PR can show
status: Done
assignee: []
created_date: '2026-12-01 09:50'
updated_date: '2026-12-01 10:58'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-4
dependencies: []
references:
  - packages/engine/src/workers/claude-cli/report-schema.ts
  - packages/engine/src/workers/claude-cli/result.ts
  - packages/engine/src/workers/types.ts
  - packages/engine/src/run/report-data.ts
  - packages/engine/src/run/verify-commit.ts
  - packages/engine/src/merge/close-out.ts
  - packages/engine/src/merge/story-git.ts
  - packages/engine/src/prompts/contract/implement-box.md
  - packages/engine/src/prompts/contract/review-box.md
  - packages/engine/src/prompts/review.ts
  - packages/engine/src/prompts/handoff.ts
  - packages/engine/src/records/criteria.ts
  - packages/engine/src/records/summary.ts
  - packages/engine/src/views/work.ts
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0014-worker-prompt-assembly.md
modified_files:
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/src/db/migrations/0022-criteria-ci.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/ingest/ingestor.ts
  - packages/engine/src/merge/close-out.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/merge/story-git.ts
  - packages/engine/src/prompts/contract/implement-box.md
  - packages/engine/src/prompts/contract/kind/code.md
  - packages/engine/src/prompts/contract/review-box.md
  - packages/engine/src/prompts/handoff.ts
  - packages/engine/src/prompts/review.ts
  - packages/engine/src/prompts/task/review-worker-report.md
  - packages/engine/src/records/criteria.ts
  - packages/engine/src/records/run-records.ts
  - packages/engine/src/records/summary.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/report-data.ts
  - packages/engine/src/run/reviews.ts
  - packages/engine/src/run/verify-commit.ts
  - packages/engine/src/views/work.ts
  - packages/engine/src/workers/claude-cli/report-schema.ts
  - packages/engine/src/workers/types.ts
  - packages/engine/test/box/door.test.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/engine/loop-office.ts
  - packages/engine/test/host/fixtures/queue-worker.ts
  - packages/engine/test/prompts/golden/system-implement-box-code.md
  - packages/engine/test/prompts/golden/system-implement-box-design.md
  - packages/engine/test/prompts/golden/system-implement-box-developer.md
  - packages/engine/test/prompts/golden/system-implement-box-docs.md
  - packages/engine/test/prompts/golden/system-review-box-reviewer.md
  - packages/engine/test/prompts/review.test.ts
  - packages/engine/test/prompts/store.test.ts
  - packages/engine/test/prompts/system.test.ts
  - packages/engine/test/prompts/task.test.ts
  - packages/engine/test/records/summary.test.ts
  - packages/engine/test/run/control.test.ts
  - packages/engine/test/run/criteria-progress.test.ts
  - packages/engine/test/run/report-data.test.ts
  - packages/engine/test/run/steer-delivery.test.ts
  - packages/engine/test/run/verify-in-box.test.ts
  - packages/engine/test/run/work-run.test.ts
  - packages/engine/test/run/wrap-up.test.ts
  - packages/engine/test/story-store/fake-store.test.ts
  - packages/engine/test/workers/interpret.test.ts
  - packages/engine/test/workers/report-schema.test.ts
  - packages/engine/test/workers/result.test.ts
  - packages/engine/test/workers/scripts.ts
  - packages/tui/src/overview.test.tsx
  - packages/tui/src/overview.tsx
priority: high
type: feature
ordinal: 510000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a worker to report a criterion or a test-plan entry that only CI on the story PR can show as shown by CI, so that a finished story hands its PR instead of parking with a question nobody can answer.

Why (2026-12-01, maintainer): DIPO-535 moved its real-data check to a CI-only test (*.ci.test.ts) on my answer, so its criterion 4 could be shown only by CI on the PR. The worker report knows only met true or false per criterion (WorkerReportSchema in packages/engine/src/workers/claude-cli/report-schema.ts), and the contract tells the worker to report done only when every criterion is met (packages/engine/src/prompts/contract/implement-box.md). So the worker reported blocked, every blocked report parks ambiguous-spec (packages/engine/src/workers/claude-cli/result.ts), and it parked twice more, once with the question `Not applicable: the maintainer already answered`. The test plan has the same trap: a done entry means written and passing, the contract says to leave CI-only tests to CI (packages/engine/src/prompts/contract/kind/code.md), and testPlanGaps (packages/engine/src/run/report-data.ts) refuses done unless every automated entry is done. dipo's merge already waits for the required checks (0002), so CI is the right judge.

Change:

- The worker report. Each criterion carries a status of met, unmet or ci instead of the met boolean, and a test-plan entry may be ci next to done, not-done and manual. ci means only CI on the story PR can show it; its evidence names the CI-only test (*.ci.test.ts) or the CI job. The contract says a report is done when every criterion is met or ci, and testPlanGaps counts a ci entry as no gap.
- Counting. dipo counts ci apart wherever it counts criteria met: packages/engine/src/records/criteria.ts, packages/engine/src/records/summary.ts, the park and close notes, the resume handoff (packages/engine/src/prompts/handoff.ts) and the TUI's criteria (packages/engine/src/views/work.ts), for example `4 of 5 met, 1 shown by CI`. The type WorkerReportCriterion (packages/engine/src/workers/types.ts) follows.
- Ticking. At In Review dipo ticks the met criteria in the task file as today (packages/engine/src/run/verify-commit.ts). The ci criterion numbers are stored per run beside the reported met ones (packages/engine/src/records/criteria.ts) and handed to the close-out (closeOutFields in packages/engine/src/merge/close-out.ts, called from packages/engine/src/merge/story-git.ts), which ticks them: the close-out head merges only on green required checks, and the stored numbers survive a daemon restart.
- The review. The review task message (packages/engine/src/prompts/review.ts) also carries each criterion's reported status and evidence from the worker's report, next to the test-plan statuses and deviations it carries today. The reviewer keeps its statuses met, unmet and maintainer. It marks a ci criterion met when the CI-only test or job its evidence names exists in the diff or the tree and checks the criterion, and unmet, a blocking finding, when it names none or checks something else (packages/engine/src/prompts/contract/review-box.md).
- Old reports. Reports stored before the change still read: met true is met, met false is unmet.
- The ADRs. 0008 (the report's criteria), 0014 (each criterion met or not) and 0002 (dipo ticks the met criteria; of the worker's report the reviewer gets only the test-plan statuses and the deviations) are rewritten to say what runs; their Replaced lists get one line each.
- One mechanism per goal: the met boolean is replaced, not kept beside the status.

```dipo
branch: "DIPO-552/criterion-shown-by-ci"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the report schema takes met, unmet and ci per criterion and ci per test-plan entry; testPlanGaps counts a ci entry as no gap"
    - kind: "automated"
      check: "(unit) the park and close notes, the resume handoff and the TUI's criteria count ci apart from met"
    - kind: "automated"
      check: "(unit) a ci criterion is not ticked at In Review and is ticked at close-out, also after a daemon restart between the two"
    - kind: "automated"
      check: "(unit) the review task message carries each criterion's reported status and evidence"
    - kind: "automated"
      check: "(unit) a stored report with the met boolean reads as met or unmet"
    - kind: "automated"
      check: "(unit) the worker contract golden says a report is done when every criterion is met or ci"
    - kind: "automated"
      check: "(unit) the reviewer contract golden says a ci criterion is met when its named CI test or job checks it, and unmet as a blocking finding otherwise"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each criterion in the worker report is met, unmet or ci, a test-plan entry may be ci, and a report is done when every criterion is met or ci
- [x] #2 Park and close notes, the resume handoff and the TUI count ci criteria apart from met ones
- [x] #3 A ci criterion is ticked in the task file at close-out, not at In Review, from numbers stored on the run
- [x] #4 The review task message carries each criterion's reported status and evidence, and the reviewer marks a ci criterion met when the CI test or job it names checks it, and blocks one that names none
- [x] #5 Reports stored with the met boolean still read as met or unmet
- [x] #6 ADRs 0008, 0014 and 0002 describe the ci status, when it is ticked and what the reviewer gets of the worker's report
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 10:58 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 3, failed 1
- Budget used: 234,388 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
