---
id: DIPO-634
title: dipo restarts a package proxy process that stopped
status: Refined
assignee: []
created_date: '2026-12-13 10:22'
updated_date: '2026-12-13 10:22'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/safe-chain-restart.ts
  - packages/engine/src/box/safe-chain-box.ts
  - packages/engine/src/box/safe-chain.ts
  - packages/engine/src/box/workers.ts
priority: high
type: bug
ordinal: 587000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to notice when its package proxy stops and start it again, so that a story's install never hangs for fifteen minutes on a proxy that is gone.

Why (2026-12-13, maintainer, field test of a new office): from 09:36 to 10:20 UTC every start in the presentations office hung in `pnpm install` until the 15-minute install timeout (TALK-7, 8 and 9, twice, and TALK-7 again). The Safe-Chain box `dipo-safe-chain-8c27d45229ee4ea1` still ran its pypi process and the socat forward of the npm port, but its npm Safe-Chain process had ended at 09:36:21 (its log's last line: `Log ended, command: bun install`), two minutes after the box started. pnpm retried against the dead port with no output. The dipo office did not notice because its boxes install from the package cache. A `dipo daemon restart` made a new Safe-Chain box and the next start went through.

In the code: packages/engine/src/box/safe-chain-restart.ts (DIPO-625) replaces Safe-Chain's processes on a timer before their leaf certificates expire, but nothing checks that each process is still alive between restarts. packages/engine/src/box/safe-chain-box.ts keeps the route open while the box runs; the holder (packages/engine/src/box/safe-chain.ts `holderScript`, `bun install` for npm) is the process that ended.

Change:

- dipo checks each Safe-Chain process of the route on a short interval (and before a box's install starts); a process that has ended is started again the way a DIPO-625 restart starts one, with one warn log line and one notice naming the ecosystem and the last lines of its log.
- A box install whose registry tunnel gets no answer from the proxy fails within a minute with `the package proxy does not answer`, instead of hanging until the install timeout.

Not in this story: why the holder ended (logged, followed up when it recurs), and Safe-Chain versions.

```dipo
branch: "DIPO-634/proxy-process-dies"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) with a fake route whose npm process has ended, the check starts it again, writes one warn line and one notice with its log tail; fails on main"
    - kind: "automated"
      check: "(unit) an install whose proxy port refuses or does not answer fails within a minute with the package proxy does not answer"
    - kind: "automated"
      check: "(box) kill the npm Safe-Chain process in a real Safe-Chain box; within the check interval it runs again and an install through it passes"
    - kind: "manual"
      check: "kill the npm Safe-Chain process in the running Safe-Chain box, then start a story in an office without a package cache"
      expect: "the install passes; the log shows the process was started again"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A Safe-Chain process of the route that has ended is noticed and started again, with one warn line and one notice that names it and its log tail
- [ ] #2 An install whose package proxy does not answer fails within a minute with that reason instead of hanging until the install timeout
- [ ] #3 A box test kills the npm process in a real Safe-Chain box and an install through it passes afterwards
<!-- AC:END -->
