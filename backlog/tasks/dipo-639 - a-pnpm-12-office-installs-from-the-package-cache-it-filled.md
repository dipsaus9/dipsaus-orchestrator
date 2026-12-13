---
id: DIPO-639
title: a pnpm 12 office installs from the package cache it filled
status: Done
assignee: []
created_date: '2026-12-13 17:50'
updated_date: '2026-12-13 18:57'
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
modified_files:
  - packages/engine/src/box/cache.ts
  - packages/engine/src/box/index.ts
  - packages/engine/src/box/lifetime.ts
  - packages/engine/src/box/verify.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/test/box/cache.test.ts
  - packages/engine/test/box/real-box.box.test.ts
  - packages/engine/test/box/workers.test.ts
  - packages/engine/test/run/start.test.ts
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
unknowns:
  - q: "Test-plan entries #2 and #3 are box tests that need a real Apple container on macOS, and this Linux box has none. Both are written in packages/engine/test/box/real-box.box.test.ts but never run. Will you run them on the Mac (`DIPO_TEST_BOX=1 DIPO_TEST_BOX_BUILD=1 bun test packages/engine/test/box/real-box.box.test.ts`), or accept them as not run for this story?"
    status: "resolved"
    answer: "Yes: I run your box tests on the Mac when you hand in. But your branch has no code yet, so first write the fix. I reproduced the cause on the Mac with the presentations repo and pnpm 12.28.0: (1) pnpm fetch --store-dir=S, then everything in S read-only, then pnpm install --frozen-lockfile with pnpm_config_store_dir=S, prefer_offline, package_import_method=copy: 'resolved 693, reused 0, downloaded 688', then exit 1 'Failed to write cafs ... store/v11/files/streamNNN: Permission denied'. So pnpm 12 cannot read its sqlite index (store/v11/index.db) on a read-only store and treats the store as empty. (2) The same store with everything writable: 'reused 693, downloaded 0', exit 0. (3) store/v11/files read-only, but store/v11 itself and index.db writable (a private copy): 'reused 693, downloaded 0', exit 0. So the fix: keep the package files (store/v11/files) on the read-only mount and give each box its own writable copy of the rest of store/v11 (index.db and its -wal/-shm, projects, dir-clone-cache), e.g. a writable store dir in the box whose files entry links to the read-only mount, or a copy made at box start. Keep criterion #4 (no box can change the shared files)."
  - q: "Entries #2 and #3 cannot be done in this box. Both are one box test in packages/engine/test/box/real-box.box.test.ts. It is written, and it typechecks and formats. It needs Apple container on macOS, and this box is Linux with no `container` command, so I cannot run it. The maintainer said they will run it on the Mac at hand-in. The gate does not accept `manual` for these automated entries, so I report blocked rather than claim a run that did not happen. The code fix and entry #1 are done, and `bun run verify` passes. To finish, the maintainer runs `DIPO_TEST_BOX=1 DIPO_TEST_BOX_BUILD=1 bun test packages/engine/test/box/real-box.box.test.ts` on the Mac and accepts that run as the evidence for #2 and #3."
    status: "resolved"
    answer: "I ran real-box.box.test.ts on the Mac at e2393fbdc: 7 pass, 1 fail, your new test. Its pnpm 12 install from the cache exits 1: stdout 'Lockfile failed supply-chain policy check (0/1 entry)', stderr 'ERR_PNPM_NO_OFFLINE_META: Failed to resolve is-number in package mirror /home/dipo/.cache/pnpm/v12/metadata-full/https%3A+registry.npmjs.org/is-number.jsonl'. pnpm 12's supply-chain check needs package metadata, which pnpm fetch does not put in the store (it lives in the cache dir, ~/.cache/pnpm/v12/metadata-full). Your test installs fully offline, while a real story box uses boxCacheEnv (prefer_offline) with its web route, which can fetch that metadata. Pick one and say which in the PR: either make the test install the way a story box does (boxCacheEnv, through the route), or, better, have the fill also keep pnpm's metadata cache (set pnpm's cache dir under the cache root in the fill, and point the box's cache dir at a writable copy of it like the index) so the install is truly offline. I will run the box test again when you hand in."
  - q: "The answer settles the choice, and I took the first option: the box test installs the way a story box does. It acquires the web route, sets the proxy and CA environment, and runs `pnpm install --frozen-lockfile` with `boxCacheEnv`, without `--offline`. This lets pnpm 12 fetch the metadata its supply-chain check needs. The fill does not keep pnpm's metadata cache. The part is handed in and `bun run verify` passes. The first verify run had one failure in an unrelated host re-attach test (DIPO-386), and the rerun was green. The box test needs Apple container and this box is Linux, so I could not run it. Criteria 2 to 4 and test-plan entries 2 and 3 are shown only by the maintainer's Mac run of `DIPO_TEST_BOX=1 DIPO_TEST_BOX_BUILD=1 bun test packages/engine/test/box/real-box.box.test.ts`, which the maintainer said they will do at hand-in."
    status: "resolved"
    answer: "Box test run on the Mac at 75c1af0ab: real-box.box.test.ts 8 pass, 0 fail. The pnpm 12 install from the cache ends 'resolved 1, reused 1, downloaded 0', and the no-box-can-change-the-cache checks pass. Tick criteria 2 to 4 and hand in."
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
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A cached install that fails shows its last output lines in the fallback notice, fenced and redacted
- [x] #2 A pnpm 12 office installs from the package cache, with a box test that fails on main
- [x] #3 The cache stays read-only for every box, with a test that a box cannot change it
- [x] #4 What the read-only mount caught, and still catches, each with a test: a box writing, deleting or replacing a file in the store; a box changing the index another box reads. Bypass forms tested: a symlink or hard link from a writable index copy into the store, a rename over a store file, a writable copy shared between two boxes. Fail closed on the real mount, not a fake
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

