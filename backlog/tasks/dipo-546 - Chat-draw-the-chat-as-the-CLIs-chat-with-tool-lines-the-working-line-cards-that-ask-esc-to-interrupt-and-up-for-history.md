---
id: DIPO-546
title: >-
  Chat: draw it as the CLI draws its chat: tool lines, working line, asking
  cards, esc, up history
status: Done
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 07:08'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-545
references:
  - docs/design/chat-cli/spec.md
  - docs/design/chat-cli/screens/01-chat-working.txt
  - docs/design/chat-cli/screens/02-chat-card.txt
  - docs/design/chat-cli/screens/05-panel.txt
  - docs/design/chat-and-activity/screens/02-chat-room.txt
  - docs/design/chat-and-activity/screens/05-run-with-dock-wide.txt
  - docs/design/chat-and-activity/screens/08-desk-chat-panel.txt
  - docs/design/chat-and-activity/screens/01-queue-with-dock.txt
  - docs/design/chat-and-activity/screens/09-queue-chat-strip.txt
  - docs/design/chat-and-activity/screens/07-states.txt
  - packages/tui/src/planning.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/test/support/mock-screens.ts
modified_files:
  - docs/design/chat-and-activity/keymap-additions.json
  - docs/design/chat-and-activity/screens/01-queue-with-dock.txt
  - docs/design/chat-and-activity/screens/02-chat-room.txt
  - docs/design/chat-and-activity/screens/05-run-with-dock-wide.txt
  - docs/design/chat-and-activity/screens/07-states.txt
  - docs/design/chat-and-activity/screens/08-desk-chat-panel.txt
  - docs/design/chat-and-activity/screens/09-queue-chat-strip.txt
  - docs/design/chat-cli/screens/04-pickers.txt
  - docs/design/chat-cli/screens/05-panel.txt
  - docs/design/tui-v2/keymap.json
  - docs/design/tui-v2/roles.json
  - docs/design/tui-v2/screens/07-plan.txt
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/src/run/planning-session.ts
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-activity.ts
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat-context.ts
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/colour.test.ts
  - packages/tui/src/colour.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/frame.tsx
  - packages/tui/src/keys.ts
  - packages/tui/src/mode.ts
  - packages/tui/src/options.ts
  - packages/tui/src/overview.tsx
  - packages/tui/src/palette.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/roles.test.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/theme.ts
  - packages/tui/src/tick.ts
  - packages/tui/src/transcript.test.ts
  - packages/tui/src/transcript.ts
  - packages/tui/src/views.tsx
  - packages/tui/test/support/fake-session.ts
  - packages/tui/test/support/mock-screens.test.ts
  - packages/tui/test/support/mock-screens.ts
  - packages/tui/test/support/setup.tsx
priority: high
type: feature
ordinal: 504000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo's chat to look and work like the CLI's chat, so that I can see it think and work, stop it, and act on its cards the way I already do every day.

ADR 0001's chat exception (2026-11-30). The chat full screen, the dock and the panel draw 01-chat-working.txt, 02-chat-card.txt and 05-panel.txt, plus the `K4 Interrupted with esc` caption of 04-pickers.txt and the `K3 Up recalls an earlier message` caption of 03-input-menus.txt: the six chat roles of spec.md (brand, subtle, success, danger, warning, suggest; the 16-colour and NO_COLOR mapping), tool lines from chat.activity, the working line, the input between two rules with `? for shortcuts`, cards asked as numbered choices (1 sends as `c` did, 2 copies as DIPO-537, 3 or esc declines), esc to interrupt (chat.interrupt), ↑ for history (chat.history). In full screen esc no longer leaves Chat; `` ` `` and the room digits do; in the panel and dock esc with nothing running gives the keys back (DIPO-526). It owns the chat captions of chat-and-activity/screens/ that the new screens replace: 02-chat-room.txt, 05-run-with-dock-wide.txt, 08-desk-chat-panel.txt, 01-queue-with-dock.txt, 09-queue-chat-strip.txt and every caption of 07-states.txt (C5 and C6); it marks each `(replaced by chat-cli/…)` or holds it with its new working-line words, and removes their KNOWN_GAPS entries. It adds chat-cli to FOLDERS in mock-screens.ts, with a KNOWN_GAPS entry naming the C, D or E story for each caption of 03-input-menus.txt and 04-pickers.txt it does not draw (DIPO-535). The six roles go into docs/design/tui-v2/roles.json; in the default theme they paint the 256-colour codes of spec.md, which readRow in mock-screens.ts learns to read (38;5;n) and PAINTS maps back. docs/design/tui-v2/keymap.json gains esc, esc twice, ↑, ? and the empty-input rule for ` and the digits.

Design: docs/design/chat-cli/ (spec.md and the screens it names). The mocks win; a cell difference is a bug (DIPO-520). A run short of budget hands what passes and lists the rest (DIPO-534).

```dipo
branch: "DIPO-546/chat-as-cli"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) 01-chat-working.txt, 02-chat-card.txt, 05-panel.txt, the K4 Interrupted with esc caption and the K3 Up recalls caption pass expectScreen"
    - kind: "automated"
      check: "(unit) esc while an answer runs sends chat.interrupt; in the panel with nothing running it gives the keys back; in full screen it does not leave Chat"
    - kind: "automated"
      check: "(unit) a card answers 1, 2 and 3 as spec.md says; a drop card asks first after 1"
    - kind: "automated"
      check: "(unit) the six chat roles paint 38;5;173, 246, 71, 204, 214 and 147 in the default theme and map to acc, dim, ok, err, acc and hi in 16 colours and NO_COLOR"
    - kind: "automated"
      check: "(unit) in full screen, ` and a digit leave Chat on an empty input and are typed with text in it"
    - kind: "automated"
      check: "(unit) mock-screens.test.ts: no KNOWN_GAPS entry is left for 02-chat-room.txt, 05-run-with-dock-wide.txt, 08-desk-chat-panel.txt, 01-queue-with-dock.txt, 09-queue-chat-strip.txt and 07-states.txt"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 01-chat-working.txt, 02-chat-card.txt, 05-panel.txt, the K4 Interrupted with esc caption and the K3 Up recalls caption pass expectScreen, with the six chat roles and their 16-colour and NO_COLOR mapping
- [x] #2 Tool lines and the working line follow chat.activity; esc interrupts; up recalls earlier messages
- [x] #3 Cards ask as numbered choices: 1 sends, 2 copies, 3 or esc declines
- [x] #4 Every caption of 02-chat-room.txt, 05-run-with-dock-wide.txt, 08-desk-chat-panel.txt, 01-queue-with-dock.txt, 09-queue-chat-strip.txt and 07-states.txt (C5 and C6) is marked replaced or held, and none has a KNOWN_GAPS entry left
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-11-30 20:19 UTC: budget-exceeded
- Detail: turn cap (--max-turns) after 201 turns
- Run: run_01M8PZX611GCYK42X46DEJBD3V
- Criteria met: 0 of 4 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 761,541 of 800,000 tokens; 201 of 200 turns; 32 of 90 minutes
- Last good commit: 508de1d22b4e2a58e02adebb16b885b532f9179e

Resumed 2026-12-01 06:47 UTC; grants: budget +800,000 tokens, +200 turns, +90 minutes; note: Continue
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 07:08 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 919,368 of 1,600,000 tokens
- Runs: 1; resumes: 1
- Parks: 1
  - 2026-11-30 20:19 UTC budget-exceeded: turn cap (--max-turns) after 201 turns
- Grants: 1
  - 2026-12-01 06:47 UTC budget +800,000 tokens, +200 turns, +90 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
