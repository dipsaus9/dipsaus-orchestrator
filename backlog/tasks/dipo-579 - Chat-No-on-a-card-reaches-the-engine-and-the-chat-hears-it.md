---
id: DIPO-579
title: 'Chat: No on a card reaches the engine, and the chat hears it'
status: Refined
assignee: []
created_date: '2026-12-03 14:14'
updated_date: '2026-12-03 14:15'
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
priority: medium
type: bug
ordinal: 536000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want my No on a chat card to reach the chat, so that it does not offer the same action again or think I agreed.

Why (2026-12-03, maintainer): 3 No on a card only puts the card away in the TUI (hide in packages/tui/src/chat-card-state.ts); no command carries it, so the engine and the model never learn it. The only decline command is `planning.decline` for proposals (packages/contract/src/office.ts). The place's facts reach the model only when the place changes (`contextKey`, packages/engine/src/run/chat-facts.ts), so nothing would carry it even if the engine knew.

Change:

- A new contract command `chat.cardDecline` with the thread and the card's number, idempotent by its request id, sent by the TUI on No (3 on a card that runs, 2 on a copy-only card of DIPO-578) and on esc there. A card already sent or declined refuses it with the reason.
- The engine keeps the decline in the thread's record (packages/engine/src/records/planning-record.ts), so a restart and the handover keep it.
- The next message of that thread carries one line before it, built by code and apart from the place's facts, whatever the `contextKey`: the maintainer declined card N, its kind and target, and the text the maintainer typed after No when that is the message. It goes once.
- ADR 0024's card rules say what No does, with one line in its Replaced list.

```dipo
branch: "DIPO-579/chat-card-decline"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) chat.cardDecline records the decline in the thread record once for a repeated request id, refuses a card already sent, and survives a reload of the record"
    - kind: "automated"
      check: "(unit) the next message of the thread carries the declined card line once, also when the place did not change; a message of another thread does not"
    - kind: "automated"
      check: "(unit) 3 or esc on a card in the TUI sends chat.cardDecline with the thread and the card number"
    - kind: "manual"
      check: "answer No on a chat card, then ask the chat what it proposed last"
      expect: "the chat says the card was declined and does not offer the same card again unasked"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 No or esc on a chat card sends chat.cardDecline with the thread and card number, idempotent by request id; a card already sent or declined refuses it
- [ ] #2 the decline is kept in the thread's record and survives a daemon restart and a handover
- [ ] #3 the next message of that thread carries one line naming the declined card, once, whether or not the place changed
- [ ] #4 ADR 0024 says what No on a card does, with one line in its Replaced list
<!-- AC:END -->
