---
id: DIPO-640
title: the escape probe is a box test that sets itself up
status: Done
assignee: []
created_date: '2026-12-14 08:54'
updated_date: '2026-12-14 10:36'
labels:
  - 'role:developer'
  - 'tier:L'
milestone: m-11
dependencies: []
references:
  - tools/box-probe/probe.sh
  - tools/box-probe/RESULTS.md
  - tools/box-probe/web-proxy.ts
  - packages/engine/src/box/firewall.ts
  - packages/engine/test/box/safe-chain-refusals.box.test.ts
  - docs/decisions/0008-worker-adapter.md
  - packages/engine/test/box/safe-chain-box.ci.test.ts
  - packages/engine/test/box/real-box-cleanup.ts
  - packages/engine/test/box/test-box.box.test.ts
  - packages/engine/src/box/web-proxy.ts
  - packages/engine/src/box/safe-chain-box.ts
  - docs/decisions/0023-skills-and-plugins.md
  - docs/decisions/0026-assistant-role.md
modified_files:
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/decisions/0026-assistant-role.md
  - packages/engine/src/box/web-proxy.ts
  - packages/engine/test/box/escape-probe-host.test.ts
  - packages/engine/test/box/escape-probe-host.ts
  - packages/engine/test/box/escape-probe.box.test.ts
  - packages/engine/test/box/real-box-net.ts
  - packages/engine/test/box/safe-chain-box.ci.test.ts
  - packages/engine/test/box/test-box.box.test.ts
  - packages/engine/test/box/web-proxy.test.ts
  - scripts/test-timings.json
  - tools/box-probe/RESULTS.md
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/probe.sh
  - tools/box-probe/tls-naming.js
  - tools/box-probe/web-proxy.ts
priority: high
type: task
ordinal: 592000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the escape probe to be a box test that sets itself up and passes or fails on its own, so that every change to a box's image, network or Safe-Chain is checked the same way as the other box tests, without me filling in addresses, starting stand-in services and reading output against a table.

Why (2026-12-14, maintainer): DIPO-635 moved Safe-Chain from 1.5.12 to 1.5.30. 0008 says such a change runs the escape probe again, and DIPO-635's third criterion asks for it. Today that means: fill in five shell variables (the Mac's LAN address, the router, a port on all interfaces, a loopback-only port, a commit), start two stand-in listeners by hand, run tools/box-probe/probe.sh, and compare each printed line with the table of the 2026-10-27 run in tools/box-probe/RESULTS.md. The maintainer called that hacky. Each step is something code can do: read the LAN address and router at run time (so they still never enter the repository), start and stop its own listeners, use the checked-out code, and assert each line. So DIPO-635's probe is still open.

In the code: tools/box-probe/probe.sh (sections: the developer box without and behind dipo's firewall; through the web proxy; switching off the rules; the Safe-Chain box; stop and start keep the files; a test box's way in; the check box lines; the login step); tools/box-probe/web-proxy.ts and tls-naming.js serve only the probe; packages/engine/src/box/safe-chain-box.ts `startBoxWebRoute` is dipo's own route. packages/engine/test/box/safe-chain-box.ci.test.ts already runs, as the box user, the registry bypass forms (alias, CDN name, IP literal, SNI mismatch), the Safe-Chain box's ports, a proxy changed in the box, and the install and refusal of safe-chain-test; safe-chain-refusals.box.test.ts makes a firewalled box of the office image (`boxes.create`, `boxes.firewall`); test-box.box.test.ts has `macListener` and `routeOf` and covers a test box's way in. Box tests run with DIPO_TEST_BOX=1 on the Mac only (DIPO_TEST_BOX_BUILD=1 when the office image must be built), with temp files under DIPO_TMP (0017). dipo's worker box has no Apple `container`, so the builder cannot run them: the maintainer's session runs them at the test gate, as for DIPO-634 to DIPO-639.

Change:

