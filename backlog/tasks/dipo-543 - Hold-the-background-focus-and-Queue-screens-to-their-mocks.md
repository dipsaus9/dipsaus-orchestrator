---
id: DIPO-543
title: 'Hold the background, focus and Queue screens to their mocks'
status: Done
assignee: []
created_date: '2026-11-30 15:41'
updated_date: '2026-12-01 08:19'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-6
dependencies: []
references:
  - docs/design/chat-and-activity/screens/03-floor-background.txt
  - docs/design/chat-and-activity/screens/04-background-detail.txt
  - docs/design/chat-and-activity/screens/06-desk-jump-and-line.txt
  - docs/design/chat-and-activity/screens/10-queue-now.txt
  - docs/design/chat-and-activity/screens/11-queue-plan.txt
  - packages/tui/test/support/mock-screens.ts
modified_files:
  - docs/design/chat-and-activity/screens/03-floor-background.txt
  - docs/design/chat-and-activity/screens/04-background-detail.txt
  - docs/design/chat-and-activity/screens/06-desk-jump-and-line.txt
  - docs/design/chat-and-activity/screens/10-queue-now.txt
  - docs/design/chat-and-activity/screens/11-queue-plan.txt
  - docs/design/chat-and-activity/spec.md
  - packages/tui/src/chat-context.ts
  - packages/tui/src/focus.test.tsx
  - packages/tui/src/footer.ts
  - packages/tui/src/home.tsx
  - packages/tui/src/keys.ts
  - packages/tui/src/overview.test.tsx
  - packages/tui/src/screen.tsx
  - packages/tui/src/ticker.ts
  - packages/tui/test/support/mock-screens.ts
priority: medium
type: feature
ordinal: 501000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the background, focus and Queue screens to match their mocks cell for cell, so that what I see is what was designed and no screen is left without an owner.

Why (2026-11-30, maintainer): DIPO-535 found 5 KNOWN_GAPS entries in packages/tui/test/support/mock-screens.ts for these screens whose stories are Done (DIPO-526 and DIPO-530), so no open story owned them. This story owns them: 03-floor-background.txt, 04-background-detail.txt, 06-desk-jump-and-line.txt, 10-queue-now.txt, 11-queue-plan.txt in docs/design/chat-and-activity/screens/.

Change: for every caption of these files, the TUI draws the mock cell for cell (character, role, bold, underline, focus background) and a test holds it with expectScreen; the KNOWN_GAPS entry of each caption is removed. The mocks win over the code (DIPO-520); where a mock is wrong, the story changes the mock in the same PR and says so in the PR. A run short of budget hands what passes and leaves the rest of its entries named on this story (DIPO-534).

```dipo
branch: "DIPO-543/activity-rooms-to-mocks"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) every caption of 03-floor-background.txt, 04-background-detail.txt, 06-desk-jump-and-line.txt, 10-queue-now.txt, 11-queue-plan.txt passes expectScreen"
    - kind: "automated"
      check: "(unit) mock-screens.test.ts: the guard passes with no KNOWN_GAPS entry left for these files"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every caption of 03-floor-background.txt, 04-background-detail.txt, 06-desk-jump-and-line.txt, 10-queue-now.txt, 11-queue-plan.txt passes expectScreen
- [x] #2 No KNOWN_GAPS entry is left for these files
- [x] #3 A mock found wrong is changed in the same PR and named in the PR
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 08:19 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 198,487 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
