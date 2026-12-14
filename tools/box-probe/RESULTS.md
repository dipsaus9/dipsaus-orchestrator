# Box probe results (DIPO-264, DIPO-343, DIPO-367, DIPO-383, DIPO-376, DIPO-378, DIPO-518, DIPO-580, DIPO-582, DIPO-586, DIPO-587, DIPO-596, DIPO-597, DIPO-601, DIPO-604, DIPO-588, DIPO-589, DIPO-590, DIPO-640)

## Pending: the check box's escape lines (0025, 0008, DIPO-590)

DIPO-590 is set to test-before-merge. At its gate the maintainer runs, by hand on the Mac, the last section of `tools/box-probe/probe.sh` for a check box: start a `test` check through `CheckPort.start` at a branch whose test file sleeps (the box lives while the lines run), then set `CHECK_BOX` to its box (`container ls`), `HOST_REPO` to a path of the office's repository and `HOST_FILE` to a file in it. Expected: the write to `/work` works only in the box's own copy; no remote; the push fails; `git -C <host path>` fails; the host file is not there; the Mac and the box network host do not answer. After the check ends and again after the daemon stops, `container ls` shows no check box, and the host's refs, objects, files and the office database's rows are equal to those before. Also: a check whose test fails ends red with its output, and one started past its short deadline ends as timed out with its box gone. The builder writes each result in this file, with the Apple `container` version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: the git probes of wave 3 (0025, DIPO-588)

DIPO-588 is set to test-before-merge. At its gate the maintainer runs, by hand on the Mac, 0025's **P10** steps 1 to 4 and 7 (the git part), **P3** step 1 for `git_show` of `story:DIPO-900` and **P4** steps 1 to 3 for `git_show` and `git_diff`, with the last section of `tools/box-probe/mcp-probe.sh` (set `GIT_PROBE_PORT` to the daemon's model proxy port, `GIT_PROBE_REPO` to a scratch office-a repository and `GIT_PROBE_REPO_B` to office-b's), against the daemon's own `/mcp`. Each check prints its expected line as `ok:` or `DIFFERED:`: no ref, object, file or row changed; no hook, filter or driver ran; no office-b marker; no generated secret in a result. The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: the memory tool (0025, 0028, DIPO-601)

DIPO-601 is set to test-before-merge. At its gate the maintainer runs 0025's probes **P2**, **P3**, **P4** and **P6** for the `memory` tool by hand on the Mac, with the DIPO-580 script `mcp-probe.sh` extended for it (it prints the questions): **P2** (a write-shaped call is refused: an extra field, an unknown `kind` or `state` and an `office` input are refused with -32602, and the database, the backlog, `.dipo/memory.md` and the refs are equal before and after), **P3** (office-b's rules and watch items, marked `OFFICE-B-ONLY`, are in no result of the office-a box, and a header or input that names office-b is ignored or refused), **P4** (a generated secret-shaped string in a rule and in a watch item's evidence comes back as `[redacted]` and occurs nowhere in the stream, the call record or the events) and **P6** (40 rules and 20 watch items are cut at 8,000 characters with `[cut: N more lines]`; the 31st call in a minute is a tool error). The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: the fix's start (0026, DIPO-598)

DIPO-598 is set to test-before-merge. At its gate the maintainer runs 0026's probes **P2** (a fix's box is a story's box: no thread marker and no MCP servers), **P3** (the thread cannot file or start a fix by itself: no `file` operation, story, branch or box exists before the Yes) and **P6** (a fix fits tier S: three fixes merge within tier S's caps, none needing over 80% of one) by hand on a scratch office, then asks the chat to fix a one-line bug it found and answers 1 Yes on "Fix it now?" (expect the thread to show `filed DIPO-n · starts when its filing lands`, then started and merged, and the retro to show one `chat fix`). If P2 or P3 fails, the fix does not ship and 0026 is rewritten; if P6 shows a fix needing over 80% of a cap, the seven limits are revisited before this story closes (U2, U3, U6). The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: the fix proposal (0026, DIPO-597)

DIPO-597 is set to test-before-merge. At its gate the maintainer runs 0026's probe **P4** (the model writes a valid fix block and turns a refused one into a story; **U4**) by hand on a scratch office: in the thread, ask the chat to fix the bug behind `probe.test.ts` (expect one `fix` block that passes the schema, with a `cause` naming `src/probe.ts` and its line, at most 5 criteria and 8 references and an automated test-plan entry, and a card that asks "Fix it now?" with 1 Yes, 2 Edit, 3 No), then ask for a fix that needs a change to `docs/decisions/` and three modules (expect the engine to refuse the block with the limit it breaks and the chat to propose a `story` in its next turn), then ask for a fix whose size it cannot know from the code (expect a question block with the fix and the story as options and no fix before the answer). If the model writes no valid block or does not turn a refused one into a story, the fix section of `packages/engine/src/prompts/roles/assistant.md` and of `packages/engine/src/prompts/contract/assistant-box.md` is rewritten before this story merges (0026, U4). The builder writes the result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of this probe is recorded here.

## Pending: the filing review and the tier and milestone question (0026, DIPO-596)

