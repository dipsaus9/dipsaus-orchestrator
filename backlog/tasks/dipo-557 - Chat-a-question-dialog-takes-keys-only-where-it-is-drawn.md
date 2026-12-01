---
id: DIPO-557
title: 'Chat: a question dialog takes keys only where it is drawn'
status: Refined
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 13:07'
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
  - packages/tui/src/keys.ts
priority: high
type: feature
ordinal: 514000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want Enter in the chat panel or dock to send my message unless I can see a question dialog, so that a question I cannot see never swallows what I type.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose fixes A to E.

Cause A: the question dialog is drawn only in Chat full screen (packages/tui/src/planning.tsx, the dialog block of the full-screen render), but routeKey (planning.tsx) offers every key to the dialog before the composer on every surface, so in the panel and the dock Enter picks the option under an invisible cursor and digits pick options (packages/tui/src/question-dialog.ts). The panel shows no sign of it; the dock footer lists the dialog keys (packages/tui/src/keys.ts).

Change: the dialog takes keys only on a surface that draws it. In the panel and the dock an open question block shows as one line above the input (`? Claude asks 2 questions · ctrl-q answer`), with a key that opens the dialog in Chat full screen; Enter and digits go to the composer there. One mechanism per goal: the routing that offers keys to an undrawn dialog is removed, not kept beside the new line.

```dipo
branch: "DIPO-557/chat-questions-only-where-drawn"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) with a question block open, Enter in the panel and in the dock sends the draft as chat.message and answers nothing"
    - kind: "automated"
      check: "(integration) the panel and the dock draw the question line, and its key opens the dialog in Chat full screen, where Enter and digits answer as today"
    - kind: "automated"
      check: "(unit) routeKey offers no key to the question dialog on a surface that does not draw it"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 In the panel and the dock, Enter and digits go to the composer even while a question block is open
- [ ] #2 The panel and the dock show an open question block as one line with a key that opens the dialog in Chat full screen
- [ ] #3 The question dialog takes keys only on a surface that draws it
<!-- AC:END -->
