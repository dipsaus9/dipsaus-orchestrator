---
id: DIPO-626
title: >-
  a message whose planning session could not start stays in the chat as failed
  and can be sent again
status: Done
assignee: []
created_date: '2026-12-11 15:29'
updated_date: '2026-12-13 20:19'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/tui/src/planning.tsx
  - packages/client/src/store/office-store.ts
  - packages/engine/src/run/planning-session.ts
  - packages/contract/src/work.ts
modified_files:
  - packages/client/src/store/office-store.ts
  - packages/client/test/unit/office-store.test.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/run/chat.test.ts
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
priority: medium
type: bug
ordinal: 579000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a message whose planning session could not start to stay in the chat, marked failed with the reason, and to come back with Up, so that I never stare at a silent chat or have to rewrite a long goal.

Why (2026-12-11, field test of a new office): the maintainer sent a long goal as the first message of a new office's planning session. The session ended `start-failed` (its box could not be made; DIPO-625), and the chat showed nothing: "It doesnt respond in planning?". The next message silently opened a new session, which failed the same way. Afterwards the goal was gone: "What was my text for the planning session. I lost it"; it was recovered from dipo's change log by hand.

DIPO-558 already has the mechanism: on a start failure `#startFailed` and `#markFailed` (packages/engine/src/run/planning-session.ts) record each held message as failed with the detail and send `planning.updated` with `queued[].failed`; the client keeps the reasons (packages/client/src/store/office-store.ts, `#noteFailed`); the chat's outbox shows a failed message with its reason, and Up recalls failed messages first (packages/tui/src/planning.tsx, `useHistory`). It fails here because:

- The opening message opens the thread, so it is marked landed. When the session ends, the client drops the ended view (`#putPlanning` sets `planning: null`), and the outbox filter `!(item.landed === true && !opened(item))` in planning.tsx removes the item although it failed: the failed opening message vanishes from the chat and from Up's failed list.
- The outbox items are the planning component's own state, so a remount loses them, and the client store keeps only each failed message's reason (`chatFailed`, id to reason), not its text or thread, so nothing can rebuild them. The store also drops the ended view with its ending and detail.
- A second start-failed path (`initRejected` or `startRefused` to `#stop`) does not call `#markFailed`.

Change (a fix of the DIPO-558 outbox, no second mechanism):

- A message marked failed stays in the outbox whether or not it landed and whether or not its view still exists, with its reason, until the maintainer sends it again or clears it.
- The client store keeps each failed message's text, thread and reason (from the view's `queued` items, not only the reason), and the last ended thread's ending and detail; the outbox rebuilds its failed items from it on mount, so a remount or a reopened chat still shows them and Up still recalls them.
- The `initRejected` and `startRefused` path marks its held messages failed as `#startFailed` does.
- The chat shows one line for a thread that ended `start-failed`, or `exited` while no fresh session of the thread runs yet (not for the normal endings switched, rewound, compacted, settings, interrupted or the maintainer's /end), from the ending and detail the store keeps; it is left out when a failed message already shows the same reason.

Not in this story: why the box could not be made (DIPO-625), a retry button (Up is the way back), and failed messages after a TUI restart (the client store is in memory; the engine's record keeps them).

```dipo
branch: "DIPO-626/planning-start-failed-shown"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit, TUI) an opening message whose session ends start-failed keeps its failed mark and reason in the outbox after the view goes null, and Up recalls it; fails on main"
    - kind: "automated"
      check: "(unit, TUI) after a remount of the planning component the failed items come back from the store and Up recalls them; fails on main"
    - kind: "automated"
      check: "(unit) a start refused through initRejected or startRefused marks its held messages failed with the detail; fails on main"
    - kind: "automated"
      check: "(unit, TUI) a thread that ended start-failed shows one line with the reason unless a failed message already shows it; exited shows it only until a fresh session of the thread runs; switched, rewound, compacted, settings, interrupted and /end show none"
    - kind: "automated"
      check: "(unit, client) the store keeps a failed message's text, thread and reason and the last ended thread's ending and detail after the view is dropped"
    - kind: "manual"
      check: "make a planning session fail to start (e.g. no box backend), send a long first message"
      expect: "the chat shows the message as failed with the reason, and Up brings it back to send again"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A failed message, the opening one included, stays in the chat marked failed with its reason after its session ended, and Up recalls it, also after a remount
- [x] #2 Every start-failed path marks its held messages failed, and only start-failed and exited endings show a line in the chat
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 20:19 UTC
- Criteria met: 2 of 2 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 111,066 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
