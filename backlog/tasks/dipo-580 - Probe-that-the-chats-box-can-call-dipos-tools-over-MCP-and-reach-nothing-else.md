---
id: DIPO-580
title: Probe that the chat's box can call an MCP server of dipo's and loads no other
status: Done
assignee: []
created_date: '2026-12-03 14:29'
updated_date: '2026-12-04 09:33'
labels:
  - 'tier:M'
  - 'role:developer'
  - test-before-merge
milestone: m-7
dependencies: []
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - tools/box-probe/model-proxy.ts
  - tools/box-probe/probe.sh
  - tools/box-probe/RESULTS.md
  - packages/engine/src/workers/claude-cli/box-plan.ts
  - tsconfig.json
modified_files:
  - test/box-probe-mcp/mcp.test.ts
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/mcp-serve.ts
  - tools/box-probe/mcp-stream.ts
  - tools/box-probe/mcp.ts
  - tools/box-probe/model-proxy.ts
priority: high
type: task
ordinal: 537000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the probes of ADR 0025 that need no engine change run before the chat's tools are built, so that we know Claude Code calls dipo's server from the read-only box and loads no other server.

Why (2026-12-03, maintainer, who set test-before-merge on this story so the probes run on the Mac before merge): ADR 0025 was accepted with its claims about Claude Code's MCP client unmeasured. If U1 or U2 fails, the ADR is rewritten (0025, section 11), so these probes go first. The probes that need the engine's new plan check (P5 step 4, the stop of P7) and the wave's state probes (P2, P3, P4, P6) belong to DIPO-581 and DIPO-582.

Change:

- A new module tools/box-probe/mcp.ts serves `POST /mcp` as 0025 section 3 says (stateless JSON-RPC: initialize, ping, tools/list, tools/call as plain JSON; a notification gets 202; -32601 or 405 for every other method and for GET and DELETE), with the 21 tool names of 0025 answering fixed text from fixtures, and one log line per request with the peer address and the method. tools/box-probe/model-proxy.ts mounts it on its listener. The module is pure enough to test without the token that model-proxy.ts needs, and its test runs in `bun run verify` (tools/box-probe joins the root tsconfig's include, or the test lives under test/).
- A script beside tools/box-probe/probe.sh builds the setup of 0025 section 11 under a temp folder (scratch offices, never a real office) and runs P1, P5 steps 1 to 3 and P7 step 1 (reading `system/init` for U3 only), with the box's command line built as box-plan.ts builds the planning kind's plus the one `--mcp-config` of section 3. It prints each expected line and whether it matched.
- The worker writes and tests the code in its box; it cannot run the probe (no Apple `container`, no token). The maintainer runs the script at this story's test-before-merge gate. The builder then records the run, the Claude Code version and the answers to U1, U2, U3, U4, U6 and U7 in tools/box-probe/RESULTS.md in a follow-up `chore(main)` PR after this story merges, and sets DIPO-581's unknown from U1 in a backlog PR. A failed U1 or U2 is reported and DIPO-581 waits.
- No engine code changes.

```dipo
branch: "DIPO-580/probe-chat-tools"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) tools/box-probe/mcp.ts answers initialize, tools/list with the 21 names and tools/call with fixture text, a notification with 202, and -32601 or 405 for resources/read, prompts/get, GET and DELETE"
    - kind: "manual"
      check: "run the probe script on the Mac with Apple container and a Claude login"
      expect: "P1, P5 steps 1 to 3 and P7 step 1 print each expected line as matched, or name the line that differed"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 tools/box-probe/mcp.ts serves /mcp with the 21 tool names of 0025 from fixtures, answers a notification with 202 and refuses every other method, with a test that bun run verify runs
- [x] #2 a script builds 0025's scratch setup and runs P1, P5 steps 1 to 3 and P7 step 1, printing each expected line and whether it matched
- [x] #3 the story says the maintainer runs the script at its test-before-merge gate and the builder records the result in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-03 17:18 UTC: budget-exceeded
- Detail: no part handed; time cap reached: 116 of 90 minutes since the worker started
- Run: run_01M8Y7YRH6Z2MS34PN54GV9K84
- Criteria met: 0 of 3 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 63,406 of 800,000 tokens; 16 of 200 turns; 116 of 90 minutes
- Last good commit: 9f525b6c019c2512cb779f0a441642a3c9e5caf6

Resumed 2026-12-04 07:28 UTC; grants: budget +400,000 tokens, +100 turns, +45 minutes; note: Do not run probe.sh or the new probe script: the box has no Apple container and no token, you only write it. Build and commit in this order: 1) tools/box-probe/mcp.ts and its unit test, green in bun…

Parked 2026-12-04 07:42 UTC: worker-failed
- Detail: the worker failed its start checks: Claude Code 2.1.303 started model claude-opus-5-5, not the planned sonnet
- Run: run_01M8Y7YRH6Z2MS34PN54GV9K84
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 1, failed 0 of 3
- Budget used: 192,494 of 1,200,000 tokens; 42 of 300 turns; 126 of 135 minutes
- Last good commit: 0c843f8f77462bf738b219a0e465ab6aef3cb8d2

Resumed 2026-12-04 09:01 UTC; grants: budget +400,000 tokens, +100 turns, +45 minutes; note: Do not run probe.sh or the new probe script: the box has no Apple container and no token, you only write it. Build and commit in this order: 1) tools/box-probe/mcp.ts and its unit test, green in bun…
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-04 09:33 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 1
- Budget used: 230,589 of 1,600,000 tokens
- Runs: 1; resumes: 2
- Parks: 2
  - 2026-12-03 17:18 UTC budget-exceeded: no part handed; time cap reached: 116 of 90 minutes since the worker started
  - 2026-12-04 07:42 UTC worker-failed: the worker failed its start checks: Claude Code 2.1.303 started model claude-opus-5-5, not the planned sonnet
- Grants: 2
  - 2026-12-04 07:28 UTC budget +400,000 tokens, +100 turns, +45 minutes
  - 2026-12-04 09:01 UTC budget +400,000 tokens, +100 turns, +45 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
