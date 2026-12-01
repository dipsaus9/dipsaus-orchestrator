---
id: DIPO-558
title: >-
  Chat: my message shows at once, as sending and then queued, before a session
  starts
status: Parked
assignee: []
created_date: '2026-12-01 13:07'
updated_date: '2026-12-01 14:22'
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
modified_files:
  - packages/client/src/store/office-store.ts
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/runtime.ts
  - packages/contract/src/work.ts
  - packages/engine/src/db/migrations/0024-planning-failed.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/run/chat-activity.test.ts
  - packages/engine/test/run/chat-context.test.ts
  - packages/engine/test/run/chat-rewind.test.ts
  - packages/engine/test/run/chat-slash.test.ts
  - packages/engine/test/run/chat.test.ts
  - packages/engine/test/run/planning-record.test.ts
  - packages/engine/test/run/planning-world.ts
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/transcript.ts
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

- The engine holds the message first and replies: chat.message returns as soon as the message is held, with its id, and the outcome `queued` (or `opened`, `new`, `closed`, `noted` as today); reading its @ paths, starting or continuing a session and delivering it run after the reply, in the order the messages were held. Held messages still go into the thread's record before its session begins, as #continueFor does today, so the new session's first message carries them as unread; when that begin fails, dipo writes an entry that marks those messages failed, and the first message of a later session leaves failed messages out. The #continueFor comment and the file comment of planning-session.ts follow. The view of the thread whose session is starting exists from the moment its message is held (state `starting`), so planning.updated can carry it; a message held for another thread while one answers shows only in the TUI's own `sending` and `queued` state until its thread's session starts. `chat.threadUnknown` for an explicit thread stays a synchronous refusal.
- Contract: PlanningQueuedMessage gains an `id` and a `failed` reason; the delivered message in view.messages keeps that id. The ChatOutcome comment (`sent` is no longer a result of chat.message, and `opened` means the message will open a thread, which happens after the reply) and the chatMessage error list (planning.startFailed now arrives as a failed message) in packages/contract/src/office.ts are rewritten, with the schemas regenerated, and the engine tests that assert `sent` or `opened` (packages/engine/test/run/chat.test.ts) follow.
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
      check: "(unit) a begin that fails after the reply marks the held message failed with its reason in a planning.updated view, and a later session's first message does not list it"
    - kind: "automated"
      check: "(unit) a continued thread's new session gets the held message in its first message"
    - kind: "automated"
      check: "(integration) Enter clears the input and draws the message as sending at once; it shows as queued while an answer runs and as a you line once delivered, matched by id"
    - kind: "automated"
      check: "(integration) a failed message shows failed with its reason and Up recalls its text; a second Enter while sending sends a second message behind the first"
park:
  reason: "verify-failing"
  from: "In Progress"
  note: "required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.\nJob: ci-ok\nFailing steps: none found\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/46663646954/job/142710092774\nLocations:\n- none found\nLast log lines:\nno log: it failed because other jobs of its workflow run failed (smoke (darwin-arm64)).\nBudget: 119 turns used, 81 left; 40 minutes used, 50 left; 320,563 tokens used, 479,437 left.\n\nRequired check smoke (darwin-arm64) failed on the pushed head.\nJob: smoke (darwin-arm64)\nFailing steps: none found\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/46663646954/job/142699963867\nLocations:\n- none found\nLast log lines:\n(no output)\nBudget: 119 turns used, 81 left; 40 minutes used, 50 left; 320,563 tokens used, 479,437 left."
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 chat.message replies once the message is held, with its id; @ reads, any session start and delivery run after the reply, in the order held
- [x] #2 A continued thread's new session still gets the held messages in its first message; a held message whose session fails to start is marked failed and no later first message lists it
- [x] #3 The view of the thread whose session is starting exists while it starts and carries the failed mark
- [x] #4 The TUI draws a message at once as sending, then queued, then as a you line, matched by its id
- [x] #5 A failed message shows its reason and Up recalls its text; Enter while a message is sending sends the next one behind it
- [x] #6 The chatMessage contract comments, error list and schemas describe the new outcomes
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 14:22 UTC: verify-failing
- Detail: required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.
- Run: run_01M8RWB2KK2D1PQ2R7GQDM0FYB
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 2 of 2
- Review rounds: 2, failed 0 of 3
- Budget used: 320,563 of 800,000 tokens; 119 of 200 turns; 41 of 90 minutes
- Last good commit: 99ac641a424933974d33981c7f3cad22f62f3445
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 14:06 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 320,563 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 2
<!-- SECTION:FINAL_SUMMARY:END -->
