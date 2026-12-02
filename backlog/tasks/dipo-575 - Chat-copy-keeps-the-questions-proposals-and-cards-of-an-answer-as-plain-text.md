---
id: DIPO-575
title: >-
  Chat: /copy keeps the questions, proposals and cards of an answer as plain
  text
status: Refined
assignee: []
created_date: '2026-12-02 15:05'
updated_date: '2026-12-02 15:05'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - packages/tui/src/transcript.ts
  - packages/tui/src/chat-slash-state.ts
  - packages/tui/src/question-dialog.ts
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/transcript.test.ts
  - packages/tui/src/chat-slash.test.tsx
  - docs/design/chat-cli/spec.md
priority: medium
type: bug
ordinal: 532000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a copied answer to keep the questions, proposals and cards Claude wrote in it, so that it is complete when I paste it somewhere else.

Why (2026-12-02, maintainer): in the chat test (docs/research/2026-12-01-chat-assistant.md, section 6, T7) a copied answer ended at "Two choices are yours:" because the choices were a question block. /copy (DIPO-561) builds an answer from visibleLines in packages/tui/src/transcript.ts, which drops the dipo-questions, dipo-proposal and dipo-card blocks (BLOCK_FENCES) because the chat draws them as a dialog or a card. answerTexts (transcript.ts) uses it, so their content never reaches the clipboard.

Change:

- An answer for /copy keeps each block in its place as plain text instead of the fenced JSON:
  - a question block as each question's header and question, then its options numbered, the recommended one marked, each with its description;
  - a proposal block as its kind and title, and a card as its number, its command line and its consequence, as the card shows them.
- A block that does not parse is left out as today. The screen does not change: the dialog and the cards draw as before.
- DIPO-561's rule that hidden blocks are left out is replaced by this one, in docs/design/chat-cli/spec.md where /copy is described.

```dipo
branch: "DIPO-575/chat-copy-blocks"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) /copy of an answer with a question block holds each question and its numbered options, the recommended one marked, in the place the block had"
    - kind: "automated"
      check: "(unit) /copy of an answer with a proposal block and a card holds the proposal's kind and title and the card's number, command line and consequence; a block that does not parse is left out"
    - kind: "manual"
      check: "ask the chat something it answers with a question, run /copy and paste the clipboard into a text editor"
      expect: "the pasted text holds the questions and their options after the answer's text"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 /copy keeps a question block as its questions and numbered options, the recommended one marked, in the block's place
- [ ] #2 /copy keeps a proposal block as its kind and title and a card as its number, command line and consequence; a block that does not parse is left out
- [ ] #3 docs/design/chat-cli/spec.md says /copy keeps the blocks as plain text
<!-- AC:END -->
