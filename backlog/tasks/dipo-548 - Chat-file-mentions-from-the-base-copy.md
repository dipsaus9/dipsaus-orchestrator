---
id: DIPO-548
title: 'Chat: @ file mentions from the base copy'
status: Done
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 09:21'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-546
references:
  - docs/design/chat-cli/spec.md
  - docs/design/chat-cli/screens/03-input-menus.txt
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/context/secrets.ts
modified_files:
  - docs/design/chat-cli/screens/03-input-menus.txt
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.ts
  - packages/engine/src/context/index.ts
  - packages/engine/src/context/mentions.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/context/mentions.test.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/mentions.ts
  - packages/tui/src/planning.tsx
  - packages/tui/test/support/mock-screens.ts
priority: high
type: feature
ordinal: 506000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to point the chat at a file with @, so that it reads exactly the file I mean instead of searching for it.

03-input-menus.txt, the @ caption. `@` lists the paths of the read-only base copy the session reads, matched on any part of the path; tab completes; the chosen path goes into the message as `@path`. `chat.message` carries the mentioned paths; the engine reads each from the base copy and adds its text to the message within the 0014 budget. A secret file name (packages/engine/src/context/secrets.ts) is listed by path only and never read.

Design: docs/design/chat-cli/ (spec.md and the screens it names). The mocks win; a cell difference is a bug (DIPO-520). A run short of budget hands what passes and lists the rest (DIPO-534).

```dipo
branch: "DIPO-548/chat-file-mentions"
unknowns:
  - q: "The 03 mock lists resume.ts, resume-caps.ts, reattach.ts and review-launch.ts for 'packages/engine/src/run/res', but reattach.ts and review-launch.ts match 'res' under no rule (not a substring, not a subsequence, not a prefix). Which matching rule should @ use, or should the mock's rows be corrected so that the list follows that rule?"
    status: "resolved"
    answer: "The mock is wrong. Use the palette's fuzzyMatch for @ (one matching rule in the TUI), ranking files whose name starts with the typed text first. Redraw the four rows of 03-input-menus.txt from the real tree under that rule (resume.ts, resume-caps.ts, resumption.ts, then the next match) and name the mock change in the PR."
  - q: "How should the TUI get the base copy's path list for the @ menu: a new read in packages/contract (reads.schema.json and office.ts, which DIPO-547 also changes), or a list the engine already sends with the chat state?"
    status: "resolved"
    answer: "A list"
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) the @ caption of 03-input-menus.txt passes expectScreen"
    - kind: "automated"
      check: "(unit) a message with @path carries the path and the engine adds the file's text within the budget; a secret file is never read"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 @ lists and completes base copy paths as 03-input-menus.txt shows
- [x] #2 A mentioned file's text goes with the message within the 0014 budget; a secret file name is never read
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 08:23 UTC: ambiguous-spec
- Detail: The 03 mock lists resume.ts, resume-caps.ts, reattach.ts and review-launch.ts for 'packages/engine/src/run/res', but reattach.ts and review-launch.ts match 'res' under no rule (not a substring, not a…
- Run: run_01M8RAZ955F7EP8853DFW4R50J
- Criteria met: 1 of 2 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 98,167 of 300,000 tokens; 37 of 90 turns; 3 of 45 minutes
- Last good commit: ff345e47e74b819f6684f7ffb37a39db2ffb3c5b

Resumed 2026-12-01 08:47 UTC; grants: none; note: The mock is wrong. Use the palette's fuzzyMatch for @ (one matching rule in the TUI), ranking files whose name starts with the typed text first. Redraw the four rows of 03-input-menus.txt from the re…

Parked 2026-12-01 08:49 UTC: ambiguous-spec
- Detail: How should the TUI get the base copy's path list for the @ menu: a new read in packages/contract (reads.schema.json and office.ts, which DIPO-547 also changes), or a list the engine already sends wit…
- Run: run_01M8RAZ955F7EP8853DFW4R50J
- Criteria met: 1 of 2 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 140,444 of 300,000 tokens; 55 of 90 turns; 5 of 45 minutes
- Last good commit: cf936ea9eaddf9e6600c260ed2aee0791fc5329e

Resumed 2026-12-01 08:53 UTC; grants: none; note: A list

Parked 2026-12-01 08:57 UTC: budget-exceeded
- Detail: turn cap (--max-turns) after 36 turns
- Run: run_01M8RAZ955F7EP8853DFW4R50J
- Criteria met: 1 of 2 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 237,006 of 300,000 tokens; 91 of 90 turns; 8 of 45 minutes
- Last good commit: 081d8442eabee2d6a7b870ad984378782a6122ce

Resumed 2026-12-01 09:15 UTC; grants: budget +150,000 tokens, +45 turns, +23 minutes; note: Carry on with the answers you have: palette fuzzyMatch, and the list the engine already sends. Finish the @ menu, run verify and hand the PR.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 09:21 UTC
- Criteria met: 2 of 2 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 301,961 of 450,000 tokens
- Runs: 1; resumes: 3
- Parks: 3
  - 2026-12-01 08:23 UTC ambiguous-spec: The 03 mock lists resume.ts, resume-caps.ts, reattach.ts and review-launch.ts for 'packages/engine/src/run/res', but reattach.ts and review-launch.ts match 'res' under no rule (not a substring, not a…
  - 2026-12-01 08:49 UTC ambiguous-spec: How should the TUI get the base copy's path list for the @ menu: a new read in packages/contract (reads.schema.json and office.ts, which DIPO-547 also changes), or a list the engine already sends wit…
  - 2026-12-01 08:57 UTC budget-exceeded: turn cap (--max-turns) after 36 turns
- Grants: 1
  - 2026-12-01 09:15 UTC budget +150,000 tokens, +45 turns, +23 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 3
<!-- SECTION:FINAL_SUMMARY:END -->
