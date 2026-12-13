---
id: DIPO-636
title: an office on pnpm 12 gets the package cache
status: Done
assignee: []
created_date: '2026-12-13 13:06'
updated_date: '2026-12-13 17:35'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/cache-input.ts
  - packages/engine/src/box/cache.ts
  - packages/engine/test/box/cache-input.test.ts
modified_files:
  - packages/engine/src/box/cache-input.ts
  - packages/engine/src/box/cache.ts
  - packages/engine/test/box/cache-input.test.ts
priority: high
type: bug
ordinal: 589000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want an office on pnpm 12 to get dipo's package cache, so that its stories set up in seconds instead of minutes.

Why (2026-12-13, maintainer, field test of a new office): after DIPO-629 let build rules through, the presentations office still got no cache: `pnpm-lock.yaml is not readable: holds more than one YAML document; a configuration file holds exactly one` (run.packageCacheSkipped, 12:50 UTC). pnpm 12 writes its lockfile as two YAML documents: a first one with the importer `.` holding `configDependencies` and `packageManagerDependencies` (pnpm 12.28.0) and its `@pnpm/exe.<platform>@12.28.0` packages, each with an integrity, then the project's lockfile as before. Every story box of that office installs 738 packages through Safe-Chain from scratch.

In the code: packages/engine/src/box/cache-input.ts `checkPnpmLock` parses the lockfile with `parseYaml`, which refuses a second document (packages/contract/src/config.ts). Its checks (`PNPM_LOCK_KEYS`, importers in the project, registry specifiers, registry resolutions with integrity) apply to one document only.

Change:

- `checkPnpmLock` accepts a lockfile of one document, or of two where the first is pnpm's environment document: lockfileVersion 9, only the importer `.`, holding only `configDependencies` (empty) and `packageManagerDependencies`, and packages and snapshots, each package resolved by integrity alone. The first document's `packageManagerDependencies` names only `pnpm`, at the office image's pnpm version; another name or version is refused, since `pnpm fetch` in the fill box would otherwise download and run that pnpm. Its packages and snapshots are only `pnpm`, `@pnpm/exe` and `@pnpm/exe.<platform>` at that version. Both documents go through the same checks as today; anything else in the first document, or a third document, is refused.
- The split into documents lives in cache-input.ts only: configuration files still refuse a second YAML document (contract `parseSingleYamlDocument` is unchanged).

What the old barrier caught, and still catches: a lockfile that resolves a package outside a registry Safe-Chain checks (git, a tarball elsewhere, a link outside the project), a package with no integrity, an unknown lockfile key, and an importer outside the project. The second document must not become a way around these: each check runs on both documents.

```dipo
branch: "DIPO-636/pnpm12-lockfile"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the presentations-shaped lockfile (an environment document with packageManagerDependencies pnpm 12.28.0 and @pnpm/exe packages, then the project) fills a cache; fails on main"
    - kind: "automated"
      check: "(unit) still refused: a first document with another importer or key, a package in the first document with a git or foreign tarball resolution or no integrity, a third document, and a second document that breaks any of today's checks"
    - kind: "automated"
      check: "(unit) refused: packageManagerDependencies pnpm at a version other than the image's, another package-manager name, a non-pnpm package in the first document"
    - kind: "automated"
      check: "(unit) fail closed on the real fill path: a two-document lockfile whose first document resolves a package by a foreign tarball is refused by the fill check before it starts a box"
    - kind: "manual"
      check: "start a story in the presentations office"
      expect: "no run.packageCacheSkipped notice; the install passes with packageCache=true"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A pnpm 12 lockfile with an environment document fills the package cache
- [x] #2 Every check of today runs on both documents, and a first document with anything but the environment fields at the image's pnpm version, or a third document, is refused, each with a test
- [x] #3 The fill refuses a bad two-document lockfile before it starts a box
- [x] #4 Configuration files still refuse a second YAML document: the split lives in cache-input.ts only, and contract parseSingleYamlDocument is unchanged
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-13 15:12 UTC: budget-exceeded
- Detail: wrap-up sent at 80% of the time cap: the worker reported blocked with what is left
- Run: run_01M9QWT8FQCNGEMWFW8HE9W74N
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 99,144 of 500,000 tokens; 20 of 90 turns; 37 of 45 minutes
- Last good commit: 94889a1a1a273ba9e96e55a9f22b9f499fd0ba7b

Resumed 2026-12-13 15:28 UTC; grants: budget +250,000 tokens, +45 turns, +23 minutes; note: Your part 'Accept pnpm 12 environment document in the cache fill check' is committed. Finish what is left (tests named in the test plan, verify) and hand it in.

Parked 2026-12-13 16:04 UTC: budget-exceeded
- Detail: time cap reached: 72 of 68 minutes since the worker started
- Run: run_01M9QWT8FQCNGEMWFW8HE9W74N
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 160,364 of 750,000 tokens; 24 of 135 turns; 72 of 68 minutes
- Last good commit: 20f257bc575eb4d3006dedb6a3cf300ba0c61bf1

Resumed 2026-12-13 17:21 UTC; grants: budget +500,000 tokens, +90 turns, +45 minutes; note: dipo's starts were paused by a token check that timed out under load; that is lifted. Your part is committed: finish the tests in the test plan, run verify once, and hand in.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 17:35 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 184,918 of 1,250,000 tokens
- Runs: 1; resumes: 2
- Parks: 2
  - 2026-12-13 15:12 UTC budget-exceeded: wrap-up sent at 80% of the time cap: the worker reported blocked with what is left
  - 2026-12-13 16:04 UTC budget-exceeded: time cap reached: 72 of 68 minutes since the worker started
- Grants: 2
  - 2026-12-13 15:28 UTC budget +250,000 tokens, +45 turns, +23 minutes
  - 2026-12-13 17:21 UTC budget +500,000 tokens, +90 turns, +45 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
