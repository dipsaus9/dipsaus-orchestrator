---
id: DIPO-581
title: >-
  The chat reaches dipo through one guarded MCP endpoint and reads a story
  through it
status: Done
assignee: []
created_date: '2026-12-03 14:30'
updated_date: '2026-12-04 13:33'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-580
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0007-state-database.md
  - packages/engine/src/box/model-proxy.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/workers/claude-cli/box-plan.ts
  - packages/engine/src/workers/claude-cli/adapter.ts
  - packages/engine/src/platform/sqlite.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/context/secrets.ts
  - .oxlintrc.json
  - test/lint-boundaries/lint-boundaries.test.ts
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0023-skills-and-plugins.md
modified_files:
  - .oxlintrc.json
  - docs/decisions/0007-state-database.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/box/mcp.ts
  - packages/engine/src/box/model-proxy.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/context/secrets.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/db/database.ts
  - packages/engine/src/platform/sqlite.ts
  - packages/engine/src/prompts/contract/planning-box.md
  - packages/engine/src/run/audit-session.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/workers/claude-cli/box-plan.ts
  - packages/engine/src/workers/claude-cli/interpret.ts
  - packages/engine/src/workers/claude-cli/schema.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/box/mcp-endpoint.test.ts
  - packages/engine/test/box/model-proxy-count.test.ts
  - packages/engine/test/box/model-proxy.test.ts
  - packages/engine/test/box/workers.test.ts
  - packages/engine/test/prompts/golden/system-planning-box-planner.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/run/chat-tools.test.ts
  - packages/engine/test/run/outcomes.test.ts
  - packages/engine/test/run/planning-mcp-init.test.ts
  - packages/engine/test/run/planning-session.test.ts
  - packages/engine/test/run/planning-world.ts
  - packages/engine/test/workers/box-plan.test.ts
  - packages/engine/test/workers/box-stream.test.ts
  - packages/engine/test/workers/planning-dipo-tools.test.ts
  - packages/engine/test/workers/planning-tools.test.ts
  - test/lint-boundaries/fixtures/chat-tools-read-imports.ts
  - test/lint-boundaries/fixtures/chat-tools-write-imports.ts
  - test/lint-boundaries/lint-chat-tools.test.ts
priority: high
type: feature
ordinal: 538000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat's box to reach dipo through one guarded MCP endpoint and read any story through it, so that the chat answers from dipo's facts while nothing it calls can write.

Why (2026-12-03, maintainer): the first half of wave 1 of ADR 0025 (accepted 2026-12-03): the endpoint, the plan check and the read path, with the `story` tool. DIPO-582 adds the other state tools and the chat's tool lines; the later waves are their own stories.

Change, as 0025 sections 1.1, 1.5, 3, 6, 7, 8 and 9 say:

- **Endpoint.** The daemon serves `POST /mcp` on the model proxy's listener (packages/engine/src/box/model-proxy.ts): stateless JSON-RPC with initialize, ping, tools/list and tools/call as plain JSON; a notification gets 202; -32601 or 405 for every other method and for GET and DELETE; -32602 for an unknown tool or an extra input key; a body over 4,096 bytes refused. It refuses with 403, before reading the body, an address no running session owns and a session whose kind is not planning.
- **Registry.** The box registry's owner record (`ProxyOwner`, model-proxy.ts; the record in packages/engine/src/box/workers.ts) gains the run's kind and, for a chat session, its thread. The handler takes office, run and thread from that record, never from the request.
- **Plan check.** For the planning kind only: exactly one `--mcp-config`, byte-equal to the string the engine builds for the session; `--strict-mcp-config` kept; a second exact list `PLANNING_DIPO_TOOLS` in packages/engine/src/workers/claude-cli/tools.ts that `checkReadOnlyTools` accepts only for that kind (box-plan.ts `checkReadOnlyArgv`); `--allowedTools` stays refused: DIPO-580's probe measured that the dipo tools are callable without it (0025 U1). The session's `system/init` must list the kind's tools plus exactly the dipo list and only the server `dipo`, connected, or the session is stopped (adapter.ts). The list holds the tools built so far; each wave adds its own.
- **Read path.** A new module under packages/engine/src/run/ holds the handlers and gets only a `ReadContext`: the rooms' read views over an office handle built on a second, read-only connection of dipo.db (a new opener in packages/engine/src/platform/sqlite.ts: read-only, WAL, `busy_timeout` 1000; the handle binds its `office_id` as today). The read-only connection is what keeps a handler from writing. An oxlint rule in .oxlintrc.json, proven in test/lint-boundaries/, forbids the module to import the command bus, the Backlog CLI runner, the process runner, `CodeHost` and the git write module.
- **Results.** One `emit` ends every handler: a first line that says what the result is and as of when; text from a story, PR or review fenced as data with its source; a path `isSecretPath` names listed without content; cut to 8,000 characters at a line with `[cut: N more lines]` (lists at `CHAT_LIST_MAX`); then `redactSecretText` with the kinds from `secretMatches` (packages/engine/src/context/secrets.ts), withheld when less than a tenth would stay. An unknown story is `no such story in this office`; an error is a tool error (`isError`).
- **Limits** as named constants: 30 calls a minute and 12 per answer-turn, 2 in flight, 5 seconds per call (`timed out`); a limit is a tool error.
- **The tool `story`** of 0025 section 1.1.
- **Decisions:** the lines 0025 section 10 names for the endpoint and the read path, worded for what this story runs: 0008 lines 40, 52 to 53, 60 to 68 and 148; 0022 lines 11, 12 and 15; 0014 lines 14 and 107 to 117 with the planning L1 golden file; 0023 lines 114, 233 and 283; and 0007's "One connection" (the read-only second connection, which 0025 did not list), each with its Replaced line.

