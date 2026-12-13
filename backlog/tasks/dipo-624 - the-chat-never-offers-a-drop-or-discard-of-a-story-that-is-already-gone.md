---
id: DIPO-624
title: the chat never offers a drop or discard card that cannot do anything
status: Done
assignee: []
created_date: '2026-12-11 15:19'
updated_date: '2026-12-13 09:32'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/planning.ts
  - packages/engine/src/run/discard.ts
  - packages/tui/src/chat-card-state.ts
modified_files:
  - packages/engine/src/run/card-prechecks.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/discard.ts
  - packages/engine/src/run/planning.ts
  - packages/engine/test/run/chat-cards.test.ts
priority: medium
type: bug
ordinal: 577000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat never to offer me a drop or discard card that cannot do anything, so that I do not keep answering the same stale card.

Why (2026-12-11, maintainer, field test of a new office): "I keep getting these prompts": the planner offered a `dipo drop TALK-5` command card again and again after TALK-5 had already been dropped (its backlog PR #11 merged, the task archived, dipo closed the story as Removed at 15:04 UTC). The planning session's copy of the base is from its start and is not refreshed, so the planner does not see its own drop land; dipo knew, and let the card through.

In the code: a drop or discard line is not in `resolveLine`'s table (packages/engine/src/run/chat-cards.ts, the `default` branch returns null), so `commandCardProblems` runs no story lookup and no precheck for it: any drop or discard card passes, even for a story the office does not know. `CardPrechecks` and `CHECKS` have no drop or discard entry, and packages/engine/src/run/planning.ts has only `parkPrecheck` and `readyPrecheck`. `story.drop` itself answers a Removed story with success and `changed: false` (the 0005 target state) and refuses only a Done one (`story.notDroppable`), an active one (`story.active`) or one with dependents (`story.hasDependents`); discard is meant for a Done story's leftovers (packages/engine/src/run/discard.ts) and refuses with `story.prMerged` or `story.notDiscardable`. A drop or discard card's Yes sends nothing to the engine: it opens the TUI's typed-id prompt (packages/tui/src/chat-card-state.ts).

Change:

- New `dropPrecheck` (planning.ts) and `discardPrecheck` (discard.ts), state-only, used by their commands and by the card check, as `parkPrecheck` is. The drop precheck refuses a story the office does not know, a story that is Removed, one whose drop is written but not yet archived (`#dropWritten`), and its state-only refusals (Done, `story.active`, `story.hasDependents`); the git steps stay in the command. The discard precheck holds discard's own state-only refusals and accepts a Done story with leftovers.
- A drop or discard command card is held to that precheck in `commandCardProblems`; a refused card goes back to the session with its reason (`cardRefusalMessage`), as every refused card does. The card keeps no `run`: its Yes still opens the typed-id prompt, never runs the command directly.

Not in this story: a re-check when the prompt opens (the command run from the prompt still answers as today), refreshing the planning session's base copy, and planner prompts.

```dipo
branch: "DIPO-624/stale-drop-card"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a drop command card for a Removed story, for a story whose drop is written but not archived, for a Done story, and for a story the office does not know is refused with the precheck's reason and the session is told; fails on main"
    - kind: "automated"
      check: "(unit) a discard card for a Done story with leftovers passes; one discard refuses (story.prMerged or story.notDiscardable) is refused; fails on main"
    - kind: "automated"
      check: "(unit) a drop card that can act passes, carries no run, and its Yes opens the typed-id prompt"
    - kind: "automated"
      check: "(unit) story.drop and story.discard give the same answers as before through their new prechecks"
    - kind: "manual"
      check: "in a planning chat, drop a story, then ask the planner to drop it again"
      expect: "no card appears; the planner is told the story is already dropped"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A drop card for a story that is Removed, being dropped, Done, active, has dependents or is unknown is refused by a state-only drop precheck, and the session is told why
- [x] #2 A discard card is held to discard's own state-only refusals and still passes for a Done story with leftovers
- [x] #3 Drop and discard cards that can act carry no run and their Yes opens the typed-id prompt; the commands answer as before
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 09:32 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 65,909 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
