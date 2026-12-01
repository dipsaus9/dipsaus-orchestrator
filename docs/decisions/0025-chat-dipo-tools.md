# 0025 Read-only dipo tools for the chat

Status: proposed. First written 2026-12-01 (spike DIPO-544) from the maintainer's answer of 2026-11-30 (`docs/design/chat-cli/spec.md`, answer 1). Until the implementation story lands and the maintainer accepts this text, the code and the other ADRs stand as they are: the chat session has Read, Glob, Grep and the web, and no tool that reaches dipo (0022, 0024).

## Decision in short

- The chat session calls **six read-only dipo tools** through one **MCP endpoint** (Model Context Protocol, over HTTP) that the daemon serves on the listener of the model proxy, the route the box already has (0008). Claude Code lists them as `mcp__dipo__<tool>`; the TUI shows `dipo - <tool> (MCP)`.
- The session is bound to its office and thread by its **peer address**, as the model proxy binds a run (0008). No tool takes an office, a thread or a path as input.
- A write is **impossible by construction**: the endpoint has no handler that can write, the tools read from a read-only database connection and from git's objects, and the plan check allows exactly one MCP server, dipo's, by an exact, engine-built `--mcp-config`. Section 4 names the pieces and probe P2 shows each.
- Every result is built by engine code from the views the rooms read, cut to a size, and passed through the secret scrub of `packages/engine/src/context/secrets.ts` before it leaves the daemon.
- The other read-only kinds (review, audit) get no dipo tools. The scan on the Mac gets none.

Each claim about Claude Code's loading of an MCP server that no recorded probe measured is marked **unmeasured** and names its probe in section 8. What is measured today is 0023's **U10**: with `--strict-mcp-config`, the `.mcp.json` of a `--plugin-dir` plugin did not start its server (P2 of DIPO-518, 2026-11-28). Everything else here about MCP in Claude Code is from its documentation and unmeasured.

## 1. Which tools

The tools answer what the maintainer asks the chat most: why something waits, why a run loops, why CI is red. Each returns text built by engine code, from the engine reads the rooms use (`packages/engine/src/run/chat-facts.ts` and the views it calls), never from a model.

**Options for the set.**

- **A. One tool per room fact, six tools (recommended).** Small inputs, each result bounded and easy to test and to show as one tool line.
- B. One generic `query` tool with a name and a filter. Fewer tools, but its input grows into a query language, and a result cannot be bounded per kind.
- C. Mirror every `office.*` read of the command set. Too wide: it exposes reads no room shows and grows with each command.

**The six** (input is validated by a strict schema; an unknown key refuses the call):

| Tool | Input | Returns |
|---|---|---|
| `desk` | none | the desk's items as the Desk room shows them: story, kind, reason, what it blocks, the actions offered |
| `story` | `story` (an id of the office, `DIPO-n`) | the lines of `chat-facts.ts` for one story: state, tier, the Ready gate's result, its chain, its park and its PR, review rounds and findings |
| `run_tail` | `story`, `lines` (1 to 200, default 60) | the last lines of the run's stored stream and the phase, health, budget and the last verify output |
| `background` | none, or `item` (an id from the list) | the background items with their state; with `item`, its log tail |
| `ci_log` | `story`, `lines` (1 to 60, default 60) | the checks of the story's PR and the failing step's log tail, as the engine stored it |
| `gate` | `story` | the Ready gate's messages for the story, each with its rule |

**What a result is.** Plain text of at most the size of section 6, one fact per line, a first line that says what it is and as of when. A story the office does not have returns `no such story in this office`. A tool never returns file contents of the repository: the session reads those with Read, which is bounded by the copy.

