---
id: DIPO-540
title: >-
  TUI v2: hold the overlays to their mocks: palette, test, keys and Desk
  proposals
status: Done
assignee: []
created_date: '2026-11-30 15:41'
updated_date: '2026-12-01 09:15'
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
modified_files:
  - docs/design/tui-v2/screens/09-palette.txt
  - docs/design/tui-v2/screens/10-test-overlay.txt
  - docs/design/tui-v2/screens/13-keys-overlay.txt
  - docs/design/tui-v2/screens/14-desk-proposals.txt
  - packages/tui/src/overlays-mocks.test.tsx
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
  - q: "Two of the four overlays are held to their mocks cell for cell. 13-keys-overlay.txt was redrawn from the key registry as the maintainer directed: the 5 key shows chat, the 6 key shows roles, and the MERGE item shows every item key the daemon offers (answer, approve, reject, idea, start again disabled, test, park, drop, discard). The screen grew from 22 to 24 rows so the box fits. 10-test-overlay.txt was redrawn from the rendered test overlay: the NEEDS YOU heading, the chat line, the shell line, steps 1 and 2 ticked with focus on step 3, and the screen footer. Both mocks have a notes line. The new test file packages/tui/src/overlays-mocks.test.tsx holds both with expectScreen, and their KNOWN_GAPS entries are gone. The guard test and the new test pass (14 tests across the two files), and oxfmt and oxlint are clean on the changed files. I did not run the full bun run verify. Not done: 09-palette.txt and 14-desk-proposals.txt. The palette mock is a Floor with DIPO-447 and DIPO-446 and labels the code does not draw (Expand stream, Parallel slots, Open offices with O). The Desk proposals mock needs a full desk scene with SETUP, PROPOSALS and the proposed-story preview. Both are a larger fixture or code job than this session had budget for, so both KNOWN_GAPS entries stay, owned by DIPO-540 until they are done."
    status: "resolved"
    answer: "Same rule as the keys overlay: 09-palette.txt predates the code, so the code is right. Redraw the mock from what the palette lists for a Floor run item (drop Expand stream and Parallel slots; keep the layout, sections, fuzzy underline and footer) and name the change in the PR. 14-desk-proposals.txt: build a Desk fixture with SETUP, PROPOSALS and the proposed-story preview the code already draws; where the drawn Desk and the mock differ in labels, the code wins and the mock changes. If budget runs short again, open the PR with what passes and leave only the remaining entry owned by DIPO-540."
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
- [x] #1 Every caption of 09-palette.txt, 10-test-overlay.txt, 13-keys-overlay.txt, 14-desk-proposals.txt passes expectScreen
- [x] #2 No KNOWN_GAPS entry is left for these files
- [x] #3 A mock found wrong is changed in the same PR and named in the PR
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

Parked 2026-12-01 06:57 UTC: ambiguous-spec
- Detail: Two of the four overlays are held to their mocks cell for cell. 13-keys-overlay.txt was redrawn from the key registry as the maintainer directed: the 5 key shows chat, the 6 key shows roles, and the…
- Run: run_01M8Q067JXJTPFRB8ZV2EJSKCZ
- Criteria met: 1 of 3 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 217,934 of 300,000 tokens; 52 of 90 turns; 5 of 45 minutes
- Last good commit: 2724c52fe1b327477d7733ff08acfb87df469b7b

Resumed 2026-12-01 08:47 UTC; grants: budget +200,000 tokens, +60 turns, +30 minutes; note: Same rule as the keys overlay: 09-palette.txt predates the code, so the code is right. Redraw the mock from what the palette lists for a Floor run item (drop Expand stream and Parallel slots; keep th…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 09:15 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 327,715 of 500,000 tokens
- Runs: 1; resumes: 2
- Parks: 2
  - 2026-11-30 19:53 UTC ambiguous-spec: Is 13-keys-overlay.txt the design, so the overlay lists only the keys the mock shows (t, y, n, o, enter, a disabled r; room 5 as plan; no 6 roles; no p, i, X or D), or is the code right (room 5 chat,…
  - 2026-12-01 06:57 UTC ambiguous-spec: Two of the four overlays are held to their mocks cell for cell. 13-keys-overlay.txt was redrawn from the key registry as the maintainer directed: the 5 key shows chat, the 6 key shows roles, and the…
- Grants: 1
  - 2026-12-01 08:47 UTC budget +200,000 tokens, +60 turns, +30 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 4
<!-- SECTION:FINAL_SUMMARY:END -->
