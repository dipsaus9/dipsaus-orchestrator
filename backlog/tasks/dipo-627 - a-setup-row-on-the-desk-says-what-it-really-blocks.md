---
id: DIPO-627
title: a setup row on the desk says what it really blocks
status: Done
assignee: []
created_date: '2026-12-13 09:22'
updated_date: '2026-12-13 18:10'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/scan/profile-view.ts
  - packages/tui/src/desk.tsx
  - packages/contract/src/office.ts
modified_files:
  - docs/design/tui-v2/screens/14-desk-proposals.txt
  - docs/design/tui-v2/screens/16-narrow.txt
  - docs/design/tui-v2/spec.md
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/engine/src/overview/desk.ts
  - packages/engine/src/scan/profile-view.ts
  - packages/engine/test/scan/fallback-office.test.ts
  - packages/tui/src/desk.test.tsx
  - packages/tui/src/desk.tsx
  - packages/tui/src/narrow-themes.test.tsx
  - packages/tui/src/overlays-mocks.test.tsx
priority: medium
type: bug
ordinal: 580000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want each SETUP row on the desk to say what it really stops, so that I know whether I must act now or can go on working.

Why (2026-12-11, maintainer, field test of a new office): after TALK-1 added package.json, the desk showed "verify · confirmed true is stale … it keeps working until confirmed again" with the second row "blocks every story in this office", while the office profile said `run: can start stories` and TALK-4 started. The two lines contradict each other, and I stopped to ask what to do.

In the code: packages/engine/src/scan/profile-view.ts `profileDeskItems` builds three kinds of PROFILE rows: unresolved or in conflict (its detail already names what refuses, from `refusedBy`: `dipo run refuses stories` for verify, `the test command refuses` for install and dev), a pending proposal, and a stale confirmation that keeps working. The TUI ignores that and gives every PROFILE row the same second row: packages/tui/src/desk.tsx `rowFacts` returns `blocks every story in this office`.

Change:

- A profile desk item carries what it stops, decided by code where the row is built: `refusedBy`'s text for an unresolved or conflicting capability and for a pending proposal of one, and none for a stale confirmation, which keeps working (contract field, schema regenerated).
- The TUI's second row shows that text, and for a row that stops nothing says `keeps working; confirm when convenient` for a stale confirmation and `blocks no story` for a pending proposal of a capability nothing refuses without. No PROFILE row says `blocks every story` unless `dipo run` refuses stories because of it.

Not in this story: naming the story that will deliver the real command, and new profile rules.

```dipo
branch: "DIPO-627/setup-row-effect"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) profileDeskItems: a stale verify confirmation stops nothing; an unresolved verify stops `dipo run`; an unresolved install stops the test command; fails on main"
    - kind: "automated"
      check: "(unit) rowFacts: a stale confirmation row's second row says it keeps working; an unresolved verify row says dipo run refuses stories; no row says `blocks every story in this office` unless run refuses"
    - kind: "manual"
      check: "in an office with a confirmed verify, change package.json scripts so the confirmation goes stale, open the desk"
      expect: "the SETUP row says the confirmation keeps working; a story still starts"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A profile desk item carries what it stops, decided by code where the row is built; a stale confirmation stops nothing
- [x] #2 The desk's second row of a SETUP item shows that text, and says the item keeps working when it stops nothing
- [x] #3 No SETUP row claims to block every story unless dipo run refuses stories because of it
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-13 15:28 UTC: budget-exceeded
- Detail: time cap reached: 52 of 45 minutes since the worker started
- Run: run_01M9QWT8JEKEC82P5P6YBAFGZZ
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 86,961 of 500,000 tokens; 18 of 90 turns; 52 of 45 minutes
- Last good commit: 0436a7dd211b993835a22a5fdb54064dcb915c6e

Resumed 2026-12-13 15:28 UTC; grants: budget +250,000 tokens, +45 turns, +23 minutes; note: Three runs shared the plan, so turns were slow. Go on from your branch and hand it in.

Parked 2026-12-13 15:47 UTC: budget-exceeded
- Detail: time cap reached: 70 of 68 minutes since the worker started
- Run: run_01M9QWT8JEKEC82P5P6YBAFGZZ
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 1 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 138,943 of 750,000 tokens; 21 of 135 turns; 71 of 68 minutes
- Last good commit: 82b808934cf664a4e7e92350849422f576129f9f

Resumed 2026-12-13 17:53 UTC; grants: budget +500,000 tokens, +90 turns, +45 minutes; note: dipo's starts were paused for hours by a token check; that is lifted and the Mac is calm now. Your code is committed (0436a7dd2): run verify once, fix only what it reports, and hand in.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 18:10 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 160,092 of 1,250,000 tokens
- Runs: 1; resumes: 2
- Parks: 2
  - 2026-12-13 15:28 UTC budget-exceeded: time cap reached: 52 of 45 minutes since the worker started
  - 2026-12-13 15:47 UTC budget-exceeded: time cap reached: 70 of 68 minutes since the worker started
- Grants: 2
  - 2026-12-13 15:28 UTC budget +250,000 tokens, +45 turns, +23 minutes
  - 2026-12-13 17:53 UTC budget +500,000 tokens, +90 turns, +45 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
