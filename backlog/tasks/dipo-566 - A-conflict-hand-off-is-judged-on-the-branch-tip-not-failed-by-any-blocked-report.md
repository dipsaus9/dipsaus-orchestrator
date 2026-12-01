---
id: DIPO-566
title: >-
  A conflict hand-off is judged on the branch tip, not failed by any blocked
  report
status: Done
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 21:58'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-1
dependencies:
  - DIPO-567
references:
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/run/control.ts
  - packages/engine/test/run/conflicts.test.ts
  - docs/decisions/0020-park-and-resume.md
  - docs/decisions/0008-worker-adapter.md
modified_files:
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0020-park-and-resume.md
  - packages/engine/src/run/blocked-park.ts
  - packages/engine/src/run/conflicts.ts
  - packages/engine/src/run/control-turns.ts
  - packages/engine/src/run/control.ts
  - packages/engine/src/run/outcome-exits.ts
  - packages/engine/src/run/verify-commit.ts
  - packages/engine/test/run/conflicts.ci.test.ts
  - packages/engine/test/run/verify-in-box.test.ts
  - packages/engine/test/run/wrap-up.test.ts
priority: high
type: feature
ordinal: 523000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a merge conflict the worker already resolved to count as resolved, so that a story never parks on the conflict cap with markers that are not there.

Why (2026-12-01, maintainer): DIPO-535 parked `conflict`: `2 conflict hand-offs failed (the conflict cap is 2); conflict markers or unresolved paths remain in mock-screens.ts` twenty seconds after the worker's commit resolved them (the tip held no markers). A hand-off is resolved only in StoryConflicts.atDone after a done report passes unresolvedAt (packages/engine/src/run/conflicts.ts); blockedHandOff fails an open hand-off on any blocked report without looking at the tip (packages/engine/src/run/control.ts calls it for every blocked report), and the park text lists recordedConflictPaths, every path ever conflicted. (Counting itself is per run and counts only failures.) The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- On a blocked report while a hand-off is open, the builder of DIPO-567 first judges the hand-off on the branch tip with the done check's unresolvedAt, after the turn's parts are taken: the report goes through the run's turn queue instead of parking in the same tick, which ADRs 0020 and 0008 (a blocked report parks at once) are rewritten to allow, with a Replaced line each. Nothing unresolved: the hand-off is resolved and the report parks as a blocked report would. Only a tip that still holds markers or unchanged binary conflicts fails it.
- The cap park names the paths unresolved at the tip, not recordedConflictPaths. One resolve check serves done and blocked; the rule that any blocked report fails an open hand-off is removed.

```dipo
branch: "DIPO-566/conflict-handoff-on-tip"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a blocked report after the tip resolved the conflict resolves the hand-off and parks as a blocked report would"
    - kind: "automated"
      check: "(unit) a blocked report with markers on the tip fails the open hand-off"
    - kind: "automated"
      check: "(unit) the cap park names only paths unresolved at the tip"
    - kind: "automated"
      check: "(unit) a blocked report while a part is still being taken judges the hand-off on the tip after that part"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An open hand-off is judged on the branch tip after the turn's parts, for blocked and done reports alike
- [x] #2 A conflict resolved on the tip never fails its hand-off
- [x] #3 The cap park names only the paths still unresolved at the tip, and ADRs 0020 and 0008 describe the judged blocked report
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 21:58 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 108,198 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
