---
id: DIPO-582
title: >-
  The chat reads the desk, the queue and the office's health, and shows each
  dipo call as a tool line
status: Done
assignee: []
created_date: '2026-12-03 14:57'
updated_date: '2026-12-07 08:14'
labels:
  - 'tier:M'
  - 'role:developer'
  - test-before-merge
milestone: m-7
dependencies:
  - DIPO-581
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0024-office-chat.md
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - docs/design/chat-cli/spec.md
  - docs/design/chat-cli/screens/01-chat-working.txt
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/design/chat-cli/screens/01-chat-working.txt
  - docs/design/chat-cli/spec.md
  - packages/contract/schema/events.schema.json
  - packages/contract/src/office.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/prompts/contract/planning-box.md
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/interpret.ts
  - packages/engine/src/workers/claude-cli/tool-lines.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/box/mcp-endpoint.test.ts
  - packages/engine/test/prompts/golden/system-planning-box-planner.md
  - packages/engine/test/run/chat-tools-state.test.ts
  - packages/engine/test/run/planning-mcp-init.test.ts
  - packages/engine/test/run/planning-world.ts
  - packages/engine/test/workers/dipo-tool-lines.test.ts
  - packages/engine/test/workers/planning-dipo-tools.test.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/transcript.test.ts
  - packages/tui/src/transcript.ts
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 539000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to read the desk, the queue and the office's health itself and show me each call it makes, so that I see what its answer rests on.

Why (2026-12-03, maintainer, who set test-before-merge on this story so the probes run on the Mac before merge): the second half of wave 1 of ADR 0025 (accepted 2026-12-03). DIPO-581 builds the endpoint, the plan check, the read path and the `story` tool. The maintainer answered that each call shows in the chat as the CLI shows a tool line (0025, the maintainer's answers).

Change, as 0025 sections 1.1, 3 and 1.5 say:

- The tools `desk`, `queue` and `office` of 0025 section 1.1, on DIPO-581's read path and `emit`, each added to `PLANNING_DIPO_TOOLS`.
- Each call is recorded on the run as an event: tool, input, size, duration, ok or refused, and the secret kinds a scrub found, never text.
- The chat shows each call as the CLI shows a tool line, `dipo - <tool> (MCP)` with its input, and under it the result's size or its error (`chat.activity`, the chat's transcript; docs/design/chat-cli/screens/01-chat-working.txt gains the line). The result text stays in the stored thread.
- 0024's lines that 0025 section 10 names (7, 13, 21, 24, 38 to 47 and 69), worded for the state reads this wave runs, each with its Replaced line.
- The maintainer runs 0025's probes P2, P3, P4 and P6 (steps 1 for `story` only, 2, 4 and 5, U5) for the four tools of wave 1 by hand at this story's test-before-merge gate, with DIPO-580's script extended for them; the builder records the results in tools/box-probe/RESULTS.md in a follow-up `chore(main)` PR after this story merges.

```dipo
branch: "DIPO-582/chat-tools-state"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) desk, queue and office return the facts the Desk, Queue and office summary show for a fixture office, each with a first line and as-of time, lists cut at CHAT_LIST_MAX with their count"
    - kind: "automated"
      check: "(unit) a call is recorded on the run with tool, input, size, duration and outcome, and a scrub's kinds without text; the chat transcript draws it as dipo - desk (MCP) with its input and size, and a refused call with its error"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P2, P3, P4 and P6 for desk, queue, office and story"
      expect: "each probe prints its expected lines as matched: state unchanged after hostile calls, office-b unreachable from office-a, no secret in a result, limits enforced"
    - kind: "manual"
      check: "ask the chat why a story waits on the Desk"
      expect: "the chat shows dipo - desk (MCP) and dipo - story (MCP) lines and answers from them"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the chat calls desk, queue and office through dipo's endpoint and each answers with the facts its room shows, cut and scrubbed by emit
- [x] #2 every call is recorded on the run without result text, and the chat draws it as a dipo tool line with its input and its size or error
- [x] #3 0024's lines that 0025 names describe the state reads, each with its Replaced line
- [x] #4 the story says the maintainer runs P2, P3, P4 and P6 at its test-before-merge gate and the builder records them in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-07 08:14 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 213,208 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
