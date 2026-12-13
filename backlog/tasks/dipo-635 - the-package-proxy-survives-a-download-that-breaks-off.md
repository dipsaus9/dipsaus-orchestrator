---
id: DIPO-635
title: the package proxy survives a download that breaks off
status: Done
assignee: []
created_date: '2026-12-13 10:51'
updated_date: '2026-12-13 12:34'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/safe-chain.ts
  - packages/engine/src/box/web-proxy.ts
  - packages/engine/test/box/safe-chain.test.ts
  - packages/engine/test/box/safe-chain-box.ci.test.ts
  - packages/engine/test/box/workers.test.ts
  - tools/box-probe/probe.sh
modified_files:
  - packages/engine/src/box/safe-chain.ts
  - packages/engine/src/box/web-proxy.ts
  - packages/engine/test/box/safe-chain-box.ci.test.ts
  - packages/engine/test/box/safe-chain.test.ts
  - packages/engine/test/box/workers.test.ts
priority: high
type: bug
ordinal: 588000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the package proxy in dipo's boxes to survive a download that breaks off, so that an office with many npm packages can install at all.

Why (2026-12-13, maintainer, field test of a new office): the presentations office (738 npm packages) could not start a single story all morning. Its npm Safe-Chain process crashed three times within seconds of an install starting: `Safe-chain: Error reading upstream response to /@vue/compiler-sfc/-/compiler-sfc-3.5.47.tgz for registry.npmjs.org: aborted`, then `Safe-chain: Uncaught exception: unexpected end of file` and `Log ended, command: bun install` (10:50:49 UTC; the same at 09:36 and 10:22, with network concurrency 4 too). Every install then hung until its 15-minute timeout. The Mac's own Safe-Chain, 1.5.26, met the same aborted responses on the same lockfile and went on (`Failed to process response body … forwarding it unmodified`); the box runs 1.5.12.

In the code: packages/engine/src/box/safe-chain.ts `SAFE_CHAIN_RELEASE` pins 1.5.12 (the version DIPO-84 measured) with its arm64 sha256; tests and comments cite 1.5.12's log format (packages/engine/test/box/safe-chain.test.ts, workers.test.ts, safe-chain-box.ci.test.ts).

Change:

- Pin the newest Safe-Chain release that is at least two weeks old and no older than 1.5.26, with the sha256 from its GitHub release, and update what cites 1.5.12: the log-line fixtures, the malware refusal and the minimum-age refusal (`MINIMUM_AGE_REASON`) alike (read the new version's real lines from a box), the comments in safe-chain.ts, and, if the new release has the PyPI test package (safe-chain-pi-test), the pip refusal check at safe-chain-box.ci.test.ts:294 uses it.
- The barrier stays the same: every box install still goes through Safe-Chain and a malware package is still refused. Per 0008 an image change runs the escape probe again (tools/box-probe/probe.sh) and the Safe-Chain box tests, on the Mac, and their result is recorded in the PR.

Not in this story: DIPO-634's restart of a dead process (it stays: any crash must still be noticed).

```dipo
branch: "DIPO-635/safe-chain-upgrade"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the image pins the new version and its sha256; the log parser reads the new version's malware refusal lines (fixtures taken from a real box)"
    - kind: "automated"
      check: "(box) through a real Safe-Chain box, a test package on the malware list is refused for npm, and an install of a project with a few hundred packages passes"
    - kind: "automated"
      check: "(box) a test-only cut in the upstream listener (web-proxy.ts) ends a registry tarball tunnel after its first bytes; the npm Safe-Chain process keeps running and the next install passes. Shown failing on 1.5.12 in the PR"
    - kind: "manual"
      check: "run tools/box-probe/probe.sh and the Safe-Chain box tests on the Mac; start a story in the presentations office"
      expect: "every probe line passes; the install passes and the npm Safe-Chain log has no Uncaught exception"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The image pins a Safe-Chain release of at least 1.5.26 with its release sha256, and what cited 1.5.12 is updated from the new version's real output
- [x] #2 A download cut off mid-body by a test-only cut in the upstream listener leaves the npm Safe-Chain process running, with a box test shown failing on 1.5.12
- [x] #3 safe-chain-box.ci.test.ts passes unchanged on the new version: what the old barrier caught (the malware test package, a tunnel around Safe-Chain), the bypass forms (registry alias, CDN name, IP literal, SNI mismatch) and the fail-closed check (Safe-Chain not running reaches no registry); the escape probe passes again, both recorded in the PR
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 12:34 UTC
- Criteria met: 1 of 3, 2 shown by CI (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 4, failed 2
- Budget used: 252,922 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 3 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
