---
id: DIPO-613
title: a confirmed start shows itself at once and a start that does nothing says why
status: Refined
assignee: []
created_date: '2026-12-10 14:11'
updated_date: '2026-12-10 14:11'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies:
  - DIPO-610
references:
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/stories/feature.ts
  - packages/engine/src/worktree/claim.ts
  - packages/tui/src/overview.tsx
  - packages/cli/src/run-command.ts
priority: high
type: bug
ordinal: 569000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a start I confirm to show at once that it is starting and which step it is on, and a confirm that starts nothing to say why, so that I never confirm twice or wonder whether dipo heard me.

Why (2026-12-10, maintainer: "when I start a new job it takes a while to respond"): measured from the daemon log and the run steps, a confirm to a building worker takes about 35 seconds, as it did the day before (DIPO-605 and DIPO-608 on 2026-12-09: about 38 seconds), so the start did not get slower. What the maintainer sees during it is the problem:

- About 19 of those seconds pass between the confirm and the box (the claim: branch, worktree, remote check) with no log line and nothing on the TUI; then box, install and worker take about 8 seconds.
- The TUI kept the NEXT UP item after the confirm (DIPO-610 fixes that the item leaves), and showed no starting state, so the maintainer confirmed again.
- At 14:03 UTC two confirms and a `dipo run` answered ok and started nothing: the maintainer's Ready PR (#941) had merged at 14:01, but dipo's base is fetched every `polling.fetchSeconds` (300) and still had the old main; the start that worked came after the next fetch, at 14:05. Nothing told the maintainer why the first ones did nothing.

`nextUp.confirm` answers at `work.run`'s decision and the claim and the box follow after the answer (DIPO-456, packages/engine/src/run/next-up.ts, packages/engine/src/run/work-run.ts). An office command that names a story the office does not know already fetches and indexes at once (DIPO-104, packages/engine/src/stories/feature.ts).

Change:

- From the confirm (or `dipo run`) on, the story shows as starting on the TUI Floor and in `dipo watch`, with the step it is on (claim, box, install, worker) from the facts dipo already records, until its worker runs or the start ends; a start that ends without a worker shows why.
- A confirm or `dipo run` that starts nothing answers with why, and the TUI and CLI show it: never a bare ok.
- `work.run` with a named story that the cached base does not show as Ready fetches and indexes once before deciding, through the same refresh DIPO-104 uses for an unknown story (one mechanism), so a story made Ready a minute ago starts on the first confirm.
- Each claim step logs its duration at info, so a slow step can be seen in the daemon log.

Depends on DIPO-610 (the TUI reads the desk when its items change).

```dipo
branch: "DIPO-613/start-shows-itself"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) work.run naming a story that is Ready on the remote but Refined on the cached base: it fetches once and starts the story; fails on main"
    - kind: "automated"
      check: "(unit) a confirm whose start starts nothing (a skip): the answer and the CLI output name the reason"
    - kind: "automated"
      check: "(unit) from a confirm until the worker runs, the office stream carries the story as starting with its step: claim, box, install, worker; a start that fails ends that state with its reason"
    - kind: "automated"
      check: "(unit, TUI) the Floor shows a starting story with its step from those events, and drops it once the worker runs"
    - kind: "automated"
      check: "(unit) a claim logs each of its steps with its duration at info"
    - kind: "manual"
      check: "make a story Ready through dipo, then confirm it within a minute of its PR merging, in the TUI"
      expect: "the first confirm starts it; the TUI shows it as starting at once and moves through its steps to running, with no second confirm needed"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 From a confirm or dipo run until its worker runs, the story shows as starting with its current step in the TUI and dipo watch, and a start that ends without a worker shows why
- [ ] #2 A confirm or dipo run that starts nothing answers with why, shown in the TUI and the CLI
- [ ] #3 work.run with a named story the cached base does not show as Ready fetches and indexes once before deciding, through the DIPO-104 refresh
- [ ] #4 Each claim step logs its duration at info
<!-- AC:END -->
