---
id: DIPO-613
title: a confirm of an offered story starts it or says why it did not
status: Done
assignee: []
created_date: '2026-12-10 14:11'
updated_date: '2026-12-11 10:41'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies:
  - DIPO-610
references:
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/tui/src/keys.ts
  - packages/engine/src/worktree/claim.ts
modified_files:
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/worktree/claim.ts
  - packages/engine/src/worktree/feature.ts
  - packages/engine/test/run/next-up.test.ts
  - packages/engine/test/run/work-run.test.ts
  - packages/engine/test/worktree/claim.test.ts
  - packages/tui/src/actions.ts
  - packages/tui/src/chat-card-state.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/desk.test.tsx
priority: high
type: bug
ordinal: 569000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a confirm of an offered story to either start it or tell me why it did not, so that I never confirm, see nothing happen and confirm again minutes later.

Why (2026-12-10, maintainer: "when I start a new job it takes a while to respond"). From the office change log and the daemon log (times UTC):

- 14:01:29 the backlog PR that made DIPO-610, 611 and 612 Ready merged; 14:03:23 dipo's base read them Ready; 14:03:30 next up offered DIPO-611 and DIPO-610.
- 14:03:37 two `nextUp.confirm` commands answered ok, and nothing followed: no `work.phase setup`, no `run.startAborted` notice, no log line.
- 14:05:57 and 14:06:00 two more confirms answered ok and each emitted `work.phase setup` in the same second; the workers built about 35 seconds later, as on 2026-12-09. A start that goes on is shown at once (the phase `setup`, DIPO-456); the problem is a confirm that answers ok and starts nothing, silently.

`nextUp.confirm` only accepts an offered story and answers with `work.run`'s decision (packages/engine/src/run/next-up.ts). The CLI prints a skip with its reason (`dipo next confirm`, `dipo run`), but the TUI's confirm paths report any ok confirm as started: the chat card (packages/engine/src/run/chat-cards.ts, the ok answer of `nextUp.confirm`) and the desk key confirm (packages/tui/src/keys.ts). Which client sent the 14:03:37 confirms is not recorded.

Change:

- Find why a confirm of a story offered seven seconds before answered ok and started nothing (a skip in `work.run`'s decision, a confirm that raced the base read that produced the offer, or another path), and fix it if it is a bug; whatever the cause, such a confirm never ends silently: its answer carries the reason.
- The TUI's confirm paths (the chat card and the desk key) show a confirm that started nothing as not started, with the reason from its answer, never as started.
- The claim (packages/engine/src/worktree/claim.ts) logs each of its steps with its duration at info (branch, worktree, remote check), with a logger injected, so the roughly 19 seconds between a confirm and the box can be seen in the daemon log.

Not in this story: a fetch before deciding (0005 says `work.run` and `nextUp.confirm` decide at once from the base as last fetched), and sub-steps of `setup` on the stream (a contract change).

```dipo
branch: "DIPO-613/start-shows-itself"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the cause found for the 14:03:37 confirms, reproduced: a confirm of an offered story in that state either starts it or answers with the reason; fails on main"
    - kind: "automated"
      check: "(unit) the chat card of a nextUp.confirm whose answer starts nothing (a skip): it says not started with the reason, not started; fails on main"
    - kind: "automated"
      check: "(unit, TUI) the desk key confirm whose answer starts nothing: the TUI shows the reason, not a started story; fails on main"
    - kind: "automated"
      check: "(unit) a claim logs its branch, worktree and remote-check steps each with a duration at info"
    - kind: "manual"
      check: "make a story Ready through dipo and confirm it from the TUI as soon as it is offered"
      expect: "the first confirm starts it (phase setup at once), or the TUI says why it did not"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A confirm of an offered story either starts it or answers with why not; the cause of the 2026-12-10 14:03:37 confirms that answered ok and started nothing is found and fixed or named
- [x] #2 The TUI's chat card and desk key confirm show a confirm that started nothing as not started, with its reason
- [x] #3 The claim logs its branch, worktree and remote-check steps each with a duration at info
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 10:41 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 140,837 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
