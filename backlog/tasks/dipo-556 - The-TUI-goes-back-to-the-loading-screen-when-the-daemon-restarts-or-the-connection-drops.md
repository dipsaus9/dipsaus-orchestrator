---
id: DIPO-556
title: >-
  The TUI goes back to the loading screen when the daemon restarts or the
  connection drops
status: In Progress
assignee: []
created_date: '2026-12-01 12:36'
updated_date: '2026-12-01 18:35'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies:
  - DIPO-555
references:
  - packages/tui/src/app.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/states.tsx
  - packages/tui/src/loading.tsx
  - packages/tui/src/views.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/run.test.ts
  - packages/tui/src/desk-mocks.test.tsx
  - docs/design/tui-v2/spec.md
  - docs/design/tui-v2/screens/12-states.txt
  - docs/decisions/0009-tui.md
modified_files:
  - docs/decisions/0009-tui.md
  - docs/design/tui-v2/screens/12-states.txt
  - docs/design/tui-v2/spec.md
  - packages/tui/src/app.test.tsx
  - packages/tui/src/app.tsx
  - packages/tui/src/colour.test.ts
  - packages/tui/src/desk-mocks.test.tsx
  - packages/tui/src/desk.test.tsx
  - packages/tui/src/detail.test.tsx
  - packages/tui/src/live.test.tsx
  - packages/tui/src/loading.tsx
  - packages/tui/src/queue.test.tsx
  - packages/tui/src/run.test.ts
  - packages/tui/src/run.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/states.tsx
  - packages/tui/test/support/colour-main.ts
  - packages/tui/test/support/pty-main.ts
  - packages/tui/test/support/setup.tsx
type: feature
ordinal: 513000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the TUI to go back to its loading screen whenever the daemon restarts, updates or drops the connection, and then reopen the same office, so that I never read a frozen or half-filled view as the live one.

DIPO-555 adds the loading screen and draws it only until the TUI is first ready. After that, a lost connection shows the frozen offline view: shaded body, OfflineLines and the offline footer (packages/tui/src/screen.tsx:207-211, packages/tui/src/states.tsx:87-114, spec.md line 228, the S8 Offline mock in docs/design/tui-v2/screens/12-states.txt). A daemon that said it stops shows the S6 stopped screen (daemonStopped in packages/tui/src/views.tsx:73-75). The client reconnects by itself and the store subscribes again after its last cursor (packages/client/src/store/office-store.ts:1041-1060). The version is checked only on the first connect (packages/client/src/node/connect.ts:90), so a TUI left open across dipo update talks to a daemon of another version.

Change, as the maintainer chose:
- The App draws DIPO-555's loading screen whenever it is not ready, not only before the first ready moment. Ready keeps DIPO-555's meaning, with the same selected office: connection open, daemon running, the office stream live again.
- A lost connection (reconnecting, or closed without the daemon saying it stops) shows the step 'lost the daemon, reconnecting…'. A daemon starting or recovering after the reconnect shows the recovering step, and a held database shows DIPO-555's database lines. Waiting for the stream to catch up shows 'opening <office name>…'.
- A daemon that said it stops (draining, then gone) keeps the S6 stopped screen with r restart and l log. Once it is back, the loading screen shows until ready.
- The App stays mounted under the loading screen. The room, the focus, the chat and any typed text are the same once it is ready again.
- A daemon of another version: when the store's engine version (OfficeStoreState.engine, set from the hello) differs from the TUI's own client version, the loading screen says 'the daemon now runs v<daemon>, this TUI is v<own>: quit and run dipo tui again', and only quit works. The comparison is in the TUI; the client is not changed.
- The frozen offline view goes: the shade body, OfflineLines and its rows. Guards that refuse actions while offline may stay.

The design and decision change in the same PR: spec.md line 228 and the S8 Offline mock become a loading screen caption for the lost step, a caption is added for the version step, and expectScreen holds both in packages/tui/src/desk-mocks.test.tsx.

