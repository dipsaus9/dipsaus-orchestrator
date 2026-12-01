---
id: DIPO-552
title: Let a worker report a criterion that only CI on the story PR can show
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
  - packages/engine/src/workers/claude-cli/report-schema.ts
  - packages/engine/src/workers/claude-cli/result.ts
  - packages/engine/src/prompts/contract/implement-box.md
  - packages/engine/src/prompts/contract/review-box.md
  - packages/engine/src/records/criteria.ts
  - packages/engine/src/records/summary.ts
priority: high
type: feature
ordinal: 510000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a worker to report a criterion that only CI on the story PR can show as shown by CI, so that a finished story hands its PR instead of parking with a question nobody can answer.

Why (2026-12-01, maintainer): DIPO-535 moved its real-data check to a CI-only test (*.ci.test.ts) on my answer, so its criterion 4 could be shown only by CI on the PR. The worker report knows only met true or false per criterion, and `status` is done only when every criterion is met (WorkerReportSchema in packages/engine/src/workers/claude-cli/report-schema.ts, and the contract's report section in packages/engine/src/prompts/contract/implement-box.md). So the worker had to report blocked, every blocked report parks ambiguous-spec (packages/engine/src/workers/claude-cli/result.ts), and it parked twice more, once with the question `Not applicable: the maintainer already answered`. dipo's merge already waits for ci-ok, so CI is the right judge of such a criterion.

Change: each criterion in the worker report carries a status of met, unmet or ci instead of the met boolean; ci means only CI on the story PR can show it, and its evidence names the CI-only test or the CI job that shows it. A report is done when every criterion is met or ci. dipo counts ci criteria apart wherever it counts criteria met (packages/engine/src/records/criteria.ts, packages/engine/src/records/summary.ts, the park and close notes), for example `4 of 5 met, 1 shown by CI`. The reviewer contract (packages/engine/src/prompts/contract/review-box.md) treats a ci criterion whose evidence names no test or job that CI runs as a blocking finding. Reports stored before the change still read: met true is met, met false is unmet. The merge gate is unchanged: it already waits for ci-ok. One mechanism per goal: the met boolean is replaced, not kept beside the status.

```dipo
branch: "DIPO-552/criterion-shown-by-ci"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the report schema takes met, unmet and ci per criterion; a done report with a ci criterion is done, one with an unmet criterion is not"
    - kind: "automated"
      check: "(unit) the park and close notes count ci criteria apart from met ones"
    - kind: "automated"
      check: "(unit) a stored report with the met boolean reads as met or unmet"
    - kind: "automated"
      check: "(unit) the worker and reviewer contract goldens name the ci status, and a ci criterion without a CI test or job as evidence is a blocking review finding"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each criterion in the worker report is met, unmet or ci, and a report is done when every criterion is met or ci
- [ ] #2 A ci criterion's evidence names the CI-only test or CI job, and the reviewer blocks one that names none
- [ ] #3 Park and close notes count ci criteria apart from met ones
- [ ] #4 Reports stored with the met boolean still read as met or unmet
<!-- AC:END -->
