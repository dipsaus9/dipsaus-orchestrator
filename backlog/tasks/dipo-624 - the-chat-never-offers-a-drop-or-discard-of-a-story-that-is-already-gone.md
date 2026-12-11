---
id: DIPO-624
title: the chat never offers a drop or discard of a story that is already gone
status: Refined
assignee: []
created_date: '2026-12-11 15:19'
updated_date: '2026-12-11 15:19'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/planning.ts
  - packages/engine/src/run/planning-session.ts
priority: medium
type: bug
ordinal: 577000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat never to offer me a drop or discard of a story that is already gone, so that I do not keep answering the same stale card.

Why (2026-12-11, maintainer, field test of a new office): "I keep getting these prompts": the planner offered a `dipo drop TALK-5` command card again and again after TALK-5 had already been dropped (its backlog PR #11 merged, the task archived, dipo closed the story as Removed at 15:04 UTC). The planning session's copy of the base is from its start and is not refreshed, so the planner does not see its own drop land; dipo knew, and let the card through.

In the code (packages/engine/src/run/chat-cards.ts, DIPO-525, 0026): cards that resume, run, approve, reject, update or resume starts are held to their command's precheck (`prechecked`), and a ready card to stories that are not running, parked or done. Drop and discard have no card of their own: they are `command` cards whose Yes opens their prompt, and `resolveLine` only refuses a story the office does not know. A Removed or Done story is still known, so the card passes.

Change:

- A `command` card whose line is a drop or a discard is held to that command's own refusal (`story.notDroppable` and the other refusals of packages/engine/src/run/planning.ts, e.g. the story is already Removed or Done), through the same `prechecked` path as the other cards; a refused card goes back to the session with its reason, as every refused card does (`cardRefusalMessage`).
- The Yes re-checks it, as the other prechecked cards do.

Not in this story: refreshing the planning session's base copy, and planner prompts.

```dipo
branch: "DIPO-624/stale-drop-card"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a drop command card for a story that is Removed, and one for a story that is Done, are refused with the command's reason and the session is told; fails on main"
    - kind: "automated"
      check: "(unit) a drop and a discard card for a story they can act on still pass and open their prompt on Yes; a story that became Removed between the card and the Yes is refused at the Yes"
    - kind: "manual"
      check: "in a planning chat, drop a story, then ask the planner to drop it again"
      expect: "no card appears; the planner is told the story is already dropped"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A drop or discard command card is refused with the command's reason when the story is already Removed or Done, and the session is told why
- [ ] #2 Drop and discard cards that can act still pass, and the Yes re-checks them
<!-- AC:END -->
