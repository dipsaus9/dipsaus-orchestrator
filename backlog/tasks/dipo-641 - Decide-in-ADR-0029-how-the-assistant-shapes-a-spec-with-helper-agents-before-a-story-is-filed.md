---
id: DIPO-641
title: >-
  Decide in ADR 0029 how the assistant shapes a spec with helper agents before a
  story is filed
status: Done
assignee: []
created_date: '2026-12-23 08:36'
updated_date: '2026-12-23 09:25'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - docs/decisions/0029-shaping.md
  - docs/research/2026-12-21-shaping.md
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0007-state-database.md
  - docs/decisions/0012-story-standard.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
  - docs/decisions/0020-park-and-resume.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/vision.md
modified_files:
  - docs/decisions/0029-shaping.md
priority: high
type: spike
ordinal: 593000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: We need to decide how the assistant shapes a spec with the maintainer, starting helper agents that research, try out and test, before any story is filed, so that the maintainer works out real specs with dipo and dipo files stories an agent can build without asking.

Why (2026-12-21, maintainer): the maintainer built the slides of a talk in a Claude Code session instead of in dipo (2026-12-14 to 2026-12-16, about 110 messages, 14 PRs), because dipo only builds work specified up front: each of about 80 remarks on a slide would have been a story, there is no preview while work goes on, and an office reads no source outside its repository. The maintainer asked that dipo first define real specs together, by testing and fixing or by refining, and always act as the orchestration tool that starts agents allowed to do these tasks. docs/research/2026-12-21-shaping.md records the session, why dipo could not do it, the design (the read-only thread proposes helpers, a researcher, a tryout and a tester, on the maintainer's Yes; a spec draft code stores; stories written from it; promotion of a tryout through a story) and the maintainer's three answers of 2026-12-21: tryout code may become the story's code; sources outside the office only with the maintainer's permission; shaping is the assistant's plan mode and a thread can do both.

Questions the new ADR 0029 answers, each with the options weighed and one recommended, starting from the research's Q1 to Q11:
- Helpers: the kinds (researcher, tryout, tester), their boxes, grants, caps and run slots (Q1, Q5, Q8, Q9), the tester's new box (today's test box serves only a story In Review, and the check box runs no product), the dev port forwarded for a preview while a tryout or tester runs, and how a helper's result reaches the thread (Q7).
- The tryout against 0026's rejection of a writable session tied to the thread with no story: which story paths it still needs and why the rejection does not hold, or else a tryout that is a story of a new type.
- The way to a writable helper: the maintainer's remark as the maintainer's own text, the assistant's own text only through a card (Q2).
- Sources outside the office: the permission, its scope and the web (Q3, Q10), and files handed in (Q6). The permission is a permission check, so the ADR lists what its implementation stories must test under CLAUDE.md's guard rule.
- The spec draft: how code stores it, how often the maintainer confirms it (Q11), where research lives (Q4), and how what a builder needs reaches the story text.
- Promotion: how a promoted tryout's code enters a story so the review sees every tryout line (the research recommends: the story starts from the base and dipo merges the tryout into the story branch), or the tryout stays a reference named in the story's extra instructions and the builder starts fresh. The maintainer's approval of a tryout is not a review.
- The lines of 0002, 0007, 0008, 0010, 0012, 0014, 0017, 0020, 0022, 0023, 0024, 0025, 0026 and vision.md (offices that do not know each other, "Prepare first", isolated offices, "all work is a story", and principle 2, each for the shaping step only) that change (in the implementation stories, not here).

0029 has status proposed and a probe for each claim about Claude Code or a box. The implementation stories are written after it is accepted.

```dipo
branch: "DIPO-641/adr-0029-shaping"
unknowns: []
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/decisions/0029-shaping.md is written with status proposed and answers each question of the story, each with the options weighed and one recommended
- [x] #2 0029 lists the lines of 0002, 0007, 0008, 0010, 0012, 0014, 0017, 0020, 0022, 0023, 0024, 0025, 0026 and vision.md the decision would change, and none of those files changes in this story
- [x] #3 0029's probes cover each claim about Claude Code or the boxes it makes, each with steps and an expected result
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-23 09:25 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 325,839 of 2,000,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
