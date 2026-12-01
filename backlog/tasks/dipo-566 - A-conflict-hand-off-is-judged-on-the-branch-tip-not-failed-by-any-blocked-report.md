---
id: DIPO-566
title: >-
  A conflict hand-off is judged on the branch tip, not failed by any blocked
  report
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
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/run/control.ts
  - packages/engine/test/run/conflicts.test.ts
priority: high
type: feature
ordinal: 523000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a merge conflict the worker already resolved to count as resolved, so that a story never parks on the conflict cap with markers that are not there.

Why (2026-12-01, maintainer): DIPO-535 parked `conflict`: `2 conflict hand-offs failed (the conflict cap is 2); conflict markers or unresolved paths remain in mock-screens.ts` twenty seconds after the worker's commit resolved them (the tip held no markers). A hand-off is resolved only in StoryConflicts.atDone after a done report passes unresolvedAt (packages/engine/src/run/conflicts.ts); blockedHandOff fails an open hand-off on any blocked report without looking at the tip (packages/engine/src/run/control.ts calls it for every blocked report), the count runs over the run across resumes (handOffState), and the park text lists recordedConflictPaths, every path ever conflicted. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- On a blocked report while a hand-off is open, dipo first runs the done check's unresolvedAt on the branch tip after the turn's parts are taken. Nothing unresolved: the hand-off is resolved and the blocked report parks as it would have. Only a tip that still holds markers or unchanged binary conflicts fails it.
- The cap park names the paths unresolved at the tip, not recordedConflictPaths. One resolve check serves done and blocked; the rule that any blocked report fails an open hand-off is removed.

```dipo
branch: "DIPO-566/conflict-handoff-on-tip"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a blocked report after the tip resolved the conflict resolves the hand-off and parks ambiguous-spec"
    - kind: "automated"
      check: "(unit) a blocked report with markers on the tip fails the open hand-off"
    - kind: "automated"
      check: "(unit) the cap park names only paths unresolved at the tip"
    - kind: "automated"
      check: "(unit) a hand-off resolved before a resume does not count toward the conflict cap after it"
    - kind: "automated"
      check: "(unit) a blocked report while a part is still being taken judges the hand-off on the tip after that part"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An open hand-off is judged on the branch tip after the turn's parts, for blocked and done reports alike
- [ ] #2 A resolved conflict never counts toward the conflict cap, also across resumes
- [ ] #3 The cap park names only the paths still unresolved at the tip
<!-- AC:END -->
