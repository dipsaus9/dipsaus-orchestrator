---
id: DIPO-622
title: >-
  a planning session goes on by itself after my decisions and shows where each
  filing stands
status: Refined
assignee: []
created_date: '2026-12-11 15:06'
updated_date: '2026-12-11 15:06'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/stories/feature.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/tui/src/planning.tsx
  - packages/contract/src/work.ts
  - docs/decisions/0022-planning-sessions.md
priority: high
type: feature
ordinal: 576000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a planning session to go on by itself after I decide on its proposals, and to show me where each filing stands, so that a plan of several steps runs to its next question without me checking the chat and typing to push it.

Why (2026-12-11, maintainer, field test of a new office): "I have to keep checking in the chat if it filed everything. I need progress status, and it should auto continue the loops." The planner said "when the workspace setup story is filed and has its id, I'll propose the spike" and then stood still until the maintainer typed again. Later an edit of TALK-5, a story the session itself had filed a few minutes before, was refused with `planning.storyUnknown: This office has no task TALK-5 to edit`, because dipo's base had not fetched since its own backlog PR merged.

Cause, in the code:

- A confirm, decline or edit only queues its `[dipo]` line in the session's notes (packages/engine/src/run/planning-session.ts, `open.notes.push` in the confirm and edit paths), and the filing status note (`#filingNote`) is built only in `#deliver`, which runs when the maintainer sends a message. Refusals of proposal, card and question blocks are the exception: they are sent at once, up to `AUTO_REFUSALS_MAX` in a row (packages/engine/src/run/planning-proposals.ts). The maintainer's answers to questions are sent as their own turn (packages/engine/src/run/planning-questions.ts, `answersMessage`).
- The chat shows a confirmed proposal as `filing…` and then `filed as <id>`, but not whether its backlog PR is open, merged or failed.
- `#revisable` resolves an edit's target only from the office's index, which follows the base as last fetched (every `polling.fetchSeconds`), so a story the session filed whose PR merged after the last fetch is unknown.

Change:

- When the maintainer's decisions on a turn's proposals, questions and cards are all made, and the filings they caused have landed (each filed story merged on the base, or failed), dipo sends the held notes and the filing status as the session's next turn by itself, with no message from the maintainer. The planning prompt tells the session that such a turn means: go on with the plan it stated, or end with a question, a proposal or a short summary of what is done. At most a fixed number of such turns follow each other without a maintainer message (a constant like `AUTO_REFUSALS_MAX`), so it never loops; one more waits for the maintainer and the chat says so.
- The chat shows each confirmed proposal's filing as it goes: filing, in backlog PR #n, merged as <id> (with the Ready gate's line), or failed with the lane's reason; and one status line under the thread saying whether the planner is working or waits for the maintainer.
- An edit of a story this session filed, once its filing merged, is accepted before dipo's base has fetched it: dipo fetches and indexes once, through the same refresh DIPO-104 uses for an unknown story (packages/engine/src/stories/feature.ts), before `#revisable` refuses it. One mechanism: no second index.

Not in this story: what the planner proposes, the proposal card's layout (DIPO-621), and the confirm feedback of NEXT UP (DIPO-613).

```dipo
branch: "DIPO-622/planner-continues"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a session with one open proposal: the maintainer confirms it, the lane files it and its PR merges; the session gets one turn with the confirm line and the filing status, without a maintainer message; fails on main"
    - kind: "automated"
      check: "(unit) a session that keeps proposing and getting confirmed: after the cap of automatic turns in a row, the next waits for a maintainer message and the chat view says it waits"
    - kind: "automated"
      check: "(unit) while a proposal, question or card still waits for the maintainer, or a filing has not landed, no automatic turn is sent"
    - kind: "automated"
      check: "(unit, TUI) a confirmed proposal shows filing, in backlog PR #n, merged as <id> with the gate line, or failed with its reason, from the lane's progress; and the thread shows whether the planner works or waits; fails on main"
    - kind: "automated"
      check: "(unit) an edit of a story the session filed, merged after the base's last fetch: dipo fetches once and accepts the edit; an edit of a story no session filed and no fetch knows is still refused with planning.storyUnknown; fails on main"
    - kind: "manual"
      check: "a planning session in the TUI whose plan has several steps; confirm the first proposal and do nothing else"
      expect: "the chat shows the filing go to merged, then the planner continues with its next step on its own until it asks something"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Once the maintainer's decisions on a turn are made and their filings landed, the session gets its next turn by itself, capped so it never loops
- [ ] #2 The chat shows each confirmed proposal's filing state (filing, PR open, merged with its id, failed with its reason) and whether the planner works or waits
- [ ] #3 An edit of a story the session filed is accepted after a one-time fetch when the base has not fetched it yet
<!-- AC:END -->