Resumed 2026-12-13 18:21 UTC; grants: none; note: Yes: I run your box tests on the Mac when you hand in. But your branch has no code yet, so first write the fix. I reproduced the cause on the Mac with the presentations repo and pnpm 12.28.0: (1) pnp…

Parked 2026-12-13 18:23 UTC: ambiguous-spec
- Detail: Entries #2 and #3 cannot be done in this box. Both are one box test in packages/engine/test/box/real-box.box.test.ts. It is written, and it typechecks and formats. It needs Apple container on macOS,…
- Run: run_01M9R9QAVN2KMYPB5X91320QMR
- Criteria met: 1 of 4 (as the worker reported them)
- Loops: 3 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 139,367 of 800,000 tokens; 73 of 200 turns; 8 of 90 minutes
- Last good commit: e2393fbdc09d01fd3bf3b5ac9b90a498f866d866

Resumed 2026-12-13 18:30 UTC; grants: none; note: I ran real-box.box.test.ts on the Mac at e2393fbdc: 7 pass, 1 fail, your new test. Its pnpm 12 install from the cache exits 1: stdout 'Lockfile failed supply-chain policy check (0/1 entry)', stderr '…

Parked 2026-12-13 18:33 UTC: ambiguous-spec
- Detail: The answer settles the choice, and I took the first option: the box test installs the way a story box does. It acquires the web route, sets the proxy and CA environment, and runs `pnpm install --froz…
- Run: run_01M9R9QAVN2KMYPB5X91320QMR
- Criteria met: 1 of 4 (as the worker reported them)
- Loops: 3 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 185,853 of 800,000 tokens; 92 of 200 turns; 11 of 90 minutes
- Last good commit: 75c1af0abfd84cc6c1a55bd9ca74876d36f3f426

Resumed 2026-12-13 18:43 UTC; grants: none; note: Box test run on the Mac at 75c1af0ab: real-box.box.test.ts 8 pass, 0 fail. The pnpm 12 install from the cache ends 'resolved 1, reused 1, downloaded 0', and the no-box-can-change-the-cache checks pas…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 18:57 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 4; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 214,898 of 800,000 tokens
- Runs: 1; resumes: 3
- Parks: 3
  - 2026-12-13 18:18 UTC ambiguous-spec: Test-plan entries #2 and #3 are box tests that need a real Apple container on macOS, and this Linux box has none. Both are written in packages/engine/test/box/real-box.box.test.ts but never run. Will…
  - 2026-12-13 18:23 UTC ambiguous-spec: Entries #2 and #3 cannot be done in this box. Both are one box test in packages/engine/test/box/real-box.box.test.ts. It is written, and it typechecks and formats. It needs Apple container on macOS,…
  - 2026-12-13 18:33 UTC ambiguous-spec: The answer settles the choice, and I took the first option: the box test installs the way a story box does. It acquires the web route, sets the proxy and CA environment, and runs `pnpm install --froz…
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
