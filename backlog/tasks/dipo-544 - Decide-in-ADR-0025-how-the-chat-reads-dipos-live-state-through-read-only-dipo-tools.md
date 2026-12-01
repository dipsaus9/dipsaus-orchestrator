---
id: DIPO-544
title: >-
  Decide in ADR 0025 how the chat reads dipo's live state through read-only dipo
  tools
status: Done
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 09:23'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies: []
references:
  - docs/design/chat-cli/spec.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/decisions/0008-worker-adapter.md
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/workers/claude-cli/box-plan.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/context/secrets.ts
  - tools/box-probe/model-proxy.ts
  - docs/decisions/0025-chat-dipo-tools.md
modified_files:
  - docs/decisions/0025-chat-dipo-tools.md
priority: high
type: spike
ordinal: 502000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: We need to decide how the chat looks up dipo's live state (the desk, a story, a run's stream tail, the background, a PR's CI log) while it answers, so that its answers rest on facts it fetched instead of only the summary code sent, while it still cannot act.

The maintainer decided (2026-11-30): the chat gets read-only dipo tools, which Claude Code calls as MCP tools and the TUI shows as `dipo - <tool> (MCP)` (docs/design/chat-cli/screens/01-chat-working.txt). Actions stay cards the maintainer confirms (DIPO-525).

Today the chat session (kind planning) has only Read, Glob, Grep and the web (PLANNING_TOOLS, packages/engine/src/workers/claude-cli/tools.ts) and the `<context>` block of packages/engine/src/run/chat-facts.ts. Its read-only box reaches nothing but the model proxy, and a read-only plan is refused when it passes a flag such as --mcp-config (box-plan.ts).

Questions ADR 0025 answers, each with the options weighed and one recommended:
- Tools: which (desk, story, run tail, background, CI log, gate), their inputs, and the output each returns, built by engine code from engine reads.
- Transport: how the read-only box reaches them (an MCP endpoint the daemon serves on the route the box already uses for the model proxy, or another), how a session is bound to its own office and thread, and how the plan check changes from refusing --mcp-config to allowing only dipo's.
- Read only: what makes a write impossible, not just unlikely, and how 0023's measured --strict-mcp-config behaviour (U10) keeps other servers out.
- Limits: output sizes against the 0014 budgets, secrets (packages/engine/src/context/secrets.ts) kept out of every result, rate and timeout.
- Which decisions change: 0024, 0008 and 0023 name the lines; they change in the implementation story, not here.

0025 has status proposed, with probes in the manner of tools/box-probe (a read-only box calls one tool and gets its result; a write-shaped call is refused; a second office's data is unreachable). Every claim about how Claude Code loads an MCP server that no recorded probe measured is marked unmeasured and names its probe. The implementation story is written after 0025 is accepted.

Design: docs/design/chat-cli/ (spec.md and the screens it names). The mocks win; a cell difference is a bug (DIPO-520). A run short of budget hands what passes and lists the rest (DIPO-534).

```dipo
branch: "DIPO-544/adr-0025-chat-dipo-tools"
unknowns: []
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/decisions/0025-chat-dipo-tools.md exists with status proposed and answers each question, each with the options weighed and one recommended
- [x] #2 0025 names what makes a write through the tools impossible and the probe that shows it
- [x] #3 0025 has a Probes section with the steps and expected result of each probe
- [x] #4 0025 lists the lines of 0024, 0008 and 0023 the decision would change, and none of those files changes in this story
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 08:49 UTC: worker-failed
- Detail: the worker failed its start checks: model claude-opus-5-5 is not the planned sonnet
- Run: run_01M8RCESXTPY2H21WKASDC1WVD
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 1, failed 0 of 3
- Budget used: 73,472 of 800,000 tokens; 15 of 200 turns; 4 of 90 minutes
- Last good commit: 67eb922d7720ca2af2b14598b4addaf7743667b5

Resumed 2026-12-01 09:15 UTC; grants: none; note: the worker failed its start checks: model claude-opus-5-5 is not the planned sonnet
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 09:23 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 137,571 of 1,600,000 tokens
- Runs: 2; resumes: 1
- Parks: 2
  - 2026-11-30 18:08 UTC scope-violation: The part the worker delivered holds what looks like a secret: a private key; an AWS access key, in 1 file. dipo committed and pushed nothing, and the files stay in the box.
  - 2026-12-01 08:49 UTC worker-failed: the worker failed its start checks: model claude-opus-5-5 is not the planned sonnet
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
