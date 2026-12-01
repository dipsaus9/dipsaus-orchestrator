---
id: DIPO-561
title: 'Chat: copy one of Claude''s answers with /copy'
status: Done
assignee: []
created_date: '2026-12-01 13:23'
updated_date: '2026-12-01 18:26'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-557
  - DIPO-560
references:
  - packages/tui/src/chat-slash.ts
  - packages/tui/src/chat-slash-state.ts
  - packages/tui/src/transcript.ts
  - packages/tui/src/stream.ts
  - packages/tui/src/run.tsx
  - packages/tui/src/colour.tsx
  - packages/tui/src/planning.tsx
  - packages/cli/src/index.ts
  - docs/design/chat-cli/spec.md
  - docs/design/chat-cli/screens/03-input-menus.txt
  - docs/design/chat-cli/screens/04-pickers.txt
modified_files:
  - docs/design/chat-cli/screens/03-input-menus.txt
  - docs/design/chat-cli/screens/04-pickers.txt
  - docs/design/chat-cli/spec.md
  - packages/cli/src/tui-command.ts
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/chat-slash-state.ts
  - packages/tui/src/chat-slash.test.tsx
  - packages/tui/src/chat-slash.ts
  - packages/tui/src/clipboard.test.ts
  - packages/tui/src/clipboard.ts
  - packages/tui/src/focus.ts
  - packages/tui/src/home.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/run.test.ts
  - packages/tui/src/run.tsx
  - packages/tui/src/transcript.test.ts
  - packages/tui/src/transcript.ts
  - packages/tui/test/support/setup.tsx
priority: high
type: feature
ordinal: 518000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to copy one of Claude's answers out of the chat with one slash command, so that I can paste exactly what Claude wrote into a terminal, a file or a message.

Why (2026-12-01, maintainer): "I can't copy things in the chat. That is really important." The TUI turns mouse reporting on from the start (DIPO-515, MOUSE_ON in packages/tui/src/colour.tsx, written in packages/tui/src/run.tsx) for the Desk's clicks and the chat's wheel (DIPO-536), so the terminal hands a drag to the TUI instead of selecting text, and the TUI draws on the alternate screen (0009), so there is no scrollback to select from. The only copy today is the shared `copy` action (run.tsx), which writes OSC 52 (osc52 in colour.tsx) for a card's text (DIPO-537) and an id; OSC 52 cannot tell whether the terminal took it (Terminal.app ignores it, iTerm2 needs a setting). The maintainer chose on 2026-12-01: a /copy command as the Claude Code CLI has, plus drag-select while the chat has the keyboard; the review split them so /copy ships on its own.

Change:

- An answer is the visible text of one model part of the transcript (conversationParts in packages/tui/src/transcript.ts): its visibleLines without tool and thinking lines (isFoldLine in packages/tui/src/stream.ts) and without the hidden proposal, question and card blocks, as Claude wrote it (markdown kept, nothing wrapped, no frame or glyphs). A part with no visible text is not an answer and does not count. An answer still streaming can be copied as far as it has come.
- `/copy` copies the last answer, `/copy N` the Nth from the end (`/copy 1` is the last). `/copy 0`, a word, or an N past the count copy nothing and say why; a thread with no answer says so. The result shows as the local note every slash command already uses (note in packages/tui/src/chat-slash-state.ts), for example `/copy · copied the last answer · 1,240 characters` or `/copy · sent the last answer to the terminal (OSC 52) · 1,240 characters`.
- The shared `copy` action (run.tsx) puts text on the macOS clipboard with pbcopy, through a dependency the CLI passes in (dipo is macOS only, 0004), when the TUI runs locally (neither SSH_TTY nor SSH_CONNECTION set), and writes OSC 52 otherwise, so over ssh the text reaches the maintainer's own terminal; the note says `copied` only when pbcopy took it and `sent to the terminal (OSC 52)` otherwise. The card and id copies use the same action, so there is one way to copy.
- /copy joins the slash list (packages/tui/src/chat-slash.ts), /help, docs/design/chat-cli/spec.md (the slash commands and table row C), and docs/design/chat-cli/screens/03-input-menus.txt: the list caption grows to 15 rows, the narrowed `/co` rows show it, and the note naming the list is updated; the note's look is drawn in 04-pickers.txt.

```dipo
branch: "DIPO-561/chat-copy"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) /copy copies the last answer's visible text without tool lines, thinking lines or hidden blocks; /copy 2 the one before; parts with no visible text do not count"
    - kind: "automated"
      check: "(unit) /copy 0, /copy abc and an N past the count copy nothing and say why; a thread with no answer says so; a streaming answer copies as far as it has come"
    - kind: "automated"
      check: "(unit) the copy action uses pbcopy in a local session and OSC 52 when SSH_TTY or SSH_CONNECTION is set, and the note says which; the card copy goes through the same action"
    - kind: "automated"
      check: "(integration) /copy is in the slash list, the narrowed /co list and /help, and 03-input-menus.txt and 04-pickers.txt pass expectScreen"
    - kind: "manual"
      check: "(live) in the maintainer's terminal, run /copy in the chat after an answer, paste it, then copy a card with 2 and paste it"
      expect: "the first paste is Claude's last answer exactly, without tool lines or the frame; the second is the card's text"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 /copy puts the last answer's visible text on the clipboard, /copy N the Nth from the end, with tool lines, thinking and hidden blocks left out
- [x] #2 Invalid N, no answer and a streaming answer each give a clear note; the note is the slash commands' local note
- [x] #3 The shared copy action uses pbcopy and falls back to OSC 52, says which, and serves the card and id copies too
- [x] #4 /copy is in the slash list, /help, the chat-cli spec and the redrawn 03 and 04 mocks
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 18:26 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 116,776 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
