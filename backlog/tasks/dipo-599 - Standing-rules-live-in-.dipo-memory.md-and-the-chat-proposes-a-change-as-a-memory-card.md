---
id: DIPO-599
title: >-
  Standing rules live in .dipo/memory.md and the chat proposes a change as a
  memory card
status: Done
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-08 07:24'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
  - DIPO-594
references:
  - docs/decisions/0028-chat-memory.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
  - packages/engine/src/roles/parse.ts
  - packages/contract/src/work.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/backlog/lane/roles.ts
  - packages/tui/src/chat-cards.ts
  - packages/engine/src/config/schema.ts
  - scripts/check-backlog-pr.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
modified_files:
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0028-chat-memory.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/work.ts
  - packages/engine/schema/office.schema.json
  - packages/engine/src/backlog/lane/feature.ts
  - packages/engine/src/backlog/lane/index.ts
  - packages/engine/src/backlog/lane/memory.ts
  - packages/engine/src/backlog/lane/planning.ts
  - packages/engine/src/backlog/lane/progress.ts
  - packages/engine/src/backlog/pr/check.ts
  - packages/engine/src/backlog/pr/diff.ts
  - packages/engine/src/config/schema.ts
  - packages/engine/src/office/manager.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/roles/base.ts
  - packages/engine/src/roles/memory.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/story-store/planning.ts
  - packages/engine/test/backlog/lane/memory.test.ts
  - packages/engine/test/backlog/pr/check.test.ts
  - packages/engine/test/config/load.test.ts
  - packages/engine/test/config/schema.test.ts
  - packages/engine/test/office/roles.test.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/roles/memory.test.ts
  - packages/engine/test/run/planning-memory.test.ts
  - packages/tui/src/planning.test.tsx
  - packages/tui/src/planning.tsx
  - scripts/check-backlog-pr.test.ts
  - scripts/check-backlog-pr.ts
priority: high
type: feature
ordinal: 556000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want my standing decisions kept as rules in one memory file of the office, changed only by a memory card I confirm and a reviewed PR of its own, so that a decision I made once holds in every later thread and survives a re-clone.

Why (2026-12-07, maintainer): the first part of ADR 0028 (accepted 2026-12-07). The maintainer answered that rules live in the repository in `.dipo/memory.md` (option C of section 2) and that a memory card needs no Ready step: the reviewed backlog-lane PR is enough.

Change, as 0028 sections 1, 2, 3 and 6 say:

