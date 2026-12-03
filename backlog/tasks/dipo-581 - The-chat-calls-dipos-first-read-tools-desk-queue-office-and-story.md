---
id: DIPO-581
title: 'The chat calls dipo''s first read tools: desk, queue, office and story'
status: Refined
assignee: []
created_date: '2026-12-03 14:30'
updated_date: '2026-12-03 14:30'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-580
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/box/model-proxy.ts
  - packages/engine/src/box/workers.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/workers/claude-cli/box-plan.ts
  - packages/engine/src/workers/claude-cli/adapter.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/context/secrets.ts
  - .oxlintrc.json
  - test/lint-boundaries/lint-boundaries.test.ts
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0023-skills-and-plugins.md
  - docs/design/chat-cli/spec.md
priority: high
type: feature
ordinal: 538000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the office chat to read the desk, the queue, the office's health and any story through dipo's own tools, so that it answers from dipo's facts instead of guessing or asking me to run commands.

Why (2026-12-03, maintainer): the first wave of ADR 0025 (accepted 2026-12-03): the endpoint and the plan check with the first reads. The chat test (docs/research/2026-12-01-chat-assistant.md, section 6) showed the chat guessing where dipo's state held the answer. The later waves (the rest of the state and the digest, git, GitHub, checks) are their own stories.

Change, as 0025 sections 1.1, 1.5, 3, 6, 7, 8 and 9 say:

- The daemon serves `POST /mcp` on the model proxy's listener (packages/engine/src/box/model-proxy.ts): stateless JSON-RPC with initialize, ping, tools/list and tools/call as plain JSON; -32601 or 405 for every other method and for GET and DELETE; a body over 4,096 bytes refused. The handler refuses, with 403 and before reading the body, an address no running session owns and a session whose kind is not planning; it takes office, run and thread from the box registry (packages/engine/src/box/workers.ts), never from the request.
- The plan check: for the planning kind only, exactly one `--mcp-config` byte-equal to the string the engine builds for the session, `--strict-mcp-config` kept, and a second exact list `PLANNING_DIPO_TOOLS` in packages/engine/src/workers/claude-cli/tools.ts that `checkReadOnlyTools` accepts only for that kind (box-plan.ts `checkReadOnlyArgv`). The session's `system/init` must list the kind's tools plus exactly the dipo list and only the server `dipo`, or the session is stopped (adapter.ts). Whether the list also goes in `--allowedTools` follows DIPO-580's answer to U1. The list holds the tools this story builds; each later wave adds its own.
- The tools `desk`, `queue`, `office` and `story` of 0025 section 1.1, in a new module under packages/engine/src/run/ that gets only a `ReadContext`: the rooms' read views and a query-only connection of the office database. An oxlint rule in .oxlintrc.json, proven in test/lint-boundaries/, forbids that module to import the command bus, the Backlog CLI runner, the process runner, `CodeHost`, the git write module or a write method of the office handle. Inputs are strict schemas; an unknown key or tool is an error.
- Every result ends in one `emit`: cut to 8,000 characters at a line with `[cut: N more lines]` (lists at `CHAT_LIST_MAX`), then scrubbed by `redactSecretText` with the kinds from `secretMatches` (packages/engine/src/context/secrets.ts), and withheld when the scrub would leave less than a tenth.
- Limits as named constants: 30 calls a minute and 12 per answer-turn, 2 in flight, 5 seconds per call, a 1-second busy timeout on the read connection; a limit is a tool error the model reads.
- Each call is recorded on the run (tool, input, size, duration, ok or refused, secret kinds) and the chat shows it as the CLI shows a tool line, `dipo - <tool> (MCP)` with its input and size (docs/design/chat-cli/).
- The lines of 0024, 0022, 0008, 0014 and 0023 that 0025 section 10 names for the endpoint, the plan check and the state reads change in this story, each with its Replaced line; the planning L1 golden file changes with it.

```dipo
branch: "DIPO-581/chat-tools-endpoint"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) /mcp answers initialize, tools/list and tools/call for a planning session's address; refuses with 403 an unknown address and a developer session; returns -32601 or 405 for resources/read, prompts/get, GET and DELETE; ignores an office named in the body"
    - kind: "automated"
      check: "(unit) the plan check passes the one exact --mcp-config for the planning kind and refuses a second one, a changed byte, a command entry, and any --mcp-config for the reviewer and the audit; a system/init with another server or tool stops the session"
    - kind: "automated"
      check: "(unit) desk, queue, office and story return their facts from a fixture office; a result over 8,000 characters is cut with its count; a fixture secret built at run time from the pattern list is redacted and its kind recorded; a mostly-secret result is withheld"
    - kind: "automated"
      check: "(unit) the handlers' database connection refuses an insert with SQLite's readonly error; a lint fixture in the tool module that imports the command bus fails bun run lint; the 31st call in a minute and the 13th in a turn get the rate-limit tool error"
    - kind: "manual"
      check: "ask the chat why a story waits on the Desk"
      expect: "the chat shows dipo - desk (MCP) and dipo - story (MCP) lines and answers from them"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 a planning session's box calls desk, queue, office and story through /mcp on the model proxy's listener; any other address, kind or method is refused as 0025 says
- [ ] #2 the plan check takes exactly dipo's one --mcp-config and the dipo tool list for the planning kind only, and a system/init with any other server or tool stops the session
- [ ] #3 the tool module reads through a query-only connection and the rooms' views, and a lint rule proven in test/lint-boundaries forbids it every write path 0025 names
- [ ] #4 every result is cut and scrubbed in one emit, and the rate, in-flight, time and body limits are named constants with tests
- [ ] #5 each call is recorded on the run and shows in the chat as a dipo tool line with its input and size
- [ ] #6 the ADR lines 0025 section 10 names for this wave change, each with its Replaced line
<!-- AC:END -->
