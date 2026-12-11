---
id: DIPO-626
title: a planning session that cannot start says why in the chat and keeps my message
status: Refined
assignee: []
created_date: '2026-12-11 15:29'
updated_date: '2026-12-11 15:29'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/checklist.tsx
  - packages/contract/src/work.ts
  - packages/engine/src/run/planning-session.ts
priority: medium
type: bug
ordinal: 579000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to tell me when a planning session could not start, with the reason, and to keep my message so I can send it again, so that I never stare at a silent chat or have to rewrite a long goal.

Why (2026-12-11, field test of a new office): the maintainer sent a long goal to the first planning session of a new office. The session ended `start-failed` (its box could not be made; the cause was an expired proxy certificate, its own story), and the chat showed nothing: "It doesnt respond in planning?". The next message silently started a new session, which failed the same way. Afterwards the goal text was gone from the TUI: "What was my text for the planning session. I lost it"; it was recovered from dipo's change log by hand.

The engine already records it: `planning.ended` carries `reason: start-failed` and the detail (`its box could not be made: …`), and the view holds the queued messages (packages/contract/src/work.ts, `queued`). The chat column (packages/tui/src/planning.tsx) does not show an ended session's reason; only the checklist has words for it (packages/tui/src/checklist.tsx, `endedWords`).

Change:

- When a planning session ends with `start-failed` (or another ending that is not the maintainer's own `/end`), the chat shows one line with the ending's words and the detail's first line, in the thread where it happened.
- The maintainer's messages that the failed session never answered come back into the input (the last one, or all of them joined), so Enter sends them again to the next session.

Not in this story: why the box could not be made (DIPO-625) and a retry button.

```dipo
branch: "DIPO-626/planning-start-failed-shown"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit, TUI) a planning view whose session ended start-failed with a detail shows one line with the reason and the detail's first line; fails on main"
    - kind: "automated"
      check: "(unit, TUI) the unanswered messages of a session that ended start-failed are put back in the input, and Enter sends them; a session the maintainer ended with /end puts nothing back; fails on main"
    - kind: "manual"
      check: "make a planning session fail to start (e.g. no box backend), send a long message"
      expect: "the chat says it could not start and why, and the message is back in the input"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A planning session that ends start-failed, or any ending that is not the maintainer's /end, shows its reason and detail in the chat
- [ ] #2 The maintainer's unanswered messages of that session come back into the input to send again
<!-- AC:END -->