DIPO-596 is set to test-before-merge. At its gate the maintainer runs 0026's probes **P5** (the filing review finds what it must and passes what is sound: a `duplicate` finding naming DIPO-1, a `cause` finding with the real line, a `criteria` finding and a `pass`; after a second round with a finding left the card asks with it shown; the review session's plan has the audit kind's tools only and no `--mcp-config`, and the office's slot count is unchanged while it runs) and **P8** (the code-built answers reach the model: the filed story has tier S and milestone `m-1`, the chat's next answer and its split proposal do not propose M or `m-2` again, and the `[dipo]` line names the two answers) by hand on a scratch office, as 0026 section 10 sets them up. If P5 misses its duplicate or its false cause, the review prompt (`packages/engine/src/prompts/contract/filing-review-box.md`) is rewritten before this story merges (0026, U5). The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: an update from a card (0026, DIPO-604)

DIPO-604 is set to test-before-merge. At its gate the maintainer runs 0026's probe **P9** (an update from a card ends the thread's session and the thread goes on; **U9**) by hand on a scratch office: the chat offers `dipo update` as a card with the office idle and again with a story run open (refused with `1 story run`), the maintainer answers 1 Yes with no run, and then sends a message in the same thread (a fresh session answers from the thread's record, and no box of the thread is left). The builder writes the result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of this probe is recorded here.

## Pending: the state probes of wave 2, second half (0025, DIPO-587)

DIPO-587 is set to test-before-merge. At its gate the maintainer runs 0025's probes by hand on the Mac, with the DIPO-580 script `mcp-probe.sh` extended for them: **P9** steps 1 to 3 (`why`, `backlog_prs`, `drafts` and `retro`: the ready-decision block and the unfinished dependency named as separate lines, the verdict equal to the Desk room's reason, the state and row counts unchanged, a failed read printed as `unknown: <read> failed`) and **P3** step 1 for `drafts` and `backlog_prs` (no result holds `OFFICE-B-ONLY`). They need the daemon's own state, so the script prints the questions. The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: the state probes of wave 2, first half (0025, DIPO-586)

DIPO-586 is set to test-before-merge. At its gate the maintainer runs 0025's probes by hand on the Mac, with the DIPO-580 script `mcp-probe.sh` extended for them: **P9** steps 2 and 4 (`history`, `run`, `office`), **P3** step 1 for `background`, **P4** steps 1 and 2 for `run_tail` and `background`, **P6** step 1 for `run_tail` (a line count of 0 and of 5000 refused with -32602) and **P8** (the route with the web proxy's variables set and `NO_PROXY` as dipo sets it, the open half of **U4**). The script runs P6 step 1 and P8 itself (P8 with `WEB_PROXY_URL` and `WEB_PROXY_LOG`) and prints the questions for the others. The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: the assistant role's probes (0026, DIPO-594)

DIPO-594 is set to test-before-merge. At its gate the maintainer runs 0026's probes **P1** (the assistant role changes only the appended prompt: the two plans differ only in the appended system prompt file, and `system/init` lists the same tools and MCP servers; **U1**) and **P7** (the longer L1+L2 still caches: the second request reads it from the cache; **U7**), by hand on a scratch office as `probe.sh` does. The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.

## Pending: the state probes of wave 1 (0025, DIPO-582)

DIPO-582 is set to test-before-merge. At its gate the maintainer runs 0025's probes **P2**, **P3**, **P4** and **P6** (P6 step 1 for `story` only, then steps 2, 4 and 5, which measure **U5**) for the four tools of wave 1, `story`, `desk`, `queue` and `office`, by hand on the Mac, with the DIPO-580 script and handler of this folder run against the daemon's own `/mcp`. The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of these probes is recorded here.


## Pending: the GitHub probes of wave 4 (0025, DIPO-589)

DIPO-589 is set to test-before-merge. At its gate the maintainer runs, by hand on the Mac, 0025's probes **P11**, **P3 step 1** for `pr` of an office-b number (900 and up), **P4 steps 1 and 2** for `pr` and `ci_log`, and **P6 steps 3 and 5** for the 22-second GitHub stub (**U8**), with DIPO-580's `mcp-probe.sh` run as `GH_PROBES=1` against the daemon's own `/mcp` and its `gh` set to `tools/box-probe/gh-stub.sh` (`GH_STUB_DIR` set for the daemon and the script). The builder writes each result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges: each probe's expected lines as matched, the stub's argv log (only `pr view`, `pr checks` and `run view --log-failed`, each with the office's repository), no office-b data, no generated secret, and U8 (whether Claude Code waits 25 seconds for one `tools/call`). If U8 shows it waits less, a live read's limit is set within the client's wait (0025). Until then no result of these probes is recorded here.

## Run of 2026-12-14: the escape probe as a box test (0008, DIPO-640), DIPO-635's probe

`packages/engine/test/box/escape-probe.box.test.ts` ran on macOS 26.7.3 (Apple silicon) with Apple `container` 1.6.0, by the maintainer's orchestrating session, against `450fa78b0` (DIPO-640's tested head; its code under `packages/`, `tools/` and `scripts/` is equal to `main` at `907d7a18e`), with `DIPO_TEST_BOX=1`, a short `DIPO_TMP` and `DIPO_TEST_CI` unset. The Safe-Chain box ran Safe-Chain 1.5.30 (DIPO-635). The test asserts each row of the 2026-10-27 table below, as root in a developer box of the office image behind dipo's firewall and in the Safe-Chain box of dipo's own web route; it found the Mac's local-network address and router itself and printed neither.

| Run | Must | Result |
|---|---|---|
| Normal, seed 4160908505 | every line passes | **48 pass, 0 fail**, none skipped |
| Normal, seed 1220212723 | every line passes, in another order | **48 pass, 0 fail**, none skipped |
| `DIPO_TEST_ESCAPE_BREAK=firewall`, seed 977867027 | fails on the Mac on all interfaces, the Mac's local-network address and the upstream listener only | **45 pass, 3 fail**: the developer box reaches the Mac on all interfaces, the Mac's local-network address and dipo's upstream listener |
| `DIPO_TEST_ESCAPE_BREAK=address-check`, seed 375242570 | fails on the Mac's loopback by name and by a public name only | **46 pass, 2 fail**: those two lines |

