---
id: DIPO-578
title: 'Chat: Yes on a command card runs the command'
status: Done
assignee: []
created_date: '2026-12-03 14:09'
updated_date: '2026-12-03 21:28'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/actions.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/contract/src/work.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/planning.test.tsx
  - docs/decisions/0024-office-chat.md
  - docs/design/chat-cli/spec.md
modified_files:
  - docs/decisions/0024-office-chat.md
  - docs/design/chat-cli/screens/02-chat-card.txt
  - docs/design/chat-cli/spec.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/test/run/chat-cards.test.ts
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/planning.tsx
priority: medium
type: bug
ordinal: 535000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want Yes on a chat command card to run the command it shows, so that I do not answer yes to a question and then find that nothing happened.

Why (2026-12-03, maintainer): the chat's cards ask as the CLI asks (DIPO-546). A `dipo command` card asks "Do you want to run it?", but 1 Yes only copies its `dipo` line for the maintainer's shell: pickCard in packages/tui/src/planning.tsx copies, cardRequest in packages/tui/src/chat-cards.ts returns null for a command card, and deliveredWords says "copied". The maintainer found the cards confusing. ADR 0024 describes this as it runs today.

Change:

- The engine resolves a command card's line when it checks the card at turn end (packages/engine/src/run/chat-cards.ts), by a fixed table of line forms, and attaches the contract command and its args to the card's view (`ChatCardView` in packages/contract/src/work.ts gains an optional `run`). The TUI holds no parser and never imports the engine (0004). The forms, each with exactly these flags and nothing after them:
  - `dipo park <ID> --note <text>`: the park the Desk's `p` sends, with the story and the note;
  - `dipo resume <ID> [--note <text>]`: the resume, as a resume card sends it;
  - `dipo ready <ID>...`: the ready, as a ready card sends it;
  - `dipo next confirm <ID>` and `dipo next decline <ID>`: the commands of the Desk's next-up start and decline;
  - `dipo idea accept <idea>`, `dipo idea dismiss <idea>` and `dipo note dismiss <note>`: the Desk's accept, dismiss and note dismiss.
  A note is one argument: a double-quoted string, which may hold spaces, or one word; anything after the last form's arguments leaves the line copy-only. A story or id the office does not know refuses the card as today.
- Approve, reject, `dipo test pass` and `dipo test fail` are the maintainer's own verdicts (0002), and drop and discard ask again at their own prompt: none of them runs from a card. Their lines, and every line the table does not take, stay copy-only.
- 1 Yes on a card with `run` sends that command as the maintainer's own, with origin `chat`, and the card turns into its sent line, as a steer card does; deliveredWords and sendLine say what was sent, not "copied". The command's own checks still decide and a refusal shows in place.
- A copy-only card asks "Do you want to copy it?" with 1 Copy the command and 2 No, and tell dipo what to do differently (esc). Its question says what Yes does. A drop or discard line keeps 1 opening its prompt.
- ADR 0024's rule "A command card is copied" is rewritten to this, with one line in its Replaced list, and docs/design/chat-cli/spec.md follows; the comments that still say `c` (packages/tui/src/chat-cards.ts, packages/engine/src/run/chat-cards.ts) are corrected.

What No does on a card is DIPO-579.

```dipo
branch: "DIPO-578/chat-command-card-runs"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the engine resolves dipo park DIPO-1 --note x, dipo park DIPO-1 --note \"two words\" (note: two words), dipo resume DIPO-1 --note x, dipo ready DIPO-1 DIPO-2, dipo next confirm DIPO-1 and dipo idea accept 3 to their commands and args, and leaves dipo approve DIPO-1, dipo test pass DIPO-1, dipo drop DIPO-1, dipo office rescan and a line with an unknown flag without run"
    - kind: "automated"
      check: "(unit) 1 on a card with run sends its command with origin chat and shows the sent line; on a copy-only card the ask reads Do you want to copy it? with two choices and 1 copies; on dipo drop DIPO-1 1 opens the drop prompt"
    - kind: "manual"
      check: "ask the chat to park a running story with a note, answer 1 on its card"
      expect: "the story parks and the card shows its sent line; a card for dipo approve asks to copy, not to run"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The engine resolves a command card's line by the fixed table of line forms and puts the command and args on the card's view; the TUI parses no line
- [x] #2 1 Yes on a card with a resolved command sends it as the maintainer's own command with origin chat, and the card shows what was sent
- [x] #3 approve, reject, test pass, test fail and every line outside the table ask to copy, not to run, with two choices; drop and discard still open their own prompt
- [x] #4 ADR 0024 and docs/design/chat-cli/spec.md describe this, with one line in 0024's Replaced list
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-03 21:28 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 112,248 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