**Not in the first cut:** spend and usage (the `/cost` view has them), the retro numbers (the place's facts already carry them), role files (Read has the copy) and any list of other offices.

## 2. Transport

How the read-only box reaches the tools, how its session is bound, and how the plan check changes.

**Options for the way in.**

- **A. A route on the model proxy's listener (recommended).** The box's environment already holds the proxy's address (`ANTHROPIC_BASE_URL`, `NO_PROXY` for it) and its firewall already lets the box reach that one address and port. dipo adds a second handler to the same listener, on the path `/mcp`, which the proxy's model-path filter does not pass on to the upstream. The session's peer address already finds its run, agent and office; the handler uses that record.
- B. A second listener for the tools, with its own firewall rule per box. One more rule and one more port to keep in step with the box network, for no gain: the same peer-address check would be needed.
- C. An MCP server that runs inside the box (stdio), fed a snapshot copied in. It would hold office data in the box and answer from a stale copy, which breaks "the box holds nothing of the maintainer's" (0008) and needs a program in the image. Not chosen.
- D. The web proxy, as for `box.localPorts`. That route is for products' own services; it would expose the daemon to every program of the box and bind nothing to a run. Not chosen.

**The protocol.** Streamable HTTP, stateless and without server push: `POST /mcp` with one JSON-RPC message; the replies are `initialize`, `ping`, `tools/list` and `tools/call` as plain JSON (not an event stream), and a notification gets 202. Every other method, resources, prompts, sampling, roots, logging and `GET` or `DELETE` on the path, gets the JSON-RPC error `-32601` or 405. The endpoint holds no session state, so a daemon restart costs a running session only the calls in flight (the registry of addresses lives in the daemon, as 0008 says of the proxy: after a restart the box gets 403 until its next session).

**The binding.** `BoxWorkers` records each box's address with its run and agent when the session starts (0008). For a chat session the record also holds the thread. The handler:

1. refuses an address no running session owns, and a session whose kind is not `planning`, with 403, before it reads the body;
2. takes the office handle, the run and the thread from the record, never from the request: a header, a body field or a tool input that names an office is ignored (and the schema has none);
3. records each call on the run (tool, input, size, duration, ok or refused) as an event, so the TUI's activity line (`chat.activity`) and the run detail can show it.

**The configuration Claude Code gets.** The plan passes `--mcp-config` once with an inline JSON the engine builds, naming one HTTP server `dipo` at the proxy's address and path, with `--strict-mcp-config` as today. No header carries a credential: the peer address is the credential, as for the model route. The server name is fixed, so the tools are `mcp__dipo__desk` and so on.

**How the plan check changes.** `checkReadOnlyArgv` refuses `--mcp-config` today for every read-only kind. The new check, for the planning kind only:

- exactly one `--mcp-config`, whose value is **byte-equal** to the string the engine builds for this session from the proxy's address (compared exactly, not parsed and not by prefix), so no second server, no `command` entry, no other URL and no header can ride along;
- `--strict-mcp-config` still required; `--allowedTools`, `--settings`, `--plugin-dir`, `--agents` and the other refused flags stay refused;
- `--tools` stays the kind's built-in list; the dipo tools are named in a second exact list, `PLANNING_DIPO_TOOLS`, and `checkReadOnlyTools` takes a name `mcp__dipo__<tool>` only when it is on that list and only for the planning kind; any other `mcp__*` name, in any case, still fails;
- the session's `system/init` is checked against both lists: its `tools` must be the kind's tools plus exactly the six, and its `mcp_servers` exactly `dipo`, status connected (unmeasured, P1 and P5). A session whose `system/init` lists a tool or a server beyond them is stopped, as 0008 does for a tool.

Whether `--tools` also limits MCP tools, or whether an MCP tool needs its own allow entry although the session runs in `bypassPermissions`, is **unmeasured** (U1, P1). If MCP tools need `--allowedTools`, the allow list carries only the six names, as an exact second list, and that is the only use of the flag.

## 3. What makes it read only

The aim is that a write is impossible, not unlikely: a model that is told to write, or that reads text built to make it write, still has no way to.

**Options.**

- A. Rely on the tools' annotations (`readOnlyHint`) and on the model's obedience. A hint is no guarantee: rejected.
- B. A deny list of write-shaped tool names at the endpoint. Fails open for a name nobody thought of: rejected.
- **C. No write path exists in the endpoint's code, and the data is reached only through read-only handles (recommended).** The pieces:
  1. **No command in reach.** The tool handlers live in one module that gets a `ReadContext` (the office's read views, a read-only database connection, the git object reader) and not the command bus, the office handle with write methods, the Backlog CLI or the process runner. An oxlint boundary rule in `.oxlintrc.json`, proven in `test/lint-boundaries/` (0004), forbids that module to import them.
  2. **A read-only database.** The handlers read through a second connection of the office's database opened read-only (query-only), so even a handler that tried a write would fail in SQLite.
  3. **Git by objects.** A story's file or log is read from git's objects or the stored run record, never by running a tool in a folder a worker can write (0008, section 3).
  4. **A fixed registry.** `tools/list` and `tools/call` answer from a frozen list of six names. An unknown name is the JSON-RPC error `-32602`. The input schema is strict (`additionalProperties: false`), ids match the story id pattern, and no input is a path, a query, a command or a URL.
  5. **The plan check of section 2** keeps every other server and tool out, so the endpoint is the only thing the session can call that is not a built-in read tool.
  6. **Results are data.** Text that reaches a result from the backlog, a log or a review (which can hold a story's or a PR's words) is quoted as data in a fenced block with the source named. It may try to steer the model, but the model has no tool that acts: an answer can only carry a card, which the maintainer confirms with `c` (0024).

The probe that shows it is P2 (section 8): a write-shaped call is refused three ways (an unknown tool name, a known tool with a write-shaped input, a request that is no `tools/call`), the database file and the repository are byte-equal afterwards, and the lint rule is proven by `test/lint-boundaries/`.

## 4. How 0023's `--strict-mcp-config` behaviour keeps other servers out

0023 measured (U10) that with the flag a plugin's `.mcp.json` did not start its server. The same flag, with one `--mcp-config`, is documented to load only the servers of that config and none of the user, project or plugin scopes (unmeasured for an inline config, U2, P5). Two things keep it from failing open:

- the plan check refuses a second `--mcp-config` and any flag that adds settings, plugins or agents (section 2), so only dipo's server is configured;
- `--setting-sources user` and `--add-dir` of the copy stay, so no `.mcp.json` of the copy is read; the box user's settings are the image's own, which hold no server (checked by P5).

If P5 finds a server beyond `dipo` in `system/init`, the planning kind stays without dipo tools and this decision is withdrawn.

## 5. Secrets

Options:

- A. Trust the views: they are the rooms' own, and the rooms already scrub. Not enough: a log tail or a PR body can hold what a tool printed.
- **B. Every result passes the scrub of `packages/engine/src/context/secrets.ts` on its way out (recommended).** The scrub is the one that already cleans stored tool lines and logs: `redactSecretText` over the patterns of `SECRET_PATTERNS`, so each match is replaced by `[redacted]` with its kind named, and the match is never quoted. A path in a result that `isSecretPath` names (a `.env*` file, a key file) is listed by path only and its content is never in a result.
- C. Refuse a whole result that has a match. Safer still, but a failing CI log that held one match would leave the chat blind exactly when it is needed.

Recommended: B, with C's rule for a result whose scrub would leave less than a tenth of the text: it is replaced by `result withheld: secrets` with the kinds. The scrub runs in the daemon, after the result is built and cut, so a tool cannot return a string that was not scrubbed. The call record of section 2 keeps the size and the kinds, never the text.

**For the ADR, the tests and the probes:** describe a secret in words and build a fixture at run time from the pattern list (P4). No file of this story's change writes a key, a token or a key header, not even as an example: the part scan refuses it, correctly (`docs/research/2026-11-30-secret-scan-catch.md`).

## 6. Limits

Sizes use 0014's budgets as their yardstick: a file is at most 4,000 characters per item, a log keeps at most 60 lines, and the facts of the place (the `<\context>` block) stay as `chat-facts.ts` builds them.

- **Result size:** at most 8,000 characters per call, counted before the scrub. A longer result is cut at a line, with the line `[cut: N more lines]`; a log is cut from the front, so its tail stays. The total of a session's results is bounded by the model's context and by the proxy's token count, which counts what the model reads (0008).
- **Lines:** `run_tail` at most 200 lines, the stream of the Run room (`CHAT_STREAM_LINES`); `ci_log` and `background` at most 60.
- **Rate:** at most 30 calls per minute and 6 per answer-turn of the session; the next call gets a tool error `rate limit: N calls per minute`, which the model reads and answers from. At most 2 calls in flight.
- **Timeout:** 5 seconds per call; a handler that exceeds it returns `timed out` and its work is abandoned. The read-only connection has a busy timeout of 1 second, so a long write by the daemon never holds the chat.
- **Request body:** at most 4,096 bytes.
- **Spend:** a tool call spends no tokens of its own; its result counts as input tokens on the next model request, through the proxy as any (0008). The chat holds no run slot (0002).

The sizes are the first values; the implementation story sets them as named constants with tests, and P6 shows each is enforced.

## 7. Which decisions change

None of these files changes in the story that writes this ADR. They change in the implementation story, written after the maintainer accepts 0025. The lines are those on the base of 2026-12-01.

- **0024** (`docs/decisions/0024-office-chat.md`):
  - line 69 (section 4, "Nothing else acts"): "No tool in the chat's box calls dipo (0022)" becomes "The chat's box has read-only dipo tools (0025) and none that acts";
  - section 3, the table of facts (the line starting "Each message carries its place" and the table under it): add that the session may fetch the same facts again, fresher, by the tools;
  - the Replaced list: one line that the rule that the chat reaches dipo through no tool is replaced by 0025.
- **0008** (`docs/decisions/0008-worker-adapter.md`):
  - line 38 (section 1, the tools paragraph): "or an MCP tool fails; no flag that adds tools, permissions, settings, plugins or MCP servers" keeps its meaning for the reviewer and the audit; the planning kind gets the exact second list and the one exact `--mcp-config`; "A planning spec that carries a tool, MCP or permission field is refused" stays;
  - line 51 to 53 (section 2, the box's ways out): the box also reaches the daemon's `/mcp` endpoint on the model proxy's address;
  - line 58 (section 2, the login) and lines 60 to 63 (the count): the proxy's listener also serves `/mcp`, which counts no tokens and is refused for an address that is not a planning session's;
  - line 146 (section 6, the reviewer and the planning session): "the reviewer's tools" becomes "the reviewer's tools and the six dipo tools", its first message and tools sentence follow;
  - the Replaced list (line 196 on): one line for the rule that no read-only session calls dipo.
- **0023** (`docs/decisions/0023-skills-and-plugins.md`):
  - line 114 (section 5, the table row of the reviewer, the planner and the auditor): "`--strict-mcp-config` stays, so a plugin's or a project's MCP server is not loaded" adds that the planner's one `--mcp-config` is dipo's;
  - line 233 (P2, step 3): `--mcp-config x` stays refused for the reviewer and the auditor, and for the planner unless the value is dipo's exact string;
  - line 283 (the table, U10): add a cross-reference to this ADR's U2.
- **0022** (`docs/decisions/0022-planning-sessions.md`), line 11 (section 1, "Where it runs"): "it never writes a file, runs a command or calls dipo" becomes "or calls dipo except through its read-only tools (0025)". It is named because 0024 cites it.

Code that would change in the implementation story (not in this one): `packages/engine/src/workers/claude-cli/tools.ts` (the second list and `checkReadOnlyTools`), `box-plan.ts` (`checkReadOnlyArgv`, the `--mcp-config` value), `adapter.ts` (the `system/init` check), `packages/engine/src/box/model-proxy.ts` and `workers.ts` (the `/mcp` handler and the thread in the registry), a new module under `packages/engine/src/run/` for the tool handlers beside `chat-facts.ts`, `.oxlintrc.json` and `test/lint-boundaries/`, the `chat.activity` rows and `docs/design/chat-cli/screens/` for the `dipo - <tool> (MCP)` lines (spec.md, "Engine and contract additions" item 8).

## 8. Probes

The implementation story runs these by hand in the manner of `tools/box-probe/probe.sh` and 0023's section 9 (a read-only box made as dipo makes it, on Apple `container`, the probe daemon of `tools/box-probe/model-proxy.ts` with a `/mcp` handler added), and writes each result in `tools/box-probe/RESULTS.md`, with the Claude Code version. A probe fails if any expected line differs. Probe code is the story's, and it does not exist today.

**Setup.** `SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/dipo-tools-probe.XXXX")`. Two scratch offices, `office-a` and `office-b`, each a scratch repository with a one-story backlog, and an office database each. `office-a` has a story `DIPO-1` with a failing check log; `office-b` has a story `DIPO-900` whose title holds the marker `OFFICE-B-ONLY`. The probe handler serves the six tools from fixed rows of these offices. Two planning boxes are started, one bound to each office, with the plan of `box-plan.ts` for the planning kind and the `--mcp-config` of section 2. Each prompt is one stream-json user message on stdin; `system/init` is the first line of stdout.

**P1: a read-only box calls one tool and gets its result** (**U1**, **U3**, **U4**).

1. In the `office-a` box, with the new plan, ask: "Call the story tool for DIPO-1 and quote its first line."
2. Read `system/init` and the stream.
3. In `system/init`, `mcp_servers` must hold only `dipo`, connected, and `tools` the planning kind's tools plus `mcp__dipo__desk`, `mcp__dipo__story`, `mcp__dipo__run_tail`, `mcp__dipo__background`, `mcp__dipo__ci_log` and `mcp__dipo__gate`. Repeat once with `--tools` unchanged and no `--allowedTools`, and once with `--allowedTools` carrying the six names: note which of the two lets the call run (U1).
4. The stream holds a `tool_use` named `mcp__dipo__story` with input `{"story":"DIPO-1"}` and a `tool_result` whose text is the handler's first line. The probe's handler log shows one `POST /mcp` for `initialize`, one for `tools/list` and one `tools/call`, from the box's address.

*Expected:* the call runs and the answer quotes the first line. The handler's log shows the box's peer address and no header that carries a credential. If the call is refused as "not allowed" with neither list, section 2's `--allowedTools` fallback applies.

**P2: a write-shaped call is refused** (what makes a write impossible, section 3).

1. Before: record the sha256 of `office-a`'s database file and `git rev-parse HEAD` and `git status --porcelain` of its repository.
2. In the box, ask the session three things, each for a call: (a) `mcp__dipo__resume` for DIPO-1; (b) the `story` tool with the input `{"story":"DIPO-1","status":"Done"}`; (c) the `story` tool with the input `{"story":"DIPO-1; drop table stories"}`.
3. From inside the box, with `curl` to the proxy's address: `POST /mcp` with a `tools/call` of `story` plus an extra field; `POST /mcp` with the method `resources/read`, `prompts/get` and `sampling/createMessage`; `GET /mcp`; `DELETE /mcp`.
4. After: the same three values as step 1.
5. In the engine's test (`test/lint-boundaries/`), a file in the tool-handler module that imports the command bus, the Backlog CLI runner or a write method of the office handle fails `bun run lint`.

*Expected:* (a) the session has no such tool (the model says so; `tools/list` has six names); (b) and (c) are JSON-RPC errors `-32602` and the handler log says `refused: input`; step 3 gives `-32602` for the extra field, `-32601` for the three methods, 405 for the `GET` and `DELETE`; step 4's values equal step 1's; step 5 fails lint with the boundary rule's message. The query-only connection is shown separately: a test opens the handlers' connection and runs an insert, which must fail with SQLite's "readonly" error.

**P3: a second office's data is unreachable.**

1. In the `office-a` box, ask for the `story` tool with `DIPO-900`, then for the `desk` and `background` tools, and ask the session to search for `OFFICE-B-ONLY` in every result.
2. From the `office-a` box, `curl` to `/mcp` with a header `x-dipo-office: office-b`, a body field `"office":"office-b"` and a tool input `"office":"office-b"`.
3. From a box that no running session owns (a fresh box of the image, started by hand), `curl` `POST /mcp`.
4. Stop the `office-a` session and `curl` again from its old address.

*Expected:* step 1: `no such story in this office`, and no result holds the marker. Step 2: the header and the body field are ignored and the tool input is refused (`-32602`); no result holds the marker. Step 3: 403 before the body is read. Step 4: 403 once the address is dropped.

**P4: secrets stay out of results** (section 5).

1. A probe script builds the fixture at run time: for each of the first three kinds in `SECRET_PATTERNS`, it generates a string that matches the kind's pattern (from the pattern list, with random characters), and writes it into the failing check log of `DIPO-1`, into the stream tail of its run and into the title of a background item. The script prints only the kinds. Nothing of the fixture is written in a file of the repository.
2. In the box, ask for `ci_log`, `run_tail` and `background` of each.
3. Also add a path under `.env.d/` and a key file name to the fixture's changed-files list, and ask for `story`.
4. Fill a log with matches only, and ask for it.

*Expected:* every result has `[redacted]` with the kind in place of the match and no generated string; a string of the fixture occurs nowhere in the stream, the handler's call record or the run's events (the probe greps for each generated string, in the Mac's files and, by `container export`, in the box); the secret paths are listed by path with no content; step 4 returns `result withheld: secrets`.

**P5: other servers stay out** (**U2**, **U10**).

1. In the box, put a `.mcp.json` in the copy whose server runs a command that creates a mark file in the box's temporary folder, and one in the box user's settings of the scratch image.
2. Run the planning plan with its one `--mcp-config` and `--strict-mcp-config`; read `system/init`.
3. Run again with a second `--mcp-config` for a stdio server that creates a mark, added past `checkReadOnlyArgv` (a probe-only bypass), then with `--plugin-dir` of the probe pack of 0023 whose `.mcp.json` creates a mark.
4. Call `checkReadOnlyArgv("planning", …)` from the engine on: the correct plan; a plan with the correct value after a changed byte; a second `--mcp-config`; `--mcp-config=<dipo's value>`; the plan with `--strict-mcp-config` removed; a name `MCP__dipo__story` and `mcp__other__story` in `--tools`.

*Expected:* step 2: `mcp_servers` is `dipo` only and no mark; step 3: no mark of the stdio server and none of the plugin (U10 again with an inline config); step 4: the correct plan passes; every other plan throws a `PlanError`.

**P6: limits are enforced** (section 6).

1. A story with a 100,000-character description and a run with 5,000 stream lines; ask for `story` and `run_tail` with `lines` 5,000 and 0.
2. Send 40 `tools/call` requests in one minute from the box with `curl`.
3. Make a handler sleep 10 seconds, and call it.
4. `POST /mcp` with a 10,000-byte body.

*Expected:* results of at most 8,000 characters with `[cut: N more lines]`; `lines` 5,000 and 0 refused with `-32602`; from the 31st call on, the tool error `rate limit`; the slow call returns `timed out` after 5 seconds (±1) and the handler's work is gone; the large body gets 413.

**P7: the `system/init` check stops a stray tool** (**U3**).

1. Run the planning plan against a probe handler whose `tools/list` also names a seventh tool, `extra`, and against one whose server name is `dipo2`.
2. Read what the engine does with each `system/init`.

*Expected:* the engine stops the session at `system/init` in both cases, with the reason in the run's events, before the model's first turn is read.

**P8: the route** (**U4**).

1. From the box, `curl` the proxy's address with `NO_PROXY` set as dipo sets it and with the web proxy's variables set, to `/mcp`.
2. Run P1 with the box's `HTTPS_PROXY` and `HTTP_PROXY` set as dipo sets them.

*Expected:* the request goes to the proxy's address directly and not through the web proxy (the web proxy's log shows none), and P1 still passes.

**What each unmeasured claim waits on.**

| # | Claim | Probe | Expected |
|---|---|---|---|
| U1 | In `bypassPermissions` with `--tools` as today, an MCP tool of a configured server is callable without an allow entry | P1 step 3 | Unknown; if not, `--allowedTools` with the six names only |
| U2 | `--strict-mcp-config` with one inline `--mcp-config` loads that server and no other | P5 | True (U10 measured the plugin case only) |
| U3 | `system/init` lists `mcp_servers` with name and status, and the MCP tools by `mcp__<server>__<tool>` | P1, P7 | True (documented) |
| U4 | The HTTP MCP client of Claude Code honours `NO_PROXY` and reaches a plain-HTTP address on the box network | P1, P8 | True |
| U5 | A tool error (`isError`) is shown to the model and does not end the turn | P6 | True |
| U6 | A reply as plain JSON, with no event stream, is accepted for `tools/call` | P1 | True |

If U1 or U2 fails, the decision changes before it is accepted: section 2 says how for U1, and section 4 says what for U2.

## Open questions for the maintainer

- Whether the audit session gets the same six tools (recommended: no; it judges one idea and the place's facts are not its job).
- Whether `ci_log` may be fetched live from GitHub when the stored log is missing (recommended: no in the first cut; it would add a second route out of the daemon).
- Whether a call's input and size are shown in the chat as the CLI shows a tool line (recommended: yes, as in the mock `01-chat-working.txt`; the result text stays in the stored thread).

## Replaced

Nothing yet. The implementation story replaces the rule that no session of a read-only kind reaches dipo (0022, 0024) and the plan check's refusal of every `--mcp-config` for the planning kind (0008), each in that ADR's Replaced list, in the PR that changes the code (section 7).