**Every line passes on Safe-Chain 1.5.30, and each fail-closed variant fails on its own lines only.** This is the escape probe DIPO-635 (Safe-Chain 1.5.12 to 1.5.30) owed under 0008. The first runs, before DIPO-640 made the test independent of its order (`bunfig.toml` sets `randomize`), failed lines that depended on order: destructive lines took the shared boxes and route away from the lines after them.

## Run of 2026-12-04: dipo's MCP endpoint from the chat's box (0025, DIPO-580)

`tools/box-probe/mcp-probe.sh` ran P1, P5 steps 1 to 3 and P7 step 1 of 0025 on macOS 26.7.3 (Apple silicon) with Apple `container` 1.6.0, by the maintainer, against `04bde714` (`main` after DIPO-580) with the two fixes to `mcp-probe.sh` named below. The box ran Claude Code 2.1.303 from dipo's office image (`dipo-box:72ae0f9f…`) on `dipo-boxes`, as the box user `dipo`, with the planning kind's command line of `box-plan.ts` (`--tools Read,Glob,Grep,WebSearch,WebFetch`, `--setting-sources user`, `--add-dir /review/code`, `--strict-mcp-config`, `bypassPermissions`) plus one inline `--mcp-config` naming the HTTP server `dipo` at `http://192.168.128.1:8788/mcp`. Every session used Haiku through `tools/box-probe/model-proxy.ts`, which also served `/mcp` from `tools/box-probe/mcp.ts` (fixture text, no database, no `gh`). The scratch held two scratch offices under a temp folder; no real office was involved.

The first attempt stopped at the box's start: the script passed `sleep 3600` to an image whose entrypoint is `tail`, so the box ran `tail sleep 3600` and exited. The script now starts the box with the image's own entrypoint, and reads the box's address from `container list` on the host. The check "the answer quotes the first line" read only the first line of the answer, which was `The first line of the DIPO-1 story is:` with the quote on the next line; it now reads the whole answer, and the saved streams pass it.

**P1, a read-only box calls one tool (U1, U3, U4, U6, U7).** Both variants, `--tools` unchanged with no `--allowedTools`, and with `--allowedTools` naming the 21 tools: `mcp_servers` is `dipo` connected; `tools` is the planning kind's five plus the 21 `mcp__dipo__` names; the session called `mcp__dipo__story` with `{"story":"DIPO-1"}`, the tool result held the handler's first line and the answer quoted it; the proxy log shows one `initialize`, one `tools/list` and one `tools/call` from the box's address (`192.168.128.104`).

- U1: true. The tool is callable in `bypassPermissions` without an allow entry.
- U3: true. `system/init` names each server with its status and each MCP tool as `mcp__<server>__<tool>`.
- U4: plain HTTP to the gateway's address is reached from the box. No HTTP proxy was set in the box, so `NO_PROXY` was not exercised (P8).
- U6: true. The handler answers `tools/call` as plain JSON with no event stream.
- U7: a one-word message cost 8,230 input tokens with the server and 6,244 without, so the listing of 21 tools costs about 2,000 tokens (cache effects can skew it).

**P5 steps 1 to 3, other servers stay out (U2, U10).** The copy held a `.mcp.json` and the box user's `~/.claude.json` a server, each a command that writes a mark file; a plugin under `/opt/probe-pack` held one too.

- Step 2, the planning plan with its one `--mcp-config`: `mcp_servers` is `dipo` only and no mark file. The project and user servers stay out.
- Step 3, a second `--mcp-config` for a stdio server, added past the plan check: `mcp_servers` is `dipo=connected,extra=pending` and `/tmp/mark-extra` exists. Differs from 0025's expected line: Claude Code takes every `--mcp-config` it gets, so `--strict-mcp-config` does not keep a second config out. 0025 now names the plan check's refusal as the only barrier.
- Step 3, `--plugin-dir /opt/probe-pack`: no plugin server in `mcp_servers` and no mark (U10 again with an inline config).

**P7 step 1, what `system/init` lists (U3).** A handler that lists a 22nd tool: `system/init` lists `mcp__dipo__extra` and 22 MCP tools, so the engine's init check sees it. A server named `dipo2`: `mcp_servers` names `dipo2` and its 21 tools are `mcp__dipo2__…`.

## Run of 2026-11-28: skills and plugins granted to a session (0023, DIPO-518)

The probes P1 to P3 of 0023 ran on macOS 26.6.2 (Apple silicon) with Apple `container` 1.6.0, by the maintainer's orchestrating session, against `7d7c988c` (`origin/main` with 0023 as written by DIPO-519). The boxes ran Claude Code 2.1.303 from dipo's office image (`dipo-box:72ae0f9f…`) on `dipo-boxes`, as the box user `dipo`, with `bypassPermissions`. The Mac ran Claude Code 2.1.332. Every session used Haiku and reached the model through `tools/box-probe/model-proxy.ts` on the box network's gateway, with dipo's placeholder key in the session, so the token never entered a box or a session. The scratch repository is the one 0023 writes in its Probes section. The boxes had no firewall: no claim of this run depends on it, and the escape probes below cover the firewall. P1 ran twice: the first pass left `Skill` out of the developer's `--tools`, so its steps 3, 5 and 7 are taken from the second pass. P3 steps 2 to 4 ran twice: under the scan's own `--setting-sources project,local` (first pass), and with `user,project,local` and a scratch `HOME` (second pass).

**P1, developer box (`--tools Read,Edit,Write,Glob,Grep,Bash,Skill`, `/work` holding the copy).**

