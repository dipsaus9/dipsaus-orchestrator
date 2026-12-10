---
id: DIPO-610
title: the TUI desk drops a next-up story as soon as dipo stops offering it
status: Refined
assignee: []
created_date: '2026-12-10 13:41'
updated_date: '2026-12-10 13:41'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/create/commands.ts
  - packages/tui/src/desk.tsx
  - packages/contract/src/software.ts
priority: medium
type: bug
ordinal: 566000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the TUI's desk to drop a next-up story as soon as dipo stops offering it, so that the desk never shows me a story to confirm that dipo no longer offers.

Why (2026-12-10, maintainer): after DIPO-607 was marked Done on main (#938) and dipo's base had fetched it, `dipo desk` no longer offered 607, but the open TUI still showed it as next up. The TUI does not poll the desk: `useDesk` (packages/tui/src/desk.tsx) reads `office.desk` again only after an office event that `changesDesk` accepts. Next up (packages/engine/src/run/next-up.ts, `#publish`) puts the `run.nextUp` notice on the office stream only for a newly offered story; when an offer goes away (the story went Done, got claimed elsewhere, or was declined in another client) it only calls `core.onChanged`, which tells the engine's own listeners and sends nothing to clients. The TUI then keeps the old offer until some unrelated desk event happens.

Change:

- Next up tells clients about every change of an office's offers, an offer removed or changed as well as one added, through the office stream, and the TUI's `changesDesk` accepts it, so the desk is read again (at most once a second, as now). A newly offered story keeps its `run.nextUp` notice and its desk notification exactly once; a removal or change posts no desk notification and no visible activity line.
- The refresh stays event-driven: the TUI gets no timer that reads the desk (one mechanism: the event that says the desk changed).
- Check the other desk item kinds (merge waits, decision notes, update dipo, ideas, questions, tests, parks) for the same gap: an item that can leave the desk without an event `changesDesk` accepts. Fix each one found the same way, with a test, or list it in the PR as checked when an accepted event already covers it.

```dipo
branch: "DIPO-610/desk-drops-gone-offers"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) next up offers a story, then the story goes Done on the base and the offers are worked out again: an event that changesDesk accepts is put on the office stream; fails on main"
    - kind: "automated"
      check: "(unit) an offer replaced by another story, and an offer whose text changes (its shared files): each puts one desk-changing event; an unchanged refresh puts none"
    - kind: "automated"
      check: "(unit) a newly offered story still puts the run.nextUp notice and one desk notification; a removal posts no desk notification"
    - kind: "automated"
      check: "(unit, TUI) useDesk with an offer on the desk: the removal event makes it read office.desk again and the NEXT UP item is gone"
    - kind: "automated"
      check: "(unit) for each other desk item kind found to leave the desk without an accepted event: its removal now puts one"
    - kind: "manual"
      check: "with the TUI open on the Desk showing a NEXT UP story, mark that story Done on main and let dipo fetch"
      expect: "the NEXT UP item leaves the TUI desk without reopening the TUI"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When next up stops offering a story, or changes an offer, the office stream gets an event that the TUI's changesDesk accepts, so an open TUI desk drops or updates the item without a restart
- [ ] #2 A newly offered story keeps exactly one run.nextUp notice and one desk notification; a removal or change posts no desk notification
- [ ] #3 The TUI desk refresh stays event-driven, with no timer that reads the desk
- [ ] #4 Every other desk item kind that can leave the desk without an accepted event is fixed the same way with a test, or listed in the PR as covered
<!-- AC:END -->
