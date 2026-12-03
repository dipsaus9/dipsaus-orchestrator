---
id: DIPO-576
title: An idle chat no longer blocks dipo update
status: Done
assignee: []
created_date: '2026-12-03 08:44'
updated_date: '2026-12-03 12:25'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/create/update-service.ts
  - packages/engine/src/update/self-update.ts
  - packages/engine/src/overview/summary.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/update/self-update.test.ts
  - packages/cli/src/update-command.test.ts
modified_files:
  - packages/engine/src/create/steps.ts
  - packages/engine/src/create/update-service.ts
  - packages/engine/src/overview/summary.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/run-state/places.test.ts
  - packages/engine/test/run/chat.test.ts
  - packages/engine/test/update/self-update.test.ts
priority: medium
type: bug
ordinal: 533000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a dipo update to go through while the office chat is open but not answering, so that I do not have to end a thread first to update dipo.

Why (2026-12-02, maintainer): `dipo update` refused with "not while anything runs: 1 session" while the chat sat idle, and went through only after `/end`. The busy check in packages/engine/src/update/self-update.ts counts `running().sessions`, which packages/engine/src/create/update-service.ts takes from sessionRunCount (packages/engine/src/overview/summary.ts): every active run of kind session, and an open chat thread is one whether it answers or waits. An idle thread loses nothing on a restart: at daemon stop its model session ends `daemon-stopped` and the thread continues by handover (packages/engine/src/run/planning-session.ts).

Change:

- The update's busy check leaves out only a planning session (a chat thread) in state `waiting` (PlanningState in packages/contract/src/work.ts) whose thread is not closing. A planning session in `starting` or `working`, one whose thread closes, and every other run of kind session (the scan and audit sessions, packages/engine/src/run/session-run.ts and packages/engine/src/run/audit-session.ts) still count.
- The state lives in the planning-session service's memory, not in the runs rows: `running` in update-service.ts asks that service which of its session runs wait, and leaves those out.
- An answering chat still refuses the update with the same message. The count the desk and the overview show (summary.ts) does not change.
- After the update's restart the idle thread continues by handover, as after any daemon stop.

```dipo
branch: "DIPO-576/idle-chat-allows-update"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the update's running count is 0 sessions for a chat thread that waits, and 1 for a thread that starts, answers or closes, and 1 for a scan or audit session"
    - kind: "automated"
      check: "(unit) self-update refuses with \"not while anything runs: 1 session\" while a chat answers, and starts while the chat waits"
    - kind: "manual"
      check: "open the chat, let it answer once, wait until it is idle, then run dipo update --yes"
      expect: "the update goes through, and after the restart the chat continues the same thread"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 dipo update goes through while the office chat has an open thread that waits for the maintainer
- [x] #2 dipo update still refuses with "not while anything runs: N session" while a chat thread starts, answers or closes, and while a scan or audit session runs
- [x] #3 the session count the desk and the overview show is unchanged
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-03 12:25 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 59,040 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
