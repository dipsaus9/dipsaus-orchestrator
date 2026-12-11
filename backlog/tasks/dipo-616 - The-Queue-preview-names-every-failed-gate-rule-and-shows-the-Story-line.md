---
id: DIPO-616
title: The Queue preview names every failed gate rule and shows the Story line
status: Done
assignee: []
created_date: '2026-12-11 09:26'
updated_date: '2026-12-11 09:59'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - packages/engine/src/gate/types.ts
  - packages/engine/src/gate/rules.ts
  - packages/engine/src/gate-decisions/feature.ts
  - packages/contract/src/work.ts
  - packages/contract/src/office.ts
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/tui/src/chain.ts
  - packages/tui/src/queue.tsx
  - packages/tui/src/queue.test.tsx
  - packages/tui/src/queue-views.test.tsx
  - packages/engine/test/gate/story-gate.test.ts
  - docs/design/tui-v2/screens/05-queue.txt
  - docs/design/chat-and-activity/screens/01-queue-with-dock.txt
  - docs/design/chat-and-activity/screens/09-queue-chat-strip.txt
  - docs/design/chat-and-activity/screens/10-queue-now.txt
  - docs/design/chat-and-activity/screens/11-queue-plan.txt
  - docs/decisions/0009-tui.md
modified_files:
  - docs/decisions/0009-tui.md
  - docs/design/chat-and-activity/screens/01-queue-with-dock.txt
  - docs/design/chat-and-activity/screens/10-queue-now.txt
  - docs/design/chat-and-activity/screens/11-queue-plan.txt
  - docs/design/tui-v2/screens/05-queue.txt
  - packages/contract/schema/reads.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.ts
  - packages/engine/src/gate-decisions/feature.ts
  - packages/engine/src/gate-decisions/index.ts
  - packages/engine/src/gate/index.ts
  - packages/engine/src/gate/types.ts
  - packages/engine/test/gate/gated-office.ts
  - packages/engine/test/gate/story-gate.test.ts
  - packages/tui/src/chain.ts
  - packages/tui/src/queue-views.test.tsx
  - packages/tui/src/queue.test.tsx
  - packages/tui/src/queue.tsx
type: enhancement
ordinal: 571000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the Queue preview to name every Ready gate rule a story fails, say what to change for each, and show the story's Story line, so that I can see what a story is and how to make it Ready without looking up rule numbers in a decision file.

Problem: the Queue preview of a Refined story shows a bare rule id and one failure, such as '✗ R05 Story line holds a backtick', and nothing says what R05 is. A story that fails several rules, or one rule twice, shows only the first. No story in the preview, Ready or not, shows what it is about: only its title.

Why it occurs:
- gateSpans draws only gate.failures[0] (packages/tui/src/queue.tsx:603-609), and nextStepLine says only 'fix R05, then set it Ready' (queue.tsx:684-691).
- story.gate returns each failure as rule and message only (packages/engine/src/gate-decisions/feature.ts:338; GateRuleFailure, packages/contract/src/work.ts:195). The rule ids are a bare list (GATE_RULES, packages/engine/src/gate/types.ts:15-47); their names exist only as ADR 0012's table.
- The engine reads the Story line while it runs the gate (storyLines, packages/engine/src/gate/rules.ts:87), but story.gate does not return it (packages/contract/src/office.ts:1138-1153).

When seen: 2026-12-11, the maintainer, reading DIPO-609 in the Queue.

Change:
- The engine keeps a short plain-words name for every rule in GATE_RULES, such as Story line for R05 and Role for R17, next to the list.
- story.gate gives each failure and each warning its rule's name and its text: the line after 'ready <ID> failed <rule>: ' or 'warning <rule>: '. Both fields are optional in the contract, so an older TUI reads the result as before.
- story.gate returns storyLine: the text after 'Story:' of the story's first Story line, absent when it has none.
- The preview shows the Story line under the title, wrapped to its width, for every story it shows.
- For a failing gate, the Gate line says how many rules fail, and one entry per failure follows, in rule order: its id, its name and its text, wrapped. Two failures of the same rule are two entries.
- The Next line names each rule to fix by name and id, such as 'fix the Story line (R05), then set it Ready'.
- A gate result without names or texts (an older engine) shows each failure's id and message, as today.
- The Queue mocks with a preview show the Story line, and 01-queue-with-dock.txt shows a failing gate in the new form.

