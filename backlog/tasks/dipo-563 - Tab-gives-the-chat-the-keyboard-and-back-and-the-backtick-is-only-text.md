---
id: DIPO-563
title: 'Tab gives the chat the keyboard and back, and the backtick is only text'
status: Parked
assignee: []
created_date: '2026-12-01 15:06'
updated_date: '2026-12-01 17:13'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies: []
references:
  - packages/tui/src/app.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/home.tsx
  - packages/tui/src/keys.ts
  - packages/tui/src/desk-preview.ts
  - packages/tui/src/queue.tsx
  - packages/tui/src/retro.tsx
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/palette.test.tsx
  - packages/tui/src/focus.test.tsx
  - packages/tui/src/desk-mocks.test.tsx
  - packages/tui/test/support/mock-screens.ts
  - docs/design/tui-v2/keymap.json
  - docs/design/chat-and-activity/spec.md
  - docs/design/chat-and-activity/screens
  - docs/design/chat-cli/screens
  - docs/design/tui-v2/screens
  - docs/decisions/0009-tui.md
modified_files:
  - docs/decisions/0009-tui.md
  - docs/design/chat-and-activity/README.md
  - docs/design/chat-and-activity/keymap-additions.json
  - docs/design/chat-and-activity/migration.md
  - docs/design/chat-and-activity/screens/01-queue-with-dock.txt
  - docs/design/chat-and-activity/screens/03-floor-background.txt
  - docs/design/chat-and-activity/screens/05-run-with-dock-wide.txt
  - docs/design/chat-and-activity/screens/06-desk-jump-and-line.txt
  - docs/design/chat-and-activity/screens/07-states.txt
  - docs/design/chat-and-activity/screens/08-desk-chat-panel.txt
  - docs/design/chat-and-activity/screens/09-queue-chat-strip.txt
  - docs/design/chat-and-activity/screens/10-queue-now.txt
  - docs/design/chat-and-activity/screens/11-queue-plan.txt
  - docs/design/chat-and-activity/spec.md
  - docs/design/chat-cli/screens/03-input-menus.txt
  - docs/design/chat-cli/screens/05-panel.txt
  - docs/design/chat-cli/spec.md
  - docs/design/tui-v2/keymap.json
  - docs/design/tui-v2/screens/01-desk.txt
  - docs/design/tui-v2/screens/02-floor.txt
  - docs/design/tui-v2/screens/03-run.txt
  - docs/design/tui-v2/screens/04-story-reader.txt
  - docs/design/tui-v2/screens/06-retro.txt
  - docs/design/tui-v2/screens/09-palette.txt
  - docs/design/tui-v2/screens/10-test-overlay.txt
  - docs/design/tui-v2/screens/12-states.txt
  - docs/design/tui-v2/screens/13-keys-overlay.txt
  - docs/design/tui-v2/screens/14-desk-proposals.txt
  - docs/design/tui-v2/screens/16-narrow.txt
  - docs/design/tui-v2/screens/17-themes.txt
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat-slash.test.tsx
  - packages/tui/src/chat-slash.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/desk.test.tsx
  - packages/tui/src/detail.test.tsx
  - packages/tui/src/focus.test.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/home.tsx
  - packages/tui/src/keys.ts
  - packages/tui/src/overview.test.tsx
  - packages/tui/src/palette.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/queue.tsx
  - packages/tui/src/retro.test.tsx
  - packages/tui/src/retro.tsx
type: enhancement
ordinal: 520000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want Tab to move the keyboard between the room and the chat, with room key 5 for Chat full screen, so that I reach the chat with a key that is easy to type on any keyboard.