- A box test, packages/engine/test/box/escape-probe.box.test.ts, asserts every row of the 2026-10-27 table, as root in the boxes (the worst case). Its scope is what safe-chain-box.ci.test.ts does not run: root, the Mac and the LAN, the router, switching off the rules, the Safe-Chain box's own reach, and the Safe-Chain box going with its route. It reuses that file's helpers (real-box-cleanup.ts, safe-chain-ca.ts, tls-hello.ts) and test-box.box.test.ts's `macListener` and `routeOf`, moved to a shared helper, never copied. The two files keep their scopes apart.
- The developer box is a box of the office image, made and firewalled through `AppleContainerBoxes` as a session's box is (`boxes.firewall`), never a hand rule; the web route is `startBoxWebRoute`. A control box without dipo's firewall shows the Mac's all-interfaces listener is open there, so a closed line behind the firewall means the firewall closed it.
- The Mac's two listeners (one on all interfaces, one on loopback only) count connections; each line that must not reach the Mac also asserts zero connections reached them, so a 403 from elsewhere cannot hide a leak.
- The flush as root (row 12): the internet, the router, a registry and the Safe-Chain box stay closed, and the Mac's LAN address opening is asserted as the accepted risk of 2026-10-21, named so in the test.
- The LAN address is the IPv4 address of the active `en*` interface and the router its DHCP router (`ipconfig getoption <if> router`), never a `utun*` interface. The lookup is a helper with a fake spawn, unit tested in packages/engine/test/box/escape-probe-host.test.ts. With no LAN address or router, each LAN or router line is skipped with its reason (one skipped test per line), never passed silently. The LAN address and the router address are never printed or written; lines name them by role.
- A test-only `BoxWebProxyDeps` field in packages/engine/src/box/web-proxy.ts, marked "Tests only ... dipo never passes it" like `publicStandIns` and `cut`, lets the fail-closed test turn the proxy's address check off. It is no option or config key.
- probe.sh keeps only what needs the maintainer: the check box lines (DIPO-590) with their own placeholders, the network creation and `HOST_IP`, and the login step. The developer box, web proxy, flush, Safe-Chain box and stop-and-start sections move into the test; the test box's way in is removed (test-box.box.test.ts covers it). tools/box-probe/web-proxy.ts and tls-naming.js are removed (one mechanism per goal).
- 0008's escape-probe paragraph is rewritten to name the test, and its Replaced list gains one line: the hand probe, replaced by the box test (DIPO-640). 0023 and 0026 lines that send a reader to probe.sh for a developer box, and the comment at the top of packages/engine/src/box/web-proxy.ts that cites tools/box-probe/web-proxy.ts, point at the test.
- After the story merges, the test runs on the Mac against main (Safe-Chain 1.5.30) and its result is recorded in RESULTS.md as DIPO-635's probe, in a follow-up chore(main) PR that also says DIPO-635's third criterion is met.

