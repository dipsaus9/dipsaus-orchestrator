---
id: DIPO-560
title: 'Chat: typing and streaming stay smooth in a long thread'
status: Done
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 17:20'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-558
references:
  - packages/tui/src/transcript.ts
  - packages/tui/src/screen.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/batch.ts
  - packages/tui/src/viewer.ts
modified_files:
  - packages/tui/src/batch.test.ts
  - packages/tui/src/batch.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/transcript.test.ts
  - packages/tui/src/transcript.ts
  - packages/tui/src/viewer.test.ts
  - packages/tui/src/viewer.ts
priority: high
type: feature
ordinal: 517000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want typing and streamed answers in the chat to stay smooth in a long thread, so that the chat never lags behind my keys.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose these fixes.

Cause D: transcriptRows (packages/tui/src/transcript.ts) re-wraps the whole transcript on every render; the dock wraps it twice per render (dockRowsOf in packages/tui/src/screen.tsx with height null, then chatRows in packages/tui/src/chat-rows.ts); conversationParts (transcript.ts) re-encodes every model session's output on each change; each planning.output chunk calls setOutputs outside the TUI's batcher (packages/tui/src/planning.tsx, packages/tui/src/batch.ts), re-rendering the tree; and every keystroke saves the viewer file with writeFileSync (planning.tsx, packages/tui/src/viewer.ts).

Change: the wrapped rows are cached per transcript part, keyed by everything they depend on (the part's text, the width and the transcriptRows options such as link, tools, working, interrupts, latest and ascii), so a render wraps only parts that changed, and a model part still streaming re-wraps only its own rows; conversationParts decodes only output added since the last call; the dock wraps once per render; streamed output goes through the TUI's batcher. The draft is saved 250 ms after the last keystroke and on exit, so a draft survives a restart as DIPO-526 and DIPO-529 promise, with at most the last 250 ms lost on a kill. Behaviour and drawing stay exactly as they are: the chat's screen tests pass unchanged.

```dipo
branch: "DIPO-560/chat-render-cheap"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) re-rendering a transcript of 500 messages after one keystroke wraps no part again, and a change of width or of a transcriptRows option wraps again"
    - kind: "automated"
      check: "(unit) a streaming model part re-wraps only its own rows, and conversationParts decodes only the new output"
    - kind: "automated"
      check: "(unit) the dock wraps the transcript once per render, and streamed output chunks reach the screen through the batcher"
    - kind: "automated"
      check: "(unit) typing saves the viewer file 250 ms after the last key and on exit"
    - kind: "automated"
      check: "(integration) the chat screen tests pass unchanged"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Wrapped transcript rows are cached per part, keyed by text, width and the transcriptRows options, and a keystroke re-wraps nothing
- [x] #2 conversationParts decodes only new output, the dock wraps once per render, and streamed output goes through the batcher
- [x] #3 The draft is saved 250 ms after the last key and on exit
- [x] #4 The chat draws exactly as before
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 17:20 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 120,690 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
