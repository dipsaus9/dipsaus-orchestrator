---
id: DIPO-630
title: a failed install in the box shows me why
status: Done
assignee: []
created_date: '2026-12-13 09:42'
updated_date: '2026-12-13 10:34'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/workers.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/worktree/claim.ts
  - packages/engine/src/box/verify.ts
  - packages/engine/src/log/logger.ts
modified_files:
  - packages/engine/src/box/lifetime.ts
  - packages/engine/src/box/verify.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/worktree/claim.ts
  - packages/engine/test/box/lifetime.test.ts
  - packages/engine/test/box/output-block.test.ts
  - packages/engine/test/box/workers.test.ts
  - packages/engine/test/worktree/claim.test.ts
priority: high
type: bug
ordinal: 583000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a story whose install fails in its box to show me the install's last output lines, so that I can see why without changing the log level and running it again.

Why (2026-12-13, maintainer, field test of a new office): TALK-8 stopped before its worker started, twice, with `the install (pnpm install --frozen-lockfile) exited 1 in the box`. That reason is all the chat and the notice show, and the log's `output` field says `[debug only]`. Neither the maintainer nor the assistant could tell what failed; the guess (a browser download refused by the box) stayed a guess.

In the code: packages/engine/src/box/workers.ts logs `the install in the box failed` with `output: result.output`, which the logger hides below debug (`DEBUG_ONLY`, packages/engine/src/log/logger.ts). packages/engine/src/run/launch.ts `fail` returns only the one-line reason, which the claim's setup-failed notice shows (packages/engine/src/worktree/claim.ts, `CLAIM_NOTICES.setupFailed`). This is a deliberate barrier: packages/engine/src/box/verify.ts says the reason holds "never the box's output", which is kept for the daemon's log only, because box output is untrusted text (0008). `result.output` already holds the cleaned tail of the output, at most 2000 characters.

Change:

- When the install in a story box fails, the claim's setup-failed notice carries the last 20 lines of the install's output after its one-line text, secret-redacted (`redactSecretText`) and cleaned by the existing `cleanText` (no second cleaner, 0001), inside a fenced block marked as the box's output, so it can never pass as dipo's own text, also for the chat assistant that reads notices.
- The comment in verify.ts is rewritten to say where box output may now appear and how.
- The warn log line keeps `output` at debug only; the notice is the one place the maintainer reads it.

Not in this story: a check box's install failure (check-box.ts has its own reason path), a retry policy, and output of other box steps.

```dipo
branch: "DIPO-630/install-failure-output"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a failed install whose output has 50 lines gives a launch notice with the reason and the last 20 lines; fails on main"
    - kind: "automated"
      check: "(unit) a token-shaped value is redacted and a terminal escape sequence stripped in the notice; output that imitates a dipo line or closes the fence stays inside the fenced block"
    - kind: "automated"
      check: "(unit) a passing install adds nothing to any notice; the warn log line still shows output as [debug only]"
    - kind: "manual"
      check: "start a story in an office whose install command exits 1 after printing an error"
      expect: "the chat's notice for that start shows the error lines"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A failed install in a story box shows its last 20 output lines in the claim's setup-failed notice, after its one-line text
- [x] #2 The lines are secret-redacted, cleaned by the existing cleaner and fenced as the box's untrusted output; verify.ts's comment says so
- [x] #3 The log keeps the output at debug level, and a passing install changes nothing
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 10:34 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 86,232 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
