---
id: DIPO-578
title: 'Chat: Yes on a command card runs the command, and No tells the chat'
status: Refined
assignee: []
created_date: '2026-12-03 14:09'
updated_date: '2026-12-03 14:09'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/actions.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/planning.test.tsx
  - docs/decisions/0024-office-chat.md
  - docs/design/chat-cli/spec.md
priority: medium
type: bug
ordinal: 535000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want Yes on a chat command card to run the command it shows, so that I do not answer yes to a question and then find that nothing happened.

Why (2026-12-03, maintainer): the chat's cards ask as the CLI asks (DIPO-546). A `dipo command` card asks "Do you want to run it?", but 1 Yes only copies its `dipo` line for the maintainer's shell (pickCard in packages/tui/src/planning.tsx, cardRequest in packages/tui/src/chat-cards.ts returns null for a command card). The maintainer found the cards confusing. Also, 3 No only puts a card away in the TUI (chat-card-state.ts hide); the engine is never told, so the chat does not know its card was declined. ADR 0024 describes both as they run today.

Change:

- A pure parser reads a command card's line. When it names one of the TUI's own actions (packages/tui/src/actions.ts: approve, reject, park, resume, steer, answer, ready, test, pass, fail, stop, next confirm, next decline, idea accept, idea dismiss, note dismiss) with its story or id, 1 Yes starts that action as its key on the Desk would, as the maintainer's own command with origin `chat`. An action that asks for input (a note, a budget) asks as it does from the Desk, prefilled from the line where the line has it.
- A drop or discard line keeps its own prompt that asks again, as today.
- A line the parser does not take asks "Do you want to copy it?" with 1 Copy, 2 No: the question says what Yes does.
- 3 No on any card, or 2 No on a copy-only card, is sent to the engine, and the next message of that thread carries one line in its facts: the maintainer declined card N, with its kind and target (packages/engine/src/run/chat-facts.ts).
- The engine's card check (packages/engine/src/run/chat-cards.ts) and the commands' own checks stay as they are: a card that names a command the office refuses shows the refusal in place, as a steer card does.
- ADR 0024's rule "A command card is copied" and the No rule are rewritten to this, with one line in its Replaced list; the file comments that still say `c` (tui/src/chat-cards.ts, engine/src/run/chat-cards.ts) are corrected.

```dipo
branch: "DIPO-578/chat-command-card-runs"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the parser maps dipo park DIPO-1, dipo next confirm DIPO-1, dipo approve DIPO-1 and dipo idea accept 3 to their actions and leaves dipo office rescan, a line with extra words and an unknown command to copy"
    - kind: "automated"
      check: "(unit) 1 on a command card for dipo park DIPO-1 sends the park command with origin chat; on dipo drop DIPO-1 it opens the drop prompt; on a line the parser leaves it asks Do you want to copy it? and 1 copies"
    - kind: "automated"
      check: "(unit) 3 on a card sends the decline to the engine and the next message of the thread carries the declined card in its facts"
    - kind: "manual"
      check: "ask the chat to park a running story, answer 1 on its card"
      expect: "the story parks and the card turns into its sent line; a second card answered 3 makes the chat say on the next message that the card was declined"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 1 Yes on a command card whose line names one of the TUI's actions starts that action as the maintainer's own command with origin chat, asking for any input as the Desk does
- [ ] #2 a drop or discard line still opens its own prompt, and a line the parser does not take asks to copy it, not to run it
- [ ] #3 No on a card reaches the engine, and the next message of the thread tells the chat which card was declined
- [ ] #4 ADR 0024 and the chat-cli spec describe this, with one line in 0024's Replaced list
<!-- AC:END -->
