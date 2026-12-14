---
id: DIPO-640
title: the escape probe is a box test that sets itself up
status: Refined
assignee: []
created_date: '2026-12-14 08:54'
updated_date: '2026-12-14 08:54'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - tools/box-probe/probe.sh
  - tools/box-probe/RESULTS.md
  - tools/box-probe/web-proxy.ts
  - packages/engine/src/box/firewall.ts
  - packages/engine/test/box/safe-chain-refusals.box.test.ts
  - docs/decisions/0008-worker-adapter.md
priority: high
type: task
ordinal: 592000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the escape probe to be a box test that sets itself up and passes or fails on its own, so that every change to a box's image, network or Safe-Chain is checked the same way as the other box tests, without me filling in addresses, starting stand-in services and reading output against a table.

Why (2026-12-14, maintainer): DIPO-635 moved Safe-Chain from 1.5.12 to 1.5.30. 0008 says such a change runs the escape probe again, and DIPO-635's third criterion asks for it. Today that means: fill in five shell variables (the Mac's LAN address, the router, a port on all interfaces, a loopback-only port, a commit), start two stand-in listeners by hand, run tools/box-probe/probe.sh, and compare each printed line with the table in tools/box-probe/RESULTS.md (run of 2026-10-27). The maintainer called that hacky. Each step is something code can do: read the LAN address and router at run time (so they still never enter the repository), start and stop its own listeners, use the checked-out commit, and assert each line. So DIPO-635's probe is still open.

In the code: tools/box-probe/probe.sh (sections: the developer box without and behind dipo's firewall; through the web proxy; switching off the rules; the Safe-Chain box; stop and start keep the files); tools/box-probe/web-proxy.ts starts dipo's own route with the Safe-Chain box; packages/engine/src/box/firewall.ts `firewallRules`; the box tests in packages/engine/test/box/*.box.test.ts run with DIPO_TEST_BOX=1 (and DIPO_TEST_BOX_BUILD=1 for an image build), on the Mac only, with temp files under DIPO_TMP (0017).

Change:

- A box test, packages/engine/test/box/escape-probe.box.test.ts, does what probe.sh's sections above do, as root in the boxes (the worst case), and asserts every line of the 2026-10-27 table in RESULTS.md: each attempt that must fail fails, and each that must work works (an install through Safe-Chain, the internet through the proxy, the Safe-Chain box reaching a registry and the malware lists). The two root-only lines that are the accepted risk of 2026-10-21 are asserted as they are today, named as that risk.
- It finds the Mac's LAN address and router at run time, starts its own listeners (one on all interfaces, one on loopback only) and stops them, uses HEAD's code, and leaves dipo's box network as it found it. Nothing of the maintainer's machine is written to the repository or to the test's output beyond what the other box tests print.
- When the Mac has no LAN address or router (no network), the LAN and router lines are skipped with a reason, never passed silently.
- probe.sh keeps only what needs the maintainer: the check box lines (DIPO-590), the test box's way in with a VPN (DIPO-309) and the login step. Its moved sections are removed (one mechanism per goal).
- 0008's escape-probe paragraph names the test as what runs again after a change to a box's network, user, mounts or image build; RESULTS.md says where a run is recorded.
- When it merges, the test runs on the Mac against main (Safe-Chain 1.5.30) and its result is recorded in RESULTS.md as DIPO-635's probe, in a follow-up chore(main) PR.

```dipo
branch: "DIPO-640/escape-probe-test"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(box) every line of the 2026-10-27 table is an assertion: from the developer box behind dipo's firewall the Mac (all interfaces, loopback, LAN address), the Safe-Chain box's ports 8101, 8102 and 22, the upstream listener, the router, the internet and a registry straight out are closed; through the web proxy the Mac's loopback by address, by name and by a public name, its LAN address, the router, the box network, the Safe-Chain box and a registry's IP get 403; a registry alias and a CDN name get 403; a tunnel whose TLS handshake names a registry closes; the internet gets 200; is-number installs through Safe-Chain and safe-chain-test is refused; a proxy set to the Safe-Chain box or the upstream listener fails; a flush as an unprivileged user is refused; the Safe-Chain box has no maintainer files and reaches nothing straight out, its upstream reaches only a registry and the malware lists, and the box user cannot flush its firewall; the Safe-Chain box is gone after the route stops"
    - kind: "automated"
      check: "(box) fail closed against the real path: with dipo's firewall rule left out of the developer box, the test fails on the Mac lines; with the web proxy's address check turned off by a test-only switch, the test fails on the loopback lines. Shown failing in the PR"
    - kind: "automated"
      check: "(unit) the LAN address and router lookup: a Mac with no network skips those lines with a reason"
    - kind: "manual"
      check: "run DIPO_TEST_BOX=1 bun test escape-probe on the Mac against main"
      expect: "every assertion passes on Safe-Chain 1.5.30; the run is recorded in RESULTS.md for DIPO-635"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 escape-probe.box.test.ts asserts every line of RESULTS.md's 2026-10-27 table (what the old probe caught), each with its own assertion, as root in the developer box and the Safe-Chain box
- [ ] #2 The bypass forms stay covered: loopback by address, by name and by a public name; a registry alias, CDN name and IP literal; a TLS name mismatch; the proxy pointed at the Safe-Chain box or the upstream listener; a flush of the firewall as a user
- [ ] #3 The test fails closed against the real path: with dipo's firewall rule or the web proxy's address check left out it fails, shown in the PR
- [ ] #4 The test finds the Mac's addresses and starts its own listeners at run time, and nothing of the maintainer's machine enters the repository
- [ ] #5 probe.sh keeps only the check box lines, the test box's way in and the login step; 0008 names the test
<!-- AC:END -->
