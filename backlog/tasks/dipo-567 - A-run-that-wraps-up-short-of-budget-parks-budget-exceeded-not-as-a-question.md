---
id: DIPO-567
title: 'A run that wraps up short of budget parks budget-exceeded, not as a question'
status: Done
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 20:08'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - packages/engine/src/prompts/feedback/wrap-up.md
  - packages/engine/src/run/wrap-up.ts
  - packages/engine/src/run/control.ts
  - packages/engine/src/run/outcome-exits.ts
  - packages/engine/src/run/park-resume.ts
  - packages/engine/src/workers/claude-cli/result.ts
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0014-worker-prompt-assembly.md
modified_files:
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - packages/engine/src/prompts/feedback/wrap-up.md
  - packages/engine/src/run/blocked-park.ts
  - packages/engine/src/run/control.ts
  - packages/engine/src/run/outcome-exits.ts
  - packages/engine/src/run/park-resume.ts
  - packages/engine/src/run/wrap-up.ts
  - packages/engine/src/workers/claude-cli/result.ts
  - packages/engine/test/run/wrap-up.test.ts
  - packages/engine/test/workers/recordings.test.ts
  - packages/engine/test/workers/result.test.ts
priority: high
type: feature
ordinal: 524000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a run that stops short of its budget to park as out of budget with what is left listed, so that I top it up instead of answering a question that was never asked.

Why (2026-12-01, maintainer): DIPO-540 parked ambiguous-spec with a progress report as its note (`Not done: 09 and 14 ... larger than this session had budget for`), no question. The wrap-up message (packages/engine/src/prompts/feedback/wrap-up.md, packages/engine/src/run/wrap-up.ts, DIPO-534) offers `report done with what is left listed, or blocked with what is left`, but a done report with unmet criteria fails review, so the worker reports blocked, and every blocked report parks ambiguous-spec with question ?? summary, built in two places (packages/engine/src/run/control.ts and packages/engine/src/workers/claude-cli/result.ts). The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- The wrap-up asks: push what passes with dipo-part, then report blocked without a question, listing what is left in summary. ADR 0014's wrap-up line and ADR 0008's session-end row for a blocked report are rewritten to say so, each with one Replaced line.
- One builder decides the park of a blocked report, in the engine (packages/engine/src/run or run-state, where control.ts and outcome-exits.ts both import it). The Claude CLI adapter returns a blocked report without a park (packages/engine/src/workers/claude-cli/result.ts), so the adapter's own park is removed, not kept beside it. The builder's order is: an open conflict hand-off judged on the tip (DIPO-566), then the reminder of a settled answer (DIPO-568), then budget-exceeded when a wrap-up was sent since its cap was last re-armed and the report has no question, then ambiguous-spec with the question, else the reason in summary.
- A budget-exceeded park built this way names the wrap-up's cap in its detail, so the top-up refusal and the Desk name the cap (packages/engine/src/run/park-resume.ts uses firedCap, which has not fired at 80%). After a --budget top-up re-arms the cap (rearm in packages/engine/src/run/wrap-up.ts), a later blocked report without a question parks as before. Opening a PR with criteria left on a follow-up story is out of scope: it changes 0002's verdict rule.

```dipo
branch: "DIPO-567/wrap-up-parks-budget"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the wrap-up text asks for blocked with what is left and never done with unmet criteria"
    - kind: "automated"
      check: "(unit) a blocked report without a question after a wrap-up parks budget-exceeded naming the wrap-up's cap"
    - kind: "automated"
      check: "(unit) after a --budget top-up re-armed the cap, a blocked report without a question parks as before"
    - kind: "automated"
      check: "(unit) a blocked report with a question after a wrap-up parks ambiguous-spec with the question"
    - kind: "automated"
      check: "(unit) the adapter returns a blocked report without a park, and every path that parked a blocked report uses the one builder"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After a wrap-up sent since the cap was last re-armed, a blocked report without a question parks budget-exceeded naming the cap
- [x] #2 One engine builder decides every blocked report's park in a stated order; the adapter builds none
- [x] #3 The wrap-up asks for blocked with what is left, and ADRs 0014 and 0008 say so
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 20:08 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 135,421 of 300,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
