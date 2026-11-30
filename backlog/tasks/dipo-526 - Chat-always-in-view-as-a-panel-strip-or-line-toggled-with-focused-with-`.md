---
id: DIPO-526
title: 'Chat: always in view as a panel, strip or line, toggled with \, focused with `'
status: Done
assignee: []
created_date: '2026-11-28 14:11'
updated_date: '2026-11-30 12:04'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-520
  - DIPO-521
  - DIPO-523
references:
  - packages/tui/src/frame.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/roles.tsx
  - packages/tui/src/retro.tsx
  - packages/tui/src/keys.ts
  - docs/design/chat-and-activity/keymap-additions.json
modified_files:
  - docs/design/tui-v2/keymap.json
  - packages/cli/src/tui-command.ts
  - packages/client/src/store/office-store.ts
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/planning-session.ts
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-context.ts
  - packages/tui/src/chat-layout.test.ts
  - packages/tui/src/chat-layout.ts
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/desk.test.tsx
  - packages/tui/src/desk.tsx
  - packages/tui/src/detail.test.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/footer.ts
  - packages/tui/src/frame.tsx
  - packages/tui/src/header.test.ts
  - packages/tui/src/home.tsx
  - packages/tui/src/index.ts
  - packages/tui/src/keys.ts
  - packages/tui/src/mode.ts
  - packages/tui/src/overview.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/queue.test.tsx
  - packages/tui/src/retro.test.tsx
  - packages/tui/src/roles.test.tsx
  - packages/tui/src/roles.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/transcript.ts
  - packages/tui/src/viewer.ts
  - packages/tui/src/views.tsx
  - packages/tui/test/support/mock-screens.ts
  - packages/tui/test/support/setup.tsx
  - scripts/test-timings.json
priority: high
type: feature
ordinal: 487000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat always in view and aware of what I'm on, without it taking my keys, so that asking dipo never means leaving my work.

P1, P6, P7. The chat is on by default in every room and \ toggles it (remembered per viewer). Where the room keeps its own minimum width beside it (spec.md P7: Desk, Floor, reader and Roles 98, Run 96, Queue and Retro 112) it is the right 56 columns (08-desk-chat-panel.txt); from 100 columns up to that a two-row strip above the ticker (09-queue-chat-strip.txt) that ` grows to the dock (01-queue-with-dock.txt); below 100, or while hidden, the one-row chat line. The room keeps the keyboard: the chat's input is dim until ` moves the keyboard to it (acc input, cursor, the chat's footer; 05-run-with-dock-wide.txt), and esc gives it back. ` twice or 5 opens Chat full screen. The panel's context line follows the room's focus; `ask about this` lists questions code builds from the item's kind and sends nothing until one is picked. Retro's d and the Roles room's c move the keyboard to the chat with their context. keymap.json gains the entries of keymap-additions.json. The draft survives every step and a restart.

Design: docs/design/chat-and-activity/ (screens/08-desk-chat-panel.txt, 09-queue-chat-strip.txt, 01-queue-with-dock.txt, 02-chat-room.txt, 05-run-with-dock-wide.txt, 07-states.txt C5 and C6; keymap-additions.json; spec.md What the chat is for). The mocks win; a cell difference is a bug (DIPO-520).

```dipo
branch: "DIPO-526/chat-everywhere"
unknowns:
  - q: "Test plan entry 1 asks for 02-chat-room.txt and 05-run-with-dock-wide.txt to pass full-screen expectScreen tests. 02 is the threads view that DIPO-523 builds. 05 needs the Run's new header, with its breadcrumb, pipeline row and rule, which DIPO-530 builds. May entry 1 be closed here for 08, 09 and 01 only, with 02 and 05 moved to DIPO-523 and DIPO-530 (their gap lists already name those stories), or should DIPO-526 wait until those two land?"
    status: "resolved"
    answer: "Neither: both have landed. DIPO-530 is merged, so the Run header is on main and 05-run-with-dock-wide.txt is this story's (the gap list in mock-screens.ts already names DIPO-526). DIPO-523 is merged too but left 02-chat-room.txt in the gap list; take it here, since ` twice or 5 opens that screen. Keep test plan entry 1 whole: all five screens pass expectScreen, and remove their entries from the gap list."
  - q: "Criterion 7 needs 02-chat-room.txt to pass cell for cell, but that needs thread data the contract does not give the TUI: the thread's index and the count of threads, and each message's place (room and item). Should I add those fields to PlanningView and to the engine and store in this story, or should 02 stay a known gap owned by DIPO-523 and criterion 7 be read as the four screens plus the keymap?"
    status: "resolved"
    answer: "Yes"
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) 08-desk-chat-panel.txt, 09-queue-chat-strip.txt, 01-queue-with-dock.txt, 02-chat-room.txt and 05-run-with-dock-wide.txt pass expectScreen"
    - kind: "automated"
      check: "(unit) with the chat shown, y on a MERGE item approves and types nothing in the chat; after ` it types y; esc gives the keys back"
    - kind: "automated"
      check: "(unit) the Desk shows the panel at 154 columns and the strip at 153, the Queue at 168 and 167, every room the line at 99; the hide key survives a restart"
    - kind: "automated"
      check: "(unit) keymap.json holds every entry of keymap-additions.json and footer.test reads them"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The chat is on by default in every room and \ shows and hides it; the choice is remembered
