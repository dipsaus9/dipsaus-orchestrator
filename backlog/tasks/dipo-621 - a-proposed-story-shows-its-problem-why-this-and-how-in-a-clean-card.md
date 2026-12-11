---
id: DIPO-621
title: 'a proposed story shows its problem, why this and how in a clean card'
status: Refined
assignee: []
created_date: '2026-12-11 14:59'
updated_date: '2026-12-11 14:59'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/contract/src/work.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/proposal-form.ts
  - packages/tui/src/story-card.tsx
  - packages/engine/src/run/planning-session.ts
priority: medium
type: feature
ordinal: 575000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want every story a planning session proposes to show me, in a clear and calm card, what the problem is, why this is the solution and how it will be done, so that I can judge a proposal in seconds instead of reading one long block of text.

Why (2026-12-11, maintainer, field test of a new office): "It still feels a bit hard to read all the text if a story is proposed. This layout should be cleaner and easier to read. A story should have a what is the problem, why is this a solution and how are we going to do this." And then: "The problem is more layout."

Today a story proposal (packages/contract/src/work.ts, `storyShape`) carries a title, a Story line, an optional free-text context, criteria, references, a test plan and a summary. The chat shows an open proposal as a compact card with its title, proposed tier and first story line (packages/tui/src/planning.tsx, DIPO-487), under the planner's streamed prose, which in practice repeats the proposal at length; the full story is only in the story reader (packages/tui/src/story-card.tsx). There is no fixed place for the problem, the reason for this solution or the steps, so the maintainer reads all of it to find them.

Change:

- A story proposal carries three required one-line-per-item fields next to the Story line: `problem` (what is wrong or missing now), `whyThis` (why this is the solution) and `how` (the steps, a short list). The contract validates them with caps like the other fields; the planning system prompt asks for them. A spike's `how` is the questions it answers.
- The chat's proposal card shows, in this order and at a measure that keeps lines readable: a header line (number, type, tier, milestone), the title, then three labelled sections PROBLEM, WHY THIS and HOW (the steps numbered), each label in a fixed left column; then one folded line each for the criteria, the test plan and the dependencies, which Enter opens. The keys of the card stay where the ask shows them today (DIPO-546).
- The story the lane files from a proposal holds the same three sections in its description, under the Story line, so the backlog and the story reader show them too.
- The edit form (packages/tui/src/proposal-form.ts) edits the three fields like the others.

Not in this story: a maintainer profile shared across offices (an M8 question), and the layout of the other proposal kinds (edit, split, refine, drop, role, memory).

```dipo
branch: "DIPO-621/proposal-card-layout"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit, contract) a story proposal without problem, whyThis or how is refused with a message naming the missing field; one with all three passes; fails on main"
    - kind: "automated"
      check: "(unit, TUI) an open story proposal renders its header, title and the PROBLEM, WHY THIS and HOW sections in that order with the steps numbered, and the criteria, test plan and dependencies as one folded line each; fails on main"
    - kind: "automated"
      check: "(unit) the story filed from a proposal holds the three sections in its description under the Story line"
    - kind: "automated"
      check: "(unit, TUI) the edit form of a story proposal round-trips the three fields"
    - kind: "manual"
      check: "a planning session in the TUI that proposes one story"
      expect: "the card shows the problem, why this and how at a glance, criteria folded; Enter opens them"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A story proposal must carry problem, whyThis and how, and the contract refuses one without them
- [ ] #2 The chat shows an open story proposal as a card with a header line, the title, labelled PROBLEM, WHY THIS and HOW sections, and folded criteria, test plan and dependencies
- [ ] #3 The story filed from a proposal holds the three sections in its description, and the edit form edits them
<!-- AC:END -->
