---
id: DIPO-614
title: Esc twice clears the text I typed in the chat input
status: Done
assignee: []
created_date: '2026-12-11 08:52'
updated_date: '2026-12-11 09:01'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/chat-talk.ts
  - docs/design/tui-v2/keymap.json
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/footer.test.ts
modified_files:
  - docs/design/tui-v2/keymap.json
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/planning.tsx
type: enhancement
ordinal: 569000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a double Esc to clear the text I typed in the chat input so that I can throw away a draft in one go instead of erasing it one character at a time.

Today nothing clears a typed draft in the chat:
- Full screen: escape() in packages/tui/src/planning.tsx:1153-1166 stops an answer in progress, then clears a recalled message (useHistory.clear, :1041), then, only on an empty input, counts the tap towards the rewind picker (useRewind.tap, :1101, DOUBLE_ESC_MS = 1000 at :163). On a typed draft it does nothing.
- Dock and panel: chatKey in packages/tui/src/chat.tsx:295-301 gives the keyboard back to the room on Esc when nothing runs, and the draft stays.
- Backspace removes one character, with or without Ctrl or Alt (packages/tui/src/composer.tsx:28). /clear starts a new thread and does not touch the input (chat-slash.ts:26).

Change:
- On a typed draft with no answer in progress and no recalled message, the first Esc leaves the draft as it is and the hint under the input reads esc again to clear (the hint line is built in chat-talk.ts:277). A second Esc within DOUBLE_ESC_MS empties the input, every line of it, and resets the double tap, so a third Esc right after does not open the rewind picker. Any other key in between ends the double tap and the hint.
- The other jobs of Esc keep their order: an answer in progress is stopped first, a recalled message is cleared next, and on an empty input Esc twice still opens the rewind picker.
- Dock and panel: on a typed draft, Esc keeps the keyboard in the chat and follows the same double tap. On an empty input, Esc gives the keyboard back to the room as today. Tab still gives it back whatever the input holds, and keeps the draft.
- docs/design/tui-v2/keymap.json gets a chatClear entry (key esc esc, views chat and dock), and the when text of chatInterrupt says what Esc does on a typed draft.

## What it does not do
- Does not clear the conversation or the thread on screen: /clear already starts a new thread
- Does not add Ctrl-U or any other clear key
- Does not keep the cleared text to bring back, beyond what the up-arrow history already holds of sent messages
- Does not add word or line erasing to Backspace

## ADR lines that change
None.

## Risks and choices
- other: In the dock and panel, Esc on a typed draft no longer leaves the chat at once: it takes Tab, or an Esc on an empty input. Your choice to confirm.
- other: The clear is not undoable: an Esc pressed twice by accident loses an unsent draft.

```dipo
branch: "DIPO-614/esc-twice-clears-text-i-typed-chat-input"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) full-screen Chat: type two lines, press Esc once and the draft stays with esc again to clear shown, press Esc again within 1 s and the input is empty"
    - kind: "automated"
      check: "(integration) full-screen Chat: after the clear a third Esc opens no rewind picker, and on an empty input Esc twice opens it as before"
    - kind: "automated"
      check: "(integration) full-screen Chat: two Esc presses more than 1 s apart on a typed draft leave the draft, and a typed key between them ends the double tap"
    - kind: "automated"
      check: "(integration) Esc during an answer stops it, and Esc on a recalled message brings back the draft that was there, with the input not cleared in either case"
    - kind: "automated"
      check: "(integration) dock: Esc on a typed draft keeps the chat focused and a second Esc empties it, while Esc on an empty input and Tab with a draft give the keyboard back to the room"
    - kind: "automated"
      check: "(unit) footer.test.ts reads chatClear as esc esc from keymap.json"
    - kind: "manual"
      check: "In the TUI, type a long message in the dock and in full-screen Chat, then press Esc twice"
      expect: "The input is empty after the second Esc, and a single Esc only shows the esc again to clear hint"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 In full-screen Chat, with a typed draft and no answer in progress, a second Esc within 1 s of the first empties the input, all of its lines
- [x] #2 A single Esc on a typed draft leaves the draft unchanged and shows esc again to clear under the input, and any other key removes that hint
- [x] #3 Right after a clear, a further Esc does not open the rewind picker. On an empty input, Esc twice still opens it
- [x] #4 Esc still stops an answer in progress and still clears a recalled message, as it did before this change
- [x] #5 In the dock and the panel, Esc on a typed draft keeps the keyboard in the chat and a second Esc within 1 s empties the input. Esc on an empty input and Tab give the keyboard back to the room as before
- [x] #6 keymap.json lists chatClear with key esc esc for chat and dock, and the footer test reads it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 09:01 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 62,560 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