DIPO-526 put the chat on the backtick key, which is awkward to type:
- app.tsx:128 (onFocusKey): backtick gives the chat the keyboard; focusChat (app.tsx:390-393) opens Chat full screen below the strip width.
- chat.tsx:296-300: a backtick in the focused chat opens full screen.
- planning.tsx:1005 (leavesChat) and app.tsx:537: a backtick on an empty input leaves Chat full screen.
- home.tsx:1163 and keys.ts:343 (ASK_FIRST): backtick on a QUESTION is the Ask dipo first button (desk-preview.ts:421, home.tsx:1465).
- Hints: keys.ts:879-888 (chat, ask), keys.ts:926-933 (chatFullScreen), chat.tsx:201 (the strip's key span), queue.tsx:800 (the blocker line).

Tab is free in the rooms: the keymap's L0 already calls it next pane (docs/design/tui-v2/keymap.json:54-62), and the chat spec has Tab move between the dock and the room (docs/design/chat-and-activity/spec.md:61). In the chat, Tab already gives the keyboard back (chat.tsx:309-312). Only Retro uses Tab, to switch its tier and type tables (retro.tsx:193, keys.ts:722).

Change, as the maintainer chose:
- Tab in a room where the chat can show does what the backtick does today: it shows the chat if it is hidden and gives it the keyboard, and below the strip width it opens Chat full screen.
- Tab in the panel or dock gives the keyboard back, as today.
- Tab on a QUESTION desk item is Ask dipo first; ASK_FIRST names Tab, and the home.tsx:1163 branch goes.
- The backtick has no binding anywhere. In a chat input it is typed like any other character, including on an empty input in Chat full screen.
- Chat full screen opens with room key 5 (app.tsx:142). The double press and the chatFullScreen hint go. On an empty input, the room digits 1-4 and 6 still leave Chat full screen. Tab in full screen keeps its links and rail role (planning.tsx:1046-1051).
- In Retro, t switches the tier and type tables in place of Tab.
- Every hint that names the backtick names Tab: footers, the strip's dim 'tab to type', the Queue blocker line, the keys overlay.

The design changes in the same PR:
- keymap.json: the entries chat, chatFullScreen (removed), chatLeave, the Retro table entry and the dock entries.
- chat-and-activity/spec.md P6, P7 and the narrow row (lines 45, 46, 52).
- Every mock under docs/design that shows the backtick key (about 31 files across tui-v2, chat-and-activity and chat-cli screens), still held by expectScreen.
- Tests that press the backtick (chat.test.tsx, chat-cli.test.tsx, planning.test.tsx, palette.test.tsx, focus.test.tsx) press Tab or 5 instead.

## What it does not do
- Does not add a key inside the focused chat for full screen; 5 from a room is the way in
- Does not change Esc, the backslash toggle, the attention keys or the room digits
- Does not change how the chat panel, strip or line are laid out

## ADR lines that change
- docs/decisions/0009-tui.md, Replaced: new line: - The backtick to give the chat the keyboard and a second backtick for Chat full screen (DIPO-526). Replaced by Tab both ways and 5 for full screen; Retro's table switch moved to t (2026-12-01).

## Risks and choices
- other: Full screen on 5 only and Retro's table on t are the planner's picks, not the maintainer's answers; decline or edit if either is wrong
- other: From the dock, reaching full screen takes Tab back to the room and then 5, since digits typed in the dock are text
- tier: The code change is small, but about 31 mock files and five test files change; M may run close to its budget, as DIPO-553 did at S

```dipo
branch: "DIPO-563/tab-gives-chat-keyboard-back-backtick-is"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) Tab on the Desk, Floor, Queue and Retro gives the chat the keyboard, and Tab again gives it back to the same room"
    - kind: "automated"
      check: "(integration) Tab with the chat hidden shows it and focuses it; below the strip width Tab opens Chat full screen"
    - kind: "automated"
      check: "(integration) Tab on a QUESTION desk item focuses the chat with that question as its place"
    - kind: "automated"
      check: "(integration) a backtick in a room changes nothing, and a backtick in the dock and in Chat full screen lands in the input as text"
    - kind: "automated"
      check: "(integration) 5 opens Chat full screen, and 1 on an empty input leaves it for the Desk"
    - kind: "automated"
      check: "(integration) t in Retro switches the tier and type tables"
    - kind: "automated"
      check: "(unit) the keys registry and keymap.json hold the same keys and none is the backtick"
    - kind: "automated"
      check: "(integration) the changed mocks under docs/design pass expectScreen"
    - kind: "manual"
      check: "Open dipo tui on a wide terminal, press Tab on the Desk, type a message with a backtick in it, press Tab, then press 5"
      expect: "The chat takes the keyboard, the backtick is typed in the message, Tab returns to the Desk, and 5 opens Chat full screen"
park:
  reason: "verify-failing"
  from: "In Progress"
  note: "required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.\nJob: ci-ok\nFailing steps: none found\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/46697454489/job/142832318937\nLocations:\n- none found\nLast log lines:\nno log: it failed because other jobs of its workflow run failed (smoke (darwin-arm64)).\nBudget: 72 turns used, 128 left; 99 minutes used, 0 left; 198,917 tokens used, 601,083 left.\n\nRequired check smoke (darwin-arm64) failed on the pushed head.\nJob: smoke (darwin-arm64)\nFailing steps: none found\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/46697454489/job/142821454533\nLocations:\n- none found\nLast log lines:\n(no output)\nBudget: 72 turns used, 128 left; 99 minutes used, 0 left; 198,917 tokens used, 601,083 left."
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 In every room where the chat can show, Tab shows the chat if it is hidden and gives it the keyboard
- [x] #2 Below the strip width, Tab in a room opens Chat full screen
- [x] #3 With the panel or the dock holding the keyboard, Tab gives it back to the room
- [x] #4 Tab on a QUESTION desk item gives the chat the keyboard with that question, and the Ask dipo first button shows Tab
- [x] #5 The backtick does nothing in a room and is typed as text in every chat input, including an empty input in Chat full screen
- [x] #6 Room key 5 opens Chat full screen from a room; a second press of a focus key no longer does, and the dock footer offers no full-screen key
- [x] #7 In Chat full screen, 1-4 and 6 on an empty input still leave for the room, and Tab still steps the links
- [x] #8 In Retro, t switches the tier and type tables, and Tab gives the chat the keyboard
- [x] #9 Every footer, the strip input hint, the Queue blocker line and the keys overlay show Tab where they showed the backtick
- [x] #10 keymap.json and the keys registry agree, with no entry bound to the backtick
- [x] #11 Every changed mock passes expectScreen
- [x] #12 ADR 0009 Replaced records the backtick chat keys and what replaced them
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 17:13 UTC: verify-failing
- Detail: required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.
- Run: run_01M8S2SVYX5SJ9S936FS1YVPGP
- Criteria met: 12 of 12 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 2 of 2
- Review rounds: 2, failed 0 of 3
- Budget used: 198,917 of 800,000 tokens; 72 of 200 turns; 100 of 90 minutes
- Last good commit: cd781ed19347470e66dbe18de89bfa85d508c4ef
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 16:57 UTC
- Criteria met: 12 of 12 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 198,917 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
