---
id: DIPO-632
title: switching offices in the TUI never hangs on the loading screen
status: Done
assignee: []
created_date: '2026-12-13 10:00'
updated_date: '2026-12-13 10:25'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/tui/src/loading.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/modes.tsx
  - packages/tui/test/support/setup.tsx
modified_files:
  - packages/tui/src/app.test.tsx
  - packages/tui/src/loading.tsx
  - packages/tui/test/support/setup.tsx
priority: high
type: bug
ordinal: 585000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want switching to another office in the TUI to open that office within seconds, so that I can move between my projects without quitting and restarting dipo.

Why (2026-12-13, maintainer, field test with two offices): the TUI, started in the presentations repository, hung on its loading screen (`dipo · starting…` / `opening presentations…`) after a switch to another office with the switcher; it happened more than once. The daemon log shows every read of the switch answered in under 25 ms, so the wait is in the client.

Cause: packages/tui/src/loading.tsx `useLoading` sets `chosen` once, at start (behind the `started` ref), and `isReady` requires `state.office === chosen`. packages/tui/src/run.tsx passes `open={{ office: here }}`, so after any switch away from the start office (packages/tui/src/modes.tsx `switchTo`, then `store.switchTo`) `state.office` differs from `chosen`, `there` stays false and the App draws the loading screen for good, with its keys barred. The step line uses `chosen`, so it names the start office, not the one switched to. Introduced by DIPO-555; the tests miss it because packages/tui/test/support/setup.tsx mounts the App without `open`.

Change:

- Once the first open is reached, ready means the office the store has open (`state.office`) is live, whatever was chosen at start; the step line names the office being opened, not the start office.
- A test mounts the App with `open` as run.tsx does, switches with the switcher and reaches the frame; it fails on main.

```dipo
branch: "DIPO-632/switch-office-hangs"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the App mounted with open as run.tsx passes it, switching from the first office to the second with the switcher reaches the frame; fails on main"
    - kind: "automated"
      check: "(unit) during a switch the loading step names the office being opened"
    - kind: "manual"
      check: "start the TUI in office A and switch to any other office with o"
      expect: "the other office opens within seconds"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After the first open, switching to any other office with the switcher reaches the frame, with a test that mounts the App as run.tsx does and fails on main
- [x] #2 The loading step names the office being opened, not the start office
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 10:25 UTC
- Criteria met: 2 of 2 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 37,536 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