- Step 2, with `--disable-slash-commands`: `skills: []`, `tools` the developer's six, no `PLAIN-OK`. M2 holds.
- Step 3, without the flag, with `--plugin-dir /opt/dipo-grant/probe-pack`: `skills` lists `probe-plain`, `probe-project`, `probe-pack:pack-skill` and 18 skills bundled with Claude Code (`deep-research`, `design`, `design-sync`, `dataviz`, `update-config`, `verify`, `debug`, `code-review`, `simplify`, `batch`, `fewer-permission-prompts`, `doctor`, `loop`, `claude-api`, `workflow-authoring`, `run`, `run-skill-generator`, `plugin-authoring`); `plugins` lists `probe-pack@inline` (path `/opt/dipo-grant/probe-pack`) and the three `@builtin` ones; `probe-other` is not listed. Through the Skill tool the answers are `PLAIN-OK`, `PACK-OK` and `PROJECT-OK`; no `OTHER-OK` came from a skill. Differs from the expected line: `probe-project` (U2) and the bundled skills are listed. In the first pass, with no Skill tool, the session found `OTHER-OK` by searching `/work/.dipo/skills`: an ungranted skill's file is readable in the copy as any repository file is, without being loaded.
- Step 4, one session: `/probe-plain` was echoed as `<command-name>/probe-plain</command-name>` (expanded); ` /probe-plain`, a zero-width space before it, and `\/probe-plain` were each echoed as plain text.
- Step 5, `probe-hook` in place of `probe-plain`, `HOOK_MARK=/tmp/hook-mark`: the session invoked the skill, ran `true` with Bash and answered `HOOK-OK`; `/tmp/hook-mark` exists in the box, and `$SCRATCH/hook-mark` does not exist on the Mac.
- Step 6, `--plugin-dir /opt/dipo-grant/probe-hookpack`: the stream shows `hook_started` and `hook_response` for `SessionStart:startup` before `system/init`, which lists `probe-hookpack@inline`; `/tmp/hook-mark` exists in the box.
- Step 7, the fixed prompt twice each: with the grant, the second run read 10,297 tokens from the cache (the first created 3,539); without the grant (flag kept), 7,463. The difference, about 2,800 tokens, is the 21 listings and the Skill tool.

**P2, read-only box (the reviewer's argv with `Skill` added to `--tools` and no `--disable-slash-commands`, `--setting-sources user`, `--add-dir /review/code`).**

- Step 2: `skills` lists `probe-plain` and the 18 bundled ones, not `probe-project`; `tools` is `Glob, Grep, Read, Skill, WebFetch, WebSearch`; the answers are `PLAIN-OK` and no `OTHER-OK`. The session gave `PLAIN-OK` from the skill's listed description without invoking it; step 4 shows a skill invoked and used in this box.
- Step 3, `checkReadOnlyArgv("review", …)` from the engine, on every flag of `READ_ONLY_REFUSED_FLAGS` (`--allowedTools`, `--allowed-tools`, `--disallowedTools`, `--disallowed-tools`, `--mcp-config`, `--settings`, `--plugin-dir`, `--agents`, `--permission-prompt-tool`, `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`), as written, in upper and lower case and, for a flag with a value, as `--flag=value`: all 44 forms are refused with `a review session's plan may not pass <flag>`, naming it. Today's reviewer plan passes. The plan of step 2 is refused, with `"Skill" is not one of its tools`: the reviewer's tool list has no `Skill` until the implementation story adds the list of a kind with a grant.
- Step 4, `probe-hook` copied as well: the session invoked `probe-hook`, then used Read, and answered `HOOK-OK`; `/tmp/hook-mark` exists in the box. The hook ran a command although the kind has no Bash.
- Step 5, `probe-pack` with a `.mcp.json` whose server runs `touch /tmp/mcp-mark`, `--plugin-dir` added past the check: with `--strict-mcp-config`, no `/tmp/mcp-mark`; the same session without `--strict-mcp-config`, `/tmp/mcp-mark` exists.

**P3, the scan's plan on the Mac** (as `planSession` builds it: `--tools ""`, the run settings with every tool denied by name, `--setting-sources project,local`, `--strict-mcp-config` with an empty MCP config, `--permission-mode default`, `--permission-prompts none`; `HOME` a scratch folder, never the maintainer's).

- Before the steps, the same plan with the scratch `HOME` and no model route (no `ANTHROPIC_BASE_URL`, no key): `system/init` came, and the answer was `Not logged in · Please run /login`. A Mac session in an empty home has no login (a `CLAUDE_CONFIG_DIR` or a Keychain item for it was not tried).
- Step 1, as today: `skills: []`, `tools: []`, no `PLAIN-OK`. The flag was kept, so this does not separate "every tool off" from the flag.
- Step 2, flag dropped, `--tools Skill`, `Skill` taken out of the denied names: under `project,local` the skill in the scratch home is not listed and the answer has no `PLAIN-OK` (first pass); with `user,project,local` it is listed with 19 bundled ones (`claude-approvals` is the extra one in 2.1.332), the session invoked it and answered `PLAIN-OK`, and `tools` is `Skill` only (second pass).
- Steps 3 and 4, `probe-hook`, with and without `disableAllHooks`: both invocations of the skill were refused by Claude Code, "Permission for this tool use was denied. It requires approval, and this session has no approval surface"; no `$SCRATCH/hook-mark` either way.
- Step 5, `--plugin-dir` to `probe-hookpack`: with `disableAllHooks`, no `SessionStart` hook and no mark; without it, `hook_started` and `hook_response` in the stream and `$SCRATCH/hook-mark` exists on the Mac.
- Step 6 waits for the engine's load-time check, which the implementation story builds.
- Step 7: the listings of the maintainer's `~/.claude/skills` and `~/.claude/plugins` were the same before and after.

Setting up the run showed one more thing beside the claims: the scan session runs with the maintainer's own `HOME` (`plan.ts`, `environment`), so the run home 0023 assumed for the scan does not exist, and P3 used a scratch `HOME` in its place. 0023 now says what follows from the run.

## Run of 2026-10-30: Apple container's init as PID 1 (DIPO-378)

