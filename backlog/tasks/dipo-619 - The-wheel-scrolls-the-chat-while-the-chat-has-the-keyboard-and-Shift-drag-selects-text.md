---
id: DIPO-619
title: >-
  The wheel scrolls the chat while the chat has the keyboard, and Shift-drag
  selects text
status: Done
assignee: []
created_date: '2026-12-11 10:41'
updated_date: '2026-12-11 10:59'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - packages/tui/src/run.tsx
  - packages/tui/src/app.tsx
  - packages/tui/src/mouse.ts
  - packages/tui/src/run.test.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/chat-cli.test.tsx
modified_files:
  - packages/tui/src/app.tsx
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/mouse.ts
  - packages/tui/src/run.test.ts
  - packages/tui/src/run.tsx
type: enhancement
ordinal: 573000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the mouse wheel to scroll the chat while I type in it, so that scrolling shows me earlier parts of the conversation instead of putting my previous message in the input.

Why (2026-12-11, maintainer, in Warp): scrolling in the chat recalls the previous message instead of scrolling. Up already recalls a message, so the wheel need not.

Cause: DIPO-562 turns mouse reporting off while the chat has the keyboard, so a plain drag selects text (packages/tui/src/run.tsx:148-153, switched from packages/tui/src/app.tsx:610-614 and :693). With reporting off the TUI gets no wheel report. It writes CSI ?1007l once at start (run.tsx:137) so the terminal does not turn the wheel into Up and Down, but a terminal that ignores it sends Up, and Up on an empty input recalls the previous message (packages/tui/src/planning.tsx:1024-1037). The wheel handler is still there (app.tsx:349-351, planning.tsx:265-269), and keymap.json:1243 already says the wheel over the chat scrolls it whatever has the keyboard.

The maintainer chose on 2026-12-11: the wheel wins, and a drag selects text with a modifier held. Warp selects on Shift-drag while reporting is on (Warp docs, Full-screen apps), and iTerm2 on Option-drag. /copy (DIPO-561) still copies a whole answer.

Change:
- Mouse reporting stays on while the chat has the keyboard, in the panel, the dock and Chat full screen. The chat switch of the Mouse in run.tsx goes, and so do the app's mouse action (app.tsx:244-245) and useChatMouse.
- The start still writes ?1007l once. --no-mouse and --inline keep reporting off everywhere, as today. Every way out, Ctrl-Z included, still turns reporting off, and SIGCONT turns it on again whatever has the keyboard.
- Up and Down keep their recall (DIPO-546), and Up still leaves a typed draft alone.
- The comments of run.tsx (lines 5-6, 51-55), app.tsx (244) and mouse.ts (1-5) say reporting stays on in the chat and a drag needs the terminal's modifier.

## What it does not do
- Does not add text selection inside the TUI: a drag selects only with the terminal's modifier (Shift in Warp)
- Does not change Up and Down: they still recall earlier messages
- Does not filter or reinterpret arrow keys as wheel steps
- Does not change /copy or the c copy of a card
- Does not stop a Desk click acting while the dock has the keyboard, as it did before DIPO-562

## ADR lines that change
None.

## Risks and choices
- other: A plain drag in the chat no longer selects text; you hold Shift in Warp (Option in iTerm2). This reverses DIPO-562's criterion 1 on purpose
- other: In Warp the wheel reaches the TUI only while Enable Mouse Reporting and Scroll Reporting are on (the default)
- other: With reporting on, a click on the Desk acts while the dock has the keyboard again, as before DIPO-562

```dipo
branch: "DIPO-619/wheel-scrolls-chat-while-chat-has"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) run.test.ts: the start writes ?1007l once and reporting on once; Tab into the chat and 1 back out write no reporting off code and no second on"
    - kind: "automated"
      check: "(unit) run.test.ts: a start with the dock focus restored leaves reporting on, and SIGTSTP then SIGCONT writes off then on again"
    - kind: "automated"
      check: "(unit) run.test.ts: --no-mouse and --inline write no ?1007l and no reporting code while the chat takes and gives back the keyboard"
    - kind: "automated"
      check: "(integration) chat.test.tsx: with the chat focused in the dock and a typed draft, a wheel-up report over it scrolls the conversation and the draft is unchanged"
    - kind: "automated"
      check: "(integration) chat-cli.test.tsx: Up on an empty input recalls the previous message, and Up on a typed draft leaves it"
    - kind: "manual"
      check: "In Warp, after the merge and a rebuilt dipo, open Chat full screen and the dock with the chat focused, turn the wheel with an empty input and with a draft, then Shift-drag over an answer"
      expect: "The wheel scrolls the conversation and never puts a previous message in the input, and Shift-drag selects the text"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Giving the chat the keyboard (panel, dock or Chat full screen) and taking it back writes no mouse reporting off code, and reporting stays on throughout
- [x] #2 A wheel report over the chat while the chat has the keyboard scrolls the conversation by the wheel step, and the input, empty or holding a draft, is unchanged
- [x] #3 The start writes ?1007l once, and --no-mouse and --inline write no reporting on code and no ?1007l, as before
- [x] #4 Reporting is turned off on quit, a signal, Ctrl-Z and a crash, and SIGCONT turns it on again while the chat has the keyboard
- [x] #5 Up on an empty input still recalls the previous message, and Up on a typed draft still leaves it unchanged
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 10:59 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 47,346 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
