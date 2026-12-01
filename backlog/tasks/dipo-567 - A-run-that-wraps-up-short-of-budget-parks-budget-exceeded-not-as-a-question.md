---
id: DIPO-567
title: 'A run that wraps up short of budget parks budget-exceeded, not as a question'
status: Refined
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 15:14'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - packages/engine/src/prompts/feedback/wrap-up.md
  - packages/engine/src/run/wrap-up.ts
  - packages/engine/src/run/control.ts
  - packages/engine/src/workers/claude-cli/result.ts
priority: high
type: feature
ordinal: 524000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a run that stops short of its budget to park as out of budget with what is left listed, so that I top it up instead of answering a question that was never asked.

Why (2026-12-01, maintainer): DIPO-540 parked ambiguous-spec with a progress report as its note (`Not done: 09 and 14 ... larger than this session had budget for`), no question. The wrap-up message (packages/engine/src/prompts/feedback/wrap-up.md, packages/engine/src/run/wrap-up.ts, DIPO-534) offers `report done with what is left listed, or blocked with what is left`, but a done report with unmet criteria fails review, so the worker reports blocked, and every blocked report parks ambiguous-spec with question ?? summary, built in two places (packages/engine/src/run/control.ts and packages/engine/src/workers/claude-cli/result.ts). The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- The wrap-up asks: push what passes with dipo-part, then report blocked without a question, listing what is left in summary. A blocked report without a question in a run that holds a sent wrap-up parks budget-exceeded with the summary as its detail; that park already resumes with --budget.
- One function builds the park of a blocked report, used by control.ts and result.ts. Opening a PR with criteria left on a follow-up story is out of scope: it changes 0002's verdict rule.

```dipo
branch: "DIPO-567/wrap-up-parks-budget"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the wrap-up text asks for blocked with what is left and never done with unmet criteria"
    - kind: "automated"
      check: "(unit) a blocked report without a question after a wrap-up parks budget-exceeded with the summary"
    - kind: "automated"
      check: "(unit) a blocked report without a question and no wrap-up parks as before, and one with a question after a wrap-up parks ambiguous-spec"
    - kind: "automated"
      check: "(unit) control and result build the same park from the same blocked report"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After a wrap-up, a blocked report without a question parks budget-exceeded with what is left
- [ ] #2 The wrap-up text asks for blocked with what is left
- [ ] #3 One function builds the park of a blocked report for control.ts and result.ts
<!-- AC:END -->
