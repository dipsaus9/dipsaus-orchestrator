---
id: DIPO-596
title: >-
  Before a proposal's card asks, dipo asks its tier and milestone and a separate
  session reviews it
status: In Progress
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-10 09:21'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-594
  - DIPO-586
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/decisions/0009-tui.md
  - packages/engine/src/run/audit-session.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/run/planning-questions.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/tui/src/question-dialog.ts
  - tools/box-probe/RESULTS.md
  - packages/engine/src/run/chat-tools.ts
modified_files:
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0009-tui.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/design/chat-cli/README.md
  - docs/design/chat-cli/screens/06-tier-milestone.txt
  - docs/design/chat-cli/spec.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/prompts/contract/filing-review-box.md
  - packages/engine/src/prompts/roles/filing-reviewer.md
  - packages/engine/src/prompts/task/filing-review.md
  - packages/engine/src/prompts/templates.ts
  - packages/engine/src/records/caps.ts
  - packages/engine/src/run/audit-session.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/filing-review.ts
  - packages/engine/src/run/idea-audits.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - >-
    packages/engine/test/prompts/golden/system-filing-review-box-filing-reviewer.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/prompts/task.test.ts
  - packages/engine/test/run/audit-session.test.ts
  - packages/engine/test/run/planning-confirm-ready.test.ts
  - packages/engine/test/run/planning-dependencies.test.ts
  - packages/engine/test/run/planning-filed-stories.test.ts
  - packages/engine/test/run/planning-filing-review.test.ts
  - packages/engine/test/run/planning-filing.test.ts
  - packages/engine/test/run/planning-proposals.test.ts
  - packages/engine/test/run/planning-ready.test.ts
  - packages/engine/test/run/planning-role-change.test.ts
  - packages/engine/test/run/planning-triage.test.ts
  - packages/engine/test/run/planning-world.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 553000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to ask me each proposed story's tier and milestone itself and have a separate session check the proposal against the code and the backlog before its card asks, so that the chat no longer picks them silently and a duplicate or a false cause is caught before I confirm.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers: a fix is a story one card files and starts (option C), approve and reject cards are bound to the gate and the head, the filing review is an audit-kind session of at most two rounds, and section 3's seven fix limits stay unchanged. This story is its third part, the filing review and the tier and milestone block (0026 section 9).

Change, as 0026 sections 6.2 and 6.3 say (option C for the question, option D for the review):

- Code builds one question block (0022's dialog, two questions per proposal, at most four per block) for each story, split and refine proposal: Tier (S, M, L, the proposed one first and recommended, its line of why as the description) and Milestone (the office's open milestones, the proposed one first and recommended). The answers replace the proposal's values before the review and the card, and the chat gets them in its next `[dipo]` lines (`run/planning-questions.ts`, `run/planning-proposals.ts`, `run/planning-session.ts`, the TUI's question dialog).
- A filing review session of the audit kind (`run/audit-session.ts`, `audit` in `workers/claude-cli/tools.ts`): the same read-only box, tools and plan check, no dipo tools, model `audit.model`, no run slot, its spend counted apart from the thread's. It gets the proposal as data, the thread's filed and pending stories from the record, and the story standard's rules (0012) as text, with its own prompt (L1, 0014).
- It checks: no open or Done story and no story of the thread already covers it; each cause and file and line is real at the base; the criteria check the Story line and the test plan covers the criteria; the references exist or are new paths in an existing folder. Its answer is `pass` or findings, each with kind (`duplicate`, `cause`, `criteria`, `references`), evidence with file and line, and one line of what to change. The `fix-size` kind and the fix's check come with the fix proposal (a later story of 0026).
- Rounds: findings go back to the chat as one `[dipo]` message; the chat revises and says what changed; a revised proposal is reviewed again. After two rounds with findings, the card asks with the open findings under the summary. A review that fails or is cut off shows `review: not done (<reason>)` on the card and never blocks it.
- Reviewed: story, split, refine proposals, and an edit that changes the Story line, the criteria or the references. Role proposals and drops are not reviewed.
- Filing itself stays as 0022 has it (Ready when the gate passes, Refined when it fails).
- The L1 contract gains a section on the review of filings.
- The `office` tool of 0025 (DIPO-586) lists running filing reviews among the running sessions, with their age.
- `docs/design/chat-cli/screens/` gains the tier and milestone dialog and the card's review line (0026).
- ADR lines of 0026 section 9 for this part: 0022 line 23 (the code-built tier and milestone question and the review before the card), line 25 (the tier code asks to confirm, with the milestone), line 26 (after the review session of 0026), line 38 (the audit kind also reviews proposals) and a Replaced line for proposals filed with no review; 0025 line 11 (the filing review gets no dipo tools) and line 34 (the office tool lists filing reviews); 0008 line 40 (the filing review adds no tool) and line 193 (its caps are the audit's); 0002 line 39 (each review of a proposal) and line 130 (the filing review holds no slot); 0014 lines 14 and 22 (the audit's second prompt and its golden file); 0023 line 114 (the filing review gets the auditor's grant); 0009 line 51 (the dialog before each card, the open findings under the summary). Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs 0026's P5 (the review finds what it must and passes what is sound) and P8 (the code-built answers reach the model) by hand at this story's test gate; the builder records them in tools/box-probe/RESULTS.md. If P5 misses its duplicate or its false cause, the review prompt is rewritten before this story merges (0026, U5).

```dipo
branch: "DIPO-596/filing-review"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a story proposal with tier M and milestone m-2 gets a code-built block with M and m-2 first and recommended; answers S and m-1 replace the values before the review, and the next dipo lines name both answers"
    - kind: "automated"
      check: "(unit) the filing review session is planned with the audit kind's tools only, no MCP config and no run slot; its answer parses as pass or findings with kind, evidence and change"
    - kind: "automated"
      check: "(unit) findings go back to the chat as one dipo message; after two rounds with findings the card shows them under the summary; a failed review shows review: not done with its reason and the card still asks; the office tool lists a running filing review"
    - kind: "manual"
      check: "run 0026's probes P5 and P8 on a scratch office"
      expect: "P5: a duplicate finding naming DIPO-1, a cause finding with the real line, a criteria finding and a pass; P8: the filed story has tier S and m-1 and the chat does not propose M or m-2 again"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 code asks the tier and the milestone of each story, split and refine proposal in one question block before its card, and the answers replace the proposal's values
- [x] #2 an audit-kind session with no dipo tools and no run slot reviews each story, split, refine and qualifying edit proposal and answers pass or findings with kind, evidence and change
- [x] #3 findings go back to the chat for at most two rounds, then the card asks with the open findings shown; a failed review shows review: not done and never blocks the card
- [x] #4 the ADR lines of 0022, 0025, 0008, 0002, 0014, 0023 and 0009 that 0026 names for this part describe the question and the review, with 0022's Replaced line for filing with no review
- [x] #5 the story says the maintainer runs P5 and P8 at its test gate and the builder records them in tools/box-probe/RESULTS.md
- [x] #6 the office tool lists a running filing review among the running sessions, and docs/design/chat-cli/screens/ shows the tier and milestone dialog and the review line
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-08 07:24 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 383,421 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
