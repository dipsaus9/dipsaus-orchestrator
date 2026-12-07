---
id: DIPO-590
title: >-
  The chat runs one test file or the verify in a check box of dipo's and reads
  the result
status: Refined
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-07 12:32'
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
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - packages/engine/src/box/test-box.ts
  - packages/engine/src/box/verify.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - .oxlintrc.json
  - test/lint-boundaries/lint-chat-tools.test.ts
  - tools/box-probe/probe.sh
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 547000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to run one test file or the office's verify at a ref in a check box of dipo's, with the same sandbox settings as a developer's box and no way back to the repository, so that it confirms a cause in a minute instead of asking me to run the test.

Why (2026-12-07, maintainer): the first half of wave 5 of ADR 0025 (accepted 2026-12-03). The chat-assistant tests T2 and T6 showed the chat could not run a test to tell two causes apart. The maintainer answered that a check runs freely, without a card, bounded by the limits of 0025. The wave is split in two to fit tier M; the second half adds the `gate` tool and shows checks in `office`, `background` and the retro.

Change, as 0025 sections 2, 5, 6 and 7 say:

- A check runner and its check box beside packages/engine/src/box/test-box.ts and packages/engine/src/box/verify.ts: the office image, its own local git repository from `git archive` of the resolved ref (not a worktree, no remote), only the listed `box.files`, the office's install through Safe-Chain, the developer box's firewall, box user and proxies, then dipo's fixed command through `runBoxCommand` or `runBoxVerify`. No door for parts, no credential, no mount. It is deleted when the check ends and at daemon stop, and a leftover goes at the next start, as a test box does.
- One narrow `CheckPort.start({check, ref, file?})` in the `ReadContext`; the runner sits outside the tool module, and the lint boundary keeps it out of reach.
- The tools `check_start` (`check` test or verify, `ref` by S2's resolver, `file` a tracked test file at the ref matching the office's test-file pattern) and `check_result` (`check` id, `wait` 0 to 20 seconds), each added to `PLANNING_DIPO_TOOLS`. `test` runs the office's configured test command with the file in one argv slot, never a shell string, and is refused when the office has none; `verify` runs the office's verify commands.
- Limits as named constants: one check per office with one queued, two across the daemon (`checks busy: N running`), 6 `check_start` per thread per hour, a repeat for the same ref and check returns the running id, the verify deadline for `verify` and 10 minutes for `test` (`timed out`). A check holds no run slot. Output kept in memory (an office's last 5 checks for 1 hour) and a temp file in the daemon's state folder, scrubbed by `cleanDoorText` as kept and again by `emit`; never in the database, the backlog or the repository.
- Decisions: 0008 line 84 (a check box made like the test box from `git archive` of a ref, no `dev`, deleted when the check ends) and lines 88 to 91 (the check's verify is the second place dipo runs the office's verify in a box), 0002 line 54 (verify also runs in a check box at the chat's request, apart from done), 0024 lines 7 and 21 (a check is a read, not an action), 0022 line 12, and 0025's status line, each with its Replaced line where 0025 says so.
- Probes: the maintainer runs P10 steps 5 (the test and verify checks, with 0008's escape probe lines run for the check box), 6 and 7, and P4 for a finished `check_result`, by hand at this story's test gate, with DIPO-580's probe script extended for them; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-590/chat-tools-checks"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) check_start with a fake box queues and runs test with the file as one argv slot and verify with the office's commands; check_result returns state, exit, duration, sha and the tail; a file not at the ref, not a test file or with a shell metacharacter is refused"
    - kind: "automated"
      check: "(unit) a third check in an office gets checks busy, the seventh start in an hour is refused, a repeat returns the running id, a check past its deadline is timed out and its box killed, and a check holds no run slot; output is scrubbed and kept only in memory and a temp file"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P10 steps 5 to 7, the escape probe for the check box, and P4 for check_result"
      expect: "the test fails red with its output, the write, push, host path and Mac all fail in the box, verify shows its exit, no ref, object, file or row changed and no box left; no generated secret in a result"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 the chat starts a test or verify check and reads its exit, sha and output tail, run in a check box made from git archive of the ref and deleted when it ends
- [ ] #2 the old barrier still catches what it did: the tool module cannot import the runner, the command bus or the process runner, and the developer box's firewall and user hold for the check box, each with a test
- [ ] #3 bypass forms are refused, each with a test: a file with a shell metacharacter, a quoted or chained argument, a file not at the ref, a non-test file, and a check name off the list
- [ ] #4 a fail-closed test on the real path: a check that writes /work, pushes or runs git on a host path changes no ref, object, file or row, and the limits and deadlines are named constants with tests
- [ ] #5 0008, 0002, 0022 and 0024's lines describe the check box, and the story names its probes for tools/box-probe/RESULTS.md
<!-- AC:END -->
