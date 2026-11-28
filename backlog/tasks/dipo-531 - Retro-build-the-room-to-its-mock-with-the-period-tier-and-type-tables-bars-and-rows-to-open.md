---
id: DIPO-531
title: >-
  Retro: build the room to its mock, with the period, tier and type tables, bars
  and rows to open
status: Done
assignee: []
created_date: '2026-11-28 14:11'
updated_date: '2026-11-28 22:02'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies:
  - DIPO-520
references:
  - packages/tui/src/retro.tsx
  - packages/engine/src/overview/retro.ts
  - packages/contract/src/office.ts
  - packages/tui/src/keys.ts
  - docs/design/tui-v2/screens/06-retro.txt
  - docs/design/tui-v2/spec.md
  - docs/design/chat-and-activity/spec.md
modified_files:
  - docs/design/tui-v2/spec.md
  - packages/contract/schema/reads.schema.json
  - packages/contract/src/office.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/overview/retro.ts
  - packages/engine/src/records/retro.ts
  - packages/engine/test/records/retro.test.ts
  - packages/tui/src/app.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/footer.ts
  - packages/tui/src/home.tsx
  - packages/tui/src/keys.ts
  - packages/tui/src/palette.test.tsx
  - packages/tui/src/retro.test.tsx
  - packages/tui/src/retro.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/views.tsx
  - packages/tui/test/support/fake-session.ts
  - packages/tui/test/support/mock-screens.ts
  - packages/tui/test/support/setup.tsx
priority: high
type: feature
ordinal: 492000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the Retro room to show the office's results as the design lays them out, with periods, tables, bars and the stories behind each number, so that I can see at a glance how to prepare work better and open what lies behind a number.

Replaces DRAFT-21 (archive it when this is filed). Today the room renders office.retro as a scrolling list of text lines (retro.tsx: `lines: string[]`); DIPO-463 closed with its criterion 6 (follow S2c) unchecked. Build tui-v2/screens/06-retro.txt cell for cell: the three headline numbers (bold hi value, dim label), BY TIER (stories, cost/st, rounds, loops, Ready→merged; a value twice the median in err; the focused row on sel), WHY STORIES PARKED and WHERE STORIES CAME FROM as acc `━` bars with the small rest faint and dim, the period `7d  30d  all` at the right of the rooms row (←→), `tab` for BY TIER and BY TYPE, ⏎ for the stories behind a row (a list that opens the story reader). office.retro returns these as data per period instead of text lines; the counting stays the engine's. `d` hands the numbers to the chat with the Retro context (chat-and-activity spec.md P9); until DIPO-526 it keeps opening a planning session with them as today. Rework and "Worth a look" stay out (decision 26).

```dipo
branch: "DIPO-531/retro-room"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) 06-retro.txt passes expectScreen whole for the 30d period"
    - kind: "automated"
      check: "(unit) a tier value twice the median shows in err, and a value below it does not"
    - kind: "automated"
      check: "(unit) the arrow keys move between 7d, 30d and all and the numbers follow the period"
    - kind: "automated"
      check: "(unit) tab switches the table to BY TYPE and back"
    - kind: "automated"
      check: "(unit) Enter on the L row lists its stories and Enter on one opens the story reader"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 office.retro returns the headline numbers, the tier and type rows, the park reasons and the origins per period as data, counted by the engine
- [x] #2 The room matches 06-retro.txt cell for cell, roles included, with a value twice the median in err
- [x] #3 The period switch sits on the rooms row and the arrow keys change it; tab switches tier and type
- [x] #4 Enter on a row lists the stories behind it, and Enter on one opens it in the story reader
- [x] #5 d hands the period's numbers to a planning session today and to the chat once DIPO-526 is done
- [x] #6 DRAFT-21 is archived with a pointer to this story
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-28 22:02 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 244,036 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
