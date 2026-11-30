---
id: DIPO-537
title: Copy a chat card's text to the clipboard without sending it
status: Done
assignee: []
created_date: '2026-11-30 12:53'
updated_date: '2026-11-30 13:17'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/keys.ts
  - docs/design/tui-v2/keymap.json
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/footer.test.ts
modified_files:
  - docs/design/chat-and-activity/screens/05-run-with-dock-wide.txt
  - docs/design/tui-v2/keymap.json
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/footer.test.ts
  - packages/tui/src/keys.ts
  - packages/tui/src/planning.tsx
type: feature
ordinal: 496000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to copy the text of a chat card to the clipboard without sending it so that I can paste dipo's suggested answer, steer or resume note wherever I choose to send it myself.

Today a focused chat card offers send (c), edit (e) and drop (x) for a steer, answer, resume or ready card (cardKey, packages/tui/src/planning.tsx:351-362; keysLine, packages/tui/src/chat-cards.ts:207-212). Only a command card copies, and what it copies is its dipo line (chat-card-state.ts:119-122). The text dipo wrote for a steer, an answer or a resume note can only be sent from the card, and the TUI's mouse reporting stops the terminal from selecting it (run.tsx:122). So when the card can't be used, the maintainer has no way to take the text out.

What to build:
- A new card key, y, on a focused steer, answer, resume or ready card copies its text through the TUI's copy (ChatCardArgs.actions.copy, the OSC 52 path the command card already uses). For steer and answer this is the card's text, for resume its note and for ready the story ids joined by spaces. If the maintainer edited the card, y copies the edited text (cardText with chat.edited, chat-cards.ts:49).
- The footer message reads copied: followed by the start of the text, cut with the ellipsis to fit, as the command card's copied: line does.
- A resume card with no note copies nothing, and the footer says the card has no note to copy.
- Copying sends nothing. The card stays open and keeps the focus, so c can still send it after.
- On a command card, y does nothing; c still copies its line.
- The card's own keys line (keysLine) and the footer (keys.ts, next to cardEdit at keys.ts:601-608) offer y copy text on those four kinds, and docs/design/tui-v2/keymap.json gets a matching cardCopyText entry beside cardSend and cardCopy (keymap.json:1295-1316).
- It works the same in the dock and in Chat full screen, since both go through planning.onKey.

## What it does not do
- Does not make mouse text selection work in the TUI; that waits on your answer about what failed
- Does not copy a whole answer of dipo from the conversation, only a card's text
- Does not copy a proposal card's story text
- Does not change how a card is reached or how it sends

## ADR lines that change
None.

## Risks and choices
- tier: Small in code, but Tier S features in the retro ran out of budget 5 times in 6, so I proposed M
- other: y is free while a card has focus (cardKey takes the keys first) but means approve or accept on Desk items; on a card it would mean copy
- other: Touches keys.ts and keymap.json, which DIPO-529 and DIPO-536 also change; it may need a conflict hand-off if they run at the same time
- other: Copying relies on OSC 52, so a terminal that ignores OSC 52 copies nothing, the same as the command card today

```dipo
branch: "DIPO-537/copy-chat-card-s-text-clipboard-without"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) y on a focused steer, answer and resume card calls copy with the card's text or note, sends no command, and leaves the card open and focused"
    - kind: "automated"
      check: "(unit) y on an edited card copies the edited text; y on a resume card with no note copies nothing and sets the no-note message"
    - kind: "automated"
      check: "(unit) y on a ready card copies its story ids joined by spaces; y on a command card copies nothing and c still copies its line"
    - kind: "automated"
      check: "(unit) the keys line of a focused steer card and the dock footer offer y copy text, and the keymap file holds the same entry"
    - kind: "manual"
      check: "In a real terminal, focus a resume card in the Desk's chat, copy its text with y, and paste it into another program"
      expect: "The pasted text is the card's note word for word, and the card still waits to be sent"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 With a steer or answer card focused, y puts the card's text on the clipboard through the TUI's copy and the footer reads copied: with the start of that text
- [x] #2 With a resume card focused, y copies its note; a resume card with no note copies nothing and the footer says it has no note to copy
- [x] #3 With a ready card focused, y copies its story ids joined by spaces
- [x] #4 After the maintainer edited a card, y copies the edited text, not the original
- [x] #5 Pressing y sends no command: the card stays open, keeps the focus and c still sends it
- [x] #6 On a command card, y does nothing and c still copies the card's line
- [x] #7 A focused steer, answer, resume or ready card shows y copy text in its keys line and in the footer, in the dock and in Chat full screen
- [x] #8 docs/design/tui-v2/keymap.json holds a cardCopyText entry for y in the chat and dock views, and the footer registry matches it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-30 13:17 UTC
- Criteria met: 8 of 8 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 91,397 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
