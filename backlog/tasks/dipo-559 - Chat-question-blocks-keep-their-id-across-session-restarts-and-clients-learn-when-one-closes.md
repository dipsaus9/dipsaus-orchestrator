---
id: DIPO-559
title: >-
  Chat: question blocks keep their id across session restarts and clients learn
  when one closes
status: Refined
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 13:07'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-557
references:
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/records/planning-record.ts
  - packages/contract/src/office.ts
  - packages/contract/src/work.ts
  - packages/tui/src/planning.tsx
  - packages/client/src/store/office-store.ts
priority: high
type: feature
ordinal: 516000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a question Claude asked to stay answerable until I answer it or it is dropped, and to vanish from my screen the moment it closes, so that answering a question never fails because dipo forgot it.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose fixes A to E.

Cause B: question blocks live only in the open model session (`open.questions` in packages/engine/src/run/planning-session.ts) and are numbered from 1 per session. Every new model session starts with none (context full at 150k tokens, settings, compact, switched, rewound, interrupted, idle, exited, a daemon restart), and nothing tells clients: planning.answer then throws planning.questionsUnknown, or a stale number hits another session's block. After an answer no planning.updated is sent, so the dialog lingers on Submit. In the TUI the dismissed list `left` is never reset and the dialog resets only when the block number changes (packages/tui/src/planning.tsx); a reconnect does not re-read the view (packages/client/src/store/office-store.ts).

Change: a block gets an id unique in its thread, kept in the thread's record, and an unanswered block carries over to the thread's next model session (its questions go into that session's first message), so a restart never loses it; planning.answer names the block by that id and the thread. Answering, dismissing or dropping a block (its thread closed) sends a planning.updated view at once. The TUI keys its dialog and its dismissed list by the block id, resets them when the block changes, and re-reads the planning view after a reconnect.

```dipo
branch: "DIPO-559/chat-question-blocks-stable"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) an unanswered block keeps its id across a context-full, settings, compact and daemon-restart handover and stays answerable"
    - kind: "automated"
      check: "(unit) planning.answer by block id goes to that thread's block; an unknown or answered id is refused with planning.questionsUnknown"
    - kind: "automated"
      check: "(unit) answering or dismissing a block sends a planning.updated view without it at once"
    - kind: "automated"
      check: "(integration) the TUI resets its dialog on a new block id, keeps no dismissed id across threads, and re-reads the planning view after a reconnect"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A question block has an id unique in its thread, and an unanswered block carries over a restart of the thread's model session
- [ ] #2 planning.answer names the block by id and thread, and answering, dismissing or dropping a block sends a planning.updated view at once
- [ ] #3 The TUI keys its dialog and dismissed blocks by block id and re-reads the planning view after a reconnect
<!-- AC:END -->
