---
id: DIPO-625
title: >-
  a box can install packages however long dipo's Safe-Chain proxy has been
  running
status: Done
assignee: []
created_date: '2026-12-11 15:29'
updated_date: '2026-12-11 16:08'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/safe-chain.ts
  - packages/engine/src/box/safe-chain-box.ts
  - packages/engine/src/box/web-proxy.ts
  - packages/engine/src/box/workers.ts
  - docs/decisions/0008-worker-adapter.md
modified_files:
  - packages/engine/src/box/safe-chain-box.ts
  - packages/engine/src/box/safe-chain-restart.ts
  - packages/engine/src/box/safe-chain.ts
  - packages/engine/src/box/web-proxy.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/test/box/safe-chain-box.test.ts
  - packages/engine/test/box/safe-chain-ca.ts
  - packages/engine/test/box/safe-chain-restart.box.test.ts
  - packages/engine/test/box/safe-chain.test.ts
priority: high
type: bug
ordinal: 578000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want every box to install packages through dipo's Safe-Chain proxy however long that proxy has been running, so that a new office, a new image or a story's install never fails an hour after the last restart.

Why (2026-12-11, field test of a new office): the first two planning sessions of the new presentations office ended `start-failed`: building the office's box image failed with `npm error code CERT_HAS_EXPIRED … request to https://registry.npmjs.org/@anthropic-ai%2fclaude-code failed, reason: certificate has expired`. Measured in the running Safe-Chain box (up since 12:05 UTC): its CA (`CN=safe-chain proxy`) was valid for 24 hours; the certificate it presented for registry.npmjs.org was valid 12:05:12 to 13:05:12 and never renewed, so every npm request through it failed from 13:05 on, in every office. Box clocks matched the Mac and npm's own certificate was valid. `dipo daemon restart` gave a new proxy and the build passed, for one more hour.

Cause, in Safe-Chain's own source (AikidoSec/safe-chain `packages/safe-chain/src/registryProxy/certUtils.js`, the same at 1.5.12, which dipo pins, and at 1.5.31, the newest release on 2026-12-08): `generateCertForHost` makes each host's leaf with `notAfter = notBefore + 1h` at the host's first request and keeps it in an in-memory cache for the life of the process, never renewing it. `loadCa()` reuses `<dir>/certs/ca-cert.pem` and `ca-key.pem` when more than one hour of the CA's 24 is left, and otherwise silently makes a new CA. No release fixes this, so a pin bump is not the fix. dipo's start script (packages/engine/src/box/safe-chain.ts) loads registry.npmjs.org and pypi.org at start, so those two leaves date from the route's start; the route lives as long as any box uses it (packages/engine/src/box/web-proxy.ts, `BoxWebRoute`), which is often hours.

Change:

