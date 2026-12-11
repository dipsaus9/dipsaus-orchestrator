---
id: DIPO-620
title: A pnpm office whose workspace file holds catalogs gets a package cache
status: Done
assignee: []
created_date: '2026-12-11 12:32'
updated_date: '2026-12-11 12:39'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - packages/engine/src/box/cache-input.ts
  - packages/engine/test/box/cache-input.test.ts
modified_files:
  - packages/engine/src/box/cache-input.ts
  - packages/engine/test/box/cache-input.test.ts
type: feature
ordinal: 574000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want an office whose pnpm workspace file defines dependency catalogs to get a working package cache so that a pnpm project using catalogs can run in a box like any other.

Today the fill input check refuses any pnpm-workspace.yaml key but packages (packages/engine/src/box/cache-input.ts:539-547), so a workspace file with catalog or catalogs gets box.cacheUnsupported and the office gets no box. The rest of the path already handles catalogs: pnpm-lock.yaml's catalogs key is known and each entry's specifier and version are checked (cache-input.ts:469, 505-510), and a catalog: spec in a package.json passes (cache-input.ts:107).

Change:
- pnpmWorkspace accepts the keys catalog (one map of name to spec) and catalogs (named maps of name to spec) beside packages. Every other key is still refused.
- Each catalog entry must be a registry spec, checked with the same checkSpec and checkOverrides used for overrides, so a git, tarball, file or link spec is refused with box.cacheUnsupported.
- The workspace file dipo writes for the fill (cache-input.ts:550) holds packages, catalog and catalogs as checked, so a frozen pnpm install finds the catalogs the lockfile was made from.

This story replaces DIPO-288 (Refined), which also named Yarn and bun.lockb: the maintainer chose catalogs only (2026-12-11). DIPO-288 is dropped once this story is filed, so no second open story covers pnpm catalogs. Yarn and bun.lockb stay refused.

## Change
feature

## Problem
An office whose pnpm workspace file defines dependency catalogs gets no package cache, so it gets no box.

## Cause
pnpmWorkspace refuses any pnpm-workspace.yaml key but packages (packages/engine/src/box/cache-input.ts:539-547), and catalogs live under catalog and catalogs there.

## Seen
2026-12-11, the maintainer, asking how DIPO-288 can be made runnable.

## Origin
The fill check allows and writes a workspace file with packages only (cache-input.ts:13-14 and 536-547), and DIPO-288 lists pnpm catalogs as unsupported, still Refined.

## Fix
Accept and check catalog and catalogs in the workspace file and pass them to the fill's workspace file.

## How
In pnpmWorkspace, allow the keys catalog and catalogs beside packages.
Check each entry with checkSpec, through checkOverrides for the nested catalogs map.
Write packages, catalog and catalogs into the workspace file the fill gets.
Move the catalog case of the refusal test to a passing test, and add refusal cases for non-registry catalog specs.

## Effort
S: one function in one file and its unit tests; the lockfile side already checks catalogs.

## Architecture
none

## What it does not do
- Does not support Yarn lockfiles; they stay refused
- Does not read Bun's binary bun.lockb; it stays refused with its message to use bun.lock
- Does not allow any other pnpm-workspace.yaml key, such as configDependencies, pnpmfile or overrides
- Does not change the pnpm-lock.yaml checks, which already cover catalogs
- Does not keep DIPO-288: it is dropped once this story is filed

## ADR lines that change
None.

## Risks and choices
- guard-loosened: The fill input check lets two more workspace keys through; each entry is still held to registry specs, so no catalog can name a source outside the Safe-Chain registries

```dipo
branch: "DIPO-620/pnpm-office-whose-workspace-file-holds"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) checkFillInput passes a pnpm base whose workspace file has packages and a catalog map, and one with named catalogs, and the written workspace file parses to exactly packages, catalog and catalogs"
    - kind: "automated"
      check: "(unit) checkFillInput refuses a catalog entry and a named catalogs entry that is a github: shorthand, an https tarball, a file: or a link: spec"
    - kind: "automated"
      check: "(unit) the existing workspace-key test still refuses configDependencies, pnpmfile and a package glob outside the project, and its catalog case is moved to the passing test"
    - kind: "manual"
      check: "Point an office at a small pnpm repository whose workspace file defines a catalog used by a package.json, and start a story run"
      expect: "The package cache fills, and the run's box installs offline with no box.cacheUnsupported refusal"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A pnpm-workspace.yaml with packages and a catalog map of registry specs passes the fill input check
- [x] #2 A pnpm-workspace.yaml with named catalogs of registry specs passes the fill input check
- [x] #3 A catalog or catalogs entry that is a git, tarball, file or link spec is refused with box.cacheUnsupported
- [x] #4 The workspace file dipo writes for the fill holds packages, catalog and catalogs as the base has them, and no other key
- [x] #5 Any other workspace key, such as configDependencies or pnpmfile, is still refused
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 12:39 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 30,979 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