## What it does not do
- Does not show the brief (kind, problem, fix, effort): that is the follow-up story, which depends on DIPO-615
- Does not change the row's reason column: it still shows the first failure's text, cut to the column
- Does not change any gate rule, its message or what it checks
- Does not change the Desk, dipo ready's output or the ready card's refusal lines
- Does not show a story's criteria in the preview

## ADR lines that change
- docs/decisions/0009-tui.md, Queue: "From 100 columns a preview of the selected story sits at the right: its gate with the rule count, what it needs, what it unblocks, the files it touches and the chain picture" becomes: From 100 columns a preview of the selected story sits at the right: its Story line, its gate with the rule count and every failed rule with its id, name and text, what it needs, what it unblocks, the files it touches and the chain picture
- docs/decisions/0009-tui.md, Queue: "and the rules to fix when it does not." becomes: and the rules to fix, by name and id, when it does not.
- docs/decisions/0009-tui.md, The chain and the gate: "passed or not, the rule count, the failures and the files it touches." becomes: passed or not, the rule count, the failures and warnings each with its rule's name and text, the files it touches and the story's Story line.

## Risks and choices
- other: The rule names live in the engine next to GATE_RULES and repeat ADR 0012's table in short form; a rule renamed in one place can drift from the other
- other: A story failing many rules makes the preview longer, which pushes Touches and the chain down
- tier: Tier M covers an engine read change, the preview and five mocks; if the mocks need more than the preview's rows, it may be L

```dipo
branch: "DIPO-616/queue-preview-names-every-failed-gate"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) story.gate on a Refined story whose Story line holds a backtick and code returns two R05 failures, each named Story line with its text, and storyLine holding the line"
    - kind: "automated"
      check: "(unit) story.gate on a story with no Story line returns no storyLine, and its R05 failure carries its name and text"
    - kind: "automated"
      check: "(unit) every id in GATE_RULES has a non-empty name"
    - kind: "automated"
      check: "(integration) the Queue preview of a Refined story failing R05 twice and R17 once shows three entries with id, name and text, and the Next line reads fix the Story line (R05) and the Role (R17), then set it Ready"
    - kind: "automated"
      check: "(integration) the preview of a Ready story in now shows its Story line under the title and still ends with the start lines"
    - kind: "automated"
      check: "(integration) a story.gate result with no names, texts or storyLine renders each failure's id and message and no Story line, with no error"
    - kind: "automated"
      check: "(integration) 05-queue.txt, 01-queue-with-dock.txt, 09-queue-chat-strip.txt, 10-queue-now.txt and 11-queue-plan.txt pass expectScreen"
    - kind: "manual"
      check: "After the merge and a rebuilt dipo, open the Queue on a Refined story that fails the gate, then on a Ready story"
      expect: "The failing story lists every failed rule with its id, name and what to change, and both show their Story line under the title"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 story.gate gives every failure and every warning its rule's name and its text without the 'ready <ID> failed <rule>: ' prefix
- [x] #2 Every rule in the engine's GATE_RULES list has a non-empty plain-words name, and R05's is Story line
- [x] #3 story.gate returns the story's Story line text when it has one, and no storyLine when it has none
- [x] #4 The Queue preview of a failing story lists every failure in rule order with its id, name and text, including two failures of the same rule
- [x] #5 The Next line of a failing Refined story names each rule to fix by its name and id
- [x] #6 The Queue preview shows the Story line under the title for Ready, waiting and Refined stories, and a Ready story in now still ends with its start lines
- [x] #7 A story.gate result without names, texts or storyLine renders as today, with each failure's id and message and no error
- [x] #8 The Queue mocks 05-queue.txt, 01-queue-with-dock.txt, 09-queue-chat-strip.txt, 10-queue-now.txt and 11-queue-plan.txt show the new preview and pass expectScreen
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 09:59 UTC
- Criteria met: 8 of 8 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 207,705 of 2,000,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
