---
id: DIPO-575
title: >-
  Chat: /copy keeps the questions, proposals and cards of an answer as plain
  text
status: Done
assignee: []
created_date: '2026-12-02 15:05'
updated_date: '2026-12-03 08:10'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - packages/tui/src/transcript.ts
  - packages/tui/src/chat-slash-state.ts
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/proposal-form.ts
  - packages/tui/src/transcript.test.ts
  - packages/tui/src/chat-slash.test.tsx
  - docs/design/chat-cli/screens/04-pickers.txt
modified_files:
  - docs/design/chat-cli/screens/04-pickers.txt
  - packages/tui/src/proposal-form.ts
  - packages/tui/src/transcript.test.ts
  - packages/tui/src/transcript.ts
priority: medium
type: bug
ordinal: 532000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a copied answer to keep the questions, proposals and cards Claude wrote in it, so that it is complete when I paste it somewhere else.

Why (2026-12-02, maintainer): in the chat test (docs/research/2026-12-01-chat-assistant.md, section 6, T7) a copied answer ended at "Two choices are yours:" because the choices were a question block. /copy (DIPO-561) builds an answer with answerTexts in packages/tui/src/transcript.ts, which uses visibleLines and so drops the dipo-questions, dipo-proposal and dipo-card blocks (BLOCK_FENCES). The screen draws them as a dialog or a card, so their content never reaches the clipboard. DIPO-561's rule that hidden blocks are left out (its first criterion, the answerTexts comment and docs/design/chat-cli/screens/04-pickers.txt) is replaced by this story's.

Change:

- answerTexts keeps each closed block that parses in its place, as plain text, built from the block's JSON alone by a new function that only answerTexts uses. visibleLines does not change, so the screen does not either.
  - A question block: each question's header and question, then its options numbered, the recommended one marked, each with its description.
  - A proposal block: a first line `Proposal: <kind> <subject>` with the subject subjectOf gives (packages/tui/src/proposal-form.ts; the id for edit and split, the draft for refine and drop, none for the other kinds), then the field lines proposalForm writes, without its "edit the fields, then Enter" head; a split's `edit.` and `story.` prefixes stay, so each field says which half it belongs to.
  - A card block: a first line `Card: <kind>` with its target from the block (the story of a steer or resume card, the question id of an answer card), then cardText and, when it has one, copyText (packages/tui/src/chat-cards.ts), so a command card shows its command line and a ready card its stories. The number and consequence a view card carries are not in the block and are not copied.
- A block that does not parse, and a block still open while the answer streams, are left out as today.
- The answerTexts comment and the /copy note in docs/design/chat-cli/screens/04-pickers.txt say blocks are kept as plain text; the mock still passes its screen test.

```dipo
branch: "DIPO-575/chat-copy-blocks"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) /copy of an answer with text, a question block and more text keeps the order: the text, the questions with their numbered options and the recommended one marked, then the rest"
    - kind: "automated"
      check: "(unit) /copy keeps a proposal block as its Proposal line and field lines with no edit-form head, and a card of each kind (steer, answer, resume, ready, command) as its Card line with its target, cardText and copyText"
    - kind: "automated"
      check: "(unit) a block that does not parse and a block still open while streaming are left out; visibleLines is unchanged and 04-pickers.txt passes expectScreen"
    - kind: "manual"
      check: "ask the chat something it answers with a question, run /copy and paste the clipboard into a text editor"
      expect: "the pasted text holds the questions and their options in the place the dialog took"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 /copy keeps a question block in its place as its questions and numbered options, the recommended one marked
- [x] #2 /copy keeps a proposal block as a Proposal line with its kind and subject plus its field lines, without the edit form's head, and a card block as a Card line with its kind and target plus cardText and copyText; a block that does not parse or is still open is left out
- [x] #3 visibleLines and the screen are unchanged; the answerTexts comment and 04-pickers.txt say blocks are kept as plain text
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-03 08:10 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 48,290 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
