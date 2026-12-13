---
id: DIPO-638
title: >-
  a box token check that only timed out is tried again before it holds every
  start
status: Refined
assignee: []
created_date: '2026-12-13 16:04'
updated_date: '2026-12-13 16:04'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/token-check.ts
  - packages/engine/src/box/token-hold.ts
  - packages/engine/src/run/starts-paused.ts
priority: high
type: bug
ordinal: 591000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a box token check that only timed out to be tried again before dipo holds every start, so that a busy Mac does not stop both my offices until I paste a new token.

Why (2026-12-13, field test with two offices): at 15:28 UTC TALK-7's run ended In Review and dipo checked its box for the subscription token. The check could not finish: `the box files could not be exported (box.timedOut)`, while the Mac's load average was 17 (three runs, two of them running `bun run verify`). dipo held the Claude adapter in every office: no story could start or resume (`run.refused ... the office's starts are paused`), and the hold stays until `dipo login box`, which needs the maintainer at the Keychain prompt. The maintainer was away, so both offices stopped for hours.

In the code: packages/engine/src/box/token-check.ts `tokenCheckFailure` turns any result that is not ok into a sticky hold (DIPO-271): `box.tokenFound` and a check that could not finish alike; packages/engine/src/box/token-hold.ts keeps it across restarts; `checkBoxAfterRun` runs once at the end of each box run.

Change:

- A check that could not finish because of a timeout (`box.timedOut` or a deadline) is run again, up to three times with a longer deadline and a pause between, while the box still exists; the box is kept until the check has a result. Only when every try fails does the sticky hold apply, as today.
- `box.tokenFound` holds at once and stays sticky, as today. A check that fails for any other reason than a timeout holds at once, as today.
- The hold's notice says how many tries ran and why each failed.

What the old barrier caught, and still catches: a token that reached a box's files (held at once, sticky), and a check that cannot prove the box is clean (held after the retries, sticky). The retry must not let a run start between tries: the box's own run has ended, and starts stay refused while a check is still trying.

```dipo
branch: "DIPO-638/token-check-retry"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) an export that times out once and then passes holds nothing and starts stay refused only while it tries; fails on main"
    - kind: "automated"
      check: "(unit) an export that times out on every try holds, sticky, with the tries in the notice; a token found holds at once; another failure holds at once"
    - kind: "automated"
      check: "(box) fail closed against a real box: a box with the token in its files holds at once; a box whose export is made to time out three times holds"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A token check that timed out is tried again, up to three times with a longer deadline, before the sticky hold applies, and no start runs while it tries
- [ ] #2 A token found, or a check failure that is not a timeout, holds at once and stays sticky as today, each with a test
- [ ] #3 The hold's notice names the tries and why each failed
<!-- AC:END -->
