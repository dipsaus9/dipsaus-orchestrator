---
id: DIPO-564
title: >-
  A worker or reviewer host the daemon never claims is decided at its launch
  deadline
status: Done
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 18:16'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - packages/engine/src/records/worker-hosts.ts
  - packages/engine/src/run/hosts.ts
  - packages/engine/src/run/reattach.ts
  - packages/engine/src/run/review-launch.ts
  - packages/engine/src/run/reviews.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/run/resume.ts
  - packages/engine/src/run/session-run.ts
  - packages/engine/src/run/audit-session.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/host/main.ts
  - packages/engine/test/run/reattach.test.ts
  - docs/decisions/0008-worker-adapter.md
modified_files:
  - docs/decisions/0008-worker-adapter.md
  - packages/engine/src/create/compose.ts
  - packages/engine/src/ingest/ingestor.ts
  - packages/engine/src/records/worker-hosts.ts
  - packages/engine/src/run/audit-session.ts
  - packages/engine/src/run/hosts.ts
  - packages/engine/src/run/index.ts
  - packages/engine/src/run/launch.ts
  - packages/engine/src/run/outcome-exits.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/reattach.ts
  - packages/engine/src/run/resume.ts
  - packages/engine/src/run/review-launch.ts
  - packages/engine/src/run/reviews.ts
  - packages/engine/src/run/session-run.ts
  - packages/engine/test/host/pending-hosts.test.ts
  - packages/engine/test/run/audit-session.test.ts
  - packages/engine/test/run/claimed-host.ci.test.ts
  - packages/engine/test/run/failing-hosts.ts
  - packages/engine/test/run/planning-session.test.ts
  - packages/engine/test/run/planning-world.ts
  - packages/engine/test/run/reattach.test.ts
  - packages/engine/test/run/review-launch.test.ts
  - packages/engine/test/run/reviews.test.ts
  - packages/engine/test/run/session-run.test.ts
  - packages/engine/test/run/start.test.ts
priority: high
type: feature
ordinal: 521000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a review or worker session whose process the daemon never took over to end in a fresh session or a park, so that a story never sits In Review with nothing running and nothing on my Desk.

Why (2026-12-01, maintainer): DIPO-547 stood In Review for two hours with no live session, no verdict, no park and no Desk item: its reviewer's host started at 08:57:41 UTC, logged `no daemon claimed the worker host by its launch deadline; stopping` at 08:58:11 and exited 0, and nothing decided it. In a running daemon a host whose start probe fails is forgotten (launchWorkerHost and startWorkerHost in packages/engine/src/records/worker-hosts.ts drop or leave its pending row and never record the agent), review-launch.ts returns `the reviewer host did not start` and reviews.ts only warns `a reviewer session did not start; the review waits`, naming the run but not the story; a failed connect or claim only warns (packages/engine/src/run/hosts.ts). Only a daemon restart settles an unclaimed host (#settlePending and #settleOne in packages/engine/src/run/reattach.ts, the DIPO-386 test), and no test has a reviewer host. A host that was recorded and never claimed already writes exit.json when it stops itself (packages/engine/src/host/main.ts), and ingestion decides that exit; the gap is the spawn whose start probe failed, which has no row and no agent. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- A spawn whose start probe fails keeps its pending worker_hosts row, with the session's agent recorded beside it (today the agent is recorded only by recordWorkerHost), and the probe's error is logged with the run and the story. At the row's hostLaunchDeadline the running daemon settles it with reattach's #settleOne, the mechanism a restarted daemon already uses; the branch of #reattachRun that today parks `never started` is the one that now applies the crash rule, so there is no second path: its exit is ingested and decided as a crash by ADR 0008's crash row, one fresh session with a handoff, then worker-failed, for a developer and a reviewer alike (the reviewer through the crash counting in packages/engine/src/run/reviews.ts). A planning or audit session's unclaimed host ends that session as exited. No new column: a recorded host's own exit already covers the claimed case.
- The six callers of hosts.start (packages/engine/src/run/launch.ts, resume.ts, session-run.ts, review-launch.ts, audit-session.ts, planning-session.ts) stop deciding a start that failed after its pending row was written: the settlement decides, and launch.ts no longer releases the claim then. A start that fails before the row exists (the run id check or ensurePrivateDir in launchWorkerHost) is still decided by its caller as today, launch.ts releasing the claim. reviews.ts's `a reviewer session did not start` branch is narrowed to this case; its parked-meanwhile, copy-mismatch and plan-refused branches stay. Every warning about a session that did not start names the story.
- ADR 0008's launch-deadline paragraph (a pending row goes and its story parks worker-failed) is rewritten to the crash rule, with one Replaced line.

```dipo
branch: "DIPO-564/unclaimed-host-deadline"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a reviewer whose start probe fails keeps its pending row and agent, and at its deadline one fresh review session starts"
    - kind: "automated"
      check: "(unit) a second reviewer that fails the same way in the same round parks worker-failed naming the launch deadline"
    - kind: "automated"
      check: "(unit) a developer whose start probe fails gets one fresh session at its deadline, then parks worker-failed; its claim is not released"
    - kind: "automated"
      check: "(unit) a planning and an audit session whose host is never claimed end as exited"
    - kind: "automated"
      check: "(unit) a start that fails before its pending row is written is decided by its caller, and launch.ts releases the claim"
    - kind: "automated"
      check: "(integration) a claimed real host is never settled by the deadline (*.ci.test.ts)"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A spawn whose start probe fails keeps its pending row and agent and is settled at its launch deadline by the restart's own mechanism
- [x] #2 The settlement follows ADR 0008's crash rule for developers and reviewers, and ends planning and audit sessions as exited
- [x] #3 No caller of hosts.start decides a start that failed after its row was written; a start that failed before it is still its caller's; every such warning names the story
- [x] #4 ADR 0008's launch-deadline paragraph is rewritten
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 18:16 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 471,477 of 2,000,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
