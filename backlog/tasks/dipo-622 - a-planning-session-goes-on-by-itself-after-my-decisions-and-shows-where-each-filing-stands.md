---
id: DIPO-622
title: >-
  a planning session goes on by itself once my decisions have landed and shows
  when its stories merged
status: Refined
assignee: []
created_date: '2026-12-11 15:06'
updated_date: '2026-12-11 15:13'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/contract/src/work.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat-talk.ts
  - docs/decisions/0022-planning-sessions.md
priority: high
type: feature
ordinal: 576000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a planning session to go on by itself once my decisions on its proposals have landed, and to show me when each filed story has merged, so that a plan of several steps runs to its next question without me checking the chat and typing to push it.

Why (2026-12-11, maintainer, field test of a new office): "I have to keep checking in the chat if it filed everything. I need progress status, and it should auto continue the loops." The planner said "when the workspace setup story is filed and has its id, I'll propose the spike" and then stood still until the maintainer typed again.

In the code (packages/engine/src/run/planning-session.ts):

- A confirm, decline or edit only queues its `[dipo]` line in the session's notes (`open.notes.push` in the confirm, decline and edit paths), and the filing note (`#filingNote`) is built only in `#deliver`, which runs on a maintainer message. Sent without one today: refusals of proposal, card and question blocks (up to `AUTO_REFUSALS_MAX` in a row, packages/engine/src/run/planning-proposals.ts), the filing review's findings, and the maintainer's answers to questions (their own turn).
- `#deliver` resets `open.autoRefusals` on every delivery, including the automatic ones, so a counter of automatic turns kept there would never stop a loop.
- The chat already shows `filing… waiting for backlog PR #n, CI running` while a story files, and a failed filing returns to a card with the lane's reason. After that the line says `filed as <id>`, which means committed or pushed, never that its PR merged: `PlanningProposalView` has no merged state (packages/contract/src/work.ts), although `#filedStories` and `#sessionStories` know it.

Change:

- When every proposal, question and card of the session's last turn is decided and every filing those decisions caused has landed (merged on the base, failed, or nothing to file, as a memory or role confirm), dipo sends the held notes and the filing note as the session's next turn by itself. It uses the existing path (`#hold`, `#post`, `#pump`, `#deliver`) and the existing signal that a filing landed (the `core.changes` listener behind `refreshFixes`, as DIPO-598 uses). Answers to questions keep going at once as their own turn.
- One counter of automatic turns in a row covers refusals, findings and these turns, and only a maintainer message resets it (not `#deliver`). At a fixed cap the next turn waits for the maintainer, and the chat says so.
- The planning prompt (packages/engine/src/prompts/contract/assistant-box.md, where it says the maintainer's next message starts with `[dipo]` lines) tells the session that a turn of `[dipo]` lines alone means: go on with the plan it stated, or end with a question, a proposal or a short summary.
- The chat shows each confirmed proposal's filed stories as merged once they are on the base (a merged state on the proposal view, from `#filedStories`), and the existing working line (packages/tui/src/chat-talk.ts) says whether the planner works or waits for the maintainer, with no second status line.
- ADR 0022 gets one line for the automatic turn and its cap.

Not in this story: dipo knowing a story it just filed before its next fetch (DIPO-623), the proposal card's layout (DIPO-621), and NEXT UP's confirm feedback (DIPO-613).

```dipo
branch: "DIPO-622/planner-continues"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a session with one open proposal: the maintainer confirms it and its filing merges; the session gets one turn with the confirm line and the filing note, without a maintainer message; fails on main"
    - kind: "automated"
      check: "(unit) a failed filing, and a memory or role confirm that files no story, each count as landed and trigger the turn"
    - kind: "automated"
      check: "(unit) while a proposal, question or card still waits, or a filing has not landed, no automatic turn is sent"
    - kind: "automated"
      check: "(unit) automatic turns of any kind (refusals, findings, continues) in a row stop at the cap and only a maintainer message resets the count; a delivery alone does not; fails on main"
    - kind: "automated"
      check: "(unit, TUI) a confirmed proposal whose filed story merged shows it merged; the working line says the planner waits for the maintainer at the cap and while a decision is open; fails on main"
    - kind: "automated"
      check: "(prompt golden) the planning prompt says what a turn of [dipo] lines alone asks of the session"
    - kind: "manual"
      check: "a planning session in the TUI whose plan has several steps; confirm the first proposal and do nothing else"
      expect: "the filing shows merged, then the planner continues with its next step on its own until it asks something"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Once every decision of a turn is made and its filings landed (merged, failed, or nothing to file), the session gets its next turn by itself through the existing delivery path
- [ ] #2 One counter of automatic turns in a row, reset only by a maintainer message, stops them at a cap, and the chat says when the planner waits
- [ ] #3 The chat shows a filed story as merged once it is on the base, and the planning prompt and ADR 0022 describe the automatic turn
<!-- AC:END -->
