---
id: DIPO-589
title: >-
  The chat reads a PR's checks and a failing job's log, stored first and live on
  request
status: In Progress
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-11 09:21'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0024-office-chat.md
  - packages/engine/src/platform/host.ts
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/src/records/story-prs.ts
  - packages/engine/src/backlog/pr/records.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - .oxlintrc.json
  - test/lint-boundaries/lint-chat-tools.test.ts
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/RESULTS.md
modified_files:
  - .oxlintrc.json
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/platform/host.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/records/story-prs.ts
  - packages/engine/src/run/chat-github.ts
  - packages/engine/src/run/chat-stored-prs.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/box/mcp-endpoint.test.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/run/chat-github-tools.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - packages/engine/test/run/chat-tools.test.ts
  - test/lint-boundaries/fixtures/chat-tools-github-writes.ts
  - test/lint-boundaries/fixtures/chat-tools-read-imports.ts
  - test/lint-boundaries/lint-chat-tools.test.ts
  - tools/box-probe/RESULTS.md
  - tools/box-probe/gh-stub.sh
  - tools/box-probe/mcp-probe.sh
priority: high
type: feature
ordinal: 546000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to read a PR's checks and a failing job's log, from what dipo stored and live from GitHub when it asks, through a guard that exposes only GitHub's read calls, so that it explains a red or cancelled check without me running gh.

Why (2026-12-07, maintainer): wave 4 of ADR 0025 (accepted 2026-12-03). The chat-assistant test T3 showed the chat could not see a PR's checks or its cancelled macOS job. The maintainer answered that live GitHub is on as soon as the GitHub tools ship, after the stored view, with no later switch.

Change, as 0025 sections 1.3, 6, 7 and 9 say:

- A read-only interface `GithubReads` with only `viewPr`, `prChecks`, `failedJobLog` and `listOpenPrs`, over the engine's existing host (packages/engine/src/platform/host.ts) with fixed argv and an integer input. The `ReadContext` gains it; an oxlint boundary rule in .oxlintrc.json, proven in test/lint-boundaries/, forbids the tool module `CodeHost`, `commentPr`, `createPr`, `closePr`, `enableAutoMerge` and `rerunFailedJobs`.
- The tools `pr` (`number`, `fresh`) and `ci_log` (`number` or `story`, `check`, `lines` 1 to 60, `fresh`) of 0025 section 1.3, each added to `PLANNING_DIPO_TOOLS`: the stored view first with its age (the story PR's stored fact, the backlog PR's record or the stored log), live when `fresh` is true. The repository is the office's; a job's link is looked up in the PR's own check list, never taken from input. The missing-log reasons and a cancelled or skipped check by its bucket, as 0025 names them. PR body and logs fenced as data, cut from the front.
- Live reads cached 30 seconds by their arguments; the chat's own limiter, 12 per minute per office, apart from the engine's PR polls; a live read stops at 20 seconds and its call at 25. Errors as one scrubbed line (`github: rate limited, retry in Ns; stored view as of T follows`, `github: unauthorized`, `github: timed out`, `github: not found`) with the stored view if any. Named constants with tests.
- Decisions: 0024 lines 7, 13 and 50 (GitHub by tool) and 0025's status line. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs P11, P3 step 1 for `pr` of an office-b number, P4 steps 1 and 2 for `pr` and `ci_log`, and P6 steps 3 and 5 for the 22-second GitHub stub (U8) by hand at this story's test gate, with DIPO-580's probe script and its stub `gh` extended for them; the builder records the results in tools/box-probe/RESULTS.md. If U8 shows Claude Code waits less than 25 seconds, the live read's limit is set within the client's wait (0025).

```dipo
branch: "DIPO-589/chat-tools-github"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) pr and ci_log with a fake GithubReads return the stored view with its age, and the live view when fresh is true; a cancelled check shows its bucket and the cancelled reason; a link that is not an Actions job gives its no-log reason"
    - kind: "automated"
      check: "(unit) a second identical live read within 30 seconds makes no call; the 13th live read in a minute is rate limited with the stored view following; rate limit, unauthorized and timeout errors each show as one line; a lint fixture in the tool module that imports CodeHost fails bun run lint"
    - kind: "manual"
      check: "run DIPO-580's probe script with the stub gh, extended with P11, P3 step 1 for pr, P4 for pr and ci_log, and P6 steps 3 and 5"
      expect: "each probe prints its expected lines as matched: only gh read verbs in the stub argv log, no office-b data, no generated secret, U8 recorded"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the chat calls pr and ci_log, gets the stored view with its age first and the live view with fresh, and each missing log names its reason as 0025 says
- [x] #2 the old barrier still catches every write import of the tool module, and the new rule also forbids CodeHost and each GitHub write method, proven in test/lint-boundaries
- [x] #3 bypass forms are refused, each with a test: a repository, URL, job link or command in the input, a non-integer number, and an extra input key
- [x] #4 a fail-closed test on the real path: the handlers get only GithubReads, and the cache, the 12-per-minute limiter and the 20 and 25 second limits are named constants with tests
- [x] #5 0024's lines name the GitHub tools and the story names its probes for tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 09:07 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 6, failed 1
- Budget used: 498,699 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
