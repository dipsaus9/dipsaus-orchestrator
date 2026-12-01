---
id: DIPO-562
title: 'Chat: select text by dragging while the chat has the keyboard'
status: Parked
assignee: []
created_date: '2026-12-01 13:27'
updated_date: '2026-12-01 20:53'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-557
  - DIPO-561
references:
  - packages/tui/src/run.tsx
  - packages/tui/src/app.tsx
  - packages/tui/src/chat.tsx
  - packages/tui/src/chat-layout.ts
  - packages/tui/src/mouse.ts
  - packages/tui/src/colour.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/options.ts
modified_files:
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/colour.tsx
  - packages/tui/src/run.test.ts
  - packages/tui/src/run.tsx
priority: high
type: feature
ordinal: 519000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to select chat text by dragging while the chat has the keyboard, so that I can copy any part of what I see, not only a whole answer.

Why (2026-12-01, maintainer): "I can't copy things in the chat. That is really important." The TUI turns mouse reporting on from the start (DIPO-515, MOUSE_ON in packages/tui/src/colour.tsx, written in packages/tui/src/run.tsx) for the Desk's clicks and the chat's wheel (DIPO-536), so the terminal hands a drag to the TUI instead of selecting text, and the TUI draws on the alternate screen (0009), so there is no scrollback to select from. The only copy today is the shared `copy` action (run.tsx), which writes OSC 52 (osc52 in colour.tsx) for a card's text (DIPO-537) and an id; OSC 52 cannot tell whether the terminal took it (Terminal.app ignores it, iTerm2 needs a setting). The maintainer chose on 2026-12-01: a /copy command as the Claude Code CLI has, plus drag-select while the chat has the keyboard; the review split them so /copy ships on its own.

Change:

- The switch is the one value that sends keys to the chat (packages/tui/src/app.tsx: planning.keysIn(mode) or chat.focused in a room), which covers the panel, the dock and Chat full screen (packages/tui/src/chat-layout.ts). While it is true mouse reporting is off; when it turns false reporting is on again. The app gets a mouse action next to `copy` in packages/tui/src/run.tsx to switch it, the start writes off at once when the restored dock focus (packages/tui/src/chat.tsx, viewer.load) gives the chat the keyboard, and SIGCONT turns reporting on only when the chat does not have the keyboard. `--no-mouse` and `--inline` keep reporting off everywhere, as today.
- dipo writes `CSI ?1007l` once at start (it only matters on the alternate screen the TUI owns, and while reporting is on the TUI gets the wheel itself), so terminals with alternate scroll do not turn the wheel into Up and Down while the chat has the keyboard. On a terminal that ignores it, a wheel step arrives as an arrow key, which the TUI cannot tell from a real one: on a typed draft Up already leaves the draft alone (planning.tsx), and on an empty input it may recall an earlier message, which Esc takes back. No key is filtered. The wheel no longer scrolls the chat while the chat has the keyboard (it does today, DIPO-536); PgUp and PgDn do, as the footers already say.
- Lost on purpose: while the chat has the keyboard a click on the Desk does nothing (today it works); leaving the chat brings the clicks back. In the panel and the dock a drag selects whole screen rows, so it also picks up the room beside the chat and the frame; /copy (DIPO-561) is the clean way to copy an answer.

```dipo
branch: "DIPO-562/chat-drag-select"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the start writes ?1007l once; giving the chat the keyboard writes reporting off; taking it away writes reporting on again; with --no-mouse or --inline nothing is written"
    - kind: "automated"
      check: "(unit) a start with the dock focus restored writes off right after on, and SIGCONT turns reporting on only when the chat does not have the keyboard"
    - kind: "automated"
      check: "(integration) Up on a non-empty typed draft leaves the draft as it is, as today"
    - kind: "manual"
      check: "(live) in the maintainer's terminal, focus the chat, drag over an answer in Chat full screen and in the dock, turn the wheel with a draft typed, then leave the chat and click a Desk row"
      expect: "the drags select text; a typed draft is unchanged after the wheel; the Desk click focuses the row"
park:
  reason: "verify-failing"
  from: "In Progress"
  note: "required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.\nJob: ci-ok\nFailing steps: none found\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/46739627808/job/142983354869\nLocations:\n- none found\nLast log lines:\nno log: it failed because other jobs of its workflow run failed (smoke (darwin-arm64)).\nBudget: 66 turns used, 134 left; 26 minutes used, 64 left; 119,837 tokens used, 680,163 left.\n\nRequired check smoke (darwin-arm64) failed on the pushed head.\nJob: smoke (darwin-arm64)\nFailing steps: none found\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/46739627808/job/142973350438\nLocations:\n- none found\nLast log lines:\n(no output)\nBudget: 66 turns used, 134 left; 26 minutes used, 64 left; 119,837 tokens used, 680,163 left."
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Mouse reporting is off exactly while keys go to the chat (panel, dock or Chat full screen) and on otherwise, also after a start with the dock focused and after SIGCONT
- [x] #2 The start writes ?1007l once, and a typed draft is never changed by Up
- [x] #3 --no-mouse and --inline keep reporting off everywhere
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 20:53 UTC: verify-failing
- Detail: required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.
- Run: run_01M8SKGQP1RNTPEJS338AYXGWD
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 2 of 2
- Review rounds: 2, failed 0 of 3
- Budget used: 119,837 of 800,000 tokens; 66 of 200 turns; 27 of 90 minutes
- Last good commit: d9b072d6cb8f79eb7037a745a7e37a00d0b95f0d
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 20:36 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 119,837 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
