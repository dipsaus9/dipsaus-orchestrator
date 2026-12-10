---
id: DIPO-610
title: >-
  an open TUI desk shows every item as soon as it appears and drops it as soon
  as it leaves
status: Done
assignee: []
created_date: '2026-12-10 13:41'
updated_date: '2026-12-10 14:40'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/overview/desk-notify.ts
  - packages/engine/src/run/next-up.ts
  - packages/tui/src/desk.tsx
  - packages/cli/src/watch-command.ts
  - packages/contract/src/software.ts
modified_files:
  - packages/cli/src/watch-command.test.ts
  - packages/cli/src/watch-command.ts
  - packages/contract/src/software.ts
  - packages/engine/src/create/create-engine.ts
  - packages/engine/src/overview/desk-notify.ts
  - packages/engine/test/create/surface.test.ts
  - packages/engine/test/overview/desk-notify-read.test.ts
  - packages/engine/test/overview/desk.test.ts
  - packages/engine/test/run/next-up.test.ts
  - packages/tui/src/desk.test.tsx
  - packages/tui/src/desk.tsx
priority: medium
type: bug
ordinal: 566000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want an open TUI desk to show an item as soon as it appears and drop it as soon as it leaves, whatever its kind, so that the desk never shows me something dipo no longer asks, or hides something it does.

Why (2026-12-10, maintainer): after DIPO-607 was marked Done on main (#938) and dipo's base had fetched it, `dipo desk` no longer offered 607, but the open TUI still showed it as next up. The TUI does not poll: `useDesk` (packages/tui/src/desk.tsx) reads `office.desk` again only after an office event in its own lists (`DESK_EVENTS`, `DESK_NOTICES`, a story leaving Parked; `changesDesk`). Next up (packages/engine/src/run/next-up.ts, `#publish`) puts its `run.nextUp` notice on the office stream only for a newly offered story; a removed offer only calls `core.onChanged`, which wakes the subscriptions but writes no entry, so nothing reaches the TUI. The review of this story found the same gap for other kinds: a story moved Refined to Ready (READY TO SET) is a `story.state` event that `changesDesk` refuses, and the lists cannot know every way an item comes or goes.

The daemon already reads `office.desk` after every change of an office and compares the items by identity for the desk notification (packages/engine/src/overview/desk-notify.ts, DIPO-357).

Change:

- When that comparison finds the office's desk items changed (an item added or removed, by the identity the notifier already uses), the engine puts one `engine.notice` with a new code (for example `office.deskChanged`) on the office stream. The first read of an office after the daemon starts puts one too, since what a client last read is unknown then. It posts no macOS notification of its own; the desk notification keeps posting each added item once, as now.
- The TUI reads the desk again on that notice (at most once a second, as now). It replaces `DESK_EVENTS`, `DESK_NOTICES` and the Parked rule in `changesDesk` as the reason to read the desk: those lists are removed (one mechanism). The read after the store reads the office again (a stream reset or a switch) stays.
- `dipo watch` does not print this notice (packages/cli/src/watch-command.ts), and the TUI ticker shows no line for it.
- No new event type and no contract change: `engine.notice` already carries any code.

```dipo
branch: "DIPO-610/desk-drops-gone-offers"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) next up offers a story, then the story goes Done on the base and the offers are worked out again: one office.deskChanged notice is put on the office stream; fails on main"
    - kind: "automated"
      check: "(unit) a story moved from Refined to Ready (READY TO SET appears) and a park lifted: each puts one office.deskChanged notice; a change of the office that leaves the desk items the same puts none"
    - kind: "automated"
      check: "(unit) the desk notification still posts each added item once and nothing for a removal"
    - kind: "automated"
      check: "(unit, TUI) useDesk with a NEXT UP item: an office.deskChanged notice makes it read office.desk again and the item is gone; any other office event without that notice reads nothing"
    - kind: "automated"
      check: "(unit) dipo watch prints no line for office.deskChanged"
    - kind: "manual"
      check: "with the TUI open on the Desk showing a NEXT UP story, mark that story Done on main and let dipo fetch; then move a Refined story to Ready"
      expect: "the NEXT UP item leaves and the READY TO SET item appears on the TUI desk without reopening the TUI"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When an office's desk items change, by the identity the desk notification uses, the office stream gets one office.deskChanged notice, and none when they stay the same
- [x] #2 An open TUI desk reads office.desk again on that notice, so an item that appears or leaves shows within a second without reopening the TUI
- [x] #3 DESK_EVENTS, DESK_NOTICES and the Parked rule are removed as the TUI's reason to read the desk; the read after a store re-read stays
- [x] #4 The desk notification still posts each added item once; dipo watch and the ticker show no line for the notice
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-10 14:40 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 3, failed 2
- Budget used: 156,766 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
