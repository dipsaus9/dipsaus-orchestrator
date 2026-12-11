---
id: DIPO-603
title: >-
  The chat starts a test or verify check and reads its result, within limits per
  office and thread
status: In Progress
assignee: []
created_date: '2026-12-07 12:46'
updated_date: '2026-12-11 10:08'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
  - DIPO-590
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0013-repo-scan-and-script-standard.md
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/box/verify.ts
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/create/runs.ts
  - packages/engine/src/run/chat-checks.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/run/chat-tools-checks.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - tools/box-probe/RESULTS.md
  - tools/box-probe/mcp-probe.sh
priority: high
type: feature
ordinal: 560000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to start a test or verify check itself and read its exit, sha and output, within limits per office and thread, so that it confirms a cause in a minute instead of asking me to run the test.

Why (2026-12-07, maintainer): the second of three parts of wave 5 of ADR 0025 (accepted 2026-12-03). The chat-assistant tests T2 and T6 showed the chat could not run a test to tell two causes apart. The maintainer answered that a check runs freely, without a card, bounded by the limits of 0025. DIPO-590 builds the check box and its one port; this story gives the chat its two tools and the limits that stand in for a card; DIPO-591 adds the `gate` tool and shows checks in `office`, `background` and the retro.

Change, as 0025 sections 2, 5, 7 and 8 say:

- The tools `check_start` (`check` test or verify, `ref` by DIPO-588's resolver, `file` for `test`) and `check_result` (`check` id, `wait` 0 to 20 seconds, default 0) on dipo's endpoint in packages/engine/src/run/chat-tools.ts, each added to `PLANNING_DIPO_TOOLS`, reaching the runner only through DIPO-590's `CheckPort`. `check_start` returns the check id and `queued` or `running` at once; `check_result` returns the state, on its end the exit, the duration, the ref's sha and the output's last lines, and while it runs the lines so far.
- Where the command and the file come from, as DIPO-590 has it: 0025 section 2 names no separate office field for a per-file test command, so `test` runs the run profile's `test` capability (0013) with the file appended as one argv slot, and the file is tracked at the ref and matches `*.test.ts` or `*.test.tsx` in git's tree. No new office key.
- Limits as named constants: one check per office with one queued, two across the daemon (a third gets `checks busy: N running`), 6 `check_start` per thread per hour, a repeat for the same ref and check while it runs returns the running id, and a deadline per check: the office's verify deadline for `verify` and 10 minutes for `test`, which DIPO-590's runner enforces by killing the box; this story reports the result `timed out`. A check holds no run slot and no caps of a story's run, and spends no model tokens.
- Output: cut from the front, kept in the daemon's memory (an office's last 5 checks for 1 hour) and in a temp file in the daemon's state folder deleted with the record, scrubbed by `cleanDoorText` as kept and again by `emit`; never in the office database, the backlog or the repository. A daemon restart loses a running check; its box goes at the next start (DIPO-590).
- Decisions: 0002 line 54 (verify also runs in a check box at the chat's request, apart from done), 0024 lines 7 and 21 (a check is a read, not an action), 0022 line 12, and 0025's status line naming the two tools, each with its Replaced line where 0025 says so. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs P10 steps 5 (the test and verify checks), 6 and 7, and P4 for a finished `check_result`, by hand at this story's test gate, with DIPO-580's probe script extended for them; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-603/chat-check-tools"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) check_start with a fake CheckPort queues and starts test and verify and returns the id at once; check_result returns state, exit, duration, sha and the tail, and with wait holds at most that long; a file the port refuses comes back as its refusal"
    - kind: "automated"
      check: "(unit) a third check in an office gets checks busy, the seventh start in a thread's hour is refused, a repeat returns the running id, a check past its deadline is timed out and its box killed, a check holds no run slot; output is scrubbed and kept only in memory and a temp file deleted with the record"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P10 steps 5 to 7 and P4 for check_result"
      expect: "the test fails red with its output, verify shows its exit, the seventh start is refused, no ref, object, file or row changed and no box left; no generated secret in a result"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the chat starts a test or verify check with check_start and reads its state, exit, duration, sha and output tail with check_result, reaching the runner only through DIPO-590's CheckPort
- [x] #2 a third check in an office gets checks busy, the seventh start in a thread's hour is refused, a repeat returns the running id, and a check past its deadline is timed out with its box killed, each limit a named constant with a test
- [x] #3 a check holds no run slot, and its output is scrubbed and kept only in memory and a temp file, never in the database, the backlog or the repository
- [x] #4 test runs the run profile's test capability with the file appended and no new office key is added
- [x] #5 0002, 0022 and 0024's lines and 0025's status line describe the check tools, and the story names P10 steps 5 to 7 and P4 for tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 10:02 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 176,628 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