- The file: `.dipo/memory.md` is Markdown, one rule per line `- <text> (<date>)` with an optional `[path]` or `[ADR n]`, text at most 240 characters, at most 40 rules (0028 section 2). A new pure parser in `packages/engine/src/roles/` style (next to `roles/parse.ts`) reads it from the base commit through git, as a role file is read (0017), and returns the rules and one problem per malformed line, naming the line. A missing file is no rules. An invalid line leaves only that line out and raises one notice naming the file and the line, as an invalid role file does (0017).
- The `memory` proposal kind beside the story and role proposals (0022) in `packages/contract/src/work.ts` (`PlanningProposal`): `add`, `edit` or `remove`, the rule's text (and date, path or ADR for add and edit), and one line of why. `packages/engine/src/run/planning-proposals.ts` checks it against the parsed file (a rule over 240 characters, a 41st rule, an edit or remove of a rule the file does not hold are refused with the reason) and admits it wherever story proposals are admitted.
- The planning lane (0010) files a confirmed memory proposal as one lane operation that changes `.dipo/memory.md` only (0028), through a new lane module beside `packages/engine/src/backlog/lane/roles.ts`, in the office's backlog PR like a role operation: journaled, rebuilt and merged as the lane does today (the maintainer's answer of 2026-12-07: the reviewed backlog-lane PR is enough). No Ready gate runs for it. The rule applies in threads once that PR has merged.
- The L1 contract (`packages/engine/src/prompts/contract/assistant-box.md`, as DIPO-594 renamed it) adds `memory` to its list of proposal kinds, and its golden file `packages/engine/test/prompts/golden/system-assistant-box-assistant.md` is updated (0014).
- The chat's card for a memory proposal shows the action, the rule's text and the why, with Yes and No like a role proposal's card (`packages/tui/src/chat-cards.ts`).
- The structural check `scripts/check-backlog-pr.ts` admits `.dipo/memory.md` beside `backlog/` and `.dipo/roles/<name>.md` and validates it with the same parser. The `changes` job of CI (0016) is CI configuration, which a dipo story does not change (R31): a separate maintainer chore PR adds `.dipo/memory.md` to its light-path list and carries 0016's line. This story neither needs nor tests the light path; until that chore lands a memory PR runs the full CI, which is correct, only slower.
- Office config (0017) gains `memory.ruleDays` (default 180) and `memory.watchDays` (default 60) in `packages/engine/src/config/schema.ts`; DIPO-601 reads them for stale marking. A new `.dipo/office.yaml` key blocks every run until the pinned binary is rebuilt: the maintainer re-pins dipo right after this story merges, before the key is set in an office file.
- ADR lines, each with its Replaced line where 0028 says so: 0022 line 13 (the office file `.dipo/memory.md` holds standing rules beside `.dipo/planning.md`'s preferences, and a rule applies until the maintainer changes it) and section 2 (a `memory` proposal is a new kind, filed through the planning lane with no Ready gate); 0010 (the planning lane files a change to `.dipo/memory.md` as an operation of the backlog PR); 0017 (the file, its validation and the settings `memory.ruleDays` and `memory.watchDays`). Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- No probe: 0028 names none, and this story adds no tool to the chat's endpoint.

```dipo
branch: "DIPO-599/memory-rules-file"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the memory file parser reads well-formed rules with date, path and ADR, reports each malformed line, a line over 240 characters and a 41st rule as a problem naming the line, and reads a missing file as no rules"
    - kind: "automated"
      check: "(unit) a memory proposal of add, edit and remove is checked against the parsed file and refused with its reason for an unknown rule or a rule past the limits; a confirmed one becomes a planning-lane operation that changes .dipo/memory.md only, journaled in the backlog PR; the rendered L1 lists the memory kind and matches its golden file"
    - kind: "automated"
      check: "(unit) scripts/check-backlog-pr.ts passes a PR that changes only a valid .dipo/memory.md, refuses one whose .dipo/memory.md has a malformed line, and refuses one that also changes a source file"
    - kind: "automated"
      check: "(unit) office config accepts memory.ruleDays and memory.watchDays with defaults 180 and 60 and refuses a non-positive value"
    - kind: "manual"
      check: "in a scratch office, ask the chat to remember a rule and answer Yes on its memory card"
      expect: "the office's backlog PR holds the new rule line in .dipo/memory.md, and it merges without a Ready step"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 dipo reads .dipo/memory.md from the base commit into rules, and a malformed line, a line over 240 characters or a 41st rule is left out with one notice naming the file and the line
- [x] #2 scripts/check-backlog-pr.ts admits a PR that changes only a valid .dipo/memory.md, and refuses one whose .dipo/memory.md has a malformed line or that also changes another path, with a test for each
- [x] #3 office config accepts memory.ruleDays (default 180) and memory.watchDays (default 60), and the story says the maintainer re-pins dipo right after merge
- [x] #4 the L1 contract lists memory among the proposal kinds and its golden file matches
- [x] #5 the lines of 0022, 0010 and 0017 that 0028 names describe the rules file, each with its Replaced line where one is due
- [x] #6 a memory proposal of add, edit or remove shows as a card, and the maintainer's Yes journals one planning-lane operation in the office's backlog PR that changes only .dipo/memory.md, with no Ready gate
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-08 07:24 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 223,459 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
