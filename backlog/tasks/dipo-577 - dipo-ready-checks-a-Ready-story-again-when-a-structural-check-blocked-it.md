---
id: DIPO-577
title: dipo ready checks a Ready story again when a structural check blocked it
status: Refined
assignee: []
created_date: '2026-12-03 08:44'
updated_date: '2026-12-03 08:45'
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
priority: medium
type: bug
ordinal: 534000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo ready to check a Ready story again when dipo's structural check blocked it, so that I can free it with one command instead of moving it back to Refined in a backlog PR first.

Why (2026-12-02, maintainer): DIPO-569 and DIPO-570 were Ready but not runnable. The 0010 structural check on backlog PR #858 recorded a `ready-decision` block for both (packages/engine/src/backlog/pr/check.ts), because #857 had changed their references after the `dipo ready` gate decision, so no passing decision covered the content that became Ready. `work.run` skipped them as notRunnable (packages/engine/src/backlog/pr/records.ts backlogCheckBlocked). `dipo ready` refused ("only a Refined story is set Ready", packages/engine/src/run/planning.ts), and a block clears only when a later backlog PR that touches the story merges with a passing check. The way out was PR #875 (back to Refined) and `dipo ready` again.

Change:

- `dipo ready <ID>` on a Ready story that an open `ready-decision` block holds runs the Ready gate on the story's content on the base. When it passes, dipo stores the decision for that content and clears the story's `ready-decision` blocks, so the story is runnable again. No backlog PR is needed: the content on the base does not change, and the block's cause, a Ready content no passing decision covers, is gone.
- When the gate fails, nothing changes and the answer names the failing rules.
- A Ready story with no open block is refused as today. A block of another rule is not cleared this way.

```dipo
branch: "DIPO-577/ready-recheck-blocked"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) dipo ready on a Ready story with an open ready-decision block whose content passes the gate stores the decision, clears the block, and the story is no longer notRunnable"
    - kind: "automated"
      check: "(unit) dipo ready on such a story whose content fails the gate keeps the block and names the failing rules; on a Ready story with no block, or a block of another rule, it is refused as today"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 dipo ready on a Ready story held by an open ready-decision block runs the Ready gate on its content and, when it passes, stores the decision and clears that block so the story can run
- [ ] #2 when the gate fails the block stays and dipo ready names the failing rules
- [ ] #3 a Ready story without an open ready-decision block is refused as before, and blocks of other rules stay
<!-- AC:END -->
