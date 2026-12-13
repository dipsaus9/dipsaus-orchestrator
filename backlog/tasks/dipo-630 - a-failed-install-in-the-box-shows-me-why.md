---
id: DIPO-630
title: a failed install in the box shows me why
status: Refined
assignee: []
created_date: '2026-12-13 09:42'
updated_date: '2026-12-13 09:42'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/workers.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/log/logger.ts
priority: high
type: bug
ordinal: 583000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a story whose install fails in its box to show me the install's last output lines, so that I can see why without changing the log level and running it again.

Why (2026-12-13, maintainer, field test of a new office): TALK-8 stopped before its worker started, twice, with `the install (pnpm install --frozen-lockfile) exited 1 in the box`. That reason is all the chat and the notice show, and the log's `output` field says `[debug only]`. Neither the maintainer nor the assistant could tell what failed; the guess (a browser download refused by the box) stayed a guess.

In the code: packages/engine/src/box/workers.ts logs `the install in the box failed` with `output: result.output`, which the logger hides below debug (`DEBUG_ONLY`, packages/engine/src/log/logger.ts). packages/engine/src/run/launch.ts `fail` passes only the reason on to the claim's notice.

Change:

- When the install in a story box (or a check box) fails, the launch's notice carries the last 20 lines of the install's output, secret-redacted (`redactSecretText`) and cleaned of terminal control characters, after the reason.
- The warn log line keeps `output` at debug only; the notice is the one place the maintainer reads it.

Not in this story: a retry policy, and output of other box steps.

```dipo
branch: "DIPO-630/install-failure-output"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a failed install whose output has 50 lines gives a launch notice with the reason and the last 20 lines; fails on main"
    - kind: "automated"
      check: "(unit) a token-shaped value and a terminal escape sequence in the output are redacted and stripped in the notice"
    - kind: "automated"
      check: "(unit) a passing install adds nothing to any notice; the warn log line still shows output as [debug only]"
    - kind: "manual"
      check: "start a story in an office whose install command exits 1 after printing an error"
      expect: "the chat's notice for that start shows the error lines"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A failed install in a box shows its last 20 output lines in the launch's notice, after the reason
- [ ] #2 The lines are secret-redacted and cleaned of terminal control characters
- [ ] #3 The log keeps the output at debug level, and a passing install changes nothing
<!-- AC:END -->
