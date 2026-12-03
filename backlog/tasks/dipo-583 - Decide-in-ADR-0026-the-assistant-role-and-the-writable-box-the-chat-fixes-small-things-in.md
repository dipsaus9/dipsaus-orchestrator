---
id: DIPO-583
title: >-
  Decide in ADR 0026 the assistant role and the writable box the chat fixes
  small things in
status: Refined
assignee: []
created_date: '2026-12-03 21:29'
updated_date: '2026-12-03 21:29'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - docs/decisions/0026-assistant-role.md
  - docs/research/2026-12-01-chat-assistant.md
  - docs/research/2026-12-03-road-to-v0.1.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0002-review-and-testing.md
priority: high
type: spike
ordinal: 540000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: We need to decide how the chat becomes one assistant role that can fix a small thing in a writable box of its own so that the maintainer gets a fix without filing and running a story for it.

Why (2026-12-03, maintainer): spike S2 of M7 (0003, docs/research/2026-12-01-chat-assistant.md section 5). The maintainer answered on 2026-12-01: small fixes, code included, in the chat's own writable box as a worker builds; bigger work becomes a story (Q1); one assistant role replaces the planner, with the thread kinds as modes (Q4). Since then: ADR 0025 gives the chat read tools and checks, and a card asks as the CLI asks (0024, DIPO-578).

Questions the new ADR 0026 answers, each with the options weighed and one recommended:
- The role (A1): one assistant role in place of the planner, how the thread kinds stay modes, and what 0022's planning kind and its read-only box become.
- The writable box (E2): reusing the developer's box, parts, verify, review and merge path, never a second build path; what starts a fix (a card), what branch and PR it gets, and how it differs from a story's run.
- When a fix must become a story instead, and who decides (E2, A2).
- How a chat fix shows on the Desk, in the retro, in the caps and spend, and in the run slots.
- Commands as cards (C1 to C3): which commands of the command set a card may carry beyond DIPO-578's table, and the checks a card runs before it is offered.
- Filing and its review (F1, F2): a separate review of what the chat files before it lands.
- What 0024's "not an actor" becomes once a fix is a card, and which lines of 0022, 0024, 0008 and 0002 change (in the implementation stories, not here).

0026 has status proposed and probes for each claim about Claude Code. The implementation stories are written after it is accepted.

```dipo
branch: "DIPO-583/adr-0026-assistant-role"
unknowns: []
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/decisions/0026-assistant-role.md is written with status proposed and answers each question of the story, each with the options weighed and one recommended
- [ ] #2 0026 lists the lines of 0022, 0024, 0008 and 0002 the decision would change, and none of those files changes in this story
- [ ] #3 0026's probes cover each claim about Claude Code or the box it makes, each with steps and an expected result
<!-- AC:END -->
