---
id: DIPO-579
title: 'Chat: No on a card reaches the engine, and the chat hears it'
status: Done
assignee: []
created_date: '2026-12-03 14:14'
updated_date: '2026-12-04 08:34'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies:
  - DIPO-578
references:
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/planning.tsx
  - packages/contract/src/office.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/tui/src/chat-cards.test.tsx
  - docs/decisions/0024-office-chat.md
modified_files:
  - docs/decisions/0024-office-chat.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.test.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/db/migrations/0026-planning-declined.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/run/chat-card-decline.test.ts
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/planning.tsx
priority: medium
type: bug
ordinal: 536000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want my No on a chat card to reach the chat, so that it does not offer the same action again or think I agreed.

Why (2026-12-03, maintainer): 3 No on a card only puts the card away in the TUI (hide in packages/tui/src/chat-card-state.ts); no command carries it, so the engine and the model never learn it. The only decline command is `planning.decline` for proposals (packages/contract/src/office.ts). The place's facts reach the model only when the place changes (`contextKey`, packages/engine/src/run/chat-facts.ts), so nothing would carry it even if the engine knew.

Change:

- A new contract command `chat.cardDecline` with the thread, the card's number, its kind and its target, idempotent by its request id, sent by the TUI on No (3 on a card that runs, 2 on a copy-only card of DIPO-578) and on esc there. Cards live only in the memory of a model session and their numbers restart with each one (planning-session.ts), so the command carries kind and target itself and the engine checks only that the thread exists; the same request id twice records one decline.
- The engine keeps the decline, with its kind, target and time, in the thread's record (packages/engine/src/records/planning-record.ts), so a restart and the handover keep it.
- The next message of that thread carries one line before it, built by code and apart from the place's facts, whatever the `contextKey`: the maintainer declined card N, its kind and target, and the text the maintainer typed after No when that is the message. It goes once.
- ADR 0024's card rules say what No does, with one line in its Replaced list.

```dipo
branch: "DIPO-579/chat-card-decline"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) chat.cardDecline records the decline with kind and target in the thread record once for a repeated request id, refuses an unknown thread, and survives a reload of the record"
    - kind: "automated"
      check: "(unit) the next message of the thread carries the declined card line once, also when the place did not change; a message of another thread does not"
    - kind: "automated"
      check: "(unit) 3 or esc on a card that runs, and 2 or esc on a copy-only card, send chat.cardDecline with the thread, number, kind and target"
    - kind: "manual"
      check: "answer No on a chat card, then ask the chat what it proposed last"
      expect: "the chat says the card was declined and does not offer the same card again unasked"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 No or esc on a chat card sends chat.cardDecline with the thread, the card's number, kind and target, idempotent by request id
- [x] #2 the decline is kept with its kind and target in the thread's record and survives a daemon restart and a handover
- [x] #3 the next message of that thread carries one line naming the declined card, once, whether or not the place changed
- [x] #4 ADR 0024 says what No on a card does, with one line in its Replaced list
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-04 08:34 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 118,876 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
