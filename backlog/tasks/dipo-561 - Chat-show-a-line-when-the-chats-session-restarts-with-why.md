---
id: DIPO-561
title: 'Chat: show a line when the chat''s session restarts, with why'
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
  - packages/engine/src/run/planning-session.ts
  - packages/contract/src/work.ts
  - packages/tui/src/transcript.ts
priority: high
type: feature
ordinal: 518000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a line in the chat whenever its Claude session restarts, saying why and that it went on from the thread's record, so that I know when the model may have forgotten details of our talk.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose fixes A to E.

Cause E: the chat's model session restarts on its own (context full at 150k tokens, settings, compact, a thread switch, rewound, interrupted, 24 hours idle, a daemon restart; the end reasons in packages/contract/src/work.ts) and the next one starts from the thread's record only (packages/engine/src/run/planning-session.ts), with nothing shown in the chat.

Change: each start of a model session for a thread that already had one draws a dim line in the transcript, for example `── new session: context full (150k) · went on from the record ──`, from the end reason the engine already stores; the first session of a thread draws none. The line is part of the thread's view, so it shows the same on every surface and after a TUI restart. The maintainer chose this on 2026-12-01 over also carrying the last exchanges verbatim.

```dipo
branch: "DIPO-561/chat-restart-line"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the planning view lists a session-start line with the previous session's end reason for every session of a thread but the first"
    - kind: "automated"
      check: "(integration) the transcript draws the line for a context-full and a settings restart, the same in the panel and full screen and after a TUI restart"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every model session of a thread but the first starts with a dim line naming why the previous one ended and that it went on from the record
- [ ] #2 The line is part of the thread's view and shows the same on every surface and after a TUI restart
<!-- AC:END -->
