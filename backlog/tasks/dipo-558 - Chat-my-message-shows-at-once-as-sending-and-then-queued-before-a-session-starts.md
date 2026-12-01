---
id: DIPO-558
title: >-
  Chat: my message shows at once, as sending and then queued, before a session
  starts
status: Refined
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 13:12'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/tui/src/transcript.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/run/chat.test.ts
  - packages/contract/src/work.ts
  - packages/contract/src/office.ts
priority: high
type: feature
ordinal: 515000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want my chat message to show in the transcript the moment I press Enter, marked sending and then queued while Claude is still answering, so that I always see that dipo has it.

Why (2026-12-01, maintainer): the chat often feels laggy: Enter seems not to send, and the footer shows planning.questionsUnknown. A map of the chat (engine and TUI) found the causes below; the maintainer chose these fixes.

Cause C: submitDraft (packages/tui/src/planning.tsx) keeps the draft in the input until chat.message returns and drops an Enter while a send is in flight; the you line shows only once the engine's view holds the message (packages/tui/src/transcript.ts). chat.message awaits the @ reads (#mentioned), #post and #pump (packages/engine/src/run/planning-session.ts): with no model session running that is the whole #begin (git reads, box creation, worker.prepare, the host start), seconds long. A message held while an answer runs is in view.queued (PlanningQueuedMessage in packages/contract/src/work.ts, text and at only), which the TUI never draws. While no model session is open the engine's view is null, so nothing could tell the TUI that a held message failed.

Change:

- The engine holds the message first and replies: chat.message returns as soon as the message is held, with its id, and the outcome `queued` (or `opened`, `new`, `closed`, `noted` as today); reading its @ paths, starting or continuing a session and delivering it run after the reply, in the order the messages were held. A held message is not written to the thread's record until it is delivered, so a failed one never reaches a later session. The thread's view exists from the moment a message is held, also while its session starts (state `starting`), so planning.updated can carry it. `chat.threadUnknown` for an explicit thread stays a synchronous refusal.
- Contract: PlanningQueuedMessage gains an `id` and a `failed` reason; the delivered message in view.messages keeps that id. The ChatOutcome comment (`sent` is no longer a result of chat.message) and the chatMessage error list (planning.startFailed now arrives as a failed message) in packages/contract/src/office.ts are rewritten, with the schemas regenerated, and the engine tests that assert `sent` or `opened` (packages/engine/test/run/chat.test.ts) follow.
- The TUI clears the input on Enter and draws the message at once as `sending`, then as `queued` while view.queued holds its id, and as a normal you line once view.messages holds it; a failed one keeps its text with `failed: <reason>` and Up recalls it. A second Enter while one is sending is sent too, behind it, instead of being dropped.

```dipo
branch: "DIPO-558/chat-send-shows-at-once"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) chat.message replies with the held message's id before #begin runs when no session is open, and the thread's view exists in state starting"
    - kind: "automated"
      check: "(unit) held messages are delivered in the order they were held, also when an earlier one has @ paths and a later one has none"
    - kind: "automated"
      check: "(unit) a begin that fails after the reply marks the held message failed with its reason in a planning.updated view, and the message is not in the thread's record"
    - kind: "automated"
      check: "(integration) Enter clears the input and draws the message as sending at once; it shows as queued while an answer runs and as a you line once delivered, matched by id"
    - kind: "automated"
      check: "(integration) a failed message shows failed with its reason and Up recalls its text; a second Enter while sending sends a second message behind the first"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 chat.message replies once the message is held, with its id; @ reads, any session start and delivery run after the reply, in the order held
- [ ] #2 The thread's view exists while its session starts, and a held message that fails is marked failed in it and never enters the record
- [ ] #3 The TUI draws a message at once as sending, then queued, then as a you line, matched by its id
- [ ] #4 A failed message shows its reason and Up recalls its text; Enter while a message is sending sends the next one behind it
- [ ] #5 The chatMessage contract comments, error list and schemas describe the new outcomes
<!-- AC:END -->
