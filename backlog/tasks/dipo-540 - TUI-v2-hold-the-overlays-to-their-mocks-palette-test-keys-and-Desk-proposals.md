---
id: DIPO-540
title: >-
  TUI v2: hold the overlays to their mocks: palette, test, keys and Desk
  proposals
status: In Progress
assignee: []
created_date: '2026-11-30 15:41'
updated_date: '2026-12-01 06:50'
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

Why (2026-11-30, maintainer): DIPO-535 found 4 KNOWN_GAPS entries in packages/tui/test/support/mock-screens.ts for these screens whose stories are Done (DIPO-530), so no open story owned them. This story owns them: 09-palette.txt, 10-test-overlay.txt, 13-keys-overlay.txt, 14-desk-proposals.txt in docs/design/tui-v2/screens/.

Change: for every caption of these files, the TUI draws the mock cell for cell (character, role, bold, underline, focus background) and a test holds it with expectScreen; the KNOWN_GAPS entry of each caption is removed. The mocks win over the code (DIPO-520); where a mock is wrong, the story changes the mock in the same PR and says so in the PR. A run short of budget hands what passes and leaves the rest of its entries named on this story (DIPO-534).

```dipo
branch: "DIPO-540/tui-v2-overlays-to-mocks"
unknowns:
  - q: "Is 13-keys-overlay.txt the design, so the overlay lists only the keys the mock shows (t, y, n, o, enter, a disabled r; room 5 as plan; no 6 roles; no p, i, X or D), or is the code right (room 5 chat, room 6 roles, the full item key set), so the mock changes to match?"
    status: "resolved"
    answer: "The code is right; change the mock. 13-keys-overlay.txt dates from 2026-11-10, before 5 became Chat (DIPO-526), 6 Roles (DIPO-473) and the i, p, X and D item keys. Redraw the mock from the key registry (keys.ts): 5 chat, 6 roles, and every item key the daemon offers for the mock's MERGE item. Grow the box and the screen height if the rows need it. Name the mock change in the PR (criterion 3)."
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-11-30 19:53 UTC: ambiguous-spec
- Detail: Is 13-keys-overlay.txt the design, so the overlay lists only the keys the mock shows (t, y, n, o, enter, a disabled r; room 5 as plan; no 6 roles; no p, i, X or D), or is the code right (room 5 chat,…
- Run: run_01M8Q067JXJTPFRB8ZV2EJSKCZ
- Criteria met: 0 of 3 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 91,103 of 300,000 tokens; 20 of 90 turns; 1 of 45 minutes
- Last good commit: d7c52469ca9376ee37c8c466172ab3164b1d9994

Resumed 2026-12-01 06:50 UTC; grants: none; note: The code is right; change the mock. 13-keys-overlay.txt dates from 2026-11-10, before 5 became Chat (DIPO-526), 6 Roles (DIPO-473) and the i, p, X and D item keys. Redraw the mock from the key regist…
<!-- SECTION:NOTES:END -->