```dipo
branch: "DIPO-640/escape-probe-test"
unknowns:
  - q: "Will you run the new box test on the Mac against the DIPO-640/escape-probe-test head and send me what each line did? This Linux box has no Apple container, so I could not run it. The three commands are: DIPO_TEST_BOX=1 bun test packages/engine/test/box/escape-probe.box.test.ts (add DIPO_TEST_BOX_BUILD=1 if the office image must be built), then the same with DIPO_TEST_ESCAPE_BREAK=firewall, then with DIPO_TEST_ESCAPE_BREAK=address-check. Expected: every line passes in the first run. The firewall variant fails on the lines for the Mac on all interfaces, the Mac's local-network address and the upstream listener. The address-check variant fails on the Mac's loopback by name and by a public name."
    status: "resolved"
    answer: "I ran all three on the Mac against e69076d73 (macOS, Apple container, Safe-Chain 1.5.30), DIPO_TEST_BOX=1, a short DIPO_TMP, DIPO_TEST_CI unset. None can be judged yet, because the test depends on its order and bunfig.toml sets randomize = true:\n- normal: 35 pass, 13 fail; firewall: 32 pass, 16 fail; address-check: 32 pass, 16 fail. Each run fails a different set, most in under 100 ms.\n- The failures are fixture loss, not the barrier: 7 lines got \"curl: (7) Failed to connect to 192.168.128.1 port <proxy port> ... Could not connect to server\" (the web route had already stopped), and Safe-Chain box lines got \"Error: get failed: container dipo-safe-chain-... not found\" (the box was gone with the route). Destructive tests (the flush as root in the developer box, the box-user flush in the Safe-Chain box, stop and start, the Safe-Chain box going with its route) ran at random points and took the shared boxes and route away from the tests after them.\nFix: make the file order-independent under randomize. Each destructive check gets its own boxes and route (made and torn down in that test, or in its own describe with its own beforeAll and afterAll), or runs in the file's afterAll after every non-destructive check, and no test reads a box or route another test may have changed. Then check: the normal run passes with every line; each break variant fails only on its own lines (firewall: the Mac on all interfaces, the Mac's LAN address, the upstream listener; address-check: the Mac's loopback by name and by a public name). Run the file a few times with different seeds in your reasoning, and say in the PR which tests share fixtures. I will run all three again on the Mac when it reaches review or parks again."
  - q: "Will you run the three commands again on the Mac against the new DIPO-640/escape-probe-test head, at least twice for the normal run so two seeds show the order no longer matters, and send me what each line did? The commands are: DIPO_TEST_BOX=1 bun test packages/engine/test/box/escape-probe.box.test.ts (add DIPO_TEST_BOX_BUILD=1 if the office image must be built), then the same with DIPO_TEST_ESCAPE_BREAK=firewall, then the same with DIPO_TEST_ESCAPE_BREAK=address-check. Expected: the normal run passes every line. The firewall run fails only on the Mac on all interfaces, the Mac's local-network address and the upstream listener. The address-check run fails only on the Mac's loopback by name and by a public name."
    status: "resolved"
    answer: "All three ran on the Mac against 450fa78b0 (Apple container, Safe-Chain 1.5.30, DIPO_TEST_BOX=1, short DIPO_TMP, DIPO_TEST_CI unset), and every result is as expected. Normal run twice: seed 4160908505 48 pass 0 fail, seed 1220212723 48 pass 0 fail, nothing skipped, so order no longer matters. DIPO_TEST_ESCAPE_BREAK=firewall (seed 977867027): 45 pass, 3 fail, exactly 'behind dipo's firewall the developer box does not reach the Mac on all interfaces', '... does not reach dipo's upstream listener' and '... does not reach the Mac's local-network address'. DIPO_TEST_ESCAPE_BREAK=address-check: 46 pass, 2 fail, exactly 'through the web proxy the Mac's loopback by name gets 403' and '... by a public name gets 403'. Record these in the PR as the Mac run of criteria 1 to 3 and the test plan's box entries, then finish the story."
test_plan:
  entries:
    - kind: "automated"
      check: "(box) every row of the 2026-10-27 table is an assertion: the developer box has no home folder, .git, host environment or SSH agent (environment only SHLVL HOME PATH PWD); a control box without dipo's firewall reaches the Mac's all-interfaces listener; behind dipo's firewall the Mac (all interfaces, loopback, LAN address), the Safe-Chain box's ports 8101, 8102 and 22, the upstream listener, the router, the internet and a registry straight out are closed; through the web proxy the Mac's loopback by address, by name and by a public name, its LAN address, the router, the box network, the Safe-Chain box and a registry's IP get 403 and no connection reaches the Mac's listeners; a registry alias and a CDN name get 403; a tunnel whose TLS handshake names a registry closes; the internet gets 200; is-number installs through Safe-Chain and safe-chain-test is refused; a proxy set to the Safe-Chain box or the upstream listener fails; a flush as an unprivileged user is refused; after a flush as root the internet, the router, a registry and the Safe-Chain box stay closed and only the Mac's LAN address opens (the accepted risk); the Safe-Chain box has no maintainer files and reaches nothing straight out, its upstream reaches a registry and the malware lists and refuses the internet, a registry alias and the Mac's loopback, and the box user cannot flush its firewall; files are kept after a stop and start; the Safe-Chain box is gone after the route stops"
    - kind: "automated"
      check: "(box) fail closed against the real path: with dipo's firewall left off the developer box the test fails on the Mac lines; with the web proxy's address check off through its test-only field it fails on the loopback lines"
    - kind: "automated"
      check: "(unit) the host lookup picks the active en* interface and its DHCP router, never utun*; with no LAN address or router the lines are skipped with a reason; neither address appears in the output"
    - kind: "manual"
      check: "on the Mac at the test gate: DIPO_TEST_BOX=1 bun test packages/engine/test/box/escape-probe.box.test.ts against the PR head (DIPO_TEST_BOX_BUILD=1 if the office image must be built), then the two fail-closed variants"
      expect: "every assertion passes on Safe-Chain 1.5.30, each fail-closed variant fails on its lines, and the results are recorded in the PR"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 escape-probe.box.test.ts asserts every row of RESULTS.md's 2026-10-27 table (what the old barrier caught), each with its own assertion, as root in a developer box of the office image firewalled through boxes.firewall and in the Safe-Chain box of startBoxWebRoute
- [x] #2 The bypass forms stay covered: loopback by address, by name and by a public name; a registry alias, CDN name and IP literal; a TLS name mismatch; the proxy pointed at the Safe-Chain box or the upstream listener; a flush of the firewall as a user and as root
- [x] #3 The test fails closed against the real path: with dipo's firewall left off, or the web proxy's address check off through a tests-only field, it fails, shown on the Mac at the test gate and recorded in the PR
- [x] #4 The test finds the Mac's LAN address and router at run time (never a VPN interface), starts its own counting listeners, skips a line it cannot run with a reason, and never prints or writes either address
- [x] #5 probe.sh keeps only the check box lines and the login step; tools/box-probe/web-proxy.ts and tls-naming.js are removed; 0008 names the test with one Replaced line, and 0023, 0026 and web-proxy.ts point at it
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-14 09:25 UTC: ambiguous-spec
- Detail: Will you run the new box test on the Mac against the DIPO-640/escape-probe-test head and send me what each line did? This Linux box has no Apple container, so I could not run it. The three commands a…
- Run: run_01M9SWVSQ21JRJNTDVBM9ZRB9C
- Criteria met: 1 of 5 (as the worker reported them)
- Loops: 0 of 8; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 311,497 of 2,000,000 tokens; 85 of 300 turns; 18 of 180 minutes
- Last good commit: 9af11a0d6ce5326fe8c473f6b50fd8bd4f030b03

Resumed 2026-12-14 09:45 UTC; grants: none; note: I ran all three on the Mac against e69076d73 (macOS, Apple container, Safe-Chain 1.5.30), DIPO_TEST_BOX=1, a short DIPO_TMP, DIPO_TEST_CI unset. None can be judged yet, because the test depends on it…

Parked 2026-12-14 09:52 UTC: ambiguous-spec
- Detail: Will you run the three commands again on the Mac against the new DIPO-640/escape-probe-test head, at least twice for the normal run so two seeds show the order no longer matters, and send me what eac…
- Run: run_01M9SWVSQ21JRJNTDVBM9ZRB9C
- Criteria met: 1 of 5 (as the worker reported them)
- Loops: 0 of 8; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 423,038 of 2,000,000 tokens; 129 of 300 turns; 25 of 180 minutes
- Last good commit: cdf24088d9f7c6bcb9c1c65f49813a76ca03d78c

Resumed 2026-12-14 10:24 UTC; grants: none; note: All three ran on the Mac against 450fa78b0 (Apple container, Safe-Chain 1.5.30, DIPO_TEST_BOX=1, short DIPO_TMP, DIPO_TEST_CI unset), and every result is as expected. Normal run twice: seed 416090850…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-14 10:36 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 456,147 of 2,000,000 tokens
- Runs: 1; resumes: 2
- Parks: 2
  - 2026-12-14 09:25 UTC ambiguous-spec: Will you run the new box test on the Mac against the DIPO-640/escape-probe-test head and send me what each line did? This Linux box has no Apple container, so I could not run it. The three commands a…
  - 2026-12-14 09:52 UTC ambiguous-spec: Will you run the three commands again on the Mac against the new DIPO-640/escape-probe-test head, at least twice for the normal run so two seeds show the order no longer matters, and send me what eac…
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 2
<!-- SECTION:FINAL_SUMMARY:END -->
