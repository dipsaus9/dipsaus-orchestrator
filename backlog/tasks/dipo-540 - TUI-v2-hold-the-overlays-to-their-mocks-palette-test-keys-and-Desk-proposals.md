---
id: DIPO-540
title: >-
  TUI v2: hold the overlays to their mocks: palette, test, keys and Desk
  proposals
status: Refined
assignee: []
created_date: '2026-11-30 15:41'
updated_date: '2026-11-30 15:41'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-6
dependencies: []
references:
  - docs/design/tui-v2/screens/09-palette.txt
  - docs/design/tui-v2/screens/10-test-overlay.txt
  - docs/design/tui-v2/screens/13-keys-overlay.txt
  - docs/design/tui-v2/screens/14-desk-proposals.txt
  - packages/tui/test/support/mock-screens.ts
priority: medium
type: feature
ordinal: 498000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the overlays to match their mocks cell for cell, so that what I see is what was designed and no screen is left without an owner.

Why (2026-11-30, maintainer): DIPO-535 found 4 KNOWN_GAPS entries in packages/tui/test/support/mock-screens.ts for these screens whose stories are Done (DIPO-520, DIPO-526, DIPO-530, DIPO-532), so no open story owned them. This story owns them: 09-palette.txt, 10-test-overlay.txt, 13-keys-overlay.txt, 14-desk-proposals.txt in docs/design/tui-v2/screens/.

Change: for every caption of these files, the TUI draws the mock cell for cell (character, role, bold, underline, focus background) and a test holds it with expectScreen; the KNOWN_GAPS entry of each caption is removed. The mocks win over the code (DIPO-520); where a mock is wrong, the story changes the mock in the same PR and says so in the PR. A run short of budget hands what passes and leaves the rest of its entries named on this story (DIPO-534).

```dipo
branch: "DIPO-540/tui-v2-overlays-to-mocks"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) every caption of 09-palette.txt, 10-test-overlay.txt, 13-keys-overlay.txt, 14-desk-proposals.txt passes expectScreen"
    - kind: "automated"
      check: "(unit) mock-screens.test.ts: the guard passes with no KNOWN_GAPS entry left for these files"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every caption of 09-palette.txt, 10-test-overlay.txt, 13-keys-overlay.txt, 14-desk-proposals.txt passes expectScreen
- [ ] #2 No KNOWN_GAPS entry is left for these files
- [ ] #3 A mock found wrong is changed in the same PR and named in the PR
<!-- AC:END -->
