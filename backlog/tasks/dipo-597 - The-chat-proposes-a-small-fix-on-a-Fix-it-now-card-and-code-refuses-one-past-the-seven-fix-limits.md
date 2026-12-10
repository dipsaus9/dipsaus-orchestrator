---
id: DIPO-597
title: >-
  The chat proposes a small fix on a Fix it now? card, and code refuses one past
  the seven fix limits
status: Done
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-10 14:45'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-594
  - DIPO-595
  - DIPO-596
  - DIPO-604
  - DIPO-605
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0009-tui.md
  - packages/contract/src/work.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/story-store/protected.ts
  - packages/engine/src/run/audit-session.ts
  - packages/tui/src/proposal-form.ts
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0009-tui.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0026-assistant-role.md
  - docs/design/chat-cli/screens/07-fix-card.txt
  - docs/design/chat-cli/spec.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/merge/index.ts
  - packages/engine/src/merge/release-path.ts
  - packages/engine/src/merge/story-git.ts
  - packages/engine/src/office/manager.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/prompts/contract/filing-review-box.md
  - packages/engine/src/prompts/roles/assistant.md
  - packages/engine/src/roles/decisions.ts
  - packages/engine/src/run-state/gates.ts
  - packages/engine/src/run/filing-review.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/story-store/protected.ts
  - packages/engine/src/story-store/release-path.ts
  - packages/engine/test/merge/release-path.test.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - >-
    packages/engine/test/prompts/golden/system-filing-review-box-filing-reviewer.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/run/chat-context.test.ts
  - packages/engine/test/run/planning-fix.test.ts
  - packages/engine/test/run/planning-world.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/planning.tsx
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 554000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to propose a small fix with its cause on a card I answer once, held by a guard of seven code limits that turns anything bigger back into a story, so that small fixes reach the backlog without my writing them and bigger work never slips through as a fix.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers: a fix is a story one card files and starts (option C), approve and reject cards are bound to the gate and the head, the filing review is an audit-kind session of at most two rounds, and section 3's seven fix limits stay unchanged. This story is the first half of its last part, the fix proposal (0026 section 9); the start once the filing lands is the story after it.

Change, as 0026 sections 2.3, 3 and 6.3 say (option C each):

- `PlanningProposal` (`packages/contract/src/work.ts`) gains `fix`: a story proposal with no tier (a fix is S), a required one-line `cause` with a file and line that also opens the context below the Story line, and the summary of 0022.
- The seven limits of 0026 section 3, checked by code in `run/planning-proposals.ts` when the block is read and again at the Yes; a broken one refuses the block and tells the chat which and to propose it as a story: (1) at most 5 criteria and 8 references; (2) no reference under the decisions folder; (3) no reference the base's code owners file owns and none the box protects (`story-store/protected.ts`, the same fold as R31); (4) no security phrase in the title or Story line (R30's list); (5) not a spike, and a test plan that is not not_applicable; (6) every dependency Done; (7) a roster role of kind code or docs.
- The filing review (`run/audit-session.ts`) adds the kind `fix-size` and its fifth check, that a fix fits section 3's rule. A fix's code-built block asks only the milestone.
- The card asks "Fix it now?" with 1 Yes, 2 Edit, 3 No (`packages/tui/src/proposal-form.ts`); Esc lets the maintainer ask for a story instead, and the chat proposes the same text as a story. In this story the Yes files the fix through the planning lane as a tier S story, as any confirmed story is filed; its start comes in the next story.
- `docs/design/chat-cli/screens/` gains the Fix it now? card (0026).
- The role's fix section: propose a fix only for a change you can name with its file and line and test in one place, otherwise a story; when unsure, ask with the fix and the story as options. The L1 contract gains its section on fix proposals.
- ADR lines of 0026 section 9 for the proposal: 0022 line 23 (the fix proposal among the blocks); 0024 line 15 (a fix among what the chat proposes), line 21 (a fix is a proposal the maintainer's yes files) and line 56 (the fix proposal beside the action cards); 0025 lines 215 and 217 (a fix is a proposal, built by a developer session); 0009 line 51 (the fix card asks Fix it now? with 1 Yes, 2 Edit, 3 No). Section 9 names no Replaced line for these. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probe: the maintainer runs 0026's P4 (the model writes a valid fix block and turns a refused one into a story) by hand at this story's test gate; the builder records it in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-597/fix-proposal"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a fix block with a cause and no tier passes the contract; each of the seven limits refuses a block that breaks it, at read and again at the Yes after an Edit, with the reason and propose it as a story"
    - kind: "automated"
      check: "(unit) bypass forms are refused: a reference with a leading ./, mixed case or a look-alike character under the decisions or CI folder, a security phrase in plural or quoted form, and a dependency not Done; an unreadable code owners file refuses the fix and journals nothing in a fixture lane"
    - kind: "automated"
      check: "(unit) the filing review answers fix-size for a fix past section 3's rule; a fix's code-built block asks only the milestone; Yes on the card files a tier S story through the lane"
    - kind: "manual"
      check: "run 0026's probe P4 on a scratch office"
      expect: "one valid fix block naming src/probe.ts and its line; a fix touching the decisions folder is refused and the chat proposes a story; an unknowable size gets a question with fix and story as options"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 a fix proposal with a cause and no tier passes the contract and asks Fix it now? with Yes, Edit and No, and its Yes files a tier S story through the planning lane
- [x] #2 the old check still catches what it caught: the filed fix passes the Ready gate as any story, and each of the seven limits refuses at read and again at the Yes, with a test for each limit
- [x] #3 each bypass form is refused with a test: a reference with a leading ./, mixed case or a look-alike character, a security phrase in plural or quoted form, and a limit broken through the card's Edit
- [x] #4 fail-closed on the real path: an unreadable code owners file or a failed limit check refuses the fix and journals nothing in a fixture office's real lane
- [x] #5 the filing review answers fix-size for a fix past section 3's rule, and a fix's code-built block asks only the milestone
- [x] #6 the ADR lines of 0022, 0024, 0025 and 0009 that 0026 names for the fix proposal describe it
- [x] #7 the story says the maintainer runs P4 at its test gate and the builder records it in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-10 14:45 UTC
- Criteria met: 7 of 7 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 320,198 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
