---
id: DIPO-623
title: dipo's story index follows the base every time a fetch moves it
status: Parked
assignee: []
created_date: '2026-12-11 15:12'
updated_date: '2026-12-11 16:34'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/git/office.ts
  - packages/engine/src/stories/feature.ts
  - packages/engine/src/backlog/lane/lane.ts
  - packages/engine/src/backlog/lane/planning.ts
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/create/commands.ts
modified_files:
  - packages/engine/src/backlog/lane/lane.ts
  - packages/engine/src/commands/execute.ts
  - packages/engine/src/commands/registry.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/git/office.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/stories/feature.ts
  - packages/engine/test/backlog/lane/follow.test.ts
  - packages/engine/test/backlog/lane/lane.ci.test.ts
  - packages/engine/test/commands/execute.test.ts
  - packages/engine/test/reconcile/helpers.ts
  - packages/engine/test/run/work-run.test.ts
  - packages/engine/test/stories/follow-base.test.ts
  - packages/engine/test/stories/follow-next-up.test.ts
priority: high
type: bug
ordinal: 576000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo's story index to follow the base every time a fetch moves it, so that what dipo offers, starts and edits agrees with the base it just fetched and I never have to wait up to five minutes and try again.

Why (2026-12-11, maintainer, field test of a new office), twice in one afternoon:

- NEXT UP offered TALK-2 ("waiting on TALK-1") right after TALK-1's story PR #5 merged at 15:04:28 UTC, and the confirm failed with `run.notStarted: a dependency is not Done on the base`. It started after the next poll.
- A planning edit of TALK-5, filed by the same session through backlog PR #10 (merged 14:59 UTC), was refused with `planning.storyUnknown: This office has no task TALK-5 to edit`.

Cause: many paths fetch and move `_base` (`OfficeGit.fetch`, packages/engine/src/git/office.ts): the poll and the DIPO-104 refresh (packages/engine/src/stories/feature.ts), but also the backlog lane's flush (packages/engine/src/backlog/lane/lane.ts), the merger, the base merges, the conflict rounds, the claim, the scan and the backlog PR feature. Only the poll and the refresh run an index pass after it. So:

- next up reads dependencies live from `_base` (packages/engine/src/run/next-up.ts, `openDependencies` on its base read), while `work.run` decides from its snapshot, which follows the index's commit (packages/engine/src/run/work-run.ts): after another path's fetch they disagree until the next pass (the TALK-2 case);
- after the lane's own fetch, `#refreshMerged` (DIPO-360) re-reads only the merged operations that have a story key, and a `file` operation is journaled without one (packages/engine/src/backlog/lane/planning.ts), so a newly filed story stays unknown (the TALK-5 case).

Change:

