---
id: DIPO-602
title: >-
  I see my rules and watch list in /memory, the Roles and Retro rooms and the
  Desk's notices
status: In Progress
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-11 08:36'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-601
references:
  - docs/decisions/0028-chat-memory.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - packages/tui/src/chat-slash.ts
  - packages/tui/src/roles.tsx
  - packages/tui/src/retro.tsx
  - packages/engine/src/records/retro.ts
  - packages/tui/src/desk.tsx
  - docs/decisions/0009-tui.md
  - packages/contract/src/office.ts
priority: medium
type: feature
ordinal: 559000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to see my rules and watch list where I already look, with what went stale marked, so that I can check, change or drop an entry without reading the file or the database.

Why (2026-12-07, maintainer): the last part of ADR 0028 (accepted 2026-12-07), section 5 (show, change, remove and go stale). Split from the thread story (DIPO-601) to keep each story within tier M.

Change, as 0028 sections 5 and 6 say:

- Every view below reads DIPO-601's contract read `office.memory` for the rules, the watch list and their marks; none computes a mark itself.
- `/memory` in the chat (`packages/tui/src/chat-slash.ts`) lists the rules with their `check` marks and the watch list with sightings, age and `stale` or due marks, as a local output that sends nothing to the model.
- The Roles room (`packages/tui/src/roles.tsx`) shows the rules of `.dipo/memory.md` in their own section, and each malformed line as a load problem the way it shows the roster's (0022).
- The Retro room (`packages/tui/src/retro.tsx`, `packages/engine/src/records/retro.ts`) shows the watch list with its sightings, and keys on the focused item that send `watchlist seen`, `watchlist drop` and `watchlist file` of DIPO-600 as the maintainer's own commands.
- The Desk (`packages/tui/src/desk.tsx`) shows a stale or `check` entry and a malformed rule line in its notices.
- ADR lines, each with its Replaced line where 0028 says so: 0024 section 2 (the chat's commands gain `/memory`); 0022 section 4 line 44 (the retro's note and the watch list are shown in Retro); 0009's keys table gains the Retro room's keys for `watchlist seen`, `watchlist drop` and `watchlist file`. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- No probe: 0028 names none.

```dipo
branch: "DIPO-602/memory-views"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) /memory renders the rules with check marks and the watch items with sightings, age and stale or due marks for a fixture office, and sends nothing to the session"
    - kind: "automated"
      check: "(unit) the Roles room renders the rules section and a malformed line as a load problem; the Retro room renders the watch list and its keys send watchlist seen, watchlist drop and watchlist file for the focused item, read from office.memory"
    - kind: "automated"
      check: "(unit) the Desk shows a notice for a stale watch item, a rule marked check and a malformed rule line"
    - kind: "manual"
      check: "in a scratch office with two rules and a watch item, type /memory in the chat, then open Roles and Retro"
      expect: "the rules and the watch item show in all three places with the same marks, and the Retro key for drop removes the item"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 /memory in the chat lists the rules and the watch list with their marks and sends nothing to the model
- [ ] #2 the Roles room shows the rules and each malformed line as a load problem, and the Retro room shows the watch list with sightings and keys that send watchlist seen, watchlist drop and watchlist file
- [ ] #3 the Desk's notices show a stale watch item, a rule marked check and a malformed rule line
- [ ] #4 the lines of 0022 and 0024 that 0028 names for the rooms and /memory describe them, each with its Replaced line where one is due, and 0009's keys table lists the new Retro keys
<!-- AC:END -->
