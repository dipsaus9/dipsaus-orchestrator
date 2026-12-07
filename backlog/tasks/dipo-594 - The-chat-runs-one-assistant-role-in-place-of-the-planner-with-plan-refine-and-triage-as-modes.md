---
id: DIPO-594
title: >-
  The chat runs one assistant role in place of the planner, with plan, refine
  and triage as modes
status: Done
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-07 14:32'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0009-tui.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
  - packages/engine/src/prompts/templates.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/roles/parse.ts
  - packages/engine/src/records/caps.ts
  - packages/contract/src/office.ts
  - packages/engine/test/prompts/golden/system-planning-box-planner.md
  - tools/box-probe/RESULTS.md
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/src/prompts/contract/assistant-box.md
modified_files:
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0009-tui.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0023-skills-and-plugins.md
  - packages/engine/src/config/load.ts
  - packages/engine/src/overview/desk.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/prompts/contract/planning-box.md
  - packages/engine/src/prompts/roles/assistant.md
  - packages/engine/src/prompts/roles/planner.md
  - packages/engine/src/prompts/templates.ts
  - packages/engine/src/records/caps.ts
  - packages/engine/src/roles/parse.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/test/config/load.test.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/prompts/golden/system-planning-box-planner.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/roles/parse.test.ts
  - packages/engine/test/run/audit-session.test.ts
  - packages/engine/test/run/planning-questions.test.ts
  - packages/engine/test/run/planning-record.test.ts
  - packages/engine/test/run/planning-session.test.ts
  - packages/engine/test/workers/planning-tools.test.ts
  - packages/tui/src/ticker.ts
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 551000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to run as one assistant role that explains, steers, plans and runs retros in one thread, so that I never pick a thread kind and its prompt says what it really does for me.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers: a fix is a story one card files and starts (option C), approve and reject cards are bound to the gate and the head, the filing review is an audit-kind session of at most two rounds, and section 3's seven fix limits stay unchanged. This story is its first part, the role (0026 section 9).

Change, as 0026 sections 1.1 to 1.3 say (option A each):

- The L2 role `packages/engine/src/prompts/roles/planner.md` becomes `prompts/roles/assistant.md`: one text with one short section per job (explain and investigate with 0025's tools, steer with cards, plan as 0022 has it, retro) and the conduct shared by all (ask before assuming, recommendation first with full context, causes with file and line, check a claim before repeating it, recommend one option). The fix job's section comes with the fix proposal (a later story of 0026). The L2 stays byte-identical across offices and threads so it caches (0014).
- The L1 contract `prompts/contract/planning-box.md` is renamed `prompts/contract/assistant-box.md` (`prompts/templates.ts`, `run/planning-session.ts`). Its sections on the wider card table, the review of filings and fix proposals come with those stories.
- The reserved role name `assistant` is added beside `planner` in `RESERVED_ROLES` (`roles/parse.ts`); `planner` stays reserved (0017). The thread's run label `PLANNER_ROLE` (`records/caps.ts`) becomes `assistant`.
- The grant key becomes `grants.assistant` (0023); `grants.planner` is refused at office load with a message naming `grants.assistant`. No alias key (0001).
- A new thread stores no kind; old threads keep their stored kind value (0024).
- Unchanged, by 0026 section 1.1: the worker kind `planning`, `PLANNING_DIPO_TOOLS`, the `planning.*` config keys, commands and events, the office file of planning notes and the `planning_records` table.
- The golden file of the rendered planner L1+L2 (`packages/engine/test/prompts/golden/system-planning-box-planner.md`) is replaced by the rendered assistant L1+L2, `packages/engine/test/prompts/golden/system-assistant-box-assistant.md` (0014). Later stories (DIPO-592, DIPO-593, DIPO-599, DIPO-601) name these two files.
- ADR lines of 0026 section 9 that name the role: 0022 line 13 (the assistant role holds the interviewing standard and the conduct) and a Replaced line for the planner role; 0008 lines 7 and 148 and the first half of 193 (the assistant's thread session); 0002 line 39 (the assistant's thread) and line 130 (one assistant session); 0014 lines 14 (`assistant-box` in place of `planning-box`), 15 and 22 (the assistant golden file), with a Replaced line; 0023 lines 7, 52, 83, 84 and 114 (planner becomes assistant, `grants.planner` refused), with a Replaced line; 0009 line 51 (the office's planning session becomes the assistant's thread); 0017's reserved role names. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs 0026's P1 (the role changes only the appended prompt) and P7 (the longer prompt still caches) by hand at this story's test gate; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-594/assistant-role"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the thread session's plan built with the assistant role equals the plan built with the old planner role in argv, environment and every box file except the appended system prompt file, and the plan check passes it"
    - kind: "automated"
      check: "(unit) the rendered assistant L1+L2 matches its golden file and is byte-equal for two threads of two fixture offices"
    - kind: "automated"
      check: "(unit) an office role file named assistant or planner is refused as reserved, an office config with grants.planner is refused at load naming grants.assistant, and grants.assistant reaches the thread's session"
    - kind: "manual"
      check: "run 0026's probes P1 and P7 on a scratch office as tools/box-probe/probe.sh does"
      expect: "P1: the two plans differ only in the appended prompt file and system/init lists the same tools and MCP servers; P7: the second request reads L1+L2 from the cache"
    - kind: "manual"
      check: "open the chat, ask why a story waits, then ask to plan a new story in the same thread"
      expect: "one thread answers both with no kind picked; the run label in the rooms reads assistant"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the chat's thread runs the assistant role, one L2 text with a section per job and the shared conduct, and the L1 contract is renamed assistant-box
- [x] #2 the thread's plan differs from the planner's only in the appended system prompt file, and the plan check passes it unchanged
- [x] #3 assistant is a reserved role name beside planner, the thread's runs carry the role label assistant, and grants.planner is refused at load naming grants.assistant
- [x] #4 the ADR lines of 0022, 0008, 0002, 0014, 0023, 0009 and 0017 that 0026 names for the role say assistant, with Replaced lines for the planner role
- [x] #5 the story says the maintainer runs P1 and P7 at its test gate and the builder records them in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-07 14:32 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 154,292 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
