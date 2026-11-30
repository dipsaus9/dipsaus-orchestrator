---
id: DIPO-536
title: >-
  Scroll the chat: PgUp/PgDn and the wheel in the dock, panel and Chat full
  screen
status: Done
assignee: []
created_date: '2026-11-30 12:17'
updated_date: '2026-11-30 13:43'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-529
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat.tsx
  - packages/tui/src/chat-layout.ts
  - packages/tui/src/app.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/mouse.ts
  - packages/tui/src/keys.ts
  - docs/design/tui-v2/keymap.json
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/chat.test.tsx
modified_files:
  - docs/design/tui-v2/keymap.json
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-layout.ts
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/keys.ts
  - packages/tui/src/mouse.ts
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/screen.tsx
type: bug
ordinal: 495000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to scroll back through the chat with PgUp, PgDn and the mouse wheel so that I can read an answer longer than the chat's window without losing my place when the next one arrives.

The chat cannot scroll anywhere today. conversationRows (packages/tui/src/planning.tsx:1130-1150) always returns the last `room` rows of the transcript; only a focused fold pulls the window up. Both the panel and dock (chatRows, packages/tui/src/chat-rows.ts:114-145) and Chat full screen (PlanningMode, planning.tsx:1248) draw through it, so the top of any answer taller than the window cannot be reached.

The wheel is dead too: the TUI turns mouse reporting on for the whole screen (MOUSE_ON, packages/tui/src/colour.tsx:172), which takes the wheel from the terminal's own scrollback, but only the Desk acts on a report (packages/tui/src/mouse.ts:5; useDeskMouse, packages/tui/src/app.tsx:281-292).

What to build:
- One scroll position per chat thread, kept in the Planning state, shared by the panel, the dock and Chat full screen, and reset to the bottom when the thread changes.
- While the chat has the keyboard (the dock or Chat full screen), PgUp and PgDn scroll the conversation by a page (the conversation rows the window shows), as Roles does (packages/tui/src/roles.tsx:126-127). PgUp and PgDn while a room has the keyboard stay that room's own (Desk preview, Roles).
- The wheel over the chat panel, the dock or Chat full screen scrolls it by WHEEL_ROWS, whatever has the keyboard; the wheel elsewhere stays as it is (the Desk's handling, home.tsx:1087-1140). That needs the chat's screen area (its placement from chat-layout.ts and the Screen's layout) for the hit test.
- Scrolled up, the chat stays where it is when a new answer or more of the current answer arrives: the rows on screen do not move. A dim line at the foot of the conversation reads `paused · PgDn to follow` (the Run's rule, docs/design/tui-v2/keymap.json:834). Reaching the bottom with PgDn or the wheel follows again and the line goes.
- A focused fold keeps pulling the window to itself, as today.
- The footer of the dock and of Chat full screen offers `PgUp PgDn scroll` (keys.ts registry and the keymap file, as rolesScroll at keys.ts:748).

The strip (two rows) and the one-row line do not scroll: they show the latest answer only.

## What it does not do
- The two-row strip and the one-row line do not scroll; they keep showing the latest answer only
- No drag, text selection or click handling in the chat; only the wheel
- No change to when an answer counts as seen while the chat is paused above it
- No scroll for the Run stream, story reader or other rooms; DIPO-529 keeps each room's own scroll

## ADR lines that change
None.

## Risks and choices
- other: Depends on DIPO-529, which is running and changes app.tsx and home.tsx; running both at once would likely end in conflict hand-offs
- tier: M assumes the chat's screen area can be found from chat-layout and the Screen without a layout rewrite; if not, the wheel half may need its own story

```dipo
branch: "DIPO-536/scroll-chat-pgup-pgdn-wheel-dock-panel"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) conversationRows with a scroll position above the bottom returns the earlier rows, and at the bottom the last rows as today"
    - kind: "automated"
      check: "(unit) PgUp then PgDn with the chat focused in the dock moves the conversation a page up and back; with the room focused on the Desk, PgDn still scrolls the Desk preview"
    - kind: "automated"
      check: "(unit) a wheelUp report over the chat panel scrolls the conversation by WHEEL_ROWS; one over the Desk list still moves the Desk focus"
    - kind: "automated"
      check: "(unit) scrolled up, a new answer leaves the drawn rows unchanged and adds the paused · PgDn to follow line; PgDn to the bottom shows the new answer and drops the line"
    - kind: "automated"
      check: "(unit) the dock and Chat full screen show the same scroll position for a thread, and a new thread starts at the bottom"
    - kind: "manual"
      check: "In a real terminal, ask dipo for a long answer in the dock on the Floor, scroll up with the wheel and with PgUp, then send another message"
      expect: "The top of the long answer is reachable; while scrolled up the view holds still with the paused line, and PgDn to the bottom shows the new answer"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 PgUp in the dock and in Chat full screen shows the rows above the window, a page at a time, and PgDn moves back down
- [x] #2 The wheel over the chat panel, the dock or Chat full screen scrolls the conversation by WHEEL_ROWS rows, also while the room has the keyboard
- [x] #3 The wheel and PgUp/PgDn outside the chat do what they did before: the Desk list and preview, Roles
- [x] #4 Scrolled up, a new answer or a growing answer leaves the rows on screen unchanged and a dim line paused · PgDn to follow shows
- [x] #5 Scrolling back to the bottom follows new answers again and removes the paused line
- [x] #6 The panel, the dock and Chat full screen share one scroll position per thread, and a new or switched thread starts at the bottom
- [x] #7 The dock's and Chat full screen's footer offer PgUp PgDn scroll, and the keymap file holds the same entry
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-30 13:43 UTC
- Criteria met: 7 of 7 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 174,248 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
