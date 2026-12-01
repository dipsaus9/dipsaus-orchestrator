---
id: DIPO-559
title: >-
  Chat: question blocks keep their id across session restarts and clients learn
  when one closes
status: In Progress
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 17:26'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-557
  - DIPO-558
references:
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/records/planning-record.ts
  - packages/contract/src/office.ts
  - packages/contract/src/work.ts
  - packages/tui/src/planning.tsx
modified_files:
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/planning-questions.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/run/planning-questions.test.ts
  - packages/engine/test/run/planning-record.test.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/transcript.test.ts
priority: high
type: feature
ordinal: 516000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a question Claude asked to stay answerable until I answer it or its thread closes, and to vanish from my screen the moment I answer it, so that answering a question never fails because dipo forgot it.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose these fixes.

Cause B: question blocks live only in the open model session (`open.questions` in packages/engine/src/run/planning-session.ts) and are numbered from 1 per session. Every new model session starts with none (context full at 150k tokens, settings, compact, switched, rewound, interrupted, idle, exited, a daemon restart), so planning.answer throws planning.questionsUnknown, or a stale number hits another session's block. The record keeps only each question's text (`kind: question` entries), which the first message lists under Open questions (packages/engine/src/records/planning-record.ts); a question counts as closed when a later choice has its text. After an answer no planning.updated is sent, so the dialog lingers on Submit. In the TUI the dismissed list `left` is never reset and the dialog resets only when the block number changes (packages/tui/src/planning.tsx).

Change:

- A block gets an id unique in its thread and is stored whole in the thread's record (id, header, purpose, questions, options), replacing the text-only question entries; the maintainer's `choice` entries that answer it carry its id and close it (they still feed Decisions the maintainer confirmed). planning.record's `question` kind (packages/contract/src/office.ts) writes a block of one free question with an id, so there is one mechanism; a text-only question entry already in a record reads as such a block, with an id taken from its place in the record, and stays open until a choice with its text closes it, as today. The Open questions section of the first message lists the thread's unanswered blocks from those entries, so a new model session gets each once, and the thread's view lists them, so a restart never loses one. A rewind drops the blocks asked after its point, as liveEntries drops other entries.
- planning.answer names the block by id and the thread; an unknown or answered id is refused with planning.questionsUnknown. Answering sends a planning.updated view without the block at once. The comments of planning.answer and PlanningQuestionBlock (packages/contract/src/office.ts, packages/contract/src/work.ts) and the schemas follow.
- Dismissing stays the TUI's own: it hides a block on this screen only and the block stays answerable. The TUI keys its dialog and its dismissed list by thread and block id, and resets the dialog when the block changes.

```dipo
branch: "DIPO-559/chat-question-blocks-stable"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) an unanswered block keeps its id across a context-full, settings, compact and daemon-restart handover, stays answerable, and is listed once in the next session's first message"
    - kind: "automated"
      check: "(unit) planning.answer by thread and block id answers that block; an unknown or answered id is refused with planning.questionsUnknown; answering sends a planning.updated view without it"
    - kind: "automated"
      check: "(unit) planning.record's question kind writes a one-question block with an id, and an old text-only question entry reads as an open block until a choice with its text closes it"
    - kind: "automated"
      check: "(unit) a rewind drops the blocks asked after its point"
    - kind: "automated"
      check: "(integration) the TUI resets its dialog on a new block id and keeps no dismissed block across threads; a dismissed block can still be answered"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A question block has an id unique in its thread, is stored whole in the record, and an unanswered one carries over every restart of the thread's model session, listed once in its first message
- [x] #2 planning.answer names the block by thread and id, and answering sends a planning.updated view without it at once
- [x] #3 A rewind drops the blocks asked after its point
- [x] #4 The TUI keys its dialog and dismissed blocks by thread and block id, and a dismissed block stays answerable
- [x] #5 planning.record's question kind writes a one-question block, and old text-only question entries read as open blocks until a choice with their text closes them
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 17:09 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 149,907 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