- dipo restarts the Safe-Chain processes inside the same Safe-Chain box before their leaves expire, with a restart script of its own: unlike the start script it keeps `$dir` (no `rm -rf`), so the CA in `$dir/certs` and the refusal logs in `$dir/log` survive (Safe-Chain appends to its log, so `markSafeChain` and `readSafeChain`, DIPO-376 and DIPO-396, keep counting right). Each new process reports a new loopback port and writes a new bundle with the same CA. The forwarder keeps its fixed port (`SAFE_CHAIN_BOX_PORTS`, so the Safe-Chain box firewall and the box network do not change and 0008's escape probe is not needed): dipo stops only the old socat's listening parent, leaving its forked children (the open tunnels) on the old process, and binds a new forwarder to the new process on the same port. A registry tunnel the web proxy opens while no listener is bound waits up to a bounded few seconds for the new one, then fails closed as today.
- The old process stops once no tunnel it serves is open (the web proxy's `RegistryTunnels` knows them), and at the latest at its leaf's notAfter.
- The route's watch on the Safe-Chain exec (packages/engine/src/box/safe-chain-box.ts) follows the restart: a restart does not end the route, and a restarted process that dies still ends it fail-closed with `safeChainEnded`, as today.
- The restart interval comes from the leaf the route's start check sees (its notAfter minus notBefore, read from the TLS peer certificate in the check), counted from each process's start, with a margin; not from a constant.
- The CA is never renewed under running boxes: they copied the bundle when they acquired the route (packages/engine/src/box/workers.ts, `#copyDipoFiles`), and Node reads `NODE_EXTRA_CA_CERTS` only at start. A route whose CA has less than one hour plus the margin left restarts no more processes; it is renewed (stop and start, a new CA) when its last user releases it, and while it is still in use when the CA would lapse, it refuses new registry tunnels with the reason "the Safe-Chain CA expires; dipo renews it when no box uses the route" (fail closed), logged at warn, as the web proxy's refusal reason that the failing install or box start reports.
- Each restart is logged at info with the process, its old and new port and the leaf's lifetime.

ADR 0008 stays true (the Safe-Chain box still lives as long as dipo's web route); the restart is a line under its Safe-Chain section if the builder finds one needed.

Not in this story: what the chat shows when a session cannot start (DIPO-626), and Safe-Chain's checks themselves.

Guard notes (R30): the old barrier (a route that sends no tunnel to a Safe-Chain that is not running) keeps catching a dead process, a process that never reports ready and a CA about to lapse; each has a test against the real Safe-Chain box, not a fake (the CA-lapse case through a test-only short margin). Bypass forms tested: during the switch no tunnel reaches a registry directly or falls back to a direct route; no other box reaches a Safe-Chain process's loopback or forwarder port directly.

```dipo
branch: "DIPO-625/safe-chain-cert-renewal"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(box test, real Safe-Chain) restart the processes in the same box: the same CA serves a fresh leaf for registry.npmjs.org, an install through the route passes, and the log still holds the lines from before the restart; fails on main (no restart exists)"
    - kind: "automated"
      check: "(box test, real Safe-Chain) a refusal (safe-chain-test) asked by a session that spans a restart is read back for that session"
    - kind: "automated"
      check: "(box test, real Safe-Chain) a restarted process that dies ends the route fail-closed and fires safeChainEnded; a process that never reports ready after a restart does the same"
    - kind: "automated"
      check: "(unit) the restart interval follows the leaf lifetime the start check read, with its margin; a CA with less than one hour plus the margin left restarts nothing, refuses new tunnels with its reason while in use, and is renewed when the last user releases the route"
    - kind: "automated"
      check: "(box test, real Safe-Chain) a tunnel opened before a restart finishes on the old process; a tunnel opened during the switch waits for the new forwarder; after the switch tunnels reach the new process; the old process stops once its tunnels closed, and at the latest at its leaf's notAfter"
    - kind: "automated"
      check: "(box test, real Safe-Chain) with a test-only short CA margin, a route in use refuses new registry tunnels with the CA reason, and no tunnel reaches a registry directly during a switch or a refusal"
    - kind: "automated"
      check: "(box test) another box cannot reach a Safe-Chain process port or forwarder port directly, before and after a restart"
    - kind: "manual"
      check: "keep a box running for more than one hour, then open a new office and start its first planning session"
      expect: "its image builds and the session starts; no CERT_HAS_EXPIRED"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Safe-Chain's processes are restarted in the same box before their leaf certificates expire, keeping the CA and the refusal logs, with the interval read from the leaf the start check sees
- [x] #2 A restart keeps the forwarder port, leaves open tunnels on the old process until they close (at the latest at its leaf's expiry), makes new tunnels wait briefly instead of failing, keeps the route's fail-closed watch, and a dead or unready restarted process ends the route as today
- [x] #3 The CA is never renewed under running boxes: near its expiry the route refuses new tunnels with a clear reason and is renewed once no box uses it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 16:08 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 346,880 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