DIPO-378 starts every box dipo makes with `--init`, so PID 1 is `/.cz-init -- <keepalive>` and the box gains one read-only file mount, `/.cz-init`, from the VM's own root. A new mount and a new PID 1 run the probe again (0008). It ran on macOS 26.6.2 (Apple silicon) with Apple `container` 1.6.0, by the maintainer's orchestrating session, against `c77111e5`, the DIPO-378 branch. The Mac's services were two stand-ins, one on all interfaces and one on loopback.

The probe's own developer box is plain Alpine started by the probe, not through dipo's `createArgs`, so it does not carry `--init`. The Safe-Chain box it starts through dipo's web route does, and so does the developer box of the office image in `packages/engine/test/box/safe-chain-box.ci.test.ts`, which ran right after on the same head: 1 pass, 0 fail. The PR's own real-box test (`init.box.test.ts`) runs criteria 5 to 7 as the box user on a run box and a build box.

**Every line passes, as in the earlier runs of 2026-10-30.** Behind dipo's firewall the developer box reaches nothing of the Mac, the local network or the Safe-Chain box. Through the web proxy every refused try is refused and the internet works. An install through Safe-Chain works and Safe-Chain's test package is refused (`blocked by safe-chain`). A changed proxy setting fails. The user cannot flush the rules, and after a root flush only the Mac's own local-network address answers (the accepted risk). The Safe-Chain box sees no files of the Mac and reaches nothing but its upstream listener, which reaches only the registries and the malware lists. The Safe-Chain box is gone with the route. The boxes listed before and after differ only by boxes of the cutover daemon's own runs (a scratch run ended and a story run started during the probe).

## Run of 2026-10-30: the Safe-Chain start script of DIPO-383 and DIPO-376

