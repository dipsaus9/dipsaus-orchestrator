---
id: DIPO-590
title: >-
  dipo runs one test file or the verify at a ref in a check box made like a
  developer's box
status: Done
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-11 09:05'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
  - DIPO-588
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0013-repo-scan-and-script-standard.md
  - packages/engine/src/box/test-box.ts
  - packages/engine/src/box/verify.ts
  - packages/engine/src/run/chat-tools.ts
  - .oxlintrc.json
  - test/lint-boundaries/lint-chat-tools.test.ts
  - tools/box-probe/probe.sh
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/RESULTS.md
modified_files:
  - .oxlintrc.json
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0013-repo-scan-and-script-standard.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/contract/src/runtime.ts
  - packages/engine/src/box/check-box.ts
  - packages/engine/src/box/check-port.ts
  - packages/engine/src/box/index.ts
  - packages/engine/src/box/port.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/create/create-engine.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/platform/ids.test.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/test/box/check-box.test.ts
  - packages/engine/test/box/workers.test.ts
  - test/lint-boundaries/fixtures/chat-tools-write-imports.ts
  - test/lint-boundaries/lint-chat-tools.test.ts
  - tools/box-probe/RESULTS.md
  - tools/box-probe/probe.sh
priority: high
type: feature
ordinal: 547000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to run one test file or the office's verify at a ref in a check box of its own, with the same sandbox settings as a developer's box and no way back to the repository, so that a check the chat asks for can confirm a cause and change nothing I own.

Why (2026-12-07, maintainer): the first of three parts of wave 5 of ADR 0025 (accepted 2026-12-03). The chat-assistant tests T2 and T6 showed the chat could not run a test to tell two causes apart. The maintainer answered that a check runs freely, without a card, bounded by the limits of 0025. The wave is split in three to fit tier M: this story builds the check box and its runner behind one port; DIPO-603 adds the tools `check_start` and `check_result` with their limits, queueing and output; DIPO-591 adds the `gate` tool and shows checks in `office`, `background` and the retro.

Change, as 0025 sections 2, 6 and 7 say:

- A check runner and its check box beside packages/engine/src/box/test-box.ts and packages/engine/src/box/verify.ts: the office image, its own local git repository from `git archive` of the resolved ref (not a worktree, no remote), only the listed `box.files`, the office's install through Safe-Chain, the developer box's firewall, box user and proxies, then dipo's fixed command through `runBoxCommand` or `runBoxVerify`. No door for parts, no credential, no mount. The `git archive` of a resolved ref into a daemon-owned temp folder is one exported helper, which DIPO-591's `gate` reuses.
- Cleanup: the check box is deleted when the check ends and at daemon stop, and a leftover check box goes at the next start, as a test box does (0008).
- The command is dipo's, never the input's. `verify` runs the office's verify commands as `runBoxVerify` reads them. `test` runs the run profile's `test` capability (0013) with the file appended as one more argv slot, never a shell string, and is refused when that capability is unresolved: 0025 section 2 names no separate office field for a per-file test command, so no new office key is added. The file must be tracked in git's tree at the ref and match `*.test.ts` or `*.test.tsx`; a file with a shell metacharacter, a leading `-` or `..`, or a check name off the list (`test`, `verify`) is refused before any box starts.
- One narrow `CheckPort.start({check, ref, file?})` in the `ReadContext`, taking a ref DIPO-588's resolver resolved; the runner sits outside the tool module, and an oxlint rule in .oxlintrc.json, proven in test/lint-boundaries/lint-chat-tools.test.ts, keeps the tool module from importing the runner, the command bus or the process runner.
- Decisions: 0008 line 84 (a check box made like the test box from `git archive` of a ref, no `dev`, deleted when the check ends) and lines 88 to 91 (the check's verify is the second place dipo runs the office's verify in a box), each with its Replaced line where 0025 says so. The lines of 0002, 0024, 0022 and 0025 on the check tools come with DIPO-603. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probe: the maintainer runs 0008's escape probe lines for the check box (a write to /work, a push, git on a host path, reaching the Mac) by hand at this story's test gate, starting the check through `CheckPort` from DIPO-580's probe script extended for it; the builder records the results in tools/box-probe/RESULTS.md. P10 and P4 for the tools come with DIPO-603.

- The runner enforces each check's deadline (the office's verify deadline for `verify`, 10 minutes for `test`, as named constants): past it the box is killed and removed and the result is `timed out`. DIPO-603 only reports it.

```dipo
branch: "DIPO-590/chat-tools-checks"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) with a fake box, CheckPort.start runs test as the test capability with the file as one more argv slot and verify as the office's verify commands; a file not at the ref, not matching *.test.ts or *.test.tsx, with a shell metacharacter, a leading - or .., or a check off the list is refused before a box starts; an office with an unresolved test capability refuses test"
    - kind: "automated"
      check: "(unit) the check box is made from git archive of the resolved sha with no remote and no mount, deleted when the check ends and at daemon stop, and a leftover is removed at the next start; the lint boundary test fails when the tool module imports the runner"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with 0008's escape probe lines for the check box, started through CheckPort"
      expect: "the test fails red with its output, the write, push, host path and Mac all fail in the box, no ref, object, file or row changed and no box left"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 dipo runs a test or verify check at a resolved ref in a check box made from git archive of the ref with the developer box's firewall, user and proxies, and deletes it when the check ends, at daemon stop and as a leftover at the next start
- [x] #2 the old barrier still catches what it did: the tool module cannot import the runner, the command bus or the process runner, and the developer box's firewall and user hold for the check box, each with a test
- [x] #3 bypass forms are refused, each with a test: a file with a shell metacharacter, a quoted or chained argument, a file not at the ref, a non-test file, and a check name off the list
- [x] #4 a fail-closed test on the real path: a check that writes /work, pushes or runs git on a host path changes no ref, object, file or row
- [x] #5 test runs the run profile's test capability with the file appended as one argv slot and no new office key, and 0008's lines describe the check box with the escape probe recorded in tools/box-probe/RESULTS.md
- [x] #6 a check past its deadline (verify deadline for verify, 10 minutes for test) has its box killed and removed by the runner and ends as timed out, tested with a check that sleeps past a short deadline
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 09:05 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 238,017 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
