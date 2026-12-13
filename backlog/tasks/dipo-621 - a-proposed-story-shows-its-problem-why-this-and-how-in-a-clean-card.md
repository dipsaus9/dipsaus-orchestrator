---
id: DIPO-621
title: >-
  a proposed story's card shows the problem, the solution and the how at a
  glance
status: Done
assignee: []
created_date: '2026-12-11 14:59'
updated_date: '2026-12-13 10:12'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/keys.ts
  - packages/contract/src/work.ts
  - docs/decisions/0022-planning-sessions.md
modified_files:
  - docs/decisions/0022-planning-sessions.md
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
priority: medium
type: feature
ordinal: 575000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a proposed story's card to show me at a glance what the problem is, what the solution is and how it will be done, with the rest folded away, so that I can judge a proposal in seconds instead of reading a long list of labelled lines.

Why (2026-12-11, maintainer, field test of a new office): "It still feels a bit hard to read all the text if a story is proposed. This layout should be cleaner and easier to read. A story should have a what is the problem, why is this a solution and how are we going to do this." And then: "The problem is more layout."

The content is already there: since DIPO-615 every story, split, refine and edit proposal carries a required brief (packages/contract/src/work.ts, `PlanningBrief`: change, problem, cause, seen, origin, fix, how, effort, architecture) and three lists. The layout is the problem: the focused card shows every brief field and then every list as one flat run of `label: text` rows (packages/tui/src/planning.tsx, `summaryRows`), so the problem, the fix and the steps sit among nine labels and the lists with nothing to set them apart.

Change (layout only, no contract change):

- The focused card shows: a header line (its number, kind, type, tier and milestone), the title, then three sections in a fixed label column: PROBLEM (`brief.problem`, with `brief.cause` beneath it, dim), SOLUTION (`brief.fix`) and HOW (`brief.how`, its lines numbered). Below them, one folded line says what else it holds (the other brief fields, the three lists, the criteria, the test plan and the dependencies); one key opens and closes it. That key is free in the ask (DIPO-546: digits, Enter, Esc, Up and Down, and printable keys that return to the input are taken), and the footer names it.
- Every other card keeps its kind and problem line (`briefLine`).
- A proposal stored before the brief (no `brief`) shows its card with its lists as today.
- ADR 0022, the summary paragraph: the sentence "The focused card shows the brief in that order and then the lists, and every other card its kind and problem line, so the confirm validates the content and not only the form." becomes "The focused card shows a header line (number, kind, type, tier, milestone), the title, then the problem with its cause, the fix and the how in labelled sections, and folds the other brief fields and the lists behind one key; every other card shows its kind and problem line, so the confirm validates the content and not only the form.", with a line on its Replaced list.

Not in this story: changing the brief's fields or the filed story's sections (packages/engine/src/story-store/planning.ts, `summarySections`), a maintainer profile shared across offices (an M8 question), and the cards of command and memory proposals.

```dipo
branch: "DIPO-621/proposal-card-layout"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit, TUI) a focused story proposal with a brief renders its header line, title and the PROBLEM (cause beneath), SOLUTION and HOW sections in that order, the how lines numbered, and one folded line for the rest; fails on main"
    - kind: "automated"
      check: "(unit, TUI) the fold key opens and closes the rest (the other brief fields, the lists, criteria, test plan and dependencies) and leaves the ask's keys (digits, Enter, Esc, Up, Down) doing what they did; fails on main"
    - kind: "automated"
      check: "(unit, TUI) an unfocused card still shows its kind and problem line, and a proposal stored before the brief shows its card with its lists"
    - kind: "manual"
      check: "a planning session in the TUI that proposes one story; focus its card"
      expect: "the problem, the solution and the steps read at a glance; the fold key shows the rest and hides it again; confirming still works"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A focused story proposal card shows a header line, the title, and PROBLEM (with its cause), SOLUTION and HOW in a fixed label column, the how lines numbered
- [x] #2 The other brief fields, the lists, the criteria, the test plan and the dependencies fold behind one key that leaves the ask's keys unchanged
- [x] #3 Unfocused cards keep their kind and problem line, a proposal stored before the brief still renders, and ADR 0022's card sentence is rewritten with a Replaced line
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 10:12 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 95,029 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
