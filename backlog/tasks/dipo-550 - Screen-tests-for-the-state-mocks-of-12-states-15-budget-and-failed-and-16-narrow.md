---
id: DIPO-550
title: >-
  Screen tests for the state mocks of 12-states, 15-budget-and-failed and
  16-narrow
status: In Progress
assignee: []
created_date: '2026-12-01 06:52'
updated_date: '2026-12-01 10:21'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies:
  - DIPO-535
  - DIPO-529
references:
  - docs/design/tui-v2/screens/12-states.txt
  - docs/design/tui-v2/screens/15-budget-and-failed.txt
  - docs/design/tui-v2/screens/16-narrow.txt
  - docs/design/chat-and-activity/spec.md
  - packages/tui/test/support/mock-screens.ts
  - packages/tui/src/overview.test.tsx
  - packages/tui/src/home.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/app.tsx
type: bug
ordinal: 508000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want each state screen held by a screen test so that what I see when the daemon is away, a run fails or the terminal is narrow stays as designed.

Ten captions of docs/design/tui-v2/screens/ have no expectScreen test at all: their KNOWN_GAPS entries have no cells (packages/tui/test/support/mock-screens.ts:259-263, 310-331) and name DIPO-530, which is Done:
- 12-states.txt#S6 Empty Desk
- 12-states.txt#S6 Daemon stopped
- 12-states.txt#S8 Offline, view frozen (body in shade)
- 12-states.txt#S8 Recovering: database unavailable
- 12-states.txt#S7 Pending action, then the result in place
- 12-states.txt#S7 Discard (D): red border, typed id
- 12-states.txt#S7 Drop (X): acc border, red once the branch box is ticked
- 15-budget-and-failed.txt#S6 Budget reached (lands on the Desk)
- 15-budget-and-failed.txt#S6 Run failed
- 16-narrow.txt#S6 At 80 x 24: single pane, no preview, no ticker, no Since line

What to do:
- Write an expectScreen test for each caption, with a fixture that holds what the mock shows.
- A cell difference is a code bug: fix the screen to the mock (DIPO-520's rule).
- Where the mock lacks a row that the chat-and-activity design (docs/design/chat-and-activity/spec.md) adds to every room, such as the chat line, the ! N for you chip and the chat's rooms row, redraw that row of the old mock to the newer design. The maintainer decided on 2026-11-30 that the old mock changes, not the code.
- Remove each caption's KNOWN_GAPS entry once its test passes in full.

DIPO-535 re-owns these entries to this story first. DIPO-529 adds the header chip, so this runs after it.

## What it does not do
- Does not change how dipo detects offline, recovery or a failed run; only how the screen draws it
- Does not test the chat's own states (07-states of chat-and-activity); another story owns them

## ADR lines that change
None.

## Risks and choices
- tier: Ten captions is the largest group; if the fixtures for offline and recovering are hard to build, the story may need a split

```dipo
branch: "DIPO-550/screen-tests-state-mocks-12-states-15"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) the seven 12-states captions, the two 15-budget-and-failed captions and 16-narrow S6 pass expectScreen in full"
    - kind: "automated"
      check: "(unit) the mock-screens guard reports no problem with the ten entries removed"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each of the ten state captions of 12-states, 15-budget-and-failed and 16-narrow has an expectScreen test in the TUI's tests and passes it in full
- [x] #2 None of the ten captions has a KNOWN_GAPS entry
- [x] #3 Each mock row changed matches the same row in the chat-and-activity design, and no other row changes
- [x] #4 The guard test in mock-screens.test.ts passes
<!-- AC:END -->
