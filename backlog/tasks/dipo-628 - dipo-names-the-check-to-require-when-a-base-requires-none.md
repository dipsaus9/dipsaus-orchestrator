---
id: DIPO-628
title: dipo names the check to require when a base requires none
status: Done
assignee: []
created_date: '2026-12-13 09:22'
updated_date: '2026-12-13 20:36'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/src/run-state/gates.ts
  - packages/engine/src/platform/host.ts
  - packages/engine/src/merge/stories.ts
modified_files:
  - packages/engine/src/create/commands.ts
  - packages/engine/src/merge/stories.ts
  - packages/engine/src/run-state/gates.ts
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/test/run-state/gates.test.ts
  - packages/engine/test/story-pr/ci.test.ts
priority: medium
type: feature
ordinal: 581000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to tell me which CI check to make required in a new office, as soon as one exists, so that dipo's merges stop waiting for me without my looking it up.

Why (2026-12-12, maintainer, field test of a new office): TALK-6 passed review and CI and then waited at a merge gate because "the base branch requires no checks on GitHub". The first story had added CI, but nothing had told me to make its job required; the gate was the first place it showed up, and neither the gate nor the office notice says which check to pick.

In the code: packages/engine/src/story-pr/prs.ts `#noneRequired` writes one `engine.notice` per office per daemon run (DIPO-429) and `requiresNoChecks` makes a rule-decided merge wait for the maintainer; packages/engine/src/run-state/gates.ts gives the gate reason `noRequiredChecks` as fixed text. Whether the base requires a check is read with `requiredCheckNames` on the base (prs.ts `#requiredNames`); `host.prChecks` (packages/engine/src/platform/host.ts) reads every check of the PR. The gate wait `{ kind: "noRequiredChecks" }` carries no data today; it is built in packages/engine/src/merge/stories.ts from `requiresNoChecks`.

Change:

- When the base requires no check, the `noRequiredChecks` gate reason names the checks that passed on the story PR's head (by name, as GitHub shows them under branch protection), or says the head ran none. The office notice, sent on the first empty read while CI usually still runs, names the checks the head reports in any state, or says it has none yet.
- The text says where to set it: the base's branch protection or ruleset, required status checks.

Not in this story: dipo setting the required check itself (a spike question for M8 onboarding), and checking other repository settings.

```dipo
branch: "DIPO-628/name-required-check"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) with a base that requires no checks and a story PR whose head ran a passing check `ci`, the gate reason and the office notice name `ci`; fails on main"
    - kind: "automated"
      check: "(unit) with no checks on the head, the reason says the PR ran none yet; with required checks, nothing changes"
    - kind: "manual"
      check: "in an office whose base requires no check, let a story with CI reach its merge"
      expect: "the merge gate names the check to require and where to set it"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When the base requires no check, the merge gate reason and the office notice name the checks that passed on the story PR's head, or say it ran none
- [x] #2 The text says where the maintainer sets a required check
- [x] #3 Offices whose base requires a check see no change
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 20:36 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 62,381 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
