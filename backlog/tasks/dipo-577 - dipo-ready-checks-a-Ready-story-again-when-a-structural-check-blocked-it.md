---
id: DIPO-577
title: dipo ready checks a Ready story again when a structural check blocked it
status: Done
assignee: []
created_date: '2026-12-03 08:44'
updated_date: '2026-12-03 12:26'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/run/planning.ts
  - packages/engine/src/backlog/pr/records.ts
  - packages/engine/src/backlog/pr/check.ts
  - packages/engine/test/run/planning-ready.test.ts
  - docs/decisions/0010-backlog-and-git-integration.md
modified_files:
  - packages/engine/src/backlog/pr/records.ts
  - packages/engine/src/backlog/store.ts
  - packages/engine/src/run/planning.ts
  - packages/engine/src/run/ready-stories.ts
  - packages/engine/src/story-store/planning.ts
  - packages/engine/src/story-store/store.ts
  - packages/engine/test/run/planning-ready-block.test.ts
  - packages/engine/test/story-store/fake.ts
priority: medium
type: bug
ordinal: 534000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo ready to check a Ready story again when dipo's structural check blocked it, so that I can free it with one command instead of moving it back to Refined in a backlog PR first.

Why (2026-12-02, maintainer): DIPO-569 and DIPO-570 were Ready but not runnable. The 0010 structural check on backlog PR #858 recorded a `ready-decision` block for both (packages/engine/src/backlog/pr/check.ts), because #857 had changed their references after the `dipo ready` gate decision, so no passing decision covered the content that became Ready. `work.run` skipped them as notRunnable (packages/engine/src/backlog/pr/records.ts backlogCheckBlocked). `dipo ready` refused ("only a Refined story is set Ready", packages/engine/src/run/planning.ts), and a block clears only when a later backlog PR that touches the story merges with a passing check. The way out was PR #875 (back to Refined) and `dipo ready` again.

Change:

- `dipo ready <ID>` on a Ready story that an open `ready-decision` block holds runs the Ready gate on the story's task as the base holds it, not the lane's pending view. When it passes, dipo stores the decision for that content and clears each of the story's block rows whose failures are all `ready-decision`, so the story is runnable again when no other row holds it. A row is one backlog PR's failures for the story (packages/engine/src/backlog/pr/records.ts blockStories), and a row that also names another rule stays. No backlog PR is needed: the content on the base does not change, and the block's cause, a Ready content no passing decision covers, is gone.
- When the gate fails, nothing changes and the answer names the failing rules.
- A Ready story with no open block is refused as today. A block row with another rule is not cleared this way.
- While an open backlog PR or a pending lane operation touches the story, it is refused and the answer says which; the check runs once that settled.

```dipo
branch: "DIPO-577/ready-recheck-blocked"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) dipo ready on a Ready story with an open ready-decision block whose content passes the gate stores the decision, clears the block, and the story is no longer notRunnable"
    - kind: "automated"
      check: "(unit) dipo ready on such a story whose content fails the gate keeps the block and names the failing rules; a block row that mixes ready-decision and transition stays; a Ready story with no block is refused as today; an open backlog PR or pending lane operation on the story refuses it"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 dipo ready on a Ready story held by an open ready-decision block runs the Ready gate on its task as the base holds it and, when it passes, stores the decision and clears the block rows whose failures are all ready-decision
- [x] #2 when the gate fails the block stays and dipo ready names the failing rules; a block row that also names another rule stays
- [x] #3 a Ready story without an open ready-decision block is refused as before, and so is one an open backlog PR or a pending lane operation touches
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-03 12:26 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 67,559 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
