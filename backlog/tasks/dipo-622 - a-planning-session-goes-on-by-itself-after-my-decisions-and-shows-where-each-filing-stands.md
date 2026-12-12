---
id: DIPO-622
title: >-
  a planning session goes on by itself once my decisions have landed and shows
  when its stories merged
status: Done
assignee: []
created_date: '2026-12-11 15:06'
updated_date: '2026-12-12 11:27'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies:
  - DIPO-623
references:
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/contract/src/work.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat-talk.ts
  - docs/decisions/0022-planning-sessions.md
modified_files:
  - docs/decisions/0022-planning-sessions.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/run/chat-cards.test.ts
  - packages/engine/test/run/planning-auto-turn.test.ts
  - packages/engine/test/run/planning-filing-review.test.ts
  - packages/engine/test/run/planning-proposals.test.ts
  - packages/engine/test/run/planning-questions.test.ts
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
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

- When every proposal and question of the session's last turn is decided and every filing those decisions caused has landed (its story on the base, or failed; a memory or role confirm has no story to wait for), dipo sends the held notes and the filing note as the session's next turn by itself, triggered by the existing signal that a filing landed (the `core.changes` listener behind `refreshFixes`, as DIPO-598 uses). A turn that showed an action card never continues by itself: a card's Yes sends its own command (or opens its prompt) without the session hearing of it, so such a turn waits for the maintainer. Answers to questions keep going at once as their own turn.
- One counter of automatic turns in a row covers refusals, findings and these turns. Any input of the maintainer resets it: a message, an answer to questions, a confirm, decline or edit of a proposal, or a card's No (`chat.cardDecline`); `#deliver` alone does not. So only a chain dipo runs by itself reaches the fixed cap; at the cap the next turn waits for the maintainer, and the chat says so.
- A new notes-only held item carries an automatic turn: `#deliver` sends its `[dipo]` lines without recording a maintainer message (`#recordMessage`), `#pumpOnce` never passes it to `#continueFor` or `#begin` (it waits while no model session of the thread waits: idle, exited, daemon stop or `/end`; after a context-full handover it goes to the fresh session once that waits), and it never makes `#pumpTo` stop the open session as switched. The filing review's findings move to this item too, so they no longer show as a maintainer message. Held notes still live on the open session and end with it; keeping them across sessions is not in this story.
- The planning prompt (packages/engine/src/prompts/contract/assistant-box.md, where it says the maintainer's next message starts with `[dipo]` lines) tells the session that a turn of `[dipo]` lines alone means: go on with the plan it stated, or end with a question, a proposal or a short summary.
- The chat shows each confirmed proposal's filed stories as `on the base` once their backlog PR merged (a new state on the proposal view, from `#filedStories`; distinct from `PlanningFixStart`'s `merged`, which means a fix's story PR merged), and the existing working line (packages/tui/src/chat-talk.ts) says what the planner waits for, from a new field `waitsFor` on the planning view (`maintainer` for an open decision or card or the cap, `filing` while a filing has not landed), named apart from `PlanningState`'s `waiting`; no second status line.
- The turn follows the filing's merge as soon as the lane notices it (a flush on the poll's backlog PR sync or the merge round), so it may lag the merge by up to one poll.
- ADR 0022 gets one line for the automatic turn and its cap.

Depends on DIPO-623: the continued turn acts on the story it just filed (an edit, a dependency), which needs the index to know it; without it the turn ends in planning.storyUnknown.

Not in this story: the proposal card's layout (DIPO-621), and NEXT UP's confirm feedback (DIPO-613).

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
      check: "(unit) while a proposal or question still waits, or a filing has not landed, no automatic turn is sent; a turn that showed a card never continues by itself"
    - kind: "automated"
      check: "(unit) automatic turns of any kind (refusals, findings, continues) in a row with no maintainer input stop at the cap; a maintainer message, an answer, a confirm, decline or edit, or a card No resets the count; a delivery alone does not; fails on main"
    - kind: "automated"
      check: "(unit) an automatic turn and the filing review findings record no maintainer message in the planning record or the chat; with no model session waiting (idle, exited, /end) the turn waits and starts none; after a context-full handover it goes to the fresh session; the open session is never stopped as switched"
    - kind: "automated"
      check: "(unit, TUI) a confirmed proposal whose filed story is on the base shows on the base; the working line shows waitsFor maintainer at the cap and while a decision or card is open, and waitsFor filing while a filing has not landed; fails on main"
    - kind: "automated"
      check: "(prompt golden) the planning prompt says what a turn of [dipo] lines alone asks of the session"
    - kind: "manual"
      check: "a planning session in the TUI whose plan has several steps; confirm the first proposal and do nothing else"
      expect: "the filing shows on the base, then the planner continues with its next step on its own until it asks something"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Once every proposal and question of a turn is decided and its filings landed (on the base, failed, or no story to wait for), the session gets its next turn by itself as a notes-only item; a turn that showed a card waits for the maintainer
- [x] #2 One counter of automatic turns in a row, reset by any maintainer input (message, answer, confirm, decline, edit, card No) and not by a delivery, stops dipo-only chains at a cap; an automatic turn (and the filing review's findings) records no maintainer message and starts no model session; the chat says what the planner waits for
- [x] #3 The chat shows a filed story as on the base once its backlog PR merged, and the planning prompt and ADR 0022 describe the automatic turn
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-12 11:27 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 3, failed 2
- Budget used: 339,039 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