Guard proof (R30). What the old barrier caught: `checkReadOnlyArgv` refused every `--mcp-config` for every read-only kind, and `checkReadOnlyTools` every `mcp__*` name. Each stays caught for the reviewer and the audit, with a test. DIPO-580's probe measured that Claude Code loads the server of a second `--mcp-config` despite `--strict-mcp-config`, so the plan check's refusal is the only barrier against it (0025). Bypass forms tested for the planning kind: `--mcp-config=<value>` in one argument, a value that differs by one byte, a second `--mcp-config`, `--strict-mcp-config` missing, `MCP__dipo__story`, `mcp__other__story`, `mcp__dipo__` plus a name not on the list. Fail-closed tests run against the real plan builder and a real SQLite file.

The probes P5 step 4 and P7's stop run as tests here.

```dipo
branch: "DIPO-581/chat-tools-endpoint"
unknowns:
  - q: "Does an MCP tool of the configured server need --allowedTools in bypassPermissions, or is it callable with --tools as today (0025 U1)? DIPO-580's probe answers it."
    status: "resolved"
    answer: "Callable without --allowedTools: DIPO-580's probe (2026-12-04, Claude Code 2.1.303, tools/box-probe/RESULTS.md) called mcp__dipo__story in bypassPermissions with --tools as today and no allow entry. --allowedTools stays refused."
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) /mcp answers initialize, tools/list and tools/call for a planning session's address; 202 for a notification; 403 for an unknown address and a developer or reviewer session; -32601 or 405 for resources/read, prompts/get, GET and DELETE; -32602 for an unknown tool or an extra key; an office named in the body is ignored"
    - kind: "automated"
      check: "(unit) the plan check passes dipo's one exact --mcp-config for the planning kind and refuses each bypass form of the story, and any --mcp-config or mcp__ tool for the reviewer and the audit; a system/init with another server or tool stops the session (P7)"
    - kind: "automated"
      check: "(unit) story returns its facts with a first line and as-of time, no such story in this office for an unknown id, story text fenced as data; a result over 8,000 characters is cut with its count; a fixture secret built at run time from the pattern list is redacted with its kind; a mostly-secret result is withheld; a secret path shows without content"
    - kind: "automated"
      check: "(unit) an insert through the read-only connection fails with SQLite's readonly error; a lint fixture in the tool module that imports the command bus fails bun run lint; the 31st call in a minute and the 13th in a turn get the rate-limit tool error; a third call while 2 are in flight gets the in-flight tool error; a 10,000-byte body is refused before it is parsed; a handler past 5 seconds returns timed out"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 a planning session's box calls story through /mcp on the model proxy's listener, bound by the registry's kind and thread; any other address, kind, method, tool or input key is refused as 0025 says
- [x] #2 the plan check takes exactly dipo's one --mcp-config and the dipo tool list for the planning kind only, every bypass form of the story is refused, and a system/init with any other server or tool stops the session
- [x] #3 the old barrier still refuses every --mcp-config and mcp__ tool for the reviewer and the audit, each with a test
- [x] #4 handlers read through a second, read-only connection with busy_timeout 1000, and a lint rule proven in test/lint-boundaries forbids the tool module every write module 0025 names
- [x] #5 every result passes one emit that cuts and scrubs as 0025 says, and the rate, in-flight, time and body limits are named constants with tests
- [x] #6 the ADR lines the story lists, 0007's included, describe what this story runs, each with its Replaced line
- [x] #7 a fail-closed test against the real path: the real plan builder refuses each bypass form and a real SQLite file refuses a write through the handlers' connection
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-04 13:33 UTC
- Criteria met: 7 of 7 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 474,369 of 2,000,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
