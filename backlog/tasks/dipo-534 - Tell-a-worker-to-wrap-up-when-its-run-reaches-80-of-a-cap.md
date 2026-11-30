---
id: DIPO-534
title: Tell a worker to wrap up when its run reaches 80% of a cap
status: Done
assignee: []
created_date: '2026-11-30 10:28'
updated_date: '2026-11-30 14:50'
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
modified_files:
  - packages/engine/src/prompts/budget.ts
  - packages/engine/src/prompts/contract/implement-box.md
  - packages/engine/src/prompts/feedback/wrap-up.md
  - packages/engine/src/run/control.ts
  - packages/engine/src/run/feedback.ts
  - packages/engine/src/run/resume.ts
  - packages/engine/src/run/wrap-up.ts
  - packages/engine/test/prompts/golden/system-implement-box-code.md
  - packages/engine/test/prompts/golden/system-implement-box-design.md
  - packages/engine/test/prompts/golden/system-implement-box-developer.md
  - packages/engine/test/prompts/golden/system-implement-box-docs.md
  - packages/engine/test/prompts/system.test.ts
  - packages/engine/test/run/control.test.ts
  - packages/engine/test/run/wrap-up.test.ts
  - scripts/test-timings.json
priority: high
type: feature
ordinal: 495000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to tell a worker to wrap up when its run reaches 80% of a cap, so that a story that is bigger than its budget ends in a smaller PR and a list of what is left instead of a budget-exceeded park.

Why (2026-11-30, maintainer): DIPO-526 parked `budget-exceeded · turn cap (--max-turns) after 41 turns`. It resumed after a question at about 159 of its 200 turns, so it was already past 80%, and worked on until the hard cap. The worker contract asks the worker to wrap up at about 80% of any cap (packages/engine/src/prompts/contract/implement-box.md), but the worker sees its budget only in the budget line at the end of each message dipo sends it (packages/engine/src/prompts/budget.ts, DIPO-256). Inside one long session it works dozens of turns without new numbers. The rule is prose a model cannot follow, while dipo counts the caps live (packages/engine/src/records/caps.ts, the crossings in packages/engine/src/run/control.ts).

Change: when the run's totals (runTotals against runCaps, grants included) first reach 80% of the token, turn or minute cap, the engine sends the live session one wrap-up message, delivered the way a steer is (packages/engine/src/run/intervene.ts, packages/engine/src/host/steering.ts), from a new prompt file next to packages/engine/src/prompts/feedback/steer.md: which cap, used and left, and the contract's words: stop new work, push what passes, report done with what is left listed, or blocked with what is left. It goes through the engine's own feedback path (`sendFeedback` without a request, as packages/engine/src/run/control.ts already uses), with a new FeedbackSource `wrap-up`, not `steer`: it is not the maintainer's words (MAINTAINER_WORDS in packages/engine/src/run/feedback.ts) and is never resolved `unread` with a notice (closeUnreadSteers).

- When no session can take it now (the run stands still, or a decision is under way: verify, commit, review), it is held as a steer is (packages/engine/src/run/intervene.ts, DIPO-412) and goes with the next session's first message; it never wakes an idle session mid-decision.
- It is sent once per cap per grant. The mark is the feedback intent's key (for example `wrap-up-turns-<grant count>`), stored, so a daemon restart does not send it again, and a `dipo resume --budget` top-up that brings the run back under 80% arms it again.
- A session that starts at or above 80% (a resume) gets the wrap-up text once in its first message: a held wrap-up and the start-above-80% text are the same item, never both.
- A cap with no limit sends nothing. One mechanism per goal: the contract's 80% sentence is replaced by a pointer to this steer; the budget line stays as it is.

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
      check: "(unit) a resumed session that starts at or above 80% carries the wrap-up text once in its first message, also when a wrap-up was held before the park"
    - kind: "automated"
      check: "(unit) a crossing while a decision is under way holds the wrap-up and delivers it once with the next session; after a daemon restart it is not sent again"
    - kind: "automated"
      check: "(unit) a cap with no limit sends no wrap-up; the wrap-up is not counted as the maintainer's words and is never resolved unread"
    - kind: "automated"
      check: "(unit) the worker contract's 80% sentence points to the wrap-up message"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When a run first reaches 80% of its token, turn or minute cap, the live session gets one wrap-up message (FeedbackSource wrap-up, not steer) naming that cap with used and left
- [x] #2 The wrap-up is sent once per cap until a --budget grant brings the run back under 80%; a cap with no limit sends none
- [x] #3 A session that starts at or above 80% gets the wrap-up text once in its first message
- [x] #4 The worker contract's 80% sentence points to the wrap-up message instead of asking the worker to watch its budget
- [x] #5 A wrap-up that cannot be delivered now is held and goes once with the next session, never mid-decision, and survives a daemon restart without being sent twice
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-30 14:50 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 189,590 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
