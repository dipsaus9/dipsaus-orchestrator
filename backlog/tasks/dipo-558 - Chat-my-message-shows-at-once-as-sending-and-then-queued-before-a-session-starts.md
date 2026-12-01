---
id: DIPO-558
title: >-
  Chat: my message shows at once, as sending and then queued, before a session
  starts
status: Refined
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 13:07'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/transcript.ts
  - packages/engine/src/run/planning-session.ts
  - packages/contract/src/work.ts
  - packages/contract/src/office.ts
priority: high
type: feature
ordinal: 515000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want my chat message to show in the transcript the moment I press Enter, marked sending and then queued while Claude is still answering, so that I always see that dipo has it.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose fixes A to E.

Cause C: submitDraft (packages/tui/src/planning.tsx) keeps the draft in the input until chat.message returns, and the you line shows only once the engine's view holds the message (packages/tui/src/transcript.ts). chat.message awaits #post and #pump (packages/engine/src/run/planning-session.ts): with no session running that is the whole #begin (git reads, box creation, worker.prepare, the host start), seconds long. A second Enter while sending returns silently. A message held while an answer runs is in view.queued (packages/contract/src/work.ts) but the TUI never draws it.

Change: chat.message replies as soon as the message is recorded and held (delivered: queued or next-turn); delivering it, and starting or continuing a session for it, run after the reply, and a failure after the reply is told as a planning.updated view with the message marked failed and a chat line with the reason. The TUI clears the input on Enter and draws the message at once as `sending`, then as `queued` while view.queued holds it, and as a normal you line once delivered; a failed one keeps its text with `failed: <reason>` and Up recalls it. Enter while sending queues the next message instead of being dropped.

```dipo
branch: "DIPO-558/chat-send-shows-at-once"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) chat.message replies before #begin runs when no session is open, and a begin that fails afterwards marks the message failed in a planning.updated view"
    - kind: "automated"
      check: "(integration) Enter clears the input and draws the message as sending at once; it shows as queued while an answer runs and as a you line once delivered"
    - kind: "automated"
      check: "(integration) a failed message shows failed with its reason and Up recalls its text; a second Enter while sending queues a second message"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 chat.message replies once the message is recorded and held; delivery and any session start run after the reply
- [ ] #2 The TUI draws a message at once as sending, then queued while Claude answers, then as a you line
- [ ] #3 A message that fails after the reply shows failed with its reason, and Up recalls its text
- [ ] #4 Enter while a message is sending queues the next one instead of dropping it
<!-- AC:END -->
