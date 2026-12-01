---
id: DIPO-549
title: 'Chat: esc twice rewinds a thread to before one of my messages'
status: In Progress
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 08:19'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-546
references:
  - docs/design/chat-cli/spec.md
  - docs/design/chat-cli/screens/04-pickers.txt
  - docs/decisions/0024-office-chat.md
  - packages/engine/src/run/planning-session.ts
priority: high
type: feature
ordinal: 507000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to rewind a chat thread to before one of my messages and ask again, so that a wrong turn does not spoil the rest of the thread.

04-pickers.txt, the rewind caption. Esc twice in full screen opens a picker of the thread's own maintainer messages, newest first. Picking one sends `chat.rewind { message }`: the engine starts a fresh model session whose history is the thread up to before that message, by the 0024 handover, and the TUI puts that message in the input to edit. The answers after it stay in the thread's record, shown as rewound. Commands confirmed after that point stay done; the picker says so.

Design: docs/design/chat-cli/ (spec.md and the screens it names). The mocks win; a cell difference is a bug (DIPO-520). A run short of budget hands what passes and lists the rest (DIPO-534).

```dipo
branch: "DIPO-549/chat-rewind"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) the rewind caption of 04-pickers.txt passes expectScreen"
    - kind: "automated"
      check: "(unit) chat.rewind starts a fresh session from the thread up to before the message and keeps the later answers in the record as rewound"
    - kind: "automated"
      check: "(unit) a command confirmed after the rewound message stays done"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Esc twice opens the rewind picker as 04-pickers.txt shows
- [ ] #2 chat.rewind continues the thread in a fresh session from before the chosen message, with that message in the input
- [ ] #3 Confirmed commands stay done and the record keeps the rewound answers
<!-- AC:END -->
