---
id: DIPO-599
title: >-
  Standing rules live in .dipo/memory.md and the chat proposes a change as a
  memory card
status: Refined
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-07 12:38'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
references:
  - docs/decisions/0028-chat-memory.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0016-ci-release-and-versioning.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
  - packages/engine/src/roles/parse.ts
  - packages/contract/src/work.ts
  - packages/engine/src/run/planning-proposals.ts
  - packages/engine/src/backlog/lane/roles.ts
  - packages/tui/src/chat-cards.ts
  - packages/engine/src/config/schema.ts
  - scripts/check-backlog-pr.ts
priority: high
type: feature
ordinal: 556000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want my standing decisions kept as rules in one memory file of the office, changed only by a memory card I confirm and a reviewed backlog PR, so that a decision I made once holds in every later thread and survives a re-clone.

Why (2026-12-07, maintainer): the first part of ADR 0028 (accepted 2026-12-07). The maintainer answered that rules live in the repository in `.dipo/memory.md` (option C of section 2) and that a memory card needs no Ready step: the reviewed backlog-lane PR is enough.

Change, as 0028 sections 1, 2, 3 and 6 say:

- The file: `.dipo/memory.md` is Markdown, one rule per line `- <text> (<date>)` with an optional `[path]` or `[ADR n]`, text at most 240 characters, at most 40 rules (0028 section 2). A new pure parser in `packages/engine/src/roles/` style (next to `roles/parse.ts`) reads it from the base commit through git, as a role file is read (0017), and returns the rules and one problem per malformed line, naming the line. A missing file is no rules. An invalid line leaves only that line out and raises one notice naming the file and the line, as an invalid role file does (0017).
- The `memory` proposal kind beside the story and role proposals (0022) in `packages/contract/src/work.ts` (`PlanningProposal`): `add`, `edit` or `remove`, the rule's text (and date, path or ADR for add and edit), and one line of why. `packages/engine/src/run/planning-proposals.ts` checks it against the parsed file (a rule over 240 characters, a 41st rule, an edit or remove of a rule the file does not hold are refused with the reason) and admits it wherever story proposals are admitted.
- The planning lane (0010) files a confirmed memory proposal as a change to `.dipo/memory.md` only, through a new lane module beside `packages/engine/src/backlog/lane/roles.ts`, on the office's one backlog PR. No Ready gate runs for it. The rule applies in threads once that PR has merged.
- The chat's card for a memory proposal shows the action, the rule's text and the why, with Yes and No like a role proposal's card (`packages/tui/src/chat-cards.ts`).
- The structural check `scripts/check-backlog-pr.ts` admits `.dipo/memory.md` beside `backlog/` and `.dipo/roles/<name>.md` and validates it with the same parser. The `changes` job of CI (0016) is CI configuration, which a dipo story does not change (R31): after this story merges, the maintainer's builder adds `.dipo/memory.md` to its light-path list in a separate chore PR. Until then a memory PR runs the full CI, which is correct, only slower.
- Office config (0017) gains `memory.ruleDays` (default 180) and `memory.watchDays` (default 60) in `packages/engine/src/config/schema.ts`; S13 reads them for stale marking. A new `.dipo/office.yaml` key blocks every run until the pinned binary is rebuilt: the maintainer re-pins dipo right after this story merges, before the key is set in an office file.
- ADR lines, each with its Replaced line where 0028 says so: 0022 line 13 (the office file `.dipo/memory.md` holds standing rules beside `.dipo/planning.md`'s preferences, and a rule applies until the maintainer changes it) and section 2 (a `memory` proposal is a new kind, filed through the planning lane with no Ready gate); 0010 (the planning lane files a change to `.dipo/memory.md`); 0016 (a PR that changes only `backlog/`, role files and `.dipo/memory.md` takes the light path, one Replaced line); 0017 (the file, its validation and the settings `memory.ruleDays` and `memory.watchDays`).
- No probe: 0028 names none, and this story adds no tool to the chat's endpoint.

```dipo
branch: "DIPO-599/memory-rules-file"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the memory file parser reads well-formed rules with date, path and ADR, reports each malformed line, a line over 240 characters and a 41st rule as a problem naming the line, and reads a missing file as no rules"
    - kind: "automated"
      check: "(unit) a memory proposal of add, edit and remove is checked against the parsed file and refused with its reason for an unknown rule or a rule past the limits; a confirmed one becomes a planning-lane change to .dipo/memory.md only"
    - kind: "automated"
      check: "(unit) scripts/check-backlog-pr.ts passes a PR that changes only backlog files and a valid .dipo/memory.md, refuses one whose .dipo/memory.md has a malformed line, and refuses one that also changes a source file"
    - kind: "automated"
      check: "(unit) office config accepts memory.ruleDays and memory.watchDays with defaults 180 and 60 and refuses a non-positive value"
    - kind: "manual"
      check: "in a scratch office, ask the chat to remember a rule and answer Yes on its memory card"
      expect: "the office backlog PR changes only .dipo/memory.md with the new rule line, takes the light CI path and merges without a Ready step"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 dipo reads .dipo/memory.md from the base commit into rules, and a malformed line, a line over 240 characters or a 41st rule is left out with one notice naming the file and the line
- [ ] #2 a memory proposal of add, edit or remove shows as a card, and the maintainer's Yes files a planning-lane PR that changes only .dipo/memory.md, with no Ready gate
- [ ] #3 a PR that changes only backlog files and a valid .dipo/memory.md takes the light CI path, and one that also changes another path runs the full CI
- [ ] #4 office config accepts memory.ruleDays (default 180) and memory.watchDays (default 60), and the story says the maintainer re-pins dipo right after merge
- [ ] #5 the lines of 0022, 0010, 0016 and 0017 that 0028 names describe the rules file, each with its Replaced line where one is due
<!-- AC:END -->
