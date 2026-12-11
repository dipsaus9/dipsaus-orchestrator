---
id: DIPO-615
title: >-
  Every proposal leads with the problem, its cause and its root cause, then what
  changes and how
status: Done
assignee: []
created_date: '2026-12-11 09:12'
updated_date: '2026-12-11 09:43'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - packages/contract/src/work.ts
  - packages/contract/schema/work.schema.json
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/test/fixtures.ts
  - packages/engine/src/story-store/planning.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/prompts/contract/filing-review-box.md
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/run/planning-proposals.test.ts
  - packages/engine/test/run/planning-filing.test.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/proposal-form.ts
  - packages/tui/src/proposal-form.test.ts
  - docs/decisions/0012-story-standard.md
  - docs/decisions/0022-planning-sessions.md
modified_files:
  - docs/decisions/0012-story-standard.md
  - docs/decisions/0022-planning-sessions.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/prompts/contract/filing-review-box.md
  - packages/engine/src/story-store/planning.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - >-
    packages/engine/test/prompts/golden/system-filing-review-box-filing-reviewer.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/run/planning-filing.test.ts
  - packages/engine/test/run/planning-proposals.test.ts
  - packages/engine/test/run/planning-world.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - packages/tui/src/proposal-form.test.ts
  - packages/tui/src/proposal-form.ts
type: enhancement
ordinal: 570000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want every proposal to tell me the problem, why it occurs, when it was seen and why it came to be, then what gets fixed, how, at what effort and what it changes in the architecture, and whether it is a feature, an improvement or a bug, so that I can judge a proposal by reading it once instead of piecing it together from a summary.

Kind: improvement (the summary exists and works; this reshapes it).

Problem: a proposal reads as a title, a Story line and three lists: what it does not do, ADR lines, risks. The unfocused card shows only a count line such as '2 not doing, 1 ADR line, 3 risks'. The problem, its cause and the reasoning sit in the free context, when the planner writes them at all.

Why it occurs: PlanningSummary holds only notDoing, adrLines and risks (packages/contract/src/work.ts:596-610). The card draws only those (packages/tui/src/planning.tsx:1465-1504), and the filed story gets only those three sections (packages/engine/src/story-store/planning.ts:398-415). STORY_TYPES (work.ts:483-491) has no rule that tells a new capability apart from a code improvement, and enhancement covers both.

When seen: 2026-12-11, the maintainer, reading proposals in the office chat.

Why it came to be: DIPO-505 designed the summary to validate scope (ADR 0022 line 26, ADR 0012 F3), not to explain a problem. Nothing ever asked a proposal for its cause or root cause, except a fix's one-line cause.

What changes:
- PlanningSummary gets a required brief in this order: change (feature, improvement or bug), problem, cause, seen, origin, fix, how, effort and architecture. Each is one line except how, which takes up to 5 lines. notDoing, adrLines and risks stay as they are.
- Definitions, written in ADR 0012 and in the assistant's contract: a feature is something that never existed; an improvement makes code that works better without changing what it does for the maintainer; a bug is behaviour that should already work and does not. For a feature, problem says what is missing and cause says why nothing does it today.
- effort is one line on why the tier fits. The tier stays in its own field.
- architecture is one line on what changes in the structure (a new module, table, event or boundary), or 'none'. The ADR lines stay the exact record.
- The focused card shows the brief in this order and then the lists. Every other card shows the kind and the problem line instead of the count line.
- A filed story, a split's new story and a refined draft hold the brief as sections above 'What it does not do'. An edit's brief shows on its card only, as its summary does today.
- The filing review's cause check also covers each file, line and ADR quote the brief's cause and origin name.
- A proposal stored before this change, with no brief, still shows its card with its lists.

## What it does not do
- Does not change STORY_TYPES or ADR 0012 F5: task, chore, docs and spike stay types, and the change kind is a separate field
- Does not rewrite stories already filed, nor the review-scope story now in its filing review
- Does not change the fix's own cause field or its seven code limits
- Does not add a cost estimate from past runs: the effort is the tier and why it fits
- Does not add a new kind of filing review finding: the brief is checked under cause

