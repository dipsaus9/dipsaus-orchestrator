---
id: DIPO-638
title: >-
  a box token check that only timed out is tried again before it holds every
  start
status: Done
assignee: []
created_date: '2026-12-13 16:04'
updated_date: '2026-12-13 19:55'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/box/token-check.ts
  - packages/engine/src/box/token-hold.ts
  - packages/engine/src/run/starts-paused.ts
  - packages/engine/src/box/port.ts
modified_files:
  - packages/engine/src/box/token-check.ts
  - packages/engine/src/box/token-hold.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/run/starts-paused.ts
  - packages/engine/test/box/real-box.box.test.ts
  - packages/engine/test/box/token-check.test.ts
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
- Before each new try, the box is stopped and started again (as `restart` does), so an export from the earlier try that is still running is ended, and each try uses a new export folder that the sweep covers. The tries fit inside the finish wait (`BOX_FINISH_WAIT_MS`) or run outside the serial finish pass.
- While it tries, the adapter is held with a non-sticky box-token pause that a passing try lifts; a daemon restart during the tries leaves the hold sticky (fail closed).
- `box.tokenFound` holds at once and stays sticky, as today. A check that fails for any other reason than a timeout holds at once, as today.
- The hold's notice says how many tries ran and why each failed.

What the old barrier caught, and still catches: a token that reached a box's files (held at once, sticky), and a check that cannot prove the box is clean (held after the retries, sticky). The retry must not let a run start between tries: the box's own run has ended, and starts stay refused while a check is still trying.

```dipo
branch: "DIPO-638/token-check-retry"
unknowns:
  - q: "Entry #3 can only run on a Mac with Apple container. Should I report it as a manual entry for you to run with DIPO_TEST_BOX=1 bun test packages/engine/test/box/real-box.box.test.ts, or do you want it run another way?"
    status: "resolved"
    answer: "I ran real-box.box.test.ts on the Mac at 140afad7c: 8 pass, 1 fail, your new DIPO-638 test, at its first step (line 1324): the clean box check returns {ok:false, code:'box.tokenCheckFailed', reason:'the box environment could not be read (exit 1, 0 characters).', timedOut:false}, so the environment step fails in that box, before any export. Your test creates the box from IMAGE with runId build-..., which is not a dipo story box; find what the environment read runs (command, user, /proc path) and why it exits 1 there: either the test needs a box like a story box (the dipo box image, started the way a run starts it), or the environment read has a bug on a plain box. Say which in the PR. Keep it fail-closed: a box whose environment cannot be read still holds. I will run the box test again when you hand in."
  - q: "Entry #3 can't be run in this story's box. The test is written: the DIPO-638 test in packages/engine/test/box/real-box.box.test.ts. It checks a box with the token in its files (held at once, sticky) and an export forced to time out three times (held sticky after 3 tries). It needs Apple `container` on the maintainer's Mac, which this Linux box lacks. When I ran it with DIPO_TEST_BOX=1 here, every real-box test failed with \"Apple container (container) could not be started\". The maintainer has said they will run it on the Mac when I hand in. They ran it before: the clean-box step failed because a plain box has no net tools for the contained environment read. I fixed the test to run the check's commands with fullPrivilege in that plain box, but I could not re-run it. Entries #1 and #2 are done and pass in token-check.test.ts. Format, lint and tsc pass."
    status: "resolved"
    answer: "Box test run on the Mac at 13d004ba5: real-box.box.test.ts 9 pass, 0 fail, your DIPO-638 test included (token in files held at once and sticky; export timed out three times held sticky after the tries). Tick entry #3 and hand in."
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
- [x] #1 A token found, or a check failure that is not a timeout, holds at once and stays sticky as today, each with a test
- [x] #2 The hold's notice names the tries and why each failed
- [x] #3 A token check that timed out is tried again, up to three times with a longer deadline, before the sticky hold applies. While it tries, the adapter is held with a non-sticky box-token pause that a passing try lifts. A daemon restart during the tries leaves the hold sticky (fail closed)
- [x] #4 A token found in the box environment holds at once, sticky, even when the file export timed out in the same check, with a test
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-13 19:27 UTC: ambiguous-spec
- Detail: Entry #3 can only run on a Mac with Apple container. Should I report it as a manual entry for you to run with DIPO_TEST_BOX=1 bun test packages/engine/test/box/real-box.box.test.ts, or do you want it…
- Run: run_01M9RDHX20G73THNJ39H0HNWGT
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 116,283 of 800,000 tokens; 40 of 200 turns; 7 of 90 minutes
- Last good commit: ec119f4da1fc23b88d1436f9737b5e4dfcc3c629

Resumed 2026-12-13 19:34 UTC; grants: none; note: I ran real-box.box.test.ts on the Mac at 140afad7c: 8 pass, 1 fail, your new DIPO-638 test, at its first step (line 1324): the clean box check returns {ok:false, code:'box.tokenCheckFailed', reason:'…

Parked 2026-12-13 19:35 UTC: ambiguous-spec
- Detail: Entry #3 can't be run in this story's box. The test is written: the DIPO-638 test in packages/engine/test/box/real-box.box.test.ts. It checks a box with the token in its files (held at once, sticky)…
- Run: run_01M9RDHX20G73THNJ39H0HNWGT
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 3 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 176,732 of 800,000 tokens; 68 of 200 turns; 9 of 90 minutes
- Last good commit: 178618d5fd00493cc20d2533743dfc7943788fd4

Resumed 2026-12-13 19:43 UTC; grants: none; note: Box test run on the Mac at 13d004ba5: real-box.box.test.ts 9 pass, 0 fail, your DIPO-638 test included (token in files held at once and sticky; export timed out three times held sticky after the trie…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 19:55 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 3; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 201,515 of 800,000 tokens
- Runs: 1; resumes: 2
- Parks: 2
  - 2026-12-13 19:27 UTC ambiguous-spec: Entry #3 can only run on a Mac with Apple container. Should I report it as a manual entry for you to run with DIPO_TEST_BOX=1 bun test packages/engine/test/box/real-box.box.test.ts, or do you want it…
  - 2026-12-13 19:35 UTC ambiguous-spec: Entry #3 can't be run in this story's box. The test is written: the DIPO-638 test in packages/engine/test/box/real-box.box.test.ts. It checks a box with the token in its files (held at once, sticky)…
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