- [x] #2 The panel shows where the room keeps its minimum width beside 56 columns, the strip from 100 columns up to that, the chat line below 100
- [x] #3 The room keeps the keyboard until ` moves it to the chat; the input is dim without it and acc with it; esc gives it back
- [x] #4 ` twice or 5 opens Chat full screen; the draft survives every step and a restart
- [x] #5 The context line follows the room's focus and ask about this sends nothing until a question is picked
- [x] #6 Retro's d and Roles' c move the keyboard to the chat with their context
- [x] #7 The five screens pass expectScreen and keymap.json carries the new keys
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-11-28 20:26 UTC: budget-exceeded
- Detail: no part handed; turn cap (--max-turns) after 201 turns
- Run: run_01M8HVTVH3GCF9MTK4X271TYW6
- Criteria met: 0 of 7 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 596,718 of 800,000 tokens; 201 of 200 turns; 27 of 90 minutes
- Last good commit: a02d92cc303f535d2dbc1885cfeb7677080226ad

Resumed 2026-11-28 21:47 UTC; grants: budget +800,000 tokens, +200 turns, +90 minutes; note: Continue

Parked 2026-11-28 22:05 UTC: ambiguous-spec
- Detail: Test plan entry 1 asks for 02-chat-room.txt and 05-run-with-dock-wide.txt to pass full-screen expectScreen tests. 02 is the threads view that DIPO-523 builds. 05 needs the Run's new header, with its…
- Run: run_01M8HVTVH3GCF9MTK4X271TYW6
- Criteria met: 6 of 7 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 884,787 of 1,600,000 tokens; 360 of 400 turns; 44 of 180 minutes
- Last good commit: 81f35ace28f88c3cb8d477b0a1815b841b75d730

Resumed 2026-11-30 10:00 UTC; grants: none; note: Neither: both have landed. DIPO-530 is merged, so the Run header is on main and 05-run-with-dock-wide.txt is this story's (the gap list in mock-screens.ts already names DIPO-526). DIPO-523 is merged…

Parked 2026-11-30 10:08 UTC: budget-exceeded
- Detail: turn cap (--max-turns) after 41 turns
- Run: run_01M8HVTVH3GCF9MTK4X271TYW6
- Criteria met: 6 of 7 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 1,037,891 of 1,600,000 tokens; 401 of 400 turns; 52 of 180 minutes
- Last good commit: dc1208d219e8c076f3651a81e8d131ae8a8997ab

Resumed 2026-11-30 10:26 UTC; grants: budget +400,000 tokens, +100 turns, +45 minutes; note: Large story: five screens plus the 07 C5 states, 06 and 02 from the gap list. Finish those; if it runs short again, open the PR with what passes and list the remaining screens.

