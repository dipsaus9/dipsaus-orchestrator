---
id: DIPO-534
title: Tell a worker to wrap up when its run reaches 80% of a cap
status: Refined
assignee: []
created_date: '2026-11-30 10:28'
updated_date: '2026-11-30 10:28'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-4
dependencies: []
references:
  - packages/engine/src/run/control.ts
  - packages/engine/src/records/caps.ts
  - packages/engine/src/run/intervene.ts
  - packages/engine/src/host/steering.ts
  - packages/engine/src/prompts/budget.ts
  - packages/engine/src/prompts/contract/implement-box.md
  - packages/engine/src/prompts/feedback/steer.md
  - packages/engine/test/run/steer-delivery.test.ts
priority: high
type: feature
ordinal: 495000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to tell a worker to wrap up when its run reaches 80% of a cap, so that a story that is bigger than its budget ends in a smaller PR and a list of what is left instead of a budget-exceeded park.

Why (2026-11-30, maintainer): DIPO-526 parked `budget-exceeded · turn cap (--max-turns) after 41 turns`. It resumed after a question at about 159 of its 200 turns, so it was already past 80%, and worked on until the hard cap. The worker contract asks the worker to wrap up at about 80% of any cap (packages/engine/src/prompts/contract/implement-box.md), but the worker sees its budget only in the budget line at the end of each message dipo sends it (packages/engine/src/prompts/budget.ts, DIPO-256). Inside one long session it works dozens of turns without new numbers. The rule is prose a model cannot follow, while dipo counts the caps live (packages/engine/src/records/caps.ts, the crossings in packages/engine/src/run/control.ts).

Change: when the run's totals (runTotals against runCaps, grants included) first reach 80% of the token, turn or minute cap, the engine sends the live session one steer through the existing steer delivery (packages/engine/src/run/intervene.ts, packages/engine/src/host/steering.ts), from a new prompt file next to packages/engine/src/prompts/feedback/steer.md: which cap, used and left, and the contract's words: stop new work, push what passes, report done with what is left listed, or blocked with what is left. It is sent once per cap per grant, so a `dipo resume --budget` top-up that brings the run back under 80% arms it again. A session that starts at or above 80% (a resume) gets the same text in its first message instead. One mechanism per goal: the contract's 80% sentence is replaced by a pointer to this steer; the budget line stays as it is.

```dipo
branch: "DIPO-534/wrap-up-steer-at-80"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a run whose turns cross 80% of maxTurns gets one wrap-up steer naming the turn cap; a second crossing event sends none"
    - kind: "automated"
      check: "(unit) the token and minute caps each send their own steer at 80%; a run below 80% on all caps gets none"
    - kind: "automated"
      check: "(unit) after a --budget grant that brings the run under 80%, the next crossing sends the steer again"
    - kind: "automated"
      check: "(unit) a resumed session that starts at or above 80% carries the wrap-up text in its first message"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When a run first reaches 80% of its token, turn or minute cap, the live session gets one wrap-up steer naming that cap with used and left
- [ ] #2 The steer is sent once per cap until a --budget grant brings the run back under 80%
- [ ] #3 A session that starts at or above 80% gets the wrap-up text in its first message
- [ ] #4 The worker contract's 80% sentence points to the steer instead of asking the worker to watch its budget
<!-- AC:END -->
