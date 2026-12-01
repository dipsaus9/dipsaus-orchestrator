---
id: DIPO-549
title: 'Chat: esc twice rewinds a thread to before one of my messages'
status: Done
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 08:28'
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
modified_files:
  - docs/design/chat-cli/screens/04-pickers.txt
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.test.ts
  - packages/contract/src/work.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/db/migrations/0020-planning-rewound.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/run/chat-rewind.test.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/planning.tsx
  - packages/tui/test/support/fake-session.ts
  - packages/tui/test/support/mock-screens.ts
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
- [x] #1 Esc twice opens the rewind picker as 04-pickers.txt shows
- [x] #2 chat.rewind continues the thread in a fresh session from before the chosen message, with that message in the input
- [x] #3 Confirmed commands stay done and the record keeps the rewound answers
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 08:28 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 189,027 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
