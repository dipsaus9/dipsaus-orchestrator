---
id: DIPO-634
title: dipo restarts a package proxy process that stopped
status: Done
assignee: []
created_date: '2026-12-13 10:22'
updated_date: '2026-12-13 11:46'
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
  - packages/engine/src/box/web-proxy.ts
modified_files:
  - packages/engine/src/box/safe-chain-box.ts
  - packages/engine/src/box/safe-chain-restart.ts
  - packages/engine/src/box/safe-chain.ts
  - packages/engine/src/box/web-proxy.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/test/box/safe-chain-box.test.ts
  - packages/engine/test/box/safe-chain-restart.box.test.ts
  - packages/engine/test/box/web-proxy.test.ts
priority: high
type: bug
ordinal: 587000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to notice when its package proxy stops and start it again, so that a story's install never hangs for fifteen minutes on a proxy that is gone.

Why (2026-12-13, maintainer, field test of a new office): from 09:36 to 10:20 UTC every start in the presentations office hung in `pnpm install` until the 15-minute install timeout (TALK-7, 8 and 9, twice, and TALK-7 again). The Safe-Chain box `dipo-safe-chain-8c27d45229ee4ea1` still ran its pypi process and the socat forward of the npm port, but its npm Safe-Chain process had ended at 09:36:21 (its log's last line: `Log ended, command: bun install`), about a minute after the box started. pnpm retried against the dead port with no output. The dipo office did not notice because its boxes install from the package cache. A `dipo daemon restart` made a new Safe-Chain box and the next start went through.

In the code: the route watches only the exec of the start script (DIPO-625 `#watch` in packages/engine/src/box/safe-chain-restart.ts), and that script ends in `wait`, so it ends only once every Safe-Chain process and forwarder has ended; one process that ends is never noticed. DIPO-625's restarts did not cause it: the first is due about 50 minutes after start, and a restart's retire would also have stopped the pypi process. The holder only ends on a signal, so Safe-Chain's npm process itself ended; why is not known. With npm gone, socat still accepts, so the registry tunnel's connect succeeds and the forwarder then closes without a byte; pnpm retries quietly.

Change:

- dipo checks each Safe-Chain process of the route on a short interval (and before a box's install starts); when one has ended, dipo starts a new generation through the DIPO-625 restart, with one warn log line and one notice naming the ecosystem and the last lines of its log.
- A registry tunnel that Safe-Chain's forwarder closes before sending any byte is answered 502 with `the Safe-Chain box did not answer` and starts the process check at once; a box install checks the route's processes first and waits for the restart, or fails at once with the restart's reason.
- A new generation serves no tunnel before the DIPO-625 checks pass (same CA, malware list loaded); a failed restart ends the route as today.

Not in this story: why the holder ended (logged, followed up when it recurs), and Safe-Chain versions.

```dipo
branch: "DIPO-634/proxy-process-dies"
unknowns:
  - q: "Code and unit tests are done and `bun run verify` is green. Criteria 3 and 4 need a real Safe-Chain box, which runs only on macOS with Apple container. I wrote that box test but could not run it on this Linux box, so I report it as unmet rather than claim a result. Please run it by hand on macOS: `DIPO_TEST_BOX=1 bun test packages/engine/test/box/safe-chain-restart.box.test.ts`.\n\nWhat changed:\n- `SafeChainRestarts.check()` looks, in the box, for each Safe-Chain process of the current generation. It runs every 10 s (`SAFE_CHAIN_CHECK_INTERVAL_MS`), when a registry tunnel was closed with no byte, and before a box's install.\n- When a process is missing, `check()` writes one warn line and raises one `safeChainProcessEnded` route event per missing process. Each carries the ecosystem and the log tail. `runs.ts` turns the event into a warn `engine.notice` for every run whose box uses the route.\n- `check()` then starts a new generation through the DIPO-625 restart. The restart is now single-flight, and a check-triggered restart replaces the scheduled leaf-lifetime restart timer instead of doubling it. While it runs, registry tunnels wait as for a switch.\n- A failed restart still ends the route through `#end`, and the end reason is kept for later checks.\n- `web-proxy.ts`: a registry tunnel whose forwarder closes before any byte is answered 502 with `the Safe-Chain box did not answer` and starts the check.\n- `RunningBoxWebRoute.ready()` is new. `BoxWorkers.install` calls it before the install. It waits for a restart, or fails at once with the reason."
    status: "resolved"
    answer: "I ran the box test on the Mac (DIPO_TEST_BOX=1, packages/engine/test/box/safe-chain-restart.box.test.ts) on your branch and on main. Your branch: 5 pass, 3 fail. Main: 4 pass, 3 fail, the same three. So your new tests pass, and the three failures are DIPO-625's own fail-closed tests, failing on main too: (1) 'restarts nothing near the CA's expiry and refuses new registry tunnels with the CA reason' (line ~474), (2) 'ends the route, fail-closed, when a restarted generation dies' (line ~412), (3) 'ends the route, fail-closed, when a restarted generation never reports ready' (line ~440). In all three the expectation 'no direct tunnel to npmjs.org/pypi.org' fails: events hold kind 'direct' to registry.npmjs.org (104.16.8.34:443) and pypi.org (151.101.192.223:443). Those come from web-proxy.ts around line 1542, the upstream path (upstreamSource), i.e. Safe-Chain's own fetches. Criterion 4 asks that a failed restart ends the route fail-closed with a test against the real restart script, so make these three pass in this story: find out whether the direct tunnels are an old generation still fetching after the route ended (a real gap: then close it) or come before the end (then filter the test's events by time, and say so). I will run the box test again on the Mac when you hand back."
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) with a fake route whose npm process has ended, the check starts it again, writes one warn line and one notice with its log tail; fails on main"
    - kind: "automated"
      check: "(unit) a registry tunnel whose forwarder closes before any byte is answered 502 with the Safe-Chain box did not answer and starts the process check"
    - kind: "automated"
      check: "(box) kill the npm Safe-Chain process in a real Safe-Chain box; within the check interval it runs again and an install through it passes"
    - kind: "manual"
      check: "kill the npm Safe-Chain process in the running Safe-Chain box, then start a story in an office without a package cache"
      expect: "the install passes; the log shows the process was started again"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A Safe-Chain process of the route that has ended is noticed and a new generation starts through the DIPO-625 restart, with one warn line and one notice that names it and its log tail
- [x] #2 A registry tunnel that the forwarder closes before any byte is answered 502 with the Safe-Chain box did not answer and starts the check; a box install checks the processes first and waits for the restart or fails at once with its reason
- [x] #3 A box test kills the npm process in a real Safe-Chain box and an install through it passes afterwards
- [ ] #4 A new generation serves no tunnel before the DIPO-625 checks pass; a failed restart ends the route as today, with a test against the real restart script
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-13 10:38 UTC: ambiguous-spec
- Detail: Code and unit tests are done and `bun run verify` is green. Criteria 3 and 4 need a real Safe-Chain box, which runs only on macOS with Apple container. I wrote that box test but could not run it on t…
- Run: run_01M9QF97F7NXY7XFBC4FSMY2DY
- Criteria met: 2 of 4 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 159,039 of 800,000 tokens; 43 of 200 turns; 7 of 90 minutes
- Last good commit: 8f1517994ad0e869438c8a5519ac0de69c7e40c1

Resumed 2026-12-13 10:49 UTC; grants: none; note: I ran the box test on the Mac (DIPO_TEST_BOX=1, packages/engine/test/box/safe-chain-restart.box.test.ts) on your branch and on main. Your branch: 5 pass, 3 fail. Main: 4 pass, 3 fail, the same three.…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 11:46 UTC
- Criteria met: 3 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 194,958 of 800,000 tokens
- Runs: 1; resumes: 1
- Parks: 1
  - 2026-12-13 10:38 UTC ambiguous-spec: Code and unit tests are done and `bun run verify` is green. Criteria 3 and 4 need a real Safe-Chain box, which runs only on macOS with Apple container. I wrote that box test but could not run it on t…
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
