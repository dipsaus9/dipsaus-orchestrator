---
id: DIPO-585
title: Decide in ADR 0028 the chat's memory of decisions and gaps across threads
status: Done
assignee: []
created_date: '2026-12-03 21:29'
updated_date: '2026-12-04 09:16'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-583
references:
  - docs/decisions/0028-chat-memory.md
  - docs/research/2026-12-01-chat-assistant.md
  - docs/research/2026-12-03-road-to-v0.1.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0007-state-database.md
modified_files:
  - docs/decisions/0028-chat-memory.md
priority: medium
type: spike
ordinal: 542000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: We need to decide where the chat keeps what the maintainer decided and the gaps it watches so that a rule decided in one thread holds in the next without being told again.

Why (2026-12-03, maintainer): spike S4 of M7 (0003, docs/research/2026-12-01-chat-assistant.md section 5, requirements H1 and F4). Each thread starts from the base copy and the place's facts; a decision such as "the code wins over a stale mock" or a gap the maintainer chose not to file yet is lost when the thread ends. M8's retro ritual and its notes (docs/research/2026-12-03-road-to-v0.1.md) build on the same memory.

Questions the new ADR 0028 answers, each with the options weighed and one recommended:
- What is kept: the maintainer's decisions and rules and the watch list of gaps. M8's retro note in the repository is given (docs/research/2026-12-03-road-to-v0.1.md); this ADR says how a thread reads it. How the watch list differs from stories on the tech-debt milestone, which replaced a not-now list.
- Where it lives: the office's local state (0007), the repository, or both, against the rule that local state is never the only copy of a story fact.
- What the chat may write there without asking, and what needs the maintainer's yes, within J1 and 0025: the chat never writes dipo's state except through a command the maintainer confirms or a reviewed PR.
- How it reaches a thread: in the first message, by a tool on 0025's endpoint, or both, and its size.
- How an entry is shown, changed and removed by the maintainer, and how it goes stale.
- Which lines of 0022, 0024, 0007, 0014 (the first message's layers and their golden files) and 0025 (a read tool for memory) change (in the implementation stories, not here).

0028 has status proposed. The implementation stories are written after it is accepted.

```dipo
branch: "DIPO-585/adr-0028-chat-memory"
unknowns: []
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/decisions/0028-chat-memory.md is written with status proposed and answers each question of the story, each with the options weighed and one recommended
- [x] #2 0028 lists the lines of 0022, 0024, 0007, 0014 and 0025 the decision would change, and none of those files changes in this story
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-04 09:16 UTC
- Criteria met: 2 of 2 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 61,014 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
