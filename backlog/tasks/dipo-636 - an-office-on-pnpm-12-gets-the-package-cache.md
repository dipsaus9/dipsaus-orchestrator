---
id: DIPO-636
title: an office on pnpm 12 gets the package cache
status: Refined
assignee: []
created_date: '2026-12-13 13:06'
updated_date: '2026-12-13 13:06'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/cache-input.ts
  - packages/contract/src/config.ts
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

- `checkPnpmLock` accepts a lockfile of one document, or of two where the first is pnpm's environment document: lockfileVersion 9, only the importer `.`, holding only `configDependencies` (empty) and `packageManagerDependencies`, and packages resolved by integrity alone. Both documents go through the same checks as today; anything else in the first document, or a third document, is refused.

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
      check: "(box) fail closed against the real fill: a two-document lockfile whose first document resolves a package by a foreign tarball is refused before the fill box starts"
    - kind: "manual"
      check: "start a story in the presentations office"
      expect: "no run.packageCacheSkipped notice; the install passes with packageCache=true"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A pnpm 12 lockfile with an environment document fills the package cache
- [ ] #2 Every check of today runs on both documents, and a first document with anything but the environment fields, or a third document, is refused, each with a test
- [ ] #3 A box test against the real fill shows a refused two-document lockfile never starts a fill box
<!-- AC:END -->
