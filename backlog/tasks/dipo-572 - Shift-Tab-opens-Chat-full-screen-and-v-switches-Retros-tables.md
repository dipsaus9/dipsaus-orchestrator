---
id: DIPO-572
title: Shift-Tab opens Chat full screen and v switches Retro's tables
status: Done
assignee: []
created_date: '2026-12-02 08:42'
updated_date: '2026-12-02 09:59'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies: []
references:
  - packages/tui/src/app.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/retro.tsx
  - packages/tui/src/keys.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/desk-mocks.test.tsx
  - packages/tui/test/support/mock-screens.ts
  - docs/design/tui-v2/keymap.json
  - docs/design/tui-v2/spec.md
  - docs/design/chat-and-activity/spec.md
  - docs/design/tui-v2/screens/06-retro.txt
  - docs/design/chat-and-activity/screens
  - docs/design/chat-cli/screens
  - docs/decisions/0009-tui.md
modified_files:
  - docs/decisions/0009-tui.md
  - docs/design/chat-and-activity/screens/01-queue-with-dock.txt
  - docs/design/chat-and-activity/screens/05-run-with-dock-wide.txt
  - docs/design/chat-and-activity/spec.md
  - docs/design/tui-v2/keymap.json
  - docs/design/tui-v2/screens/02-floor.txt
  - docs/design/tui-v2/screens/06-retro.txt
  - docs/design/tui-v2/spec.md
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/keys.ts
  - packages/tui/src/overview.test.tsx
  - packages/tui/src/retro.test.tsx
  - packages/tui/src/retro.tsx
  - packages/tui/test/support/harness.ts
type: enhancement
ordinal: 529000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want Shift-Tab to open Chat full screen from a room or from the chat, and v to switch Retro's tables, so that the chat keys pair with Tab and Retro's switch reads as a view.

DIPO-563 (Done) moved the chat from the backtick to Tab. It left Chat full screen on room key 5 only, with no full-screen key while the panel or dock holds the keyboard (digits are text there), and moved Retro's tier and type switch from Tab to t. The maintainer chose afterwards: Shift-Tab for full screen, v for Retro's tables.

Where it lives (line numbers from before DIPO-563; follow the names):
- Room keys: onFocusKey in packages/tui/src/app.tsx (Tab gives the chat the keyboard there since DIPO-563); fullScreen and focusChat in app.tsx (about :388-393).
- The focused chat: chatKey in packages/tui/src/chat.tsx (Tab gives the keyboard back).
- Chat full screen: planningKey in app.tsx and leavesChat and inputKey in packages/tui/src/planning.tsx (Tab steps the links or the rail).
- Retro: onTableKey in packages/tui/src/retro.tsx (t since DIPO-563); retroTable in packages/tui/src/keys.ts.
- Ink reports Shift-Tab as key.tab with key.shift set. No code reads Shift-Tab today: the only key.shift check is the new-line rule in packages/tui/src/composer.tsx:57, which Tab never reaches. Check this with a test that sends the real sequence ESC [ Z.

Change:
- Shift-Tab in a room where the chat can show opens Chat full screen, at any width.
- Shift-Tab with the panel or dock holding the keyboard opens Chat full screen, with the input's text kept.
- Shift-Tab in Chat full screen goes back to the room it was opened from, whatever the input holds. 1-4 and 6 on an empty input still leave as today.
- Room key 5 keeps opening Chat full screen as the room digit; nothing else about 5 changes.
- Plain Tab keeps every role DIPO-563 gave it, including stepping the links in Chat full screen.
- Retro: v switches the tier and type tables; t does nothing there.
- Hints name shift-tab, written as keymap.json writes shift-⏎. The dock and panel footer shows 'shift-tab full screen' (chatFullScreen in keys.ts and keymap.json, key shift-tab), the room footers that offer the chat show it where room space allows, and the keys overlay lists it. Retro's footer reads 'v tier · type'.

The design changes in the same PR:
- docs/design/tui-v2/keymap.json, chat-and-activity/spec.md P6 and the narrow row, tui-v2/spec.md where it names Retro's switch.
- The mocks whose footers change, still held by expectScreen: 06-retro.txt, and the dock, panel and full screen mocks such as 01-queue-with-dock, 02-chat-room, 05-run-with-dock-wide, 07-states, 09-queue-chat-strip, chat-cli 01-chat-working, 02-chat-card and 05-panel.

## What it does not do
- Does not remove room key 5; it stays the room digit of Chat full screen
- Does not change Tab, Esc, the backslash toggle or the room digits
- Does not stack Retro's two tables; one shows at a time, as today

## ADR lines that change
- docs/decisions/0009-tui.md, Replaced: new line: - Room key 5 as the only way into Chat full screen, and t for Retro's tables (DIPO-563, 2026-12-01). Replaced by Shift-Tab to and from Chat full screen, with 5 kept as the room digit, and v (2026-12-02).

## Risks and choices
- other: Keeping 5 as the room digit is the planner's call; the maintainer chose Shift-Tab without saying 5 should go
- other: A terminal or multiplexer that does not send ESC [ Z for Shift-Tab leaves 5 as the only way in; the test covers Ink's reading, not every terminal
- tier: The keys are a few lines, but about ten mocks change; M keeps headroom after DIPO-553 ran over at S

```dipo
branch: "DIPO-572/shift-tab-opens-chat-full-screen-v"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) the escape sequence of Shift-Tab on the Desk opens Chat full screen, and Shift-Tab there returns to the Desk"
    - kind: "automated"
      check: "(integration) with the dock holding the keyboard and text in its input, Shift-Tab opens Chat full screen with the same text in the input"
    - kind: "automated"
      check: "(integration) Tab in Chat full screen still steps the links, and 5 from the Queue still opens Chat full screen"
    - kind: "automated"
      check: "(integration) v in Retro switches the tier and type tables, and t leaves the table as it is"
    - kind: "automated"
      check: "(unit) the keys registry and keymap.json agree, with chatFullScreen on shift-tab and the Retro table key on v"
    - kind: "automated"
      check: "(integration) 06-retro.txt and the changed dock, panel and full screen mocks pass expectScreen"
    - kind: "manual"
      check: "In dipo tui, press Tab on the Desk, type a few words, press Shift-Tab, press Shift-Tab again, then open Retro and press v"
      expect: "Chat opens full screen with the words in the input, the second Shift-Tab returns to the Desk, and v switches Retro from the tier table to the type table"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Shift-Tab in a room where the chat can show opens Chat full screen
- [x] #2 Shift-Tab with the panel or dock holding the keyboard opens Chat full screen and keeps the text in the input
- [x] #3 Shift-Tab in Chat full screen goes back to the room it was opened from
- [x] #4 Room key 5 still opens Chat full screen, and 1-4 and 6 on an empty input still leave it
- [x] #5 Tab keeps its DIPO-563 roles: room to chat, chat to room, and the links in Chat full screen
- [x] #6 In Retro, v switches the tier and type tables and t does nothing
- [x] #7 The dock and panel footer, the keys overlay and keymap.json name shift-tab for full screen, and Retro's footer names v
- [x] #8 keymap.json and the keys registry agree
- [x] #9 Every changed mock passes expectScreen
- [x] #10 ADR 0009 Replaced records 5 and t of DIPO-563 and what replaced them
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-02 09:59 UTC
- Criteria met: 10 of 10 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 155,440 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
