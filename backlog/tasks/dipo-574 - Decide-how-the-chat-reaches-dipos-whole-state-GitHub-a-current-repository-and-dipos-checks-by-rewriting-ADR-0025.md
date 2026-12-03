---
id: DIPO-574
title: >-
  Decide in ADR 0025 how the chat reaches dipo's whole state, GitHub, a current
  repo and checks
status: Done
assignee: []
created_date: '2026-12-02 15:05'
updated_date: '2026-12-03 08:19'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies: []
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/research/2026-12-01-chat-assistant.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0021-worker-isolation.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/workers/claude-cli/box-plan.ts
  - packages/engine/src/context/secrets.ts
  - tools/box-probe/model-proxy.ts
modified_files:
  - docs/decisions/0025-chat-dipo-tools.md
priority: high
type: spike
ordinal: 531000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: We need to decide how the chat gets the facts behind an answer from dipo itself (any story's or run's record, a PR's checks and CI log, main and the story branches as they are now, and the result of a check dipo runs) so that the maintainer stops fetching them by hand and the chat stops guessing.

Why (2026-12-02, maintainer): M7 makes the chat the maintainer's assistant (0003, docs/research/2026-12-01-chat-assistant.md, spike S1). The test of section 6 of that research doc put eight questions to the chat. It reasoned well over the code but fell short wherever the answer lived outside its base copy:
- T2: asked why DIPO-569 and DIPO-570 were not runnable, it guessed a lane journal entry. The cause was a ready-decision block dipo's structural check recorded on PR #858, held in the office database, which no tool reaches.
- T3: it could not see PR #871's checks or the cancelled macOS job, and asked the maintainer to run two commands.
- T2, T6: it could not run a test or `git log`, so it could neither confirm the `od` cause nor see #875, merged that morning. Its base copy is made once per session.

Proposed ADR 0025 (spike DIPO-544, not yet built) gives the chat six read-only tools over the place it is in (desk, story, run tail, background, stored CI log, gate) through an MCP endpoint on the model proxy's listener. Its open questions leave live GitHub out and assume no command is in reach.

Questions the rewritten 0025 answers, each with the options weighed and one recommended:
- State (B1, B2): which reads beyond the six reach the whole office: the queue and next up, sessions, open questions, the daemon's health and version, any story or run by id and its history (run steps, park and resume history, hosts and agents, box parts), the backlog PR blocks and lane journal, claims, notices, drafts and ideas, the retro's figures. How each result is cut to a size and scrubbed of secrets.
- Digests (B3): one call that answers why a story waits, built by engine code from these reads; what it holds.
- GitHub (B1): whether PRs, their checks and a failing job's log come live through the daemon's own `gh`, from what the engine stored, or both, and how rate limits and a missing log show.
- A current repository (B4): whether the chat reads main and the story branches through dipo tools over git's objects (log, show, diff, a file at a ref), the base copy refreshed per message, or both.
- Checks (E1): how the chat asks dipo to run verify, one test file, the Ready gate on a story or a check against a branch's tree without writing, where it runs (a box of dipo's, never the chat's read-only box), what it costs against the run slots and caps, and how its output comes back. Whether a check needs a card or runs freely (C2 says reads and checks run freely). S1 decides only the read-only box a check runs in; the chat's writable box and how a fix shows in the caps and the retro belong to S2.
- What stays impossible: the chat still cannot write dipo's state, the backlog or a branch through any of this, and a check cannot change the repository it runs on.
- Which decisions change: the lines of 0022, 0024, 0008, 0021 and 0014 the decision would change. They change in the implementation stories, not here.

Transport, session binding and the plan check stay as 0025 decides them (one MCP endpoint on the model proxy's listener, bound by peer address); the rewrite extends them only where a new read or a check needs it. 0025 keeps status proposed, with probes in the manner of tools/box-probe extended to the new reads, git, GitHub and a check. Every claim about Claude Code that no recorded probe measured is marked unmeasured. The implementation stories are written after 0025 is accepted. The other spikes of M7 (the assistant role and its writable box, the code map, memory across threads) are separate.

```dipo
branch: "DIPO-574/adr-0025-chat-reach"
unknowns: []
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/decisions/0025-chat-dipo-tools.md is rewritten with status proposed and answers each question of the story (state, digests, GitHub, a current repository, checks, what stays impossible), each with the options weighed and one recommended
- [x] #2 0025 names what keeps every new read and every check from writing dipo's state, the backlog or a branch, and the probe that shows it
- [x] #3 0025's Probes section covers the new reads, git, GitHub and a check, each with its steps and expected result, and every claim about Claude Code that no recorded probe measured is marked unmeasured and names its probe
- [x] #4 0025 lists the lines of 0022, 0024, 0008, 0021 and 0014 the decision would change, and none of those files changes in this story
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-03 08:19 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 139,456 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