Parked 2026-11-30 10:37 UTC: conflict
- Detail: 2 conflict hand-offs failed (the conflict cap is 2); conflict markers or unresolved paths remain in packages/client/src/store/office-store.ts, packages/tui/src/app.tsx, packages/tui/src/detail.test.t…
- Run: run_01M8HVTVH3GCF9MTK4X271TYW6
- Criteria met: 6 of 7 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 1,197,588 of 2,000,000 tokens; 463 of 500 turns; 63 of 225 minutes
- Last good commit: 90273209377e48b6790a7ce151bef026df72a001

Resumed 2026-11-30 10:41 UTC; grants: +1 conflict hand-off; note: 2 conflict hand-offs failed (the conflict cap is 2); conflict markers or unresolved paths remain in packages/client/src/store/office-store.ts, packages/tui/src/app.tsx, packages/tui/src/detail.test.t…

Parked 2026-11-30 10:43 UTC: ambiguous-spec
- Detail: Criterion 7 needs 02-chat-room.txt to pass cell for cell, but that needs thread data the contract does not give the TUI: the thread's index and the count of threads, and each message's place (room an…
- Run: run_01M8HVTVH3GCF9MTK4X271TYW6
- Criteria met: 6 of 7 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 1,234,719 of 2,000,000 tokens; 477 of 500 turns; 64 of 225 minutes
- Last good commit: 0769eb974045e775b42ebb398367c94c171ea18e

Resumed 2026-11-30 10:45 UTC; grants: none; note: Yes

Parked 2026-11-30 10:47 UTC: budget-exceeded
- Detail: turn cap (--max-turns) after 24 turns
- Run: run_01M8HVTVH3GCF9MTK4X271TYW6
- Criteria met: 6 of 7 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 1,296,948 of 2,000,000 tokens; 501 of 500 turns; 66 of 225 minutes
- Last good commit: 7aa1e9ee8f0d23b476858c4128f2a5a8e82f49ef

Resumed 2026-11-30 10:48 UTC; grants: budget +800,000 tokens, +200 turns, +90 minutes; note: Go for it
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-30 12:04 UTC
- Criteria met: 7 of 7 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 3, failed 1
- Budget used: 1,538,962 of 2,800,000 tokens
- Runs: 1; resumes: 6
- Parks: 6
  - 2026-11-28 20:26 UTC budget-exceeded: no part handed; turn cap (--max-turns) after 201 turns
  - 2026-11-28 22:05 UTC ambiguous-spec: Test plan entry 1 asks for 02-chat-room.txt and 05-run-with-dock-wide.txt to pass full-screen expectScreen tests. 02 is the threads view that DIPO-523 builds. 05 needs the Run's new header, with its…
  - 2026-11-30 10:08 UTC budget-exceeded: turn cap (--max-turns) after 41 turns
  - 2026-11-30 10:37 UTC conflict: 2 conflict hand-offs failed (the conflict cap is 2); conflict markers or unresolved paths remain in packages/client/src/store/office-store.ts, packages/tui/src/app.tsx, packages/tui/src/detail.test.t…
  - 2026-11-30 10:43 UTC ambiguous-spec: Criterion 7 needs 02-chat-room.txt to pass cell for cell, but that needs thread data the contract does not give the TUI: the thread's index and the count of threads, and each message's place (room an…
  - 2026-11-30 10:47 UTC budget-exceeded: turn cap (--max-turns) after 24 turns
- Grants: 4
  - 2026-11-28 21:47 UTC budget +800,000 tokens, +200 turns, +90 minutes
  - 2026-11-30 10:26 UTC budget +400,000 tokens, +100 turns, +45 minutes
  - 2026-11-30 10:41 UTC +1 conflict hand-off
  - 2026-11-30 10:48 UTC budget +800,000 tokens, +200 turns, +90 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 2
<!-- SECTION:FINAL_SUMMARY:END -->
