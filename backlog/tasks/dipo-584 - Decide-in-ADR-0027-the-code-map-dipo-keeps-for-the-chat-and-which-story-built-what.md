---
id: DIPO-584
title: >-
  Decide in ADR 0027 the code map dipo keeps for the chat and which story built
  what
status: Done
assignee: []
created_date: '2026-12-03 21:29'
updated_date: '2026-12-04 07:46'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - docs/decisions/0027-code-map.md
  - docs/research/2026-12-01-chat-assistant.md
  - docs/research/2026-12-03-road-to-v0.1.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0003-milestones-and-quality-bar.md
modified_files:
  - docs/decisions/0027-code-map.md
priority: medium
type: spike
ordinal: 541000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: We need to decide what dipo knows about its code and how the chat queries it so that the chat answers where something is built or decided without re-reading the source.

Why (2026-12-03, maintainer): spike S3 of M7 (0003, docs/research/2026-12-01-chat-assistant.md section 5, requirements D1 to D3). In the chat test of 2026-12-02 the chat reasoned well over code it read, but read it again each time and did not link a symptom to the story that had just fixed it (T3). ADR 0003's Later list holds a codegraph context backend for workers (0014); this spike says what a map for the chat means for it.

Questions the new ADR 0027 answers, each with the options weighed and one recommended:
- What the map holds (D1): packages, modules and their purpose, the ADRs each follows, key symbols and their callers; built by code, never by a model, and from what.
- Which story built what: story to commit to files, from git and the backlog, and what this adds beyond 0025's `git_log`, which already names the PR of a squash title. The plan (D3: milestones, open stories, dependencies, ADRs) is read through 0025's state tools and the base copy; the map does not hold it.
- How the chat queries it: as tools on 0025's endpoint, with their inputs, results and sizes.
- When it is refreshed, what it costs, and its size against the chat's prompt budget; whether 0014 governs the chat's budget too.
- When the chat still reads the source (D2).
- What happens to the Later item of a codegraph backend for workers, and which lines of 0003, 0014 and 0025 change (in the implementation stories, not here).

0027 has status proposed, with a measurement on this repository of the map's size and build time. The implementation stories are written after it is accepted.

```dipo
branch: "DIPO-584/adr-0027-code-map"
unknowns: []
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/decisions/0027-code-map.md is written with status proposed and answers each question of the story, each with the options weighed and one recommended
- [x] #2 0027 records the map's size and build time measured on this repository
- [x] #3 0027 lists the lines of 0003, 0014 and 0025 the decision would change, and none of those files changes in this story
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-04 07:46 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 70,942 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