- When a fetch moves `_base` (`OfficeGit.fetch` reports it moved), the office's story index runs one pass on the new commit, serialized with its other passes and shared with one already queued. One mechanism for every fetch path: the poll and the DIPO-104 refresh keep their own pass and do not run a second. The index is given to the office's git (or to the fetch's callers) as a port, as `WorkRun` is given `refresh` today; no path calls a registry.
- `#refreshMerged` keeps only its re-read of failed operations' stories (DIPO-401), where the base usually did not move; merged operations are covered by the pass.
- `work.run` and `nextUp.confirm` await a pass that is under way before deciding, so a confirm right after a fetch decides from the moved base.
- A pass that fails logs one warning per pass and leaves the poll as it is.

Not in this story: a merge on the host that no fetch has seen yet (the poll still finds it), and the poll interval.

```dipo
branch: "DIPO-623/index-follows-base"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a fetch outside the poll (e.g. the lane's flush or the merger) moves _base: the index runs one pass, and a story whose dependency became Done on the new base is offered by next up and started by its confirm; fails on main"
    - kind: "automated"
      check: "(unit) next up never offers a story that work.run would skip for a dependency, after any fetch; fails on main"
    - kind: "automated"
      check: "(unit) the lane files a story and its backlog PR merges: after the flush's fetch the index knows the new story, and a planning edit of it is accepted; fails on main"
    - kind: "automated"
      check: "(unit) a failed lane operation's story view shows the base state as before (DIPO-401), and a claimed story is still read on its branch after the pass"
    - kind: "automated"
      check: "(unit) a confirm while a pass is under way waits for it; two fetches that move the base in a burst run one queued pass; a failing pass logs one warning"
    - kind: "manual"
      check: "in an office, let dipo merge a story PR that another Ready story depends on, then confirm the dependent from NEXT UP within a minute"
      expect: "it starts at once, without waiting for the next poll"
park:
  reason: "verify-failing"
  from: "In Progress"
  note: "required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.\nJob: ci-ok\nFailing steps: none found\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/48824133963/job/150128285474\nLocations:\n- none found\nLast log lines:\nno log: it failed because other jobs of its workflow run failed (verify (2), verify (3)).\nBudget: 127 turns used, 73 left; 28 minutes used, 62 left; 304,745 tokens used, 495,255 left.\n\nRequired check verify (2) failed on the pushed head.\nJob: verify (2)\nFailing steps: bun test on this shard's files\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/48824133963/job/150120974899\nLocations:\n- packages/engine/test/stories/follow-base.test.ts:135:22\n- packages/engine/test/reconcile/helpers.ts:303:15\n- packages/engine/test/stories/follow-base.test.ts:63:43\nLast log lines:\n[dipo: showing the last 38 of 3,663 output lines.]\n(pass) cache-creation parts add up to the total > the database refuses a totals row whose parts do not add up [12.37ms]\n(pass) cache-creation parts add up to the total > success-tools-subagent: in usage_messages, usage_totals and usage_daily after replay [9.59ms]\n(pass) cache-creation parts add up to the total > pause-now: in usage_messages, usage_totals and usage_daily after replay [10.82ms]\n(pass) a changed host event file > a file replaced before its first complete line reports ingest.fileChanged [34.90ms]\n(pass) a changed host event file > a truncated file reports ingest.fileChanged and ingests nothing more for that run [7.43ms]\n(pass) a changed host event file > a file with another identity reports ingest.fileChanged [6.44ms]\n(pass) a changed host event file > a file rewritten in place before the offset reports ingest.fileChanged [15.45ms]\n(pass) init rejection > records the reason on the agent and reports it so the worker is stopped at once [50.36ms]\n(pass) triggers > without an advanced announcement, the 1 s stat poll picks up appended lines [7.78ms]\n(pass) triggers > an advanced announcement from the host socket starts a pass at once [5.83ms]\n\n##[endgroup]\n\n##[group]packages/testkit/src/env.test.ts:\n(pass) cleanEnv > drops ANTHROPIC_*, CLAUDE_* and GH_* and keeps everything else [0.03ms]\n(pass) daemonTestEnv > drops every PATH directory that holds a container CLI unless DIPO_TEST_BOX=1 (DIPO-423) [0.63ms]\n(pass) readDaemonLog > returns no lines and does not throw when the log is missing [0.14ms]\n(pass) readDaemonLog > returns only the complete lines, parsed, and leaves out a last line still being written [0.28ms]\n(pass) withCleanEnv > hides the removed variables from process.env and restores them afterwards [0.44ms]\n\n##[endgroup]\n\n1 tests skipped:\n(skip) system probe > reads the same as /bin/ps on macOS: live, child and zombie\n\n\n2 tests failed:\n(fail) the story index follows the base (DIPO-623) > logs one warning per failing pass and leaves the poll as it is [127.46ms]\n(fail) the story index follows the base (DIPO-623) > runs one pass after a fetch outside the poll moved the base [129.50ms]\n\n --seed=3372208034\n 2667 pass\n 1 skip\n 2 fail\n 19834 expect() calls\nRan 2670 tests across 228 files. [293.58s]\nerror: script \"test\" exited with code 1\n##[error]Process completed with exit code 1.\nBudget: 127 turns used, 73 left; 28 minutes used, 62 left; 304,745 tokens used, 495,255 left.\n\nRequired check verify (3) failed on the pushed head.\nJob: verify (3)\nFailing steps: bun test on this shard's files\nLink: https://github.com/dipsaus9/dipsaus-orchestrator/actions/runs/48824133963/job/150120974621\nLocations:\n- packages/engine/test/stories/follow-next-up.test.ts:155:79\n- packages/engine/test/stories/follow-next-up.test.ts:116:34\nLast log lines:\n[dipo: showing the last 38 of 3,481 output lines.]\n(pass) the fallback through an office > starts only on office.infer, never at load or after a rescan [91.67ms]\n\n##[endgroup]\n\n##[group]packages/cli/src/daemon-commands.test.ts:\n(pass) dipo daemon status build commit (DIPO-198) > carries both fields in --json [0.25ms]\n(pass) dipo daemon status build commit (DIPO-198) > prints the commit and a rebuild line for an office behind [0.13ms]\n(pass) dipo daemon status build commit (DIPO-198) > shows the scan sessions apart from the running stories (DIPO-446) [0.09ms]\n(pass) dipo daemon status build commit (DIPO-198) > prints the running stories summed over the loaded offices (DIPO-125, DIPO-446) [0.08ms]\n(pass) dipo daemon status build commit (DIPO-198) > prints neither line when run from source [0.08ms]\n(pass) dipo daemon log-level and resume-starts > prints a client error's code [0.21ms]\n(pass) dipo daemon log-level and resume-starts > sends daemon.resumeStarts and prints the state [0.27ms]\n(pass) dipo daemon log-level and resume-starts > says when the level did not change [0.17ms]\n(pass) dipo daemon log-level and resume-starts > gives up when no reply arrives within the deadline [0.16ms]\n(pass) dipo daemon log-level and resume-starts > names dipo daemon start and exits non-zero when no daemon is running [0.15ms]\n(pass) dipo daemon log-level and resume-starts > prints an engine error's code and message and exits 1 [0.10ms]\n(pass) dipo daemon log-level and resume-starts > names the restart for a daemon of another version (0005) [0.12ms]\n(pass) dipo daemon log-level and resume-starts > sends daemon.setLogLevel and prints the new level [0.12ms]\n(pass) dipo daemon log-level and resume-starts > rejects a missing or unknown level and extra arguments without connecting [0.16ms]\n\n##[endgroup]\n\n1 tests skipped:\n(skip) dipo daemon lifecycle on the compiled binary > starts, reports, restarts and stops the daemon, and autostarts it for a command\n\n\n2 tests failed:\n(fail) next up follows the base through the index (DIPO-623) > never offers a story the index still lists as waiting on a dependency, after any fetch [128.81ms]\n(fail) next up follows the base through the index (DIPO-623) > offers a story whose dependency a fetch outside the poll made Done, and starts it on its first confirm [114.82ms]\n\n --seed=1810145630\n 2507 pass\n 1 skip\n 2 fail\n 15662 expect() calls\nRan 2510 tests across 218 files. [207.66s]\nerror: script \"test\" exited with code 1\n##[error]Process completed with exit code 1.\nBudget: 127 turns used, 73 left; 28 minutes used, 62 left; 304,745 tokens used, 495,255 left."
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every fetch that moves _base is followed by one index pass, through one mechanism for every fetch path
- [x] #2 Next up and work.run agree after any fetch: a story whose dependency dipo just merged starts on its first confirm, and a planning edit of a story the lane just filed is accepted
- [x] #3 Failed operations' stories and claimed stories read as before, a confirm waits for a pass under way, and a failing pass logs one warning
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-11 16:34 UTC: verify-failing
- Detail: required checks were red on 2 pushed heads (the CI cap is 2). Required check ci-ok failed on the pushed head.
- Run: run_01M9JWNXJ30AEHZNEFWRTQKT75
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 2 of 2
- Review rounds: 2, failed 1 of 3
- Budget used: 304,745 of 800,000 tokens; 127 of 200 turns; 29 of 90 minutes
- Last good commit: d4592b0c59fbe26f749d59598743031d4ae78d68
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 16:21 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 304,745 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
