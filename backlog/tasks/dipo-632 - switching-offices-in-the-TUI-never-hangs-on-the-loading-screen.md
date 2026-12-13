---
id: DIPO-632
title: switching offices in the TUI never hangs on the loading screen
status: Refined
assignee: []
created_date: '2026-12-13 10:00'
updated_date: '2026-12-13 10:00'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/tui/src/loading.tsx
  - packages/client/src/store/office-store.ts
  - packages/tui/src/modes.tsx
priority: high
type: bug
ordinal: 585000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want switching to another office in the TUI to open that office within seconds, so that I can move between my projects without quitting and restarting dipo.

Why (2026-12-13, maintainer, field test with two offices): after `dipo update` and a TUI restart, choosing the presentations office in the switcher left the TUI on the loading screen, `dipo · starting…` / `opening presentations…`, with no end; it happened more than once. Starting the TUI with that office directly, or `dipo watch --office <id>`, opened it at once, and switching to the dipsaus-orchestrator office worked.

Evidence: the daemon log shows every read of the switch answered in under 25 ms (`office.snapshot`, `office.desk`, `office.digest`, nine `work.outputRange`, 2026-12-13 09:52:43 and 09:52:45 UTC), so the wait is in the client. packages/tui/src/loading.tsx `useLoading` shows the loading screen until `isReady`: the connection open, the daemon running, `state.office` equal to the chosen office, and `state.live && !state.loading`. One of these is never reached after a switch to an office with stories in setup (three runs were in phase setup at the time).

Change:

- Find which condition stays false after such a switch (packages/client office store: `open`, `live`, `loading`) and fix it, with a test that reproduces it first.
- The loading screen after a switch names what it still waits on (snapshot, stream, output) instead of only `opening <office>…`, and after 10 seconds offers `o` to go back to the switcher.

Not in this story: the first open at start, which works.

```dipo
branch: "DIPO-632/switch-office-hangs"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) with a fixture daemon and two offices, one with runs in phase setup, switching from the first to the second reaches the frame; fails on main"
    - kind: "automated"
      check: "(unit) a switch that has not reached the frame after 10 seconds shows what it waits on and accepts o"
    - kind: "manual"
      check: "with a story in setup in office B, open office A in the TUI and switch to B with o"
      expect: "B opens within seconds"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Switching to an office whose stories are in setup opens it, with a test that failed before the fix
- [ ] #2 The loading screen after a switch names what it waits on, and after 10 seconds offers the switcher again
<!-- AC:END -->
