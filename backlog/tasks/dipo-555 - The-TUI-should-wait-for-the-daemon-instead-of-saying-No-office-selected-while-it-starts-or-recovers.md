---
id: DIPO-555
title: The TUI waits on a loading screen until the daemon runs and the office is open
status: Done
assignee: []
created_date: '2026-11-25 14:39'
updated_date: '2026-12-01 13:22'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies: []
references:
  - packages/tui/src/overview.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/run.test.ts
  - packages/tui/src/app.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/states.tsx
  - packages/tui/src/loading.tsx
  - packages/tui/src/desk-mocks.test.tsx
  - packages/client/src/node/lifecycle/lifecycle.ts
  - packages/cli/src/tui-command.ts
  - docs/design/tui-v2/spec.md
  - docs/design/tui-v2/screens/12-states.txt
  - docs/decisions/0009-tui.md
modified_files:
  - docs/decisions/0009-tui.md
  - docs/design/tui-v2/screens/12-states.txt
  - docs/design/tui-v2/spec.md
  - packages/cli/src/tui-command.ts
  - packages/client/src/node/lifecycle/lifecycle.ts
  - packages/tui/src/app.test.tsx
  - packages/tui/src/app.tsx
  - packages/tui/src/desk-mocks.test.tsx
  - packages/tui/src/header.test.ts
  - packages/tui/src/loading.tsx
  - packages/tui/src/run.test.ts
  - packages/tui/src/run.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/states.tsx
type: feature
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the TUI to show a loading screen that names what it waits on until the daemon runs and my office is open, so that a slow start or a recovery never looks like a lost office or a broken TUI.

Today run.tsx draws a bare 'dipo · starting…' line while it connects (packages/tui/src/run.tsx:169, :552). It then picks the office once, from the offices the hello gave (run.tsx:216-218). A daemon held for its database lists no offices (packages/engine/src/overview/summary.ts:269), and a recovering one may not have them yet. So first is null, the TUI opens Offices, and the overview says 'No office selected' (packages/tui/src/overview.tsx:542). A held database then shows the S8 body inside the frame (packages/tui/src/states.tsx:120, screen.tsx:204-206).

Change, as the maintainer chose:
- One loading screen (a new component, for example packages/tui/src/loading.tsx). run.tsx draws it while it connects, and the App draws it in place of the whole frame (header, rooms, body, footer) until it is first ready. The App stays mounted under it.
- Ready means: the connection is open, the daemon state is running, and the chosen office's first snapshot is applied with its stream caught up (live in packages/client/src/store/office-store.ts:136). When the daemon runs and no office is registered, it is ready with Offices open instead.
- The office is chosen once the daemon runs and the store's office list is known, not at the moment of connect. It is the office given on the command line or of the current folder, else the first registered one. A daemon that recovers slowly still opens it with no key pressed.
- The first line stays ' dipo · starting…'. Below it, one line names the step: 'connecting to the daemon…', 'starting the daemon…', 'the daemon is recovering its offices…' (daemon starting or recovering), or 'opening <office name>…'. To tell starting from connecting, the TUI's connect dependency reports when connectOrStart starts the daemon (packages/client/src/node/lifecycle/lifecycle.ts:659, packages/cli/src/tui-command.ts:83), through an optional callback.
- A daemon held for its database (store database set, connection open): the loading screen shows the lines DatabaseBody shows today (reason, backup, the two safe lines, l open daemon log, c copy the backup path, $ dipo daemon logs) in place of the step, with only l, c and quit working. This holds at start-up and whenever the store reports a held database, so the App's S8 database body goes.
- q pressed twice within 2 s and Ctrl-C quit, as today.

After the first ready moment, a lost connection and a stopped daemon still show today's offline view and S6 screen. A follow-up story brings the loading screen back on a restart.

The design and decision change in the same PR: spec.md line 229 and the S8 database mock in docs/design/tui-v2/screens/12-states.txt become loading screen captions (one per step and one for the database), held by expectScreen in packages/tui/src/desk-mocks.test.tsx.

## What it does not do
- Does not bring the loading screen back on a daemon restart, an update or a lost connection; the follow-up story does
- Does not change the S6 daemon stopped screen or the offline view
- Does not remember the last office used; the choice stays current folder, else first registered
- Does not show elapsed time on the loading screen

## ADR lines that change
- docs/decisions/0009-tui.md, 5. Connection and daemon states: "- **Start.** `dipo tui` starts the daemon if needed and opens the office of the current directory or the last one used." becomes: - **Start.** `dipo tui` starts the daemon if needed and shows a loading screen naming the step it waits on until the daemon runs and the office of the current directory, else the first registered one, is open; with no office it opens Offices.
- docs/decisions/0009-tui.md, 5. Connection and daemon states: "Recovering, draining and starts paused show as header chips, and daemon stopped and a database problem get a full body with `r` restart, `l` log and `c` copy." becomes: Recovering, draining and starts paused show as header chips; daemon stopped gets a full body with `r` restart and `l` log; a database problem shows on the loading screen with `l` log and `c` copy.

## Risks and choices
- other: Until the restart story lands, a restart still shows the offline view and the S6 screen, and only a held database shows the loading screen again
- other: connectOrStart gains an optional callback for the starting step; other callers pass none and behave as before
- tier: M spans run.tsx, the App, the states, the client lifecycle, the CLI and the design files; it may run long but has no engine change

```dipo
branch: "DIPO-555/tui-waits-loading-screen-until-daemon"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) runTui with a fake session whose daemon is recovering and lists no office shows the recovering step, then opens the current folder's office once the daemon runs and its snapshot is live, with no key pressed"
    - kind: "automated"
      check: "(integration) runTui shows the opening step with the office name while the snapshot is read, and draws the Desk only after the stream is live"
    - kind: "automated"
      check: "(integration) a connect that reports starting the daemon shows the starting step"
    - kind: "automated"
      check: "(integration) a running daemon with no registered office leaves the loading screen with Offices open"
    - kind: "automated"
      check: "(integration) a daemon held for its database shows the database lines on the loading screen; l opens the log, c copies the backup path, other keys do nothing"
    - kind: "automated"
      check: "(integration) the loading screen captions and the database caption in 12-states.txt pass expectScreen"
    - kind: "automated"
      check: "(unit) q twice within 2 s and Ctrl-C quit on each step"
    - kind: "manual"
      check: "Stop the daemon, run dipo tui in an office folder"
      expect: "The loading screen names starting the daemon, then opening the office, then the Desk of that office appears filled, with no 'No office selected' at any point"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Until the daemon runs and the chosen office's snapshot is applied with its stream live, the TUI draws only the loading screen: no header, rooms, body or footer
- [x] #2 The loading screen names the current step: connecting to the daemon, starting the daemon, the daemon is recovering its offices, or opening the office by name
- [x] #3 A daemon that lists no office at connect and lists it once it runs opens the office of the current folder, else the first registered one, with no key pressed
- [x] #4 With the daemon running and no office registered, the TUI leaves the loading screen with Offices open, and 'No office selected' is not shown before then
- [x] #5 A daemon held for its database shows the reason, the backup, l open daemon log and c copy the backup path on the loading screen, and only l, c and quit work there
- [x] #6 The App no longer draws the S8 database body inside the frame
- [x] #7 q pressed twice within 2 s and Ctrl-C quit from every step of the loading screen
- [x] #8 spec.md line 229, the S8 database mock and new loading screen captions in 12-states.txt match the screen and pass expectScreen
- [x] #9 ADR 0009 section 5 describes the loading screen at start and the database lines on it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 13:22 UTC
- Criteria met: 9 of 9 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 476,241 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
