---
id: DIPO-601
title: >-
  Every chat thread starts with my rules and watch list and reads the rest with
  the memory tool
status: Done
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-10 16:04'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-594
  - DIPO-599
  - DIPO-600
  - DIPO-597
references:
  - docs/decisions/0028-chat-memory.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0022-planning-sessions.md
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - tools/box-probe/RESULTS.md
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/contract/src/office.ts
modified_files:
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0028-chat-memory.md
  - packages/contract/schema/reads.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.test.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/office/feature.ts
  - packages/engine/src/office/manager.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/prompts/task/planning-memory.md
  - packages/engine/src/prompts/task/planning-roles.md
  - packages/engine/src/prompts/task/planning.md
  - packages/engine/src/prompts/templates.ts
  - packages/engine/src/roles/base.ts
  - packages/engine/src/roles/memory.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/planning-memory-section.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/views/memory.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/prompts/golden/first-message-planning-memory.md
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/prompts/planning-memory.test.ts
  - packages/engine/test/prompts/task.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - packages/engine/test/run/chat-tools-memory.test.ts
  - packages/engine/test/views/memory.test.ts
  - tools/box-probe/RESULTS.md
  - tools/box-probe/mcp-probe.sh
priority: high
type: feature
ordinal: 558000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want every chat thread to start with my standing rules and the newest watch items, and to read the rest with one tool, so that the chat applies what I decided before and names the rule when one decides an answer.

Why (2026-12-07, maintainer): the third part of ADR 0028 (accepted 2026-12-07), option C of section 4: memory in the first message and by one more tool on 0025's endpoint. It replaces the rule that nothing carries across threads except the repository (0024's Replaced list).

Change, as 0028 sections 4, 5 and 6 say:

- The first message (`packages/engine/src/run/planning-session.ts`, beside the preferences section of `.dipo/planning.md`) gets a `memory` section before the facts of the place: the rules of DIPO-599 in full when they fit in 4,000 characters, otherwise the newest that fit with a marker naming the `memory` tool; the 10 newest watch items of DIPO-600, one line each of at most 160 characters with sightings and age. The newest retro note's path is left out: M8 has not defined where retro notes live, so the M8 retro-note story adds that line. The whole section stays within about 6,000 characters. A malformed rule line is skipped with a notice line. The section is in the first message, never in L1 or L2.
- Stale marking by code (section 5): a rule whose path no longer exists on the base, whose ADR is gone, or decided more than `memory.ruleDays` ago is marked `check`; a watch item not seen for `memory.watchDays` is marked `stale`. Code never drops or rewrites an entry.
- A contract read `office.memory` (`packages/contract/src/office.ts`, beside `office.ideas`) returns the parsed rules with their `check` marks and load problems, and the watch list with sightings, age and `stale` or due marks. The `memory` tool and DIPO-602's views read it; no second copy of the marking.
- A read tool `memory` on 0025's endpoint (`packages/engine/src/run/chat-tools.ts`, `packages/engine/src/workers/claude-cli/tools.ts`): input `kind` (`rules`, `watch` or `all`, default `all`) and for `watch` an optional `state` (`watching`, `stale`, `filed`). It returns every entry with its mark, rules from the base copy and the watch list from the query-only connection, cut and scrubbed by `emit` like every result. `PLANNING_DIPO_TOOLS` grows by one, and the plan check's exact list with it.
- The assistant's L1 contract (`packages/engine/src/prompts/contract/assistant-box.md`, as DIPO-594 renamed it): standing rules apply; name the rule when one decides an answer; a rule that conflicts with the code or an ADR is a finding, not an order, and the chat says so and offers a memory card to change it; offer a `watchlist file` card for an item due for a story; offer a drop or renew card for a stale entry at the retro and when the place is Retro. The golden file `packages/engine/test/prompts/golden/system-assistant-box-assistant.md` is updated, and a sample first message with its memory section becomes a new golden file (0014).
- ADR lines, each with its Replaced line where 0028 says so: 0014 line 14 (the L1 rule), line 22 (golden files) and line 96 (caching: the memory section is in the first message); 0025 line 8 and the table of section 1.1 (one more read tool, the tool count of line 195), sections 1.5 and 8 (its result is cut like the others) and section 10; 0024 line 7 (one sentence: the chat has a memory), section 3 (the memory section; line 52 covers rules too, by card only) and section 4 (the memory card and the watchlist lines); 0024's Replaced list (nothing carried across threads except the repository); 0022 line 12 (what it knows) and line 18 (a thread's end loses no rule or watch item). Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- The maintainer runs 0025's probes P2, P3, P4 and P6 for the `memory` tool by hand at this story's test gate, with DIPO-580's probe script extended for it; the builder records the results in tools/box-probe/RESULTS.md. 0028 itself names no probe.

```dipo
branch: "DIPO-601/memory-in-thread"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the first message of a fixture office holds a memory section with all rules under 4,000 characters, the newest rules and the tool marker over it, the 10 newest watch items within 160 characters each, the whole within about 6,000 characters, and a notice for a malformed line"
    - kind: "automated"
      check: "(unit) a rule naming a missing path or ADR, or older than memory.ruleDays, is marked check; a watch item unseen for memory.watchDays is marked stale; nothing is dropped; office.memory returns the rules, the watch list and their marks"
    - kind: "automated"
      check: "(unit) the memory tool returns rules, watch or all, filters watch by state, and is cut and scrubbed by emit; PLANNING_DIPO_TOOLS holds it and the plan check compares the longer list"
    - kind: "automated"
      check: "(unit) the rendered assistant L1 matches packages/engine/test/prompts/golden/system-assistant-box-assistant.md with the standing-rules rule, and the sample first message matches its new golden file"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P2, P3, P4 and P6 for the memory tool"
      expect: "each probe prints its expected lines as matched: state unchanged after hostile calls, office-b unreachable from office-a, no secret in a result, limits enforced"
    - kind: "manual"
      check: "with a rule in .dipo/memory.md on the base, open a new chat thread and ask a question that rule decides"
      expect: "the chat answers by the rule and names it"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 a new thread's first message holds the memory section within its sizes: rules in full up to 4,000 characters or the newest with a tool marker, and the 10 newest watch items, about 6,000 characters in all
- [x] #2 code marks a rule check for a missing path or ADR or past memory.ruleDays and a watch item stale past memory.watchDays, and drops nothing
- [x] #3 the contract read office.memory returns the parsed rules, the watch list and their check, stale and due marks
- [x] #4 the chat calls the memory tool through dipo's endpoint for rules, watch or all, cut and scrubbed by emit, and the assistant L1 and its golden files carry the standing-rules rule
- [x] #5 the lines of 0014, 0022, 0024 and 0025 that 0028 names describe memory in a thread, each with its Replaced line, 0024's for nothing carried across threads
- [x] #6 the story says the maintainer runs 0025's P2, P3, P4 and P6 for the memory tool at its test gate and the builder records them in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-10 16:04 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 322,051 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
