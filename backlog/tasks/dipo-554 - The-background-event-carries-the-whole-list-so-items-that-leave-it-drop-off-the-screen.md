---
id: DIPO-554
title: >-
  The background event carries the whole list so items that leave it drop off
  the screen
status: Done
assignee: []
created_date: '2026-12-01 12:23'
updated_date: '2026-12-01 13:11'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies: []
references:
  - packages/contract/src/office.ts
  - packages/contract/schema/events.schema.json
  - packages/contract/test/fixtures.ts
  - packages/engine/src/run/background.ts
  - packages/engine/test/run/background.test.ts
  - packages/client/src/store/office-store.ts
  - packages/client/test/unit/office-store.test.ts
  - packages/tui/src/overview.tsx
modified_files:
  - packages/client/src/store/office-store.ts
  - packages/client/test/unit/office-store.test.ts
  - packages/contract/schema/events.schema.json
  - packages/contract/src/office.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/run/background.ts
  - packages/engine/test/run/background.test.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/focus.test.tsx
  - packages/tui/src/overview.test.tsx
type: bug
ordinal: 512000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the TUI's background list to lose an item the moment the engine stops listing it, so that a finished test, audit or PR never stays on screen as running.

The engine sends background.changed only for an item that is new or changed. Its own comment says an item that went from the list sends nothing and is forgotten (packages/engine/src/run/background.ts:363-383). The client store only adds or replaces items (packages/client/src/store/office-store.ts:218-225, applied at :848-857). The TUI hides only done items older than ten minutes (packages/tui/src/overview.tsx:130-133). So a story PR closed unmerged, an ended test, a finished audit with no held ideas, or a backlog PR the lane dropped stays on screen with its old state until the next office.snapshot. The header chip counts it too (packages/tui/src/views.tsx:197-199).

Change, as the maintainer chose: background.changed carries the whole listed background list in the engine's order, as listedBackground gives it. item and line stay for an item that is new or changed and drive the ticker as today. A change where only an item left the list appends one event with the list and no item or line. The client store sets its background to the event's list. It adds the ticker line only when one is present. The contract and its generated schema change to match.

The done expiry stays as it is: the engine and the TUI each drop a done item ten minutes after its since.

## What it does not do
- Does not touch the four story PR close paths that skip the board; the companion story fixes those
- Does not change the ten-minute keep of a done item or the order of states
- Does not add a separate removal event; the whole list replaces it, as the maintainer chose

## ADR lines that change
None.

## Risks and choices
- other: The event's data changes shape: a client built before it ignores the list and keeps today's behaviour until it updates with the daemon

```dipo
branch: "DIPO-554/background-event-carries-whole-list-so"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) backgroundEntries after an open test ends appends one event whose list no longer holds the test and that has no line"
    - kind: "automated"
      check: "(unit) backgroundEntries after an item changes state appends its item and line together with the whole list"
    - kind: "automated"
      check: "(unit) the office store holding a running item drops it when a background.changed event's list no longer holds it, and adds no ticker line for an event without one"
    - kind: "automated"
      check: "(unit) the office store keeps the engine's order of the event's list and adds the line of an event that has one to the ticker"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 background.changed carries the whole listed background list in the engine's order
- [x] #2 When an item leaves the list and nothing else changed, the engine appends one background.changed event that carries the list without it and no ticker line
- [x] #3 The client store sets its background list to the list of each background.changed event
- [x] #4 An event without a ticker line adds no ticker line
- [x] #5 item and line are still sent for each new or changed item, and the ticker shows them as before
- [x] #6 The contract's background.changed schema and the generated schema files match the new shape
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 13:11 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 178,883 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