## What it does not do
- Does not change the S6 daemon stopped screen or its r and l keys, as the maintainer chose
- Does not change how the client reconnects or its backoff
- Does not add a version check in the client; the TUI compares the hello's engine version with its own
- Does not restart the TUI by itself after an update; the maintainer quits and runs it again

## ADR lines that change
- docs/decisions/0009-tui.md, 5. Connection and daemon states: "- **Offline.** The header shows `OFFLINE since <time>` and values keep their age. Action keys are disabled and typed text is kept. The client reconnects with backoff (0.5 s, doubling to 5 s) and subscribes after its last cursor." becomes: - **Offline.** A lost connection shows the loading screen until the same office is live again; typed text is kept. The client reconnects with backoff (0.5 s, doubling to 5 s). A daemon of another version asks to restart the TUI.

## Risks and choices
- other: A short drop, such as one missed liveness check, now flashes the loading screen where the frozen view stayed on screen before; there is no grace delay
- other: The maintainer loses the read-only view of stale data while offline, which the design kept on purpose before
- tier: M if DIPO-555 lands its loading component as planned; it grows if that story leaves the ready check inside run.tsx

```dipo
branch: "DIPO-556/tui-goes-back-loading-screen-when-daemon"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) a ready TUI whose connection goes reconnecting shows the lost step, and after open, daemon running and the stream live shows the same room again"
    - kind: "automated"
      check: "(integration) a reconnect into a recovering daemon shows the recovering step, and into a held database shows the database lines"
    - kind: "automated"
      check: "(integration) a daemon that goes draining and then offline shows the S6 stopped screen, and the loading screen after it comes back"
    - kind: "automated"
      check: "(integration) text typed in a composer before the drop is still in it after the TUI is ready again"
    - kind: "automated"
      check: "(integration) a reconnect whose hello names another engine version shows the version step, and only quit works there"
    - kind: "automated"
      check: "(integration) the lost step and the version step captions in 12-states.txt pass expectScreen"
    - kind: "manual"
      check: "With the TUI open on an office, run dipo daemon restart from another terminal"
      expect: "The TUI shows the S6 stopped screen for a moment, then the loading screen naming its steps, then the same room of the same office, filled"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After the TUI was ready, a lost connection draws the loading screen with the step 'lost the daemon, reconnecting…' in place of the whole frame
- [x] #2 After a reconnect, the loading screen shows until the daemon runs and the same office's stream is live, then the same room shows again
- [x] #3 A restart into a recovering daemon shows the recovering step, and into a held database shows the database lines
- [x] #4 A daemon that said it stops still shows the S6 stopped screen with r and l, and the loading screen once it is back
- [x] #5 Text typed in a composer or the chat before the connection dropped is still there once the TUI is ready again
- [x] #6 When the reconnected daemon runs another version than the TUI, the loading screen names both versions and says to quit and run dipo tui again, and only quit works
- [x] #7 The shaded frozen body and the offline lines are no longer drawn
- [x] #8 spec.md line 228, the replaced S8 Offline mock and the new version caption in 12-states.txt match the screen and pass expectScreen
- [x] #9 ADR 0009 section 5 describes the loading screen on a lost connection or restart
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 13:46 UTC: worker-failed
- Detail: the worker failed its start checks: model claude-opus-5-5 is not the planned sonnet
- Run: run_01M8RX0VQEYA5Z55T5T78GNPJJ
- Criteria met: 9 of 9 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 1, failed 0 of 3
- Budget used: 112,703 of 800,000 tokens; 54 of 200 turns; 12 of 90 minutes
- Last good commit: 13632c63f194434a5a239295c133bd39576b432d

Resumed 2026-12-01 15:52 UTC; grants: none; note: the worker failed its start checks: model claude-opus-5-5 is not the planned sonnet
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 18:19 UTC
- Criteria met: 9 of 9 (as the worker reported them)
- Loops: 1; CI attempts: 4 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 5, failed 0
- Budget used: 248,860 of 800,000 tokens
- Runs: 1; resumes: 1
- Parks: 1
  - 2026-12-01 13:46 UTC worker-failed: the worker failed its start checks: model claude-opus-5-5 is not the planned sonnet
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
