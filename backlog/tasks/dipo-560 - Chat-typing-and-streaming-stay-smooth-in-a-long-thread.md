---
id: DIPO-560
title: 'Chat: typing and streaming stay smooth in a long thread'
status: Refined
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 13:07'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-558
references:
  - packages/tui/src/transcript.ts
  - packages/tui/src/screen.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/planning.tsx
  - packages/client/src/store/batch.ts
priority: high
type: feature
ordinal: 517000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want typing and streamed answers in the chat to stay smooth in a long thread, so that the chat never lags behind my keys.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose fixes A to E.

Cause D: transcriptRows (packages/tui/src/transcript.ts) re-wraps the whole transcript on every render, the dock wraps it twice per render (dockRowsOf in packages/tui/src/screen.tsx with height null, then chatRows in packages/tui/src/chat-rows.ts), conversationParts re-encodes every run's output on each change, each planning.output chunk re-renders the tree outside the store's 10 per second batching (packages/tui/src/planning.tsx, packages/client/src/store/batch.ts), and every keystroke writes the viewer file synchronously (packages/tui/src/planning.tsx).

Change: the wrapped transcript is cached per message and width and only new or changed messages are wrapped; the dock wraps once; streamed output joins the store's batching; the draft is written to the viewer file at most once a second and when the TUI exits. Behaviour and drawing stay exactly as they are: the chat's screen tests pass unchanged.

```dipo
branch: "DIPO-560/chat-render-cheap"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) re-rendering a transcript of 500 messages after one keystroke wraps no message again"
    - kind: "automated"
      check: "(unit) the dock wraps the transcript once per render"
    - kind: "automated"
      check: "(unit) streamed output chunks reach the screen through the store's batching"
    - kind: "automated"
      check: "(unit) typing writes the viewer file at most once a second and once on exit"
    - kind: "automated"
      check: "(integration) the chat screen tests pass unchanged"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The wrapped transcript is cached and a keystroke re-wraps no message
- [ ] #2 The dock wraps the transcript once per render, and streamed output goes through the store's batching
- [ ] #3 The draft is written to the viewer file at most once a second and on exit
- [ ] #4 The chat draws exactly as before
<!-- AC:END -->
