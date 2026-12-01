---
id: DIPO-564
title: >-
  A worker or reviewer host the daemon never claims is decided at its launch
  deadline
status: Refined
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 15:14'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - packages/engine/src/records/worker-hosts.ts
  - packages/engine/src/run/hosts.ts
  - packages/engine/src/run/reattach.ts
  - packages/engine/src/run/review-launch.ts
  - packages/engine/src/run/reviews.ts
  - packages/engine/test/run/reattach.test.ts
priority: high
type: feature
ordinal: 521000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a review or worker session whose process the daemon never took over to end in a fresh session or a park, so that a story never sits In Review with nothing running and nothing on my Desk.

Why (2026-12-01, maintainer): DIPO-547 stood In Review for two hours with no live session, no verdict, no park and no Desk item: its reviewer's host started at 08:57:41 UTC, logged `no daemon claimed the worker host by its launch deadline; stopping` at 08:58:11 and exited 0, and nothing decided it. In a running daemon a host whose start probe fails is forgotten (launchWorkerHost and startWorkerHost in packages/engine/src/records/worker-hosts.ts drop or leave its pending row and never record the agent), review-launch.ts returns `the reviewer host did not start` and reviews.ts only warns `a reviewer session did not start; the review waits`, naming the run but not the story; a failed connect or claim only warns (packages/engine/src/run/hosts.ts). Only a daemon restart settles an unclaimed host (#settlePending in packages/engine/src/run/reattach.ts, the DIPO-386 test), and no test has a reviewer host. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- One deadline mechanism for running and restarted daemons: every spawn keeps its worker_hosts row, arms a watch at its hostLaunchDeadline, and a claim stamps the row claimed. At the deadline an unclaimed row has its exit and event lines ingested and its exit decided as a crash: a reviewer gets one fresh session, then the story parks worker-failed naming the launch deadline; a developer parks worker-failed. A spawn whose probe failed keeps its pending row for the watch.
- This replaces reattach's own pending wait and the warn-only branches of hosts.ts, reviews.ts and review-launch.ts. Every warning about a session that did not start names the story as well as the run.

```dipo
branch: "DIPO-564/unclaimed-host-deadline"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a reviewer host the running daemon never claims by its launch deadline has its exit decided, and one fresh review session starts"
    - kind: "automated"
      check: "(unit) a second unclaimed reviewer in the same round parks worker-failed naming the launch deadline"
    - kind: "automated"
      check: "(unit) a host whose probe fails right after its spawn keeps its pending row and is settled at its deadline"
    - kind: "automated"
      check: "(unit) a developer host the running daemon never claims parks worker-failed at its deadline, and a restarted daemon settles a pending row the same way"
    - kind: "automated"
      check: "(integration) a claimed real host is never settled by the deadline watch (*.ci.test.ts)"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A worker or reviewer host the daemon never claims is decided at its launch deadline, in a running and in a restarted daemon alike
- [ ] #2 An unclaimed reviewer gets one fresh session, then the story parks worker-failed; an unclaimed developer parks worker-failed
- [ ] #3 Warnings about a session that did not start name the story
<!-- AC:END -->
