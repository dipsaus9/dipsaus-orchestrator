---
id: DIPO-580
title: >-
  Probe that the chat's box can call dipo's tools over MCP and reach nothing
  else
status: Refined
assignee: []
created_date: '2026-12-03 14:29'
updated_date: '2026-12-03 14:30'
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
priority: high
type: task
ordinal: 537000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the probes of ADR 0025 run before the chat's tools are built, so that we know Claude Code calls dipo's server from the read-only box and loads no other server.

Why (2026-12-03, maintainer): ADR 0025 was accepted with its claims about Claude Code's MCP client unmeasured (U1 to U4, U6, U7). If U1 or U2 fails, the ADR is rewritten (0025, section 11), so the probes go first. 0025 says the probes run by hand in the manner of tools/box-probe/probe.sh, with a `/mcp` handler added to the probe daemon tools/box-probe/model-proxy.ts, and record results in tools/box-probe/RESULTS.md with the Claude Code version.

Change:

- tools/box-probe/model-proxy.ts serves `POST /mcp` as 0025 section 3 says (stateless JSON-RPC: initialize, ping, tools/list, tools/call; -32601 or 405 for the rest), with the 21 tool names of 0025 answering fixed text from fixtures, and a log line per request with the peer address and the method.
- A script beside probe.sh builds the setup of 0025 section 11 (scratch offices `office-a` and `office-b` under a temp folder, never a real office) and runs the steps of P1, P5, P7 and P8 against a read-only box made with the planning kind's plan plus the one `--mcp-config` of section 3, printing each expected line and whether it matched.
- The maintainer runs it by hand; the results, the Claude Code version and the answers to U1, U2, U3, U4, U6 and U7 go into tools/box-probe/RESULTS.md. A failed U1 or U2 is reported, and the implementation stories wait.
- No engine code changes.

```dipo
branch: "DIPO-580/probe-chat-tools"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the probe /mcp handler answers initialize, tools/list with the 21 names and tools/call with fixture text, and -32601 or 405 for resources/read, GET and DELETE"
    - kind: "manual"
      check: "run the probe script on the Mac with Apple container"
      expect: "P1, P5, P7 and P8 print each expected line as matched, and RESULTS.md holds the Claude Code version and the answers to U1, U2, U3, U4, U6 and U7"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 the probe daemon serves /mcp with the 21 tool names of 0025 from fixtures, and refuses every other method
- [ ] #2 a script builds 0025's scratch setup and runs P1, P5, P7 and P8, printing each expected line and whether it matched
- [ ] #3 tools/box-probe/RESULTS.md records the run, the Claude Code version and the answer to U1, U2, U3, U4, U6 and U7
<!-- AC:END -->
