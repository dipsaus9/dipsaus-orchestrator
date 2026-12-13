---
id: DIPO-629
title: a pnpm office whose workspace file sets build rules gets a package cache
status: Done
assignee: []
created_date: '2026-12-13 09:42'
updated_date: '2026-12-13 10:30'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/cache-input.ts
  - packages/engine/src/box/cache.ts
  - packages/engine/src/box/workers.ts
modified_files:
  - packages/engine/src/box/cache-input.ts
  - packages/engine/test/box/cache-input.test.ts
  - packages/engine/test/box/real-box.box.test.ts
priority: high
type: feature
ordinal: 582000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a pnpm office whose workspace file says which packages may run build scripts to still get dipo's package cache, so that each story's box sets up in seconds instead of minutes.

Why (2026-12-13, maintainer, field test of a new office): in the presentations office every box ran its install without the cache (`run.packageCacheSkipped`: "pnpm-workspace.yaml sets allowBuilds"). Three boxes at once downloaded 738 packages each through Safe-Chain; on 2026-12-13 a box was still installing after more than three minutes, where dipo's own office takes three seconds with its cache. `allowBuilds` is pnpm's normal way to approve build scripts, so most pnpm repositories with a native or browser dependency will have it.

In the code: packages/engine/src/box/cache-input.ts `pnpmWorkspace` refuses every workspace key but `packages`, `catalog` and `catalogs` (DIPO-620 added the catalogs) and writes only those keys for the fill box. The fill itself runs `pnpm fetch`, which reads only the lockfile and runs no scripts, with `pnpm_config_ignore_scripts` set (packages/engine/src/box/cache.ts). Build rules decide only which scripts run at install, never which packages resolve, so the fill has no use for them.

Change:

- `pnpmWorkspace` accepts the build-rule keys (`allowBuilds`, `onlyBuiltDependencies`, `ignoredBuiltDependencies`, `neverBuiltDependencies`) and leaves them out of the file it writes for the fill, as it leaves out everything but packages and catalogs. Every other key is still refused.
- The story box's own install still reads the repository's real workspace file (`BoxWorkers.install` in packages/engine/src/box/workers.ts runs in the box's work folder at the start commit), so the build rules apply there as before.

What the old barrier caught, and still catches: any workspace key that could change what resolves or where packages come from (for example `overrides`, `patchedDependencies`, `packageExtensions`, a registry setting). Only the four build-rule keys are newly accepted, and none of them reaches the fill.

Not in this story: other pnpm keys, and running build scripts in the fill.

```dipo
branch: "DIPO-629/pnpm-cache-build-rules"
unknowns:
  - q: "Criterion 3 and test plan #4 need a fail-closed test against a real fill box, and this box has no container backend. Should it be written as a *.box.test.ts or *.ci.test.ts that only CI or a macOS host can run? If so, which one, and is there an existing real-fill test to extend?"
    status: "resolved"
    answer: "Write it as a *.box.test.ts, not *.ci.test.ts: CI is Linux only and has no container backend. Extend packages/engine/test/box/real-box.box.test.ts beside the DIPO-267 test 'fills the office package cache in a fill box through the web route' (around line 535): same setup, but a small pnpm project whose pnpm-workspace.yaml has packages plus allowBuilds naming a dependency with an install script that would write a marker file; assert the cache fills and the marker does not exist. Box tests register only with DIPO_TEST_BOX=1 on a macOS host, so in your box make sure it type-checks and lints (bun run verify skips it); the maintainer runs it on the Mac. The unit tests in packages/engine/test/box/cache-input.test.ts carry the refusal forms."
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a workspace file with packages and allowBuilds fills a cache, and the written file holds packages alone; fails on main"
    - kind: "automated"
      check: "(unit) each of onlyBuiltDependencies, ignoredBuiltDependencies and neverBuiltDependencies is accepted and left out of the written file"
    - kind: "automated"
      check: "(unit) still refused: overrides, patchedDependencies, packageExtensions, a registry key, a build-rule key nested inside another key, a key differing only in case (AllowBuilds), and a second YAML document carrying a refused key"
    - kind: "automated"
      check: "(box) fail closed against the real fill: a workspace file with allowBuilds that names a package with an install script fills the cache, and the fill box runs no script (a marker file the script would write does not exist)"
    - kind: "manual"
      check: "start a story in the presentations office"
      expect: "no run.packageCacheSkipped notice; the install passes with packageCache=true in the log"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A pnpm workspace file with build-rule keys gets a package cache, and the fill box gets a workspace file without them
- [x] #2 Every other workspace key is still refused, with tests for nested, differently cased and multi-document forms
- [x] #3 A fail-closed test against the real fill shows no build script runs while the cache fills
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-13 10:06 UTC: ambiguous-spec
- Detail: Criterion 3 and test plan #4 need a fail-closed test against a real fill box, and this box has no container backend. Should it be written as a *.box.test.ts or *.ci.test.ts that only CI or a macOS ho…
- Run: run_01M9QDTXZRBAAWHZ8YF7X88RXR
- Criteria met: 2 of 3 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 29,615 of 500,000 tokens; 12 of 90 turns; 0 of 45 minutes
- Last good commit: 8d1bea4ca75659f4d0ab445b133da2dd1316fc58

Resumed 2026-12-13 10:12 UTC; grants: none; note: Write it as a *.box.test.ts, not *.ci.test.ts: CI is Linux only and has no container backend. Extend packages/engine/test/box/real-box.box.test.ts beside the DIPO-267 test 'fills the office package c…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 10:30 UTC
- Criteria met: 2 of 3, 1 shown by CI (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 72,630 of 500,000 tokens
- Runs: 1; resumes: 1
- Parks: 1
  - 2026-12-13 10:06 UTC ambiguous-spec: Criterion 3 and test plan #4 need a fail-closed test against a real fill box, and this box has no container backend. Should it be written as a *.box.test.ts or *.ci.test.ts that only CI or a macOS ho…
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
