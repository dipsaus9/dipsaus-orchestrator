---
id: DIPO-535
title: Check that each mock gap names a story that is open and names the screen
status: Refined
assignee: []
created_date: '2026-11-30 10:28'
updated_date: '2026-11-30 10:28'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-4
dependencies:
  - DIPO-526
references:
  - packages/tui/test/support/mock-screens.ts
  - packages/tui/test/support/mock-screens.test.ts
priority: medium
type: feature
ordinal: 496000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a screen handed to a story in the mock gap list to be one that story's task names, so that no story grows past its tier unseen and no screen is left with a story that is already Done.

Why (2026-11-30, maintainer): builders of other stories added screens to DIPO-526 through KNOWN_GAPS in packages/tui/test/support/mock-screens.ts (06, the 07-states.txt C5 states, rows of 03 and 04) that 526's task never named, and 526 ran out of turns. DIPO-523 reached Done while KNOWN_GAPS still named it for 02-chat-room.txt, so that screen had no owner left.

Change: the guard of packages/tui/test/support/mock-screens.test.ts (guardProblems) also checks each KNOWN_GAPS entry against the backlog: the story it names has a task file under backlog/tasks/, its status is not Done, and its task file names the entry's screen file (for example `07-states.txt`) in its description or references. A failing entry names the entry, the story and which of the three is missing. A builder who hands a screen to another story then has to change that story's task or file a new one, which the reviewer sees. The test reads the task files of the checkout; it runs no Backlog CLI. Entries already fail today (DIPO-530 is Done and still owns 15-budget-and-failed.txt, 16-narrow.txt and 17-themes.txt): before turning the check on, the builder asks the maintainer one question that lists every entry failing on the base, and the maintainer names the owner of each (an open story, or a new one the maintainer files). The builder does not edit other stories' tasks.

```dipo
branch: "DIPO-535/gap-list-owner-check"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) guardProblems reports an entry whose story has no task file, one whose story is Done, and one whose task does not name the screen file; a valid entry passes"
    - kind: "automated"
      check: "(unit) the guard over the real KNOWN_GAPS and backlog/tasks passes, with each entry the maintainer re-owned"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each KNOWN_GAPS entry must name a story with a task file, a status other than Done, and a task that names the entry's screen file
- [ ] #2 A failing entry is reported with the entry, the story and what is missing
- [ ] #3 Entries that fail on the base are listed in one question to the maintainer, and each gets the owner the maintainer names
- [ ] #4 The guard over the real KNOWN_GAPS and backlog/tasks passes
<!-- AC:END -->
