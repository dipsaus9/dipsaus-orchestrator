---
id: DIPO-532
title: >-
  Queue: a now view of what can start and a plan view of every open story by
  milestone
status: Done
assignee: []
created_date: '2026-11-28 14:11'
updated_date: '2026-11-30 11:02'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies:
  - DIPO-520
references:
  - packages/tui/src/queue.tsx
  - packages/tui/src/keys.ts
  - packages/contract/src/office.ts
  - packages/engine/src/overview/chain.ts
  - docs/design/chat-and-activity/screens/10-queue-now.txt
  - docs/design/chat-and-activity/screens/11-queue-plan.txt
  - docs/design/chat-and-activity/spec.md
  - docs/design/chat-and-activity/keymap-additions.json
  - docs/design/tui-v2/screens/05-queue.txt
modified_files:
  - docs/design/chat-and-activity/spec.md
  - docs/design/tui-v2/keymap.json
  - docs/design/tui-v2/screens/05-queue.txt
  - packages/cli/src/tui-command.ts
  - packages/contract/schema/reads.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.test.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/backlog/milestone-files.ts
  - packages/engine/src/db/migrations/0017-story-milestone.ts
  - packages/engine/src/db/migrations/0018-story-pickup.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/features.ts
  - packages/engine/src/overview/feature.ts
  - packages/engine/src/overview/milestones.ts
  - packages/engine/src/stories/apply.ts
  - packages/engine/src/stories/read.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/overview/milestones.test.ts
  - packages/engine/test/records/retro.test.ts
  - packages/tui/src/app.test.tsx
  - packages/tui/src/app.tsx
  - packages/tui/src/chain.test.ts
  - packages/tui/src/chain.ts
  - packages/tui/src/desk.test.tsx
  - packages/tui/src/detail.test.tsx
  - packages/tui/src/footer.test.ts
  - packages/tui/src/footer.ts
  - packages/tui/src/frame-fill.test.tsx
  - packages/tui/src/home.tsx
  - packages/tui/src/index.ts
  - packages/tui/src/keys.ts
  - packages/tui/src/live.test.tsx
  - packages/tui/src/milestones.ts
  - packages/tui/src/overview.test.tsx
  - packages/tui/src/queue-view.ts
  - packages/tui/src/queue-views.test.tsx
  - packages/tui/src/queue.test.tsx
  - packages/tui/src/queue.tsx
  - packages/tui/src/run.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/views.tsx
  - packages/tui/test/support/fake-session.ts
  - packages/tui/test/support/mock-screens.test.ts
  - packages/tui/test/support/mock-screens.ts
  - packages/tui/test/support/setup.tsx
priority: high
type: feature
ordinal: 493000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the Queue to show me at once what can start now, and on a second view every open story by milestone with its progress and what blocks it, so that I can pick the next story quickly and plan the milestones from the same room.

P8 of chat-and-activity spec.md. The arrow keys switch `now` and `plan`, shown at the right of the rooms row like Retro's period; the Queue opens on now and remembers the choice. now (10-queue-now.txt) lists only Ready stories whose dependencies are Done, in next-up order, with the slots and one line counting what it leaves out. plan (11-queue-plan.txt) groups every story that is not Done by milestone in the backlog's order: a head with a Done bar and done/total, open stories in chain order with 05-queue.txt's row, a finished milestone folded to one line, more than four stories folded behind `+ N more`, stories without a milestone last. Enter folds a head and opens a story. A milestone's preview shows its description, progress, Ready, why the rest is not Ready, the next story to act on, its chain and what blocks it. A new read office.milestones carries all of it; the TUI groups and counts nothing. The two views replace today's three-group Queue (05-queue.txt), which is marked replaced in its caption; its cell test moves to the two new mocks. keymap.json gains queueView and milestoneFold from keymap-additions.json.

```dipo
branch: "DIPO-532/queue-now-and-plan"
unknowns:
  - q: "Should the Queue keep today's three-group view (05-queue.txt) as a third view, or does plan replace it?"
    status: "resolved"
    answer: "plan replaces it: two views only. 05-queue.txt is marked replaced by 10-queue-now.txt and 11-queue-plan.txt, and its expectScreen test moves to them (maintainer, 2026-11-28)."
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) 10-queue-now.txt and 11-queue-plan.txt pass expectScreen whole"
    - kind: "automated"
      check: "(unit) office.milestones returns each milestone's counts, open stories in chain order and its chain"
    - kind: "automated"
      check: "(unit) now lists a Ready story with a dependency not Done under neither CAN START NOW nor the count of Ready"
    - kind: "automated"
      check: "(unit) the arrow keys switch the view and the choice survives a restart"
    - kind: "automated"
      check: "(unit) Enter on a milestone head folds and unfolds it, and a milestone with more than four open stories folds the rest"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The arrow keys switch the Queue between now and plan, shown on the rooms row; the choice is remembered
- [x] #2 now lists only stories that can start, in next-up order, with the slots and a count of what it leaves out
- [x] #3 plan groups every open story by milestone in the backlog's order with a progress bar, chain order and folding
- [x] #4 A milestone's preview shows description, progress, Ready, why the rest waits, the next story, its chain and blocker
- [x] #5 The engine's new read office.milestones carries every number and order the views show
- [x] #6 Both screens pass expectScreen and keymap.json carries the two new keys
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-11-30 10:37 UTC: worker-failed
- Detail: dipo could not take the box's work as a part before merging main into the story branch, so it merged nothing and the box keeps its files: container list --all failed: Error: failed to list containers…
- Run: run_01M8NYEBFE9SCGCZVHW2S5FYCP
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 1 of 5; CI attempts: 0 of 2
- Review rounds: 1, failed 1 of 3
- Budget used: 505,804 of 800,000 tokens; 174 of 200 turns; 25 of 90 minutes
- Last good commit: d3c35f10308212abfb5126ec71191d83e9858e5e

Resumed 2026-11-30 10:37 UTC; grants: none; note: dipo could not take the box's work as a part before merging main into the story branch, so it merged nothing and the box keeps its files: container list --all failed: Error: failed to list containers…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-30 11:02 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 567,555 of 800,000 tokens
- Runs: 1; resumes: 1
- Parks: 1
  - 2026-11-30 10:37 UTC worker-failed: dipo could not take the box's work as a part before merging main into the story branch, so it merged nothing and the box keeps its files: container list --all failed: Error: failed to list containers…
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
