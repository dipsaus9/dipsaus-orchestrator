---
id: DIPO-561
title: >-
  Chat: copy an answer with /copy, and select text by dragging while the chat
  has the keyboard
status: Refined
assignee: []
created_date: '2026-12-01 13:23'
updated_date: '2026-12-01 13:23'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-557
references:
  - packages/tui/src/chat-slash.ts
  - packages/tui/src/chat-slash-state.ts
  - packages/tui/src/colour.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/mouse.ts
  - packages/tui/src/chat.tsx
  - docs/design/chat-cli/screens/03-input-menus.txt
priority: high
type: feature
ordinal: 518000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to copy text out of the chat, Claude's answers above all, so that I can paste what Claude wrote into a terminal, a file or a message.

Why (2026-12-01, maintainer): "I can't copy things in the chat. That is really important." The TUI turns mouse reporting on from the start (DIPO-515, MOUSE_ON in packages/tui/src/colour.tsx, written in packages/tui/src/run.tsx) for the Desk's clicks and the chat's wheel (DIPO-536), so the terminal hands a drag to the TUI instead of selecting text, and the TUI draws on the alternate screen, so there is no scrollback to select from. The only copy today is a card's text (DIPO-537, osc52 in colour.tsx). The maintainer chose on 2026-12-01: a /copy command as the Claude Code CLI has, plus native drag-select while the chat has the keyboard.

Change:

- `/copy` puts the thread's last answer on the clipboard as plain text (the answer as Claude wrote it, without wrapping, frame or glyphs), through the OSC 52 path the card copy uses; `/copy N` copies the Nth answer from the end, so `/copy 1` is the last. A line under the input says what was copied (`copied the last answer · 1,240 characters`), and a thread with no answer says so. /copy joins the slash list (packages/tui/src/chat-slash.ts, packages/tui/src/chat-slash-state.ts) and /help, and the list and the narrowed `/co` rows of docs/design/chat-cli/screens/03-input-menus.txt are redrawn with it.
- Mouse reporting is off while the chat has the keyboard (the dock focused, or Chat full screen) and on again when the keyboard leaves it, so dragging selects text there as in any terminal; the Desk keeps its clicks. The wheel then scrolls the terminal, not the chat, so PgUp and PgDn stay the chat's scroll keys and the footer says so. `--no-mouse` and `--inline` keep reporting off everywhere, as today.

```dipo
branch: "DIPO-561/chat-copy"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) /copy writes the last answer's plain text through OSC 52 and /copy 2 the one before; a thread with no answer writes nothing and says so"
    - kind: "automated"
      check: "(integration) /copy is in the slash list, the narrowed /co list and /help, and 03-input-menus.txt passes expectScreen with it"
    - kind: "automated"
      check: "(integration) focusing the chat writes mouse reporting off and leaving it writes it on again; with --no-mouse nothing is written"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 /copy puts the thread's last answer on the clipboard as plain text, /copy N the Nth from the end, and says what it copied
- [ ] #2 /copy is in the slash list, /help and the redrawn 03-input-menus.txt
- [ ] #3 Mouse reporting is off while the chat has the keyboard and on again when it leaves, so dragging selects text in the chat; PgUp and PgDn scroll it
<!-- AC:END -->
