---
id: DIPO-553
title: A story PR that dipo closes itself leaves the background list
status: In Progress
assignee: []
created_date: '2026-12-01 12:21'
updated_date: '2026-12-01 18:17'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies: []
references:
  - packages/engine/src/worktree/done.ts
  - packages/engine/src/worktree/done-elsewhere.ts
  - packages/engine/src/run/planning.ts
  - packages/engine/src/run/discard.ts
  - packages/engine/src/run/background.ts
  - packages/engine/test/run/background.test.ts
type: bug
ordinal: 511000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a story PR to leave the background list as soon as dipo closes or records it merged itself, so that the Floor never shows CI running for a PR that is long gone.

Only the story PR poll tells the background board that a PR ended: packages/engine/src/story-pr/prs.ts:1009 calls finishStoryPr and appends backgroundEntries in the same write. Four other paths set the record's state and append only the story.pr entry:

- packages/engine/src/worktree/done.ts:91 (recordMerged, merged)
- packages/engine/src/worktree/done-elsewhere.ts:571 (closePr, closed)
- packages/engine/src/run/planning.ts:628 (drop closes the PR, closed)
- packages/engine/src/run/discard.ts:452 (discard closes the PR, closed)

After that the record is not open, so the poll never reads it again. The fact stays in the board's prs map in daemon memory (packages/engine/src/run/background.ts:69), and the item lists with its last CI state (often running) in every snapshot until the daemon restarts.

Fix: each of the four paths calls finishStoryPr with the PR and its new state, and appends backgroundEntries, inside the same write as setStoryPrState. Do this the way prs.ts:1007-1021 does it. A shared helper is fine if it keeps the four paths alike. Merged becomes a done item for ten minutes. Closed leaves the board.

## What it does not do
- Does not make clients drop an item that left the list; the companion story on the background event does that
- Does not change how the PR poll reads the host or how the CI watch works

## ADR lines that change
None.

## Risks and choices
- other: Until the companion story lands, the TUI may still show the old row until its next snapshot, because a removal sends no event yet

```dipo
branch: "DIPO-553/story-pr-that-dipo-closes-itself-leaves"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a story PR remembered with CI running, then recorded merged by the Done path, lists as a done item and not as running"
    - kind: "automated"
      check: "(unit) a story PR remembered with CI running, then closed by done elsewhere, by a drop and by a discard, is gone from backgroundItems after each"
    - kind: "automated"
      check: "(unit) each of the four paths appends a background.changed entry in the same write as its story.pr entry"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After the Done path records a story PR merged, the background list shows it as a done item named merged, not running
- [ ] #2 After done elsewhere, a drop or a discard closes a story PR, the background list no longer holds that PR
- [ ] #3 Each of the four paths appends the background.changed entries in the same write as the story.pr entry
- [ ] #4 The PR poll's own close path behaves as before
<!-- AC:END -->
