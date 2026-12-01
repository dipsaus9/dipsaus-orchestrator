---
id: DIPO-557
title: 'Chat: a question dialog takes keys only where it is drawn'
status: In Progress
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 13:41'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/question-dialog.ts
  - packages/tui/src/chat.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/screen.tsx
  - packages/tui/src/keys.ts
modified_files:
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/test/support/harness.ts
priority: high
type: feature
ordinal: 514000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want Enter in the chat panel or dock to send my message unless I can see a question dialog, so that a question I cannot see never swallows what I type.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose these fixes.

Cause A: the question dialog is drawn only in Chat full screen (packages/tui/src/planning.tsx, the dialog in the full-screen render), but `planning.dialog` is one value for every surface. routeKey (planning.tsx) offers every key to the dialog before the composer, so in the panel and the dock Enter picks the option under an invisible cursor, digits pick options and letters go into its free answer (packages/tui/src/question-dialog.ts). The same value also takes Esc, Tab and ` away in idle() (packages/tui/src/chat.tsx), hides the cards and makes useCards ignore keys (planning.tsx), counts as a step in progress in leaveKey (planning.tsx), and puts the dialog keys in the dock footer (packages/tui/src/screen.tsx, packages/tui/src/keys.ts). The panel shows no sign of the block.

Change: the dialog is open only on a surface that draws it: Chat full screen. Every place that reads `planning.dialog` reads that surface-aware value, so in the panel and the dock the composer, the cards, Esc, Tab, ` and the footer behave as if no dialog were open. An open question block shows there as one line above the input, `? Claude asks N questions · ctrl-q answer`; ctrl-q (free in keys.ts) opens Chat full screen with the dialog. One mechanism per goal: the routing that lets an undrawn dialog take keys is removed, not kept beside the new line.

```dipo
branch: "DIPO-557/chat-questions-only-where-drawn"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) with a question block open, Enter, digits and letters in the panel and in the dock go to the composer, and Enter sends the draft as chat.message"
    - kind: "automated"
      check: "(integration) in the dock and the panel Esc, Tab and ` do what they do without a question, the cards stay drawn and take their keys, and the footer lists no dialog keys"
    - kind: "automated"
      check: "(integration) the panel and the dock draw the question line; ctrl-q opens Chat full screen with the dialog, where Enter and digits answer as today"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 In the panel and the dock, every key goes where it goes without a question, even while a question block is open
- [x] #2 The panel and the dock show an open question block as one line, and ctrl-q opens Chat full screen with the dialog
- [x] #3 Every reader of the dialog state (keys, cards, idle, leave and the footer) sees it open only on a surface that draws it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 13:30 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 113,132 of 300,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