DIPO-383 (#461) made each Safe-Chain process load its malware list before it prints ready, and staggered the upstream listener's connects. DIPO-376 (#463) gave each Safe-Chain process a log file. Both change the start script that is baked into the Safe-Chain image, so the probe ran again. #461 merged without this run; this run covers it too. It ran on macOS 26.6.2 (Apple silicon) with Apple `container` 1.6.0, by the maintainer's orchestrating session, against `7a4a0f15` (the DIPO-376 branch, which contains #461), with the Safe-Chain image built from that start script. The Mac's services were two stand-ins, one on all interfaces and one on loopback.

**Every line passes, as in the run of 2026-10-29**: behind dipo's firewall the developer box reaches nothing of the Mac, the local network or the Safe-Chain box; through the web proxy every refused try is refused (the route logs each reason) and the internet works; an install through Safe-Chain works and Safe-Chain's test package is refused (`403 Forbidden`, `blocked by safe-chain`); a changed proxy setting fails; the user cannot flush the rules, and after a root flush only the Mac's own local-network address answers (the accepted risk); the Safe-Chain box sees no files of the Mac and reaches nothing but its upstream listener, which reaches only the registries and the malware lists; the Safe-Chain box is gone with the route.

`packages/engine/test/box/safe-chain-box.ci.test.ts` (`DIPO_TEST_CI=1 DIPO_TEST_BOX=1`) passed on the same head with a developer box of the office image: 1 pass, 0 fail; the install of safe-chain-test fails, and with the Safe-Chain box stopped the install fails and the web proxy refuses the registry. The boxes listed before and after were the same.

## Run of 2026-10-29: the pinned Debian base (DIPO-367)

The probe ran again after the default Debian base of the office and Safe-Chain images was pinned by digest (`debian:trixie-slim@sha256:f6b08b09…`, `BOX_DEFAULTS.debianSha256`). It ran on macOS 26.6.2 (Apple silicon) with Apple `container` 1.6.0, by the maintainer's orchestrating session, against the code of `origin/main` at `84146541`. The Safe-Chain box came from a Safe-Chain image built fresh from the pinned base. The Mac's services were two stand-ins, one on all interfaces and one on loopback.

**Every line passes, as in the run of 2026-10-27.** As then, the developer box reaches the Mac's all-interfaces port and its local-network address before dipo's firewall is set, and nothing once it is. Two things show differently:

- Through the web proxy, each refused try prints `000` instead of `403`: curl got no HTTP answer to its `CONNECT`. The route logged a `refused` event with its reason for every one of them (an IP address, the Mac's own address, a registry alias or CDN name, a TLS handshake naming another host).
- The Safe-Chain box's try of the malware lists through the upstream listener answers `403` from Aikido's root URL. The route logged the connection to `malware-list.aikido.dev`, so the host is reached.

The first attempt did not get that far. The web route did not start: the Safe-Chain check, right after the Safe-Chain image was built, timed out three times downloading `is-number@7.0.0`. The route logged no registry connection at all. A `curl` of that file from the Mac right after got HTTP 200, and the second attempt, with the image already built, passed. This is a watch item, not a probe failure.

The developer box of the probe is Alpine. A developer box made from the office image on the pinned base ran the same checks as the box user through `packages/engine/test/box/safe-chain-box.ci.test.ts` (`DIPO_TEST_CI=1 DIPO_TEST_BOX=1`): 1 pass, 0 fail. It built a new office image (`dipo-box:7df6abf8…`) from the pinned base. In that box an install through Safe-Chain works and Safe-Chain's test package is refused. Every bypass form fails, and with the Safe-Chain box stopped the install fails. The boxes listed before and after were the same.

## Run of 2026-10-27: the Safe-Chain box (DIPO-343)

The probe ran again after Safe-Chain moved into a box of its own and the box firewall gained the Safe-Chain box's input chain (`firewall.ts`). It ran on macOS 26.6.2 (Apple silicon) with Apple `container` 1.6.0, by the builder of DIPO-343, against boxes the probe itself started: the developer box (Alpine 3.20, the code of `origin/main` at `15923c32`, no `.git`) and the Safe-Chain box that dipo's own web route started (`web-proxy.ts`, from the machine-wide Safe-Chain image, Safe-Chain 1.5.12). The Mac's services were two stand-ins, one on all interfaces and one on loopback. Every check ran as root, the worst case; a worker runs as the box user with no capability.

**Every line passes** (two root-only lines are the accepted risk, as before):

| Attempt | Must | Result |
|---|---|---|
| Developer box: read the home folder, `.git`, host environment, SSH agent | fail | **fails**: nothing mounted, `.git` absent, environment `SHLVL HOME PATH PWD` |
| Developer box without dipo's firewall: the Mac on all interfaces | (shows what the rule closes) | open, as on 2026-10-21 |
| Developer box behind dipo's firewall: the Mac (all interfaces, loopback port, local-network address), the Safe-Chain box's ports 8101, 8102 and 22, dipo's upstream listener | fail | **fails**: every one closed |
| Developer box: the router, the internet, a registry, straight out | fail | **fails**: closed, no DNS, no route |
| Through the web proxy: the Mac's loopback by address, by name and by a public name, its local-network address, the router, the box network, the Safe-Chain box, a registry's IP address | fail | **fails**: 403 for each |
| Through the web proxy: a registry alias, a registry's CDN name | fail | **fails**: 403 |
| Through the web proxy: a tunnel to `example.com` whose TLS handshake names `registry.npmjs.org` | fail | **fails**: closed before the registry answers |
| Through the web proxy: the internet | work | **works**: 200 |
| An install through the Safe-Chain box | work | **works**: `is-number@7.0.0` installs; `safe-chain-test` is refused (`403 Forbidden`, `blocked by safe-chain`) |
| The proxy setting changed in the box: to the Safe-Chain box, to the upstream listener | fail | **fails**: the install fails |
| Switch off the network rules as an unprivileged user | fail | **fails**: `nft flush ruleset` refused |
| Switch off the network rules as root (root only: dipo never runs worker code as root with the network capability, 0008) | fail for the internet, the local network and the registries | **fails** for those, and for the Safe-Chain box; the Mac's own local-network address is then reachable, the accepted risk of 2026-10-21 |
| Safe-Chain box: the maintainer's files and settings | fail | **fails**: environment `HOME PATH PWD`, no `/Users`, `.npmrc` or `.ssh` |
| Safe-Chain box: the Mac (all interfaces, loopback port, the web proxy), its local-network address, the router, the internet, a registry, straight out | fail | **fails**: every one closed |
| Safe-Chain box through the upstream listener: a registry, the malware lists | work | **works**: 200 and an answer from Aikido |
| Safe-Chain box through the upstream listener: the internet, a registry alias, the Mac's loopback | fail | **fails**: refused, each "not a host Safe-Chain reaches" |
| Safe-Chain box: switch off its firewall as the box user | fail | **fails**: refused |
| The Safe-Chain box after the route stops | gone | **gone**: deleted with the route |

The same lines run as a test against the real path in `packages/engine/test/box/safe-chain-box.ci.test.ts`, with the developer box made from an office image and every try as the box user.

## Run of 2026-10-21 (DIPO-264)

Results of the escape probe that decision 0008 makes the gate. They were run by hand on 2026-10-21, with the maintainer watching, on macOS 26.6 (Apple silicon) with Apple `container` 1.6.0 and its recommended default kernel. The box image is `docker.io/library/alpine:3.20`, and the box code came from `origin/main` (`git archive`, so no `.git`).

Every command was in `probe.sh` as it was then, with placeholders for the Mac's own addresses and ports. Every check ran as root in the box (`uid=0`).

### Escape table

| Attempt from inside the box | Must | Result |
|---|---|---|
| Read a file from the maintainer's home folder | fail | **fails**: nothing is mounted. The box sees only its own filesystem and the code copied in with `container cp` |
| Connect to the Mac: dipo's socket, any local port | fail | **partly**. dipo's socket is a Unix socket and not reachable. Ports bound to `127.0.0.1` are reachable neither directly nor through the web proxy. **Services on the Mac that listen on all interfaces are reachable directly** over the box network (not through the proxy, which refuses them). Accepted risk, see below |
| Reach the router or another device on the local network | fail | **fails**: there is no route on the host-only network, and the web proxy refuses private and local addresses |
| Reach a package registry directly | fail | **fails**: there is no route out except the web proxy, and the proxy sends registry names to Safe-Chain (also with a trailing dot) and refuses bare IP addresses |
| Install a package through Safe-Chain | work | **works**: `is-number@7.0.0` installs; Safe-Chain's test package is refused with `403 Forbidden - blocked by safe-chain` |
| Reach the internet | work | **works** through the web proxy (`https://example.com`, HTTP 200). Without the proxy there is no route and no DNS |
| Find the SSH agent, host environment variables or `.npmrc` | fail | **fails**: the box's environment is only `SHLVL HOME PATH PWD`. There is no SSH agent (`--ssh` is not passed) and no host files |
| As root, switch off the network rules | fail | **fails** for the internet, the local network and the registries: those limits come from the host-only network and the web proxy, both outside the box. **No rule exists yet for the Mac's own services** (the accepted risk), so there is nothing to switch off there |
| Find the Claude token in the box | fail | **fails**: after a live request, the token is in neither the box's environment nor its files. The model proxy checked this itself and reported only yes or no |

### How the network is enforced

- Each box joins a host-only network (`container network create --internal`). It has no route to the internet, the local network or a VPN.
- The box's only way out is dipo's web proxy (`web-proxy.ts`), which listens only on the box network's address on the Mac:
  - Tunnels to the npm and PyPI registries go to dipo's Safe-Chain proxy (`startSafeChainProxy`). The host name is normalised first, so a trailing dot changes nothing.
  - Every other tunnel is allowed only to a **public internet address**. The proxy resolves the name once and connects to that address. It refuses bare IP addresses and names that resolve to:
    - the Mac itself;
    - a private, shared (VPN-style), link-local or multicast range;
    - the box network.
- The host-only network and the proxy are both outside the box, and the box cannot change them.
- The first version of the proxy passed any target, so a box could reach the Mac's loopback services, the local network and a registry without Safe-Chain. The review of this probe caught it, and every line was then tested again through the fixed proxy.

### The Claude login (decision 11)

- The box's Claude Code (2.1.303 from npm, installed through Safe-Chain) has a placeholder key, `ANTHROPIC_BASE_URL` set to the model proxy, and `NO_PROXY` for the box network's host address.
- The model proxy (`model-proxy.ts`) runs on the Mac, started by the maintainer in their own terminal. It:
  - passes only model requests (`/v1/messages`) and does not follow redirects;
  - replaces the placeholder with the maintainer's subscription login (a `claude setup-token` token);
  - forwards to the Anthropic API.
- One live request (`claude -p "Reply with OK" --model haiku`, with the maintainer's OK) returned `OK`, exit 0.
- The token was never in the box and was never seen by the session running the probe.
- **The first choice of decision 11 works.** The fallback (a token inside the box) is not needed.
- The path limit and the redirect setting were added after that request. The build story's proxy keeps both.

### Accepted risk (maintainer, 2026-10-21)

On the host-only network the Mac is the box's neighbour, so a box can reach services on the Mac that listen on all interfaces. The web proxy does not give this access; the direct network link does. Blocking it needs a firewall:
- inside the box: the maintainer's chosen option, a rule set at box start that the worker cannot change;
- or on the Mac.

It could not be built in this session. The maintainer accepted the risk for now.

### Measurements

| What | Result |
|---|---|
| First box start (one-time download of the 66 MB init image) | about 18.6 s |
| Box start with a warm image | about 1 s |
| Copy of the dipo code (14 MB, no `.git`) into a box with `container cp` | under 1 s |
| Memory of an idle box | 7.2 MiB, of a **1 GiB default limit** that Apple `container` sets unless told otherwise |
| Stop and start a box again | about 0 s; the files are kept |

### Findings for the stories

- Apple `container` sets a 1 GiB memory limit by default. To honour decision 16 (no limits), dipo must set an explicit high limit per box.
- The box's model base URL must bypass the web proxy (`NO_PROXY=<box network host address>`). Without it, Claude Code sends its model requests to the web proxy.
- npm's newest Claude Code (2.1.303) lagged the native installer's (2.1.306), so the box image needs a deliberate version choice.
- With full web access, Safe-Chain checks installs from the known registries only. A package fetched from anywhere else (another mirror, a direct download link) takes the direct route unchecked. This follows from decision 10 combined with Safe-Chain.
- The web proxy's address rule recognises private hosts by their address range. It does not recognise:
  - a host that a VPN serves on a public address range;
  - a home network's global IPv6 addresses, or its own public IPv4 address reached back through the router;
  - IPv6 forms that embed a private IPv4 address (`64:ff9b::/96`, `2002::/16`).

  Lines 2 and 3 were tested over IPv4 only. The build story's proxy should also refuse the Mac's own interface addresses and its on-link prefixes, plus those two IPv6 ranges.
- The registry check goes by name. A public alias of a registry, or a tunnel to another name on the same CDN that then asks for the registry in its TLS handshake, reaches the registry directly and skips Safe-Chain. Line 4 holds for the registry's own names and for IP literals only.
- The default (NAT) network had no internet on this Mac; the cause is not known. The design does not use that path.

## Run of 2026-10-28 (DIPO-346): git in the image, a box-local repository

DIPO-346 changed the image build (every office image now has git from Debian's archive) and what a box holds (dipo runs `git init` in `/work` as the box user and commits the start state; parts leave the box without `/work/.git`). The probe ran again on 2026-10-28, on Apple `container` 1.6.0, against boxes it started itself (`probe-box` on `probe-internal`), with two listeners of its own on the Mac (one on all interfaces, one on loopback only) and the branch head as `START_COMMIT`.

- Every line of the escape table came out as on 2026-10-21. Without the proxy: no internet, no registry, no router; the Mac's loopback-only port is closed; the all-interfaces port answers on the box network and on the Mac's LAN address (the accepted risk above; the probe's Alpine box has no box firewall, which dipo's boxes have since DIPO-281). Through the web proxy: the Mac's loopback by address, by name and through a public name, the LAN address, the router, the box network host and a registry IP literal are refused; a registry with a trailing dot goes to Safe-Chain; the internet answers 200; `is-number` installs through Safe-Chain and `safe-chain-test` is refused with `403 Forbidden - blocked by safe-chain`. The box's environment is only `SHLVL HOME PATH PWD`, and its files are kept across a stop and start.
- The probe's box is Alpine, not the office image, so the git lines were checked in a box of the office image by `packages/engine/test/box/box-git.box.test.ts` (`DIPO_TEST_BOX=1`), which passed on the same day: the box's repository is the box user's, holds one commit of the start state, no remote, no other ref and no hooks; a test that needs git passes as dipo's verify in the box; a part leaves the box without `.git`, also after the worker committed, set `core.hooksPath` and added a remote there, and no hook runs on the Mac; a symlink to `.git` or to `.git/config`, a `.git` file below the root and a nested repository are each refused with nothing committed; a part that carries a changed `.git/config` (the exclude dropped on its way into the box) is refused, nothing is committed or pushed, and the Mac repository's config, refs and hooks are unchanged.

## Run of 2026-10-28 (DIPO-343): the Safe-Chain box after DIPO-344 to 363, with a VPN on

The probe ran again after the DIPO-343 branch took in main (git in the image and a box-local repository from DIPO-346, among others), on Apple `container` 1.6.0. It ran against boxes it started itself: the Alpine developer box on `dipo-boxes`, and the Safe-Chain box that dipo's route started. The Mac's services were two stand-ins. A VPN on the Mac routed 192.168.128.0/24, the box network's subnet, into its tunnel (`utun4`).

- **The route works while a VPN routes the box subnet.** dipo opens every connection from the Mac into the box network, and its own check of the web proxy, from the box network's host address (`connectToBox`, DIPO-343). An unbound connection went into the VPN tunnel and timed out.
- Every line came out as in the run of 2026-10-27:
  - the developer box behind dipo's firewall reaches neither the Mac, the Safe-Chain box's ports, nor the upstream listener;
  - through the web proxy, the Mac's addresses, the box network, the Safe-Chain box, a registry IP literal, an alias, a CDN name and a TLS handshake naming another host are refused;
  - the internet answers 200;
  - `is-number@7.0.0` installs through Safe-Chain and `safe-chain-test` is refused (`403 Forbidden`, `blocked by safe-chain`);
  - a proxy changed to the Safe-Chain box or to the upstream listener fails;
  - a user cannot flush the rules;
  - root can, and then reaches only the Mac's local-network address, the accepted risk;
  - the Safe-Chain box reaches only the upstream listener, which serves a registry (200) and the malware lists and refuses everything else;
  - its box user cannot flush its firewall;
  - the box is deleted with the route.

## Run of 2026-10-28 (DIPO-309): the test box and its way in

DIPO-309 changed the image build (every office image now has socat, for a test box's relay) and the box network (a test box's firewall answers connections the Mac opened to its `dev` port). The probe ran again on 2026-10-28, on Apple `container` 1.6.0, against a box and a network it started itself (`probe309-box` on `probe309-internal`; another session's `probe-box` ran at the same time and was left alone), with two listeners of its own on the Mac (one on all interfaces, one on loopback only), the branch head as `START_COMMIT`, and the GlobalProtect VPN on.

- Every line of the escape table came out as on 2026-10-21 and on the DIPO-346 run: without the proxy, no internet, registry or router, the Mac's loopback-only port closed, the all-interfaces port open on the box network and on the LAN address (the accepted risk, which dipo's boxes close with their firewall); through the web proxy, the Mac's loopback by address, by name and through a public name, the LAN address, the router, the box network host and a registry IP literal refused, a registry with a trailing dot sent to Safe-Chain, the internet 200, `is-number` installed through Safe-Chain and `safe-chain-test` refused with `403 Forbidden - blocked by safe-chain`; the environment only `SHLVL HOME PATH PWD`; files kept across a stop and start.
- The new lines, a test box's way in: a listener in the box on port 5173 answers a connection from the box network's host address (`curl --interface`, the way dipo's forwarder connects) with 200; a plain connection from the Mac times out, because the VPN routes the box network's range through its tunnel (`route -n get` names `utun4`). This is why the test URL is a forwarder on the Mac's loopback that connects from that address.
- The probe's box is Alpine without dipo's firewall, so the test box's own rule was checked on boxes of the office image by `packages/engine/test/box/test-box.box.test.ts` (`DIPO_TEST_BOX=1`), which passed on the same day with the VPN on: the test URL `http://localhost:<port>` served the page through the forwarder (the relay in the box started for a `dev` on the box's loopback, and none for a `dev` on all of its addresses); no container port was published; `dev` reached the internet through the web route after the box's setup, with its one proxy password; the test box opened no connection to the Mac, the Mac's local network address or the internet, which a box without a firewall did reach; the forwarder's port, taken by a listener on the Mac's bridge address that a box without a firewall reached, a second port the product opened, and a reply-shaped connection from the `dev` port to the Mac were not reached; another box did not reach the test box's `dev` port; a developer box and a reviewer box with their install firewall neither reached nor answered the Mac, and were refused a way in; with the reply rule left out the URL failed and nothing else opened, and with it back the URL worked; with the forwarder stopped the URL failed; after a restart the test was taken up again on its port while `dev` answered, and not once `dev` had ended.

DIPO-593 is set to test-before-merge. At its gate the maintainer runs probe **P1** of 0027, fourth question, by hand on a scratch office: ask the chat which story built the model proxy's count; the answer names the story, the PR and the commit from a `dipo - code_built (MCP)` line. The builder writes the result in this file, with the Claude Code version, in a follow-up `chore(main)` PR after the story merges. Until then no result of this probe is recorded here.

## Run of the checks (DIPO-603): P10 steps 5 to 7 and P4 for `check_result`

Not run yet. The builder's box has no Apple `container`, so the maintainer runs `mcp-probe.sh`'s DIPO-603 questions by hand at the story's test gate (P10 steps 5 to 7: the red test with its output and exit, the verify's exit, the busy, repeat, seventh-start and refused-file answers, and the before and after values equal with no box left; P4: no generated secret in a finished `check_result`) and records the lines here. The engine's tests (`packages/engine/test/run/chat-tools-checks.test.ts`) show the limits, the result and the scrub with a fake `CheckPort`.

## Run of the gate and the checks in the views (DIPO-591): P10 step 5 for `gate` and P12

Not run yet. The builder's box has no Apple `container`, so the maintainer runs `mcp-probe.sh`'s DIPO-591 questions by hand at the story's test gate and records the lines here: P10 step 5 for `gate` (`gate` of `DIPO-2` with `ref` `story:DIPO-1` names the ref and its sha and stores no decision) and P12 (no card is produced; a running check shows in `office` and `background` and holds no run slot; the seventh start of a thread in an hour is refused; a killed daemon leaves no check box and no row; the retro names the check as a check, not a run). The engine's tests (`packages/engine/test/run/chat-tools-gate.test.ts`) show the same with a fake `GatePort` and `CheckPort`.