## ADR lines that change
- docs/decisions/0012-story-standard.md, F3: "then, for a story a planning session files, the three summary sections `What it does not do`, `ADR lines that change` and `Risks and choices` (0022)" becomes: then, for a story a planning session files, the brief's sections (change, problem, cause, seen, origin, fix, how, effort, architecture) and the three summary sections `What it does not do`, `ADR lines that change` and `Risks and choices` (0022)
- docs/decisions/0012-story-standard.md, F3: new line: A change is a feature (never existed), an improvement (makes working code better without changing what it does for the maintainer) or a bug (should already work and does not).
- docs/decisions/0022-planning-sessions.md, Decision, the summary: "Every story, split, refine and edit proposal carries a required summary of three lists, each possibly empty so the planner says none on purpose:" becomes: Every story, split, refine, fix and edit proposal carries a required summary: a brief (change, problem, cause, seen, origin, fix, how, effort, architecture) and three lists, each possibly empty so the planner says none on purpose:
- docs/decisions/0022-planning-sessions.md, Decision, the summary: "The focused card shows the whole summary and every other card one count line" becomes: The focused card shows the brief in order and then the lists, and every other card its kind and problem line

## Risks and choices
- spend: Every proposal grows by nine fields, so each planning turn and filing review reads and writes more tokens
- other: For a fix, the brief's cause repeats the fix's own cause line. Folding them into one is left out to keep the fix limits untouched
- other: The contract's proposal schema changes, so a TUI older than the engine cannot read a new proposal's brief until it is updated too
- tier: Tier M assumes the brief goes into the existing summary. If stored proposals need a migration, it may be L

```dipo
branch: "DIPO-615/every-proposal-leads-problem-its-cause"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the proposal schema refuses a story proposal whose summary lacks the brief, lacks one brief field, or has a change other than feature, improvement or bug, and accepts a full one"
    - kind: "automated"
      check: "(unit) summarySections writes the brief's sections in order above What it does not do, ADR lines that change and Risks and choices"
    - kind: "automated"
      check: "(integration) a focused story card in the planning view shows the brief in order then the lists; an unfocused card shows the kind and problem line and no count line"
    - kind: "automated"
      check: "(integration) a stored proposal with a summary that has no brief renders its card with its lists and no error"
    - kind: "automated"
      check: "(unit) the proposal form writes every brief field and reads an edited form back to the same brief"
    - kind: "automated"
      check: "(unit) the assistant contract golden holds the three change definitions and the brief's fields, and the filing review contract asks to check the brief's cause and origin"
    - kind: "manual"
      check: "After the merge and a rebuilt dipo, ask the chat for a bug story about a real problem and read its card before confirming"
      expect: "The card opens with the kind, the problem, why it occurs with a file and line, when seen and why it came to be, then the fix, how, the effort and the architecture"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The proposal schema refuses a story, edit, split, refine or fix proposal whose summary has no brief, or whose brief lacks one of change, problem, cause, seen, origin, fix, how, effort or architecture
- [x] #2 change accepts only feature, improvement or bug, and ADR 0012 and the assistant's contract define each of the three in one line
- [x] #3 The focused card shows the brief in the order change, problem, cause, seen, origin, fix, how, effort with the tier, architecture, then what it does not do, the ADR lines and the risks
- [x] #4 An unfocused card shows the proposal's kind and its problem line in place of the count line
- [x] #5 A filed story, a split's new story and a refined draft hold the brief as sections above What it does not do, and an edit's brief shows on its card only
- [x] #6 The filing review reports a cause finding when a file, line or ADR quote in the brief's cause or origin is not real at the base
- [x] #7 A proposal stored without a brief still shows its card with its lists and no error
- [x] #8 The TUI proposal form shows and reads back every brief field, so an edited proposal keeps its brief
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 09:43 UTC
- Criteria met: 8 of 8 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 133,216 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
