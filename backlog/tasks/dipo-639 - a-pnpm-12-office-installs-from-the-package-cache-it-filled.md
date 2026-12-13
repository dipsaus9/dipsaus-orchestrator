---
id: DIPO-639
title: a pnpm 12 office installs from the package cache it filled
status: Parked
assignee: []
created_date: '2026-12-13 17:50'
updated_date: '2026-12-13 18:18'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/cache.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/box/verify.ts
  - packages/engine/test/box/real-box.box.test.ts
priority: high
type: bug
ordinal: 591000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a pnpm 12 office's install to use the package cache dipo filled for it, so that its stories set up in seconds and I can see why when the cache cannot be used.

Why (2026-12-13, field test of a new office): after DIPO-636 the presentations office's cache filled (`package cache filled ... manager=pnpm`, 17:44 UTC), but both starts that followed (TALK-9, TALK-8) logged `the install from the package cache failed; running it without the cache` with `pnpm install --frozen-lockfile exited 1`, and fell back to a full download. The output stays `[debug only]` even at log level debug, so nobody can see why.

In the code: packages/engine/src/box/cache.ts `boxCacheEnv` points pnpm at the read-only cache (`pnpm_config_store_dir`, `prefer_offline`, `package_import_method: copy`, `side_effects_cache_readonly`); packages/engine/src/box/workers.ts falls back without the cache and logs the output only as a debug-only field. Two likely causes, to confirm first: pnpm 12's store (`store/v11`) keeps an `index.db` that pnpm opens for writing on a read-only mount; or the store lacks packages `pnpm fetch` did not take (such as the environment document's `@pnpm/exe` packages), and `prefer_offline` writes them into the read-only store. The fallback keeps only `reason` in `cacheFallback` (workers.ts) and drops `output`; `boxOutputBlock` (packages/engine/src/box/verify.ts) already fences and redacts output for DIPO-630's notice.

Change:

- The cache fallback's notice carries the cached install's last 20 output lines, through `boxOutputBlock`, the way DIPO-630 shows a failed install.
- Find the cause with a real pnpm 12 box and fix it so the install uses the cache: for example the box gets a writable copy of the store's index while the package files stay read-only, or pnpm's own read-only store option. The cache stays read-only for every box: no box can change what another box installs.

```dipo
branch: "DIPO-639/pnpm12-cache-install"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a cached install that fails gives a fallback notice with its last 20 output lines, fenced and redacted"
    - kind: "automated"
      check: "(box) a pnpm 12 project with a two-document lockfile: the cache fills, the next box installs with packageCache=true; fails on main"
    - kind: "automated"
      check: "(box) fail closed: a box writing into the cache mount is refused, and a second box's install is unchanged"
    - kind: "manual"
      check: "start a story in the presentations office"
      expect: "the install passes with packageCache=true in seconds"
park:
  reason: "ambiguous-spec"
  from: "In Progress"
  note: "Test-plan entries #2 and #3 are box tests that need a real Apple container on macOS, and this Linux box has none. Both are written in packages/engine/test/box/real-box.box.test.ts but never run. Will you run them on the Mac (`DIPO_TEST_BOX=1 DIPO_TEST_BOX_BUILD=1 bun test packages/engine/test/box/real-box.box.test.ts`), or accept them as not run for this story?"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A cached install that fails shows its last output lines in the fallback notice, fenced and redacted
- [ ] #2 A pnpm 12 office installs from the package cache, with a box test that fails on main
- [ ] #3 The cache stays read-only for every box, with a test that a box cannot change it
- [ ] #4 What the read-only mount caught, and still catches, each with a test: a box writing, deleting or replacing a file in the store; a box changing the index another box reads. Bypass forms tested: a symlink or hard link from a writable index copy into the store, a rename over a store file, a writable copy shared between two boxes. Fail closed on the real mount, not a fake
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-13 18:18 UTC: ambiguous-spec
- Detail: Test-plan entries #2 and #3 are box tests that need a real Apple container on macOS, and this Linux box has none. Both are written in packages/engine/test/box/real-box.box.test.ts but never run. Will…
- Run: run_01M9R9QAVN2KMYPB5X91320QMR
- Criteria met: 1 of 4 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 109,771 of 800,000 tokens; 61 of 200 turns; 6 of 90 minutes
- Last good commit: e9ddcf5ae43268e00c3c35efc7a44a8bc7905642
<!-- SECTION:NOTES:END -->
