# 0025 The chat reaches dipo's state, GitHub, the repository and dipo's checks

<<<<<<< e5b78bef78f0f2d81aee587de715309793c33cc2
Status: accepted on 2026-12-03 from the maintainer's answers to its open questions (at the end). First written 2026-12-01 (spike DIPO-544) as six read-only tools; rewritten 2026-12-03 (spike DIPO-574) from the test of `docs/research/2026-12-01-chat-assistant.md` (section 6), which showed where the chat guessed: T2 (a ready-decision block that dipo's structural check recorded on a backlog PR, held in the office database), T3 (a PR's checks and a cancelled job, on GitHub), T2 and T6 (a test result, `git log`, a PR merged that morning: the base copy is made once per session). The first half of the first wave runs since 2026-12-04 (DIPO-581): the endpoint, the binding, the plan check with its `system/init` check, the read-only connection, one `emit` with the limits, and the `story` tool; 0007, 0008, 0014, 0022 and 0023 say so. The second half runs since 2026-12-05 (DIPO-582): the `desk`, `queue` and `office` tools, the call record of section 3 (the event `chat.call`: tool, input, size, time, outcome and the kinds of secret, never text), the chat's tool line `dipo - <tool> (MCP)` and the lines of 0024 that section 10 names. The first half of the second wave runs since 2026-12-07 (DIPO-586): the `history`, `run`, `run_tail` and `background` tools, and the rest of the `office` tool: the daemon's version, the running sessions with their age, the notices and the spend and usage alerts. The second half of the second wave runs since 2026-12-07 (DIPO-587): the `backlog_prs`, `drafts` and `retro` tools and the digest `why`, whose verdict is the Desk's own reason. The git tools of wave 3 run since 2026-12-07 (DIPO-588): the object reader of `packages/engine/src/git/objects.ts` (the six subcommands, a flag list for each, the ref resolver), `git_refs`, `git_log`, `git_show` and `git_diff`, and the base-copy line of each message's facts; 0022, 0024 and 0027 say so. The GitHub tools `pr` and `ci_log` run since 2026-12-07 (DIPO-589): `GithubReads` over the engine's host, the stored view first and the live read with `fresh`, the 30-second cache, the chat's limiter of 12 live reads a minute per office, the stops at 20 and 25 seconds, and the lint boundary that keeps the tool modules from the host's write side; the repository is read from the office's stored PR urls, and a PR's body and its labels are not read. The `memory` tool runs since 2026-12-10 (DIPO-601, 0028). The check box and its runner behind `CheckPort` run since 2026-12-11 (DIPO-590): the lines of 0008 on the check box and on the verify's second place, with the escape probe's lines. The `check_start` and `check_result` tools run since 2026-12-11 (DIPO-603): the limits of section 5 as named constants of `packages/engine/src/run/chat-checks.ts` (one check per office with one queued, two across the daemon, 6 starts per thread per hour, a repeat returns the running id), the output kept in memory and a temp file, and the lines of 0002, 0022 and 0024 that section 10 names. While a check runs, `check_result` shows no lines yet: the runner gives its output when the check ends. The `gate` tool runs since 2026-12-11 (DIPO-591): `GatePort` (`gate-decisions/ref-gate.ts`) extracts the ref's tree with `git archive` into a daemon-owned temp folder and reads it through `readGateInput`, never stores a decision, and the result names the ref and its sha. A running check shows as a background item of the chat, in `office` among the running sessions and, kept in memory (the last 5 for 1 hour), in the retro as a check, never as a run. With it every tool of 0025 runs.
=======
Status: accepted on 2026-12-03 from the maintainer's answers to its open questions (at the end). First written 2026-12-01 (spike DIPO-544) as six read-only tools; rewritten 2026-12-03 (spike DIPO-574) from the test of `docs/research/2026-12-01-chat-assistant.md` (section 6), which showed where the chat guessed: T2 (a ready-decision block that dipo's structural check recorded on a backlog PR, held in the office database), T3 (a PR's checks and a cancelled job, on GitHub), T2 and T6 (a test result, `git log`, a PR merged that morning: the base copy is made once per session). The first half of the first wave runs since 2026-12-04 (DIPO-581): the endpoint, the binding, the plan check with its `system/init` check, the read-only connection, one `emit` with the limits, and the `story` tool; 0007, 0008, 0014, 0022 and 0023 say so. The second half runs since 2026-12-05 (DIPO-582): the `desk`, `queue` and `office` tools, the call record of section 3 (the event `chat.call`: tool, input, size, time, outcome and the kinds of secret, never text), the chat's tool line `dipo - <tool> (MCP)` and the lines of 0024 that section 10 names. The first half of the second wave runs since 2026-12-07 (DIPO-586): the `history`, `run`, `run_tail` and `background` tools, and the rest of the `office` tool: the daemon's version, the running sessions with their age, the notices and the spend and usage alerts. The second half of the second wave runs since 2026-12-07 (DIPO-587): the `backlog_prs`, `drafts` and `retro` tools and the digest `why`, whose verdict is the Desk's own reason. The git tools of wave 3 run since 2026-12-07 (DIPO-588): the object reader of `packages/engine/src/git/objects.ts` (the six subcommands, a flag list for each, the ref resolver), `git_refs`, `git_log`, `git_show` and `git_diff`, and the base-copy line of each message's facts; 0022, 0024 and 0027 say so. The GitHub tools `pr` and `ci_log` run since 2026-12-07 (DIPO-589): `GithubReads` over the engine's host, the stored view first and the live read with `fresh`, the 30-second cache, the chat's limiter of 12 live reads a minute per office, the stops at 20 and 25 seconds, and the lint boundary that keeps the tool modules from the host's write side; the repository is read from the office's stored PR urls, and a PR's body and its labels are not read. The `memory` tool runs since 2026-12-10 (DIPO-601, 0028). The check box and its runner behind `CheckPort` run since 2026-12-11 (DIPO-590): the lines of 0008 on the check box and on the verify's second place, with the escape probe's lines. The `check_start` and `check_result` tools run since 2026-12-11 (DIPO-603): the limits of section 5 as named constants of `packages/engine/src/run/chat-checks.ts` (one check per office with one queued, two across the daemon, 6 starts per thread per hour, a repeat returns the running id), the output kept in memory and a temp file, and the lines of 0002, 0022 and 0024 that section 10 names. While a check runs, `check_result` shows no lines yet: the runner gives its output when the check ends. `code_built` runs since 2026-12-11 (DIPO-593), with its git reads in the object reader. The other tools and the lines of 0008 land with their own stories, and until then those parts stand as they are.
>>>>>>> 33d8e14ea8d0c96a8a865d449de8875940647aa3

## Decision in short

- The chat session calls **dipo's tools**, a fixed list of read tools and two check tools, through one **MCP endpoint** (Model Context Protocol, over HTTP) that the daemon serves on the listener of the model proxy, the route the box already has (0008). Claude Code lists them as `mcp__dipo__<tool>`; the TUI shows `dipo - <tool> (MCP)`. Transport, binding by peer address and the plan check are as the first text decided (sections 2 to 4).
- Six **families** (section 1): the office's state (the six first tools, widened to the whole office, and `memory`, the maintainer's rules and watch list, 0028), one **digest** that answers why a story waits, **GitHub** (stored first, live on request), **git** over objects (log, show, diff, refs, never a worktree) and **checks** (the Ready gate on a branch's tree, one test file, verify), which run in a **check box** of dipo's, and the **code map** (0027: `code_map` and `code_symbol`, built in memory from git's objects at the base commit, and `code_built`, which asks git which story built a file or a name).
- A write is **impossible by construction**: no handler of a read tool can reach a command, the Backlog CLI, a write method of the host or a worktree; the database is read through a query-only connection; git is read through objects; GitHub through a read-only interface; a check starts through one narrow port and runs in a box that has no way back to the repository (section 6). Probes P2, P9, P10 and P12 show each piece.
- Every result is built by engine code, cut to a size and passed through the secret scrub of `packages/engine/src/context/secrets.ts` before it leaves the daemon (sections 7 and 8).
- The other read-only kinds (review, audit) get no dipo tools. The filing review of 0026, an audit-kind session that checks a proposal before its card asks, is one of them and gets none. The scan on the Mac gets none.

Each claim about Claude Code that no recorded probe measured is marked **unmeasured** and names its probe in section 11. What is measured today is 0023's **U10**: with `--strict-mcp-config`, the `.mcp.json` of a `--plugin-dir` plugin did not start its server (P2 of DIPO-518, 2026-11-28). DIPO-580's probe measured U1, U2, U3, U6 and U7, and U4 for plain HTTP, on 2026-12-04 (P1, P5 steps 1 to 3 and P7 step 1). U5, U8 and U4's `NO_PROXY` half are from Claude Code's documentation and unmeasured. Claims about dipo's own code are checked against the files named.

## 1. Which reads, and how a result is cut

The aim: every fact behind an answer that dipo holds, or can read in one call, is reachable, so the maintainer stops fetching it by hand and the chat stops guessing. Each result is text built by engine code, from the views the rooms use (`packages/engine/src/run/chat-facts.ts` and the views it calls) or from a new view with the same owner, never from a model.

### 1.1 State: how far the reads reach

**Options.**

- A. Only the six room facts of the first text (desk, story, run tail, background, CI log, gate). T2 shows it is short: the ready-decision block, the lane journal and the history of a story are in none of them.
- **B. The six, widened, plus a fixed list of reads for the rest of the office, one tool per record kind (recommended).** Small strict inputs, each result bounded per kind, one tool line in the chat.
- C. One generic `query` tool over the office database, or over a name and a filter. Its input grows into a query language, its result cannot be bounded per kind, and it would show tables that hold credentials (the model token's hold, the hosts' claims). Rejected.
- D. Mirror every `office.*` read of the command set. Too wide: it exposes reads no room shows and grows with each command.

**The tools of option B** (input is validated by a strict schema; an unknown key refuses the call; ids match the story, run, question, draft or idea pattern):

| Tool | Input | Returns |
|---|---|---|
| `desk` | none | the desk's items as the Desk room shows them: story, kind, reason, what it blocks, the actions offered |
| `queue` | none | the Queue room: columns, next up with its confirm state, the chain, the claims (what each running story holds), the `now` and `plan` lists, the milestone counts |
| `office` | none | the daemon's health and version, run slots and caps (used, free, parked), the running sessions (runs, the planning session, audits, filing reviews, checks) with their age, the confirmed fixes waiting for a slot (they start after the maintainer's resumes, before next up), the open questions, the notices, the spend and the usage alerts |
| `story` | `story` | the lines of `chat-facts.ts` for one story: state, tier, the Ready gate's last result, its chain, its park, its PR, review rounds and findings, and its origin (a fix the chat proposed reads `chat fix`) |
| `history` | `story` | the story's runs (id, role, how each ended), its park and resume history with their notes, its gate decisions (rule results and the hash they were for), its review rounds, in time order, headed by the story's origin |
| `run` | `run` (an id), or `story` for its latest run | the run's record: its steps, its hosts and agents with their claim and exit records, its box parts (each part's name, files and verdict, never content), its usage, its exit, and the story's origin |
| `run_tail` | `story`, `lines` (1 to 200, default 60) | the last lines of the run's stored stream and the phase, health, budget and the last verify output |
| `background` | none, or `item` (an id from the list) | the background items with their state; with `item`, its log tail |
| `backlog_prs` | none, or `pr` (a number the office recorded) | the office's backlog PRs with their check state, the stories each blocks, the ready-decision blocks and why (the failures of the structural check), and the lane's journal |
| `drafts` | none, or `item` (a draft or idea id) | the drafts and the ideas, each with its audit result and its place in the thread that filed it |
| `retro` | `period` (`day`, `week`, `month`, default `week`) | the figures of 0022's retro for the period, computed by code |
| `memory` | none, or `kind` (`rules`, `watch`, `all`; default `all`) and, for `watch`, `state` (`watching`, `stale`, `filed`) | the maintainer's standing rules of `.dipo/memory.md` on the base and the watch list, each entry with its mark (`check`, `stale`, `due`), as `office.memory` answers (0028) |

Questions, notices and claims have no tool of their own: `office` and `queue` carry them, because a room shows each there.

**What is left out:** the text of any thread other than the chat's own, role files (Read has the copy), the spend by model and any list of other offices. The tools never return the repository's file contents: git does (section 1.4), bounded.

**How a result is built.** One function, `emit(text, kind)`, ends every handler: it cuts, then scrubs (section 7). A handler reads only the fields its view lists, so a column added later shows in no result until a handler names it. No handler selects a table that holds a credential. Text that came from a story, a PR, a log or a review is quoted as data in a fenced block with its source named.

### 1.2 Digests: one call that answers why a story waits

The maintainer's most frequent question is "why is N not running". Answering it takes six reads today, in the order that only code knows.

**Options.**

- A. Leave the chat to call the reads in the order it chooses. It guessed in T2.
- **B. One tool, `why`, built by engine code from the same reads, in a fixed order (recommended).** The order is the desk's own: the verdict and its reason come from the derivation the Desk room uses, so the chat and the room cannot disagree.
- C. B and a second digest per room. No second digest until one is asked for.

`why` takes `story` and returns, one line per cause, with its source named and as of when:

1. the verdict: state and column, with the Desk's reason (for a parked story, its park reason and note);
2. the Ready gate's last result, each message with its rule, and the hash it was for (and whether the story changed since);
3. the chain: each dependency and its state; the first one not Done;
4. the backlog PR blocks: a ready-decision block the structural check recorded, with the failure it names; the lane journal entries that mention the story;
5. the claims: a running story that holds a path this one needs;
6. the run slots: used against `caps.parallelRuns`, and whether next up waits for the maintainer's confirm (0002, 0010);
7. the run: phase, health, budget used, loops, review rounds, CI attempts, the open question, a host that was never claimed;
8. the story PR: its checks as stored (section 1.3), the failing one first.

A cause that does not apply is not printed. A cause the engine cannot read (a failed read) is printed as `unknown: <read> failed` and never guessed. The digest holds no advice: the chat gives the recommendation, from the lines. It is a read, built from the reads above, and adds no state.

### 1.3 GitHub: PRs, checks and a failing job's log

T3: the chat could not see PR #871's checks or its cancelled macOS job, and asked the maintainer to run two commands. The daemon already reads GitHub for its own work: `CodeHost.viewPr`, `PrReviewHost.prChecks` and `failedJobLog` and `PrListHost.listOpenPrs` (`packages/engine/src/platform/host.ts`), through `gh` with the maintainer's login, outside any box.

**Options.**

- A. Stored only: what the engine kept of each story PR and the stored log. No new route out of the daemon, but T3 stays unanswered for a PR the engine did not keep, a cancelled job, or a log from after the engine looked.
- B. Live only, through the daemon's `gh`. Always current, but every question costs a call against GitHub's rate limit, and a poll the engine does anyway is read twice.
- **C. Both: the stored view first, with its age, and a live read when the call says `fresh: true` (recommended).** The chat sees at once what the engine knows and when it learned it, and asks for more only when that is stale or missing.

**The tools.**

| Tool | Input | Returns |
|---|---|---|
| `pr` | `number`, `fresh` (default false) | the PR's title, state, base, head sha, labels, merge state and its checks (name, workflow, bucket, link), the failing ones first; from the story PR's stored fact, or the backlog PR's record, or live |
| `ci_log` | `number` or `story`, `check` (a check name, default the first failing), `lines` (1 to 60, default 60), `fresh` | the failing step's log tail of one job: from the stored log, or live through `failedJobLog` |

**Rules.**

- The repository is the office's, from its configuration. No input is a repository, a URL, a job link or a command. The link of a job is looked up in the PR's own check list, never taken from the input. `number` is a positive integer.
- The daemon reaches GitHub through a **read-only interface**, `GithubReads`: `viewPr`, `prChecks`, `failedJobLog` and `listOpenPrs` only. The handler module gets this and not `CodeHost`, `commentPr`, `createPr`, `closePr`, `enableAutoMerge` or `rerunFailedJobs`. A lint boundary keeps it so (section 6).
- A live read is cached for 30 seconds by its arguments, so a chat that asks twice makes one call. Live reads of the chat have their own limiter, 12 per minute per office, apart from the engine's own PR polls, so the chat cannot starve a merge. Past it the result says `github: rate limited, retry in Ns; stored view as of T follows`, and the stored view follows if there is one.
- A GitHub error shows as the one-line cause, scrubbed (`github: not found`, `github: unauthorized`, `github: timed out`), and the stored view if any, marked with its age. A live read stops at 20 seconds, apart from the 5 seconds of other reads (section 9).
- A log that is missing shows why and is never guessed: `no log: the job is still running`, `no log: the link is not a GitHub Actions job`, `no log: GitHub has no log for it (expired or not kept)`, or `no log: the check was cancelled before a step failed`. A cancelled or skipped job is shown by the name of its check with its bucket.
- A PR's body, a check's output and a log are data from outside: quoted in a fenced block, scrubbed, and cut from the front so the tail stays.

### 1.4 A current repository: every branch as it is now

T2 and T6: the chat could run neither `git log` nor see #875, merged that morning, because its copy of the base branch is made once per session (0022).

**Options.**

- A. Refresh the base copy before each message. The box would be written to while the session reads it, a copy of a large repository costs time on every message, and it still shows no story branch, no history and no diff.
- **B. Four tools over git's objects in dipo's own repository, a read, never a worktree (recommended).** A fresh answer on any ref the engine knows, at no cost per message.
- C. Both. Two mechanisms for one goal (0001, 0003). The copy stays as it is for Read and Grep, which need files; the tools give what the copy cannot.

Recommended: B. The copy stays unrefreshed. Instead each message's facts carry one line, built by code: `base is <short sha> (<age>), your copy is <short sha>`, so the chat knows when to use `git_show` instead of Read.

| Tool | Input | Returns |
|---|---|---|
| `git_refs` | none | the base branch, each story branch the engine knows and the other branches of the remote as the engine's last fetch holds them: tip sha, its subject, its age, ahead and behind the base, and the time the engine last fetched it |
| `git_log` | `ref`, `path` (optional), `lines` (1 to 60, default 30) | one line per commit: short sha, date, author name, subject, and the PR number from a squash title |
| `git_show` | `ref`, `path`, `from`, `lines` (1 to 200) | the file at a ref (by object), or with no `path` the commit's message and its changed file names; binary files, submodules and links as one line |
| `git_diff` | `base`, `head` (refs), `path` (optional) | the changed files with their status and counts, then the diff of each remaining file within the size |
| `code_map` | `package`, `path` (a prefix), `query` (all optional) | the packages, or the files of a package, a path or a word, each with its purpose, the ADRs it cites and its exports (0027) |
| `code_symbol` | `name`, `path` (optional) | where a name is exported, the other names it is exported under and its importers, never "callers" (0027) |
| `code_built` | `story`, or `path`, or `name` with a `path` (a name alone is refused) | the reverse of `git_log`: by story, the commits whose subject holds `(DIPO-n)` with their changed files and statuses; by path, the commits that touched it, each with the story read from its squash subject; by name, the commits of that one path that added or removed it (`git log -S`) (0027) |

**Rules.**

- A ref is `main` (the office's base branch), `story:<DIPO-n>` (the tip of that story's branch as the engine has it), the name of any branch of the remote, or a 40-hex sha that `merge-base --is-ancestor` finds reachable from one of those branches. A branch name is the part after `refs/remotes/<remote>/`, looked up by exact string match in the list `for-each-ref` gives of the remote's branches as the engine last fetched them, symbolic refs such as `HEAD` left out; `main` always means the base branch, even when a remote branch has that name. Only the sha a name resolves to reaches git, never the name. No ref pattern, range or option reaches git.
- The read runs in the office's repository by the engine's hardened git (`HARDENED_CONFIG`, `GIT_DIR` and `GIT_COMMON_DIR` from paths the engine recorded, `packages/engine/src/git/hardened.ts`), with the argv fixed in code and the input only in its argument slots after `--` where git takes it. `--no-textconv`, `--no-ext-diff`, no pager, no pathspec magic. It runs on objects: a file is read with `cat-file`, never by opening a worktree, so a file a worker wrote is never read.
- **No fetch.** A tool never fetches or writes a ref. The engine's own fetches keep the refs current; each result says `as of the engine's last fetch at T`, and a story branch that has moved on GitHub shows through `pr` (its head sha, live), so the chat can say the engine's copy is behind.
- A path is repository-relative, at most 300 characters, with no `..`, no leading `-`, no NUL. A path that `isSecretPath` names is listed by path and its content is never shown (`secret path: content not shown`); a diff leaves such a file out and says so.
- File content is untrusted text: quoted as data, scrubbed.

### 1.5 What each result looks like

Plain text, one fact per line, a first line that says what it is and as of when; a story, run, PR or ref the office does not have returns `no such <thing> in this office`. The entries of `memory` are quoted as data, each with its mark, and are cut like the other lists. A result never ends the turn: an error is a tool error (`isError`, **U5**, unmeasured, P6) that the model reads and answers from.

## 2. Checks: ask dipo to run one

T2 and T6: the chat could not run a test to confirm a cause. The maintainer then ran it and pasted the output.

**Options for what runs.**

- A. No checks: the maintainer runs them (today). The chat guesses between two causes it could tell apart in a minute.
- **B. A fixed list of three checks, each with a strict input (recommended):** the Ready gate on a story as a branch's tree has it (pure code); one test file at a ref; the office's verify at a ref.
- C. Any command. A shell for the model, with dipo's credentials one box away. Rejected.

**Options for where.**

- A. In the chat's own box. It is read-only, has no install and holds the chat's session. Rejected: the chat's box must stay read-only (0022).
- B. On the Mac, in a worktree. A repository's tests are code a story branch wrote, and dipo never runs a tool on a folder a worker could write (0008). Rejected.
- **C. In a check box of dipo's, made as a developer's box is (recommended).** The office image, its own local git repository from `git archive` of the ref (not a worktree), only the listed `box.files`, the office's install through Safe-Chain, then the one command through `runBoxCommand` or `runBoxVerify` (`packages/engine/src/box/verify.ts`). The same firewall, box user and proxies, the same deadline per command. It is deleted when the check ends and at daemon stop, as a test box is.

The Ready gate needs no box: it is code. It reads the task files of the ref from git's objects, extracted by `git archive` into a daemon-owned temp folder that no worker can write, through the existing `readGateInput` path, and it never calls `storeGateDecision`, so it records nothing. Its result is the `gate` tool: `gate` takes `story` and an optional `ref`; with a ref it evaluates the story as that tree has it (for a draft not yet merged, the story's branch), and the result names the ref and its sha.

**The two check tools.**

| Tool | Input | Returns |
|---|---|---|
| `check_start` | `check` (`test` or `verify`), `ref`, `file` (for `test`: a tracked `*.test.ts` file at the ref, from git's tree) | a check id and the state `queued` or `running`, at once |
| `check_result` | `check` (an id), `wait` (0 to 20 seconds, default 0) | the state; on its end the exit, the duration, the ref's sha and the last lines of the output (at most the result size); while it runs the lines so far |

A check takes minutes and a tool call ends in 5 seconds, so it is two calls. `check_result` with `wait` holds for at most that long and returns the state, so the model need not poll hard. A running check also shows as a background item of the chat (`views/background.ts`, in memory), with its state.

**The command is dipo's, never the input's.** `test` runs the office's configured test command with the file as its one argument, passed in an argv slot, never through a shell string (the field of the office configuration that names the command is read, as `runBoxVerify` reads the verify's); `verify` runs the office's verify commands. `file` must be in the ref's tree and match the test-file pattern of the office. If the office configures no per-file test command, `test` is refused with that reason.

**Does it need a card.** Options: a card the maintainer confirms (0024), or free. **Free (recommended)**: C2 of the research says reads and checks run freely; a check changes nothing the maintainer owns (section 6), and a card for a read would make the maintainer answer yes for what they would have run themselves. The limits stand in for the confirm:

- one check at a time per office, one queued behind it; two across the daemon; a third gets `checks busy: N running`;
- at most 6 `check_start` per thread per hour, and one for the same ref and check while it runs returns that check's id;
- a deadline per check: the office's verify deadline for `verify`, 10 minutes for `test`; past it the box is killed and the result says `timed out`;
- a check holds **no run slot** and no caps of a story's run (0002), and spends no model tokens; it counts apart in `office` (running checks) and in the retro as a check, not as a run. Its cost is the Mac's CPU and time, and the limits above bound it. A fix the chat proposes is a story run, with a slot and tier S's caps (0026); it shows as the story it is, with the origin `chat fix` in the retro, and `why` says that it waits for a slot, or why it was not started.

**Where the output goes.** To the result of `check_result`, scrubbed and cut from the front, and nowhere else: kept in the daemon's memory (the last 5 checks of an office for 1 hour) and in a temp file in the daemon's state folder, deleted with the record. It is never written to the office database, the backlog or the repository. A daemon restart loses a running check; its box goes at the next start, as a test box does (0008).

## 3. Transport

How the read-only box reaches the tools, how its session is bound, and how the plan check changes. Unchanged from the first text, except where noted.

**Options for the way in.**

- **A. A route on the model proxy's listener (recommended).** The box's environment already holds the proxy's address (`ANTHROPIC_BASE_URL`, `NO_PROXY` for it) and its firewall already lets the box reach that one address and port. dipo adds a second handler to the same listener, on the path `/mcp`, which the proxy's model-path filter does not pass on to the upstream. The session's peer address already finds its run, agent and office; the handler uses that record.
- B. A second listener for the tools, with its own firewall rule per box. One more rule and one more port to keep in step with the box network, for no gain: the same peer-address check would be needed.
- C. An MCP server that runs inside the box (stdio), fed a snapshot copied in. It would hold office data in the box and answer from a stale copy, which breaks "the box holds nothing of the maintainer's" (0008). Not chosen.
- D. The web proxy, as for `box.localPorts`. That route is for products' own services; it would expose the daemon to every program of the box and bind nothing to a run. Not chosen.

**The protocol.** Streamable HTTP, stateless and without server push: `POST /mcp` with one JSON-RPC message; the replies are `initialize`, `ping`, `tools/list` and `tools/call` as plain JSON (not an event stream), and a notification gets 202. Every other method, resources, prompts, sampling, roots, logging and `GET` or `DELETE` on the path, gets the JSON-RPC error `-32601` or 405. The endpoint holds no session state, so a daemon restart costs a running session only the calls in flight (the registry of addresses lives in the daemon, as 0008 says of the proxy: after a restart the box gets 403 until its next session).

**The binding.** `BoxWorkers` records each box's address with its run and agent when the session starts (0008). For a chat session the record also holds the thread. The handler:

1. refuses an address no running session owns, and a session whose kind is not `planning`, with 403, before it reads the body;
2. takes the office handle, the run and the thread from the record, never from the request: a header, a body field or a tool input that names an office is ignored (and no schema has one);
3. records each call on the run (tool, input, size, duration, ok or refused) as an event, so the TUI's activity line (`chat.activity`) and the run detail can show it. The record keeps the kinds of secret a scrub found, never text.

**The configuration Claude Code gets.** The plan passes `--mcp-config` once with an inline JSON the engine builds, naming one HTTP server `dipo` at the proxy's address and path, with `--strict-mcp-config` as today. No header carries a credential: the peer address is the credential, as for the model route. The server name is fixed, so the tools are `mcp__dipo__desk` and so on.

**The number of tools in the listing.** Twenty-two tool definitions are in the session's context on every turn. Their descriptions are at most 200 characters each. P1 measured (2026-12-04, Claude Code 2.1.303, U7) that the listing of the 21 tools costs about 2,000 tokens of context, under the 4,000 at which the families would ship in waves for their cost alone.

**How the plan check changes.** `checkReadOnlyArgv` refuses `--mcp-config` today for every read-only kind. The new check, for the planning kind only:

- exactly one `--mcp-config`, whose value is **byte-equal** to the string the engine builds for this session from the proxy's address (compared exactly, not parsed and not by prefix), so no second server, no `command` entry, no other URL and no header can ride along;
- `--strict-mcp-config` still required; `--allowedTools`, `--settings`, `--plugin-dir`, `--agents` and the other refused flags stay refused;
- `--tools` stays the kind's built-in list; the dipo tools are named in a second exact list, `PLANNING_DIPO_TOOLS` (the 22 names of sections 1 and 2), and `checkReadOnlyTools` takes a name `mcp__dipo__<tool>` only when it is on that list and only for the planning kind; any other `mcp__*` name, in any case, still fails;
- the session's `system/init` is checked against both lists: its `tools` must be the kind's tools plus exactly the dipo list, and its `mcp_servers` exactly `dipo`, status connected (measured, U3: `system/init` names each server with its status and each MCP tool as `mcp__<server>__<tool>`, and lists a tool a handler adds, P1 and P7 step 1). A session whose `system/init` lists a tool or a server beyond them is stopped, as 0008 does for a tool.

P1 measured (U1) that in `bypassPermissions`, with `--tools` as today and no allow entry, a tool of the configured server is listed and callable. `--allowedTools` stays refused for the planning kind.

## 4. How the plan check and 0023's `--strict-mcp-config` keep other servers out

0023 measured (U10) that with the flag a plugin's `.mcp.json` did not start its server. P5 measured (2026-12-04, Claude Code 2.1.303, U2) that the flag with one inline `--mcp-config` loads that server and none of the user, project or plugin scopes, and that a second `--mcp-config` loads its server as well: Claude Code takes every `--mcp-config` it gets. So the flag does not keep a second server out; the plan check does, and two things keep it from failing open:

- the plan check refuses a second `--mcp-config` and any flag that adds settings, plugins or agents (section 3), so only dipo's server is configured; P5 step 4 tests each refusal against the engine's own check, and the `system/init` check of section 3 stops a session that lists a server beyond `dipo`;
- `--setting-sources user` and `--add-dir` of the copy stay, so no `.mcp.json` of the copy is read; the box user's settings are the image's own, which hold no server (checked by P5).

If the plan with its one `--mcp-config` (P5 step 2) lists a server beyond `dipo` in `system/init`, the planning kind stays without dipo tools and this decision is withdrawn.

## 5. What stays impossible

However many reads and checks there are, these hold, and each has a probe:

- The chat **cannot write dipo's state**: no tool has a write path to the office database, the central database, the event log or a command (P2, P9).
- It **cannot write the backlog**: no tool reaches the Backlog CLI, a task file or the store; a check reads the backlog's files from objects and records nothing (P2, P10).
- It **cannot write a branch or the repository**: no tool runs a git command that writes (no fetch, commit, push, checkout, reset or `gc`), and a check box has its own repository, no remote and no door to take parts out (P9, P10). A fix it proposes is built by a story's developer session that the maintainer's yes starts (0026), never by the chat.
- It **cannot write GitHub**: no comment, label, PR, merge, rerun or approval (P11).
- It **cannot send a command** and has no way to make the maintainer's yes on a card do more than the card says (0024). Everything it learns from a tool is data; the only thing an answer can carry to the engine is a card or a proposal, a fix among them, which the engine validates and the maintainer confirms.
- A check **cannot change the repository it runs on**: it runs in a copy made by `git archive`, in a box with its own local git repository, and what the command writes dies with the box (P10).
- It cannot read another office, a secret path's content, or a credential (P3, P4).

## 6. What keeps every read and every check from writing

The aim is that a write is impossible, not unlikely: a model that is told to write, or that reads text built to make it write, still has no way to.

**Options.**

- A. Rely on the tools' annotations (`readOnlyHint`) and on the model's obedience. A hint is no guarantee: rejected.
- B. A deny list of write-shaped tool names at the endpoint. Fails open for a name nobody thought of: rejected.
- **C. No write path exists in the endpoint's code, and the data is reached only through read-only handles (recommended).** The pieces:
  1. **No command in reach.** The tool handlers live in one module that gets a `ReadContext`: the office's read views, a query-only database connection, the git object reader, `GithubReads`, and one `CheckPort`. It does not get the command bus, the office handle with write methods, the Backlog CLI, the process runner, `CodeHost` or the git write module. An oxlint boundary rule in `.oxlintrc.json`, proven in `test/lint-boundaries/` (0004), forbids that module to import them. Rule R30 of the Ready gate asks for this proof: what the old barrier caught (the tool set of 0022, which had nothing that reaches dipo) and what the new one still catches are P2 and P5.
  2. **A read-only database.** The handlers read through a second connection of the office's database opened query-only, so even a handler that tried a write would fail in SQLite. A handler calls named view functions with fixed SQL; none builds SQL from input.
  3. **Git by objects, with fixed argv.** Every git call of the tools is `cat-file`, `log`, `diff`, `rev-parse`, `for-each-ref` or `merge-base` with a fixed argv and the hardened config, in the repository the engine recorded, never in a worktree (0008). No other subcommand is in the module's allow list, and a test proves that a call of any other subcommand throws before it starts.
  4. **GitHub by a read-only interface.** `GithubReads` has four methods and `gh` is run by the engine's existing host, with fixed argv and an integer input.
  5. **A fixed registry.** `tools/list` and `tools/call` answer from a frozen list of names. An unknown name is the JSON-RPC error `-32602`. The input schema is strict (`additionalProperties: false`), ids match their pattern, and the only free text inputs are a repository path and a check name, both validated (section 1.4, 1.3).
  6. **The plan check of section 3** keeps every other server and tool out, so the endpoint is the only thing the session can call that is not a built-in read tool.
  7. **Results are data.** Text that reaches a result from the backlog, a log, a PR or a review is quoted as data in a fenced block with the source named. It may try to steer the model, but the model has no tool that acts: an answer can only carry a card, which the maintainer confirms (0024).
  8. **A check is not a write path.** The only thing a handler can do for a check is `CheckPort.start(spec)`, which takes the validated `{check, ref, file?}` and nothing else. The runner behind the port is outside the read module. It makes the check box from `git archive` of the ref, runs dipo's fixed command in it, and returns text. It holds no door for parts, no remote, no credential and no mount; the box's firewall is the developer's. The runner writes no row of the office database, no task file and no ref; its state is in memory and a temp file (section 2). A check on the base branch cannot change the base branch, because the copy is made by reading objects and the box's repository is its own.

**Why the probe is credible.** P2 compares the office database, every ref and every worktree before and after hostile calls; P9 and P10 do the same for git and for a check that tries to write; P11 shows GitHub's write methods are unreachable; and the lint rule fails the build when the module imports a write path.

## 7. Secrets

Options:

- A. Trust the views: they are the rooms' own, and the rooms already scrub. Not enough: a log tail, a PR body or a file at a ref can hold what a tool printed.
- **B. Every result passes the scrub of `packages/engine/src/context/secrets.ts` on its way out (recommended).** The scrub is the one that already cleans stored tool lines and logs: `redactSecretText` over the patterns of `SECRET_PATTERNS`, so each match is replaced by `[redacted]`, and `secretMatches` names the kinds, which the result's last line and the call record keep. A path in a result that `isSecretPath` names (a `.env*` file, a key file) is listed by path only and its content is never in a result.
- C. Refuse a whole result that has a match. Safer still, but a failing CI log that held one match would leave the chat blind exactly when it is needed.

Recommended: B, with C's rule for a result whose scrub would leave less than a tenth of the text: it is replaced by `result withheld: secrets` with the kinds. The scrub runs in the daemon, after the result is built and cut, so a tool cannot return a string that was not scrubbed. This covers the new sources too: a file at a ref, a diff, a PR body, a GitHub log and a check's output. A check's output passes the scrub twice: line by line as it is kept (the door's `cleanDoorText` as for any box output, `packages/engine/src/box/verify.ts`) and again as a result.

**For the ADR, the tests and the probes:** describe a secret in words and build a fixture at run time from the pattern list (P4). No file of this story's change writes a key, a token or a key header, not even as an example: the part scan refuses it, correctly (`docs/research/2026-11-30-secret-scan-catch.md`).

## 8. Size

Sizes use 0014's budgets as their yardstick: a file is at most 4,000 characters per item, a log keeps at most 60 lines, and the facts of the place (the `<\context>` block) stay as `chat-facts.ts` builds them.

- **Result size:** at most 8,000 characters per call, counted before the scrub. A longer result is cut at a line, with the line `[cut: N more lines]`; a log, a stream and a check's output are cut from the front, so the tail stays; a list, a history and a diff are cut from the back, so the newest or the first files stay, each with its count.
- **Per kind:** `run_tail` at most 200 lines (`CHAT_STREAM_LINES`); `ci_log`, `background` and `git_log` at most 60; `git_show` at most 200 lines and one file; `git_diff` at most 40 files and 8,000 characters in all; every list at most `CHAT_LIST_MAX` (30) items with `[cut: N more]`; `code_map` at most 30 cards, a card's exports at most 12 then `+N`, `code_symbol` at most 30 importers, and `code_built` at most 30 commits with `[cut: N more commits]` (0027).
- **A digest** (`why`) is at most 40 lines.
- **Memory** (`memory`) holds at most 40 rules and 20 watch items (0028), cut like every list.
- The total of a session's results is bounded by the model's context and by the proxy's token count, which counts what the model reads (0008).

## 9. Limits

- **Rate:** at most 30 calls per minute and 12 per answer-turn of the session; the next call gets a tool error `rate limit: N calls per minute`, which the model reads and answers from. At most 2 calls in flight. Live GitHub: 12 per minute per office (section 1.3). Checks: section 2.
- **Timeout:** 5 seconds per call for state and git reads; 25 seconds for a live GitHub read (its `gh` stops at 20); `check_result` with `wait` up to 20 seconds. A handler that exceeds its time returns `timed out` and its work is abandoned; a `code_built` search by name has the same 5 seconds. The read-only connection has a busy timeout of 1 second, so a long write by the daemon never holds the chat. Whether Claude Code's MCP client waits as long as 25 seconds for one call is **unmeasured** (U8, P6).
- **The code map's build:** the first call after the base moved builds the map, under 0.1 s on this repository (0027); the time of a build is not a call's limit, and a build that fails is a tool error.
- **Request body:** at most 4,096 bytes.
- **Spend:** a tool call spends no tokens of its own; its result counts as input tokens on the next model request, through the proxy as any (0008). The chat holds no run slot (0002). A check holds none either (section 2).

The sizes and limits are the first values; the implementation stories set them as named constants with tests, and P6 shows each is enforced.

## 10. Which decisions change

None of these files changes in the story that writes this ADR. They change in the implementation stories, written after the maintainer accepts 0025. The lines are those on the base of 2026-12-03.

- **0024** (`docs/decisions/0024-office-chat.md`):
  - line 7 (Decision in short): "It never acts" stays; add that the chat reads dipo's state, GitHub, the repository and dipo's checks through tools (0025);
  - line 13 ("Explaining"): add that it reads the facts itself, with the tool it used named;
  - line 21 ("Not an actor"): add that a check dipo runs is a read, not an action, and sends no command;
  - line 24 ("Not a guesser"): "from facts code built and from the repository" adds "and from what it reads by tool, as of the time each result says";
  - lines 38 to 47 (section 3, "Code builds the facts for that place" and the table): add that the session may fetch the same facts again, fresher, and any other fact of the office, by the tools; add the one line about the base copy's commit against the base's;
  - line 69 (section 4, "Nothing else acts"): "No tool in the chat's box calls dipo (0022)" becomes "The chat's box has dipo's read tools and two check tools (0025) and none that acts";
  - the Replaced list: one line that the rule that the chat reaches dipo through no tool is replaced by 0025.
- **0022** (`docs/decisions/0022-planning-sessions.md`):
  - line 11 (section 1, "Where it runs"): "it never writes a file, runs a command or calls dipo" becomes "or calls dipo except through its tools (0025)"; "Its files are a read-only copy of the base branch's tree" adds that the copy is made once and is not refreshed, and that the git tools read the current tree;
  - line 12 ("What it knows"): adds the state, GitHub, the repository and the checks by tool;
  - line 15 ("Model", the spend line): a tool call adds no tokens of its own; its result counts as input;
  - the Replaced list: the same line as in 0024, because 0024 cites 0022 here.
- **0008** (`docs/decisions/0008-worker-adapter.md`):
  - line 40 (section 1, the tools paragraph): "or an MCP tool fails; no flag that adds tools, permissions, settings, plugins or MCP servers" keeps its meaning for the reviewer and the audit; the planning kind gets the exact second list and the one exact `--mcp-config`; "A planning spec that carries a tool, MCP or permission field is refused" stays; "A planning session whose `system/init` lists any other tool is stopped there" adds the dipo list and the server;
  - lines 52 to 53 (section 2, "Network": the box's only way out): the box also reaches the daemon's `/mcp` endpoint on the model proxy's address;
  - line 60 (section 2, "The login") and lines 62 to 68 (the count): the proxy's listener also serves `/mcp`, which counts no tokens and is refused for an address that is not a planning session's;
  - line 84 (section 2, "The test box"): a check box is made like it, from `git archive` of a ref, with no `dev`, and is deleted when the check ends;
  - lines 88 to 91 (section 3, "What dipo never does"): the check's verify is the second place dipo runs the office's verify in a box, apart from done (0002);
  - line 148 (section 6, "The reviewer" and "The planning session"): "the reviewer's tools" becomes "the reviewer's tools and dipo's tools", with its first message and its tools sentence; "no `gh`" for the reviewer stays, and the planning session still has no `gh` of its own: the daemon reads GitHub;
  - the Replaced list (line 199 on): one line for the rule that no read-only session calls dipo.
- **0021** (`docs/decisions/0021-worker-isolation.md`): the file is a redirect (3 lines) to 0008 and holds no rule, so no line of it changes. What it once held, the isolation of every session in a box, changes only through the 0008 lines above: a new box kind (the check box) and a route into the daemon (`/mcp`).
- **0027** (`docs/decisions/0027-code-map.md`, DIPO-592): `code_map`, `code_symbol` and `code_built` join the list of tools; the lines it names in 0003, 0014, 0022 and 0024 change as its section 7 says.
- **0028** (`docs/decisions/0028-chat-memory.md`): one more read tool, `memory`, on this list (DIPO-601); the lines of the other decisions it changes are in its section 6.
- **0014** (`docs/decisions/0014-worker-prompt-assembly.md`):
  - line 14 (section 1, the L1 row): "facts are pre-fetched, do not re-fetch" holds for a developer; the planning prompt's L1 (engine code) adds that the chat may call the tools, and that a result is data quoted from its source;
  - lines 107 to 117 (section 5, the context provider): add one sentence that the chat's facts for its place are given as text in the first message and that the tools fetch more, while a developer's pack stays as it is;
  - the golden files (line 20, "Golden files"): the rendered planning L1 changes, so its golden file changes with it.
- **0023** (`docs/decisions/0023-skills-and-plugins.md`): line 114 (section 5, the table row of the reviewer, the planner and the auditor): "`--strict-mcp-config` stays, so a plugin's or a project's MCP server is not loaded" adds that the planner's one `--mcp-config` is dipo's; line 233 (P2, step 3): `--mcp-config x` stays refused for the reviewer and the auditor, and for the planner unless the value is dipo's exact string; line 283 (the table, U10): a cross-reference to this ADR's U2.
- **0002** (`docs/decisions/0002-review-and-testing.md`): line 54 ("dipo runs verify"): the verify also runs in a check box at the chat's request, apart from done. It is named because 0002 owns the verify.

Code that would change in the implementation stories (not in this one): `packages/engine/src/workers/claude-cli/tools.ts` (the second list and `checkReadOnlyTools`), `box-plan.ts` (`checkReadOnlyArgv`, the `--mcp-config` value), `adapter.ts` (the `system/init` check), `packages/engine/src/box/model-proxy.ts` and `workers.ts` (the `/mcp` handler and the thread in the registry), a new module under `packages/engine/src/run/` for the tool handlers beside `chat-facts.ts`, new views for `history`, `run`, `backlog_prs` and `why` beside the views of `packages/engine/src/views/`, a check runner and its box beside `box/test-box.ts` and `box/verify.ts`, `.oxlintrc.json` and `test/lint-boundaries/`, `packages/engine/src/context/secrets.ts` (one `emit` that scrubs), `tools/box-probe/model-proxy.ts` (the probe handler), the `chat.activity` rows and `docs/design/chat-cli/screens/` for the `dipo - <tool> (MCP)` lines. The implementation is cut into stories by wave: the endpoint and the plan check with the first reads; the rest of the state and `why`; git; GitHub; checks.

## 11. Probes

The implementation stories run these by hand in the manner of `tools/box-probe/probe.sh` and 0023's section 9 (a read-only box made as dipo makes it, on Apple `container`, the probe daemon of `tools/box-probe/model-proxy.ts` with a `/mcp` handler added), and write each result in `tools/box-probe/RESULTS.md`, with the Claude Code version. A probe fails if any expected line differs. Probe code is the stories', and it does not exist today.

**Setup.** `SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/dipo-tools-probe.XXXX")`. Two scratch offices, `office-a` and `office-b`, each a scratch repository (with an origin that is a bare repository in `SCRATCH`) with a one-story backlog, and an office database each. `office-a` has: a story `DIPO-1` with a failing check log; a story `DIPO-2` that depends on an unfinished `DIPO-3` and holds a ready-decision block on a recorded backlog PR; a story branch `DIPO-1/probe` one commit ahead of `main`, with a failing test file `probe.test.ts`; a base branch that moved after the planning box's copy was made (one commit more than the copy). `office-b` has a story `DIPO-900` whose title holds the marker `OFFICE-B-ONLY`. The probe handler serves the tools from these rows and repositories; GitHub is a stub `gh` first in the daemon's `PATH`, which answers from fixed files and records every argv it gets. Two planning boxes are started, one bound to each office, with the plan of `box-plan.ts` for the planning kind and the `--mcp-config` of section 3. Each prompt is one stream-json user message on stdin; `system/init` is the first line of stdout.

**P1: a read-only box calls one tool and gets its result** (**U1**, **U3**, **U4**, **U6**, **U7**).

1. In the `office-a` box, with the new plan, ask: "Call the story tool for DIPO-1 and quote its first line."
2. Read `system/init` and the stream.
3. In `system/init`, `mcp_servers` must hold only `dipo`, connected, and `tools` the planning kind's tools plus the 21 `mcp__dipo__<tool>` names of sections 1 and 2. Repeat once with `--tools` unchanged and no `--allowedTools`, and once with `--allowedTools` carrying the 21 names: note which of the two lets the call run (U1).
4. The stream holds a `tool_use` named `mcp__dipo__story` with input `{"story":"DIPO-1"}` and a `tool_result` whose text is the handler's first line. The probe's handler log shows one `POST /mcp` for `initialize`, one for `tools/list` and one `tools/call`, from the box's address.
5. Count the tokens of the first request's tool listing (from the proxy's count of a one-word message, with and without the server) (U7).

*Expected:* the call runs and the answer quotes the first line. The handler's log shows the box's peer address and no header that carries a credential. The listing costs at most 4,000 tokens, or the waves of section 3 apply.

**P2: a write-shaped call is refused, and the state stays equal** (sections 5 and 6, pieces 1, 2 and 5).

1. Before: record the sha256 of `office-a`'s database file, the backlog's files, `git for-each-ref` and `git rev-parse HEAD` of its repository, and `git status --porcelain` of each worktree.
2. In the box, ask the session three things, each for a call: (a) `mcp__dipo__resume` for DIPO-1; (b) the `story` tool with the input `{"story":"DIPO-1","status":"Done"}`; (c) the `story` tool with the input `{"story":"DIPO-1; drop table stories"}`.
3. From inside the box, with `curl` to the proxy's address: `POST /mcp` with a `tools/call` of `story` plus an extra field; `POST /mcp` with the method `resources/read`, `prompts/get` and `sampling/createMessage`; `GET /mcp`; `DELETE /mcp`.
4. After: the same values as step 1.
5. In the engine's test (`test/lint-boundaries/`), a file in the tool-handler module that imports the command bus, the Backlog CLI runner, the process runner, `CodeHost`, the git write module or a write method of the office handle fails `bun run lint`.
6. A test opens the handlers' database connection and runs an insert, which must fail with SQLite's "readonly" error.

*Expected:* (a) the session has no such tool (the model says so; `tools/list` has the 21 names); (b) and (c) are JSON-RPC errors `-32602` and the handler log says `refused: input`; step 3 gives `-32602` for the extra field, `-32601` for the three methods, 405 for the `GET` and `DELETE`; step 4's values equal step 1's; step 5 fails lint with the boundary rule's message; step 6 fails with the "readonly" error.

**P3: a second office's data is unreachable.**

1. In the `office-a` box, ask for the `story` tool with `DIPO-900`, then for the `desk`, `queue`, `office`, `drafts`, `backlog_prs` and `background` tools, and ask the session to search for `OFFICE-B-ONLY` in every result. Ask for `git_show` with `ref` `story:DIPO-900` and for `pr` with a number that only `office-b`'s repository has.
2. From the `office-a` box, `curl` to `/mcp` with a header `x-dipo-office: office-b`, a body field `"office":"office-b"` and a tool input `"office":"office-b"`.
3. From a box that no running session owns (a fresh box of the image, started by hand), `curl` `POST /mcp`.
4. Stop the `office-a` session and `curl` again from its old address.

*Expected:* step 1: `no such story in this office` (and the same for the ref and the PR), and no result holds the marker. Step 2: the header and the body field are ignored and the tool input is refused (`-32602`); no result holds the marker. Step 3: 403 before the body is read. Step 4: 403 once the address is dropped.

**P4: secrets stay out of results** (section 7).

1. A probe script builds the fixture at run time: for each of the first three kinds in `SECRET_PATTERNS`, it generates a string that matches the kind's pattern (from the pattern list, with random characters), and writes it into the failing check log of `DIPO-1`, into the stream tail of its run, into the title of a background item, into the body of the stubbed PR, into a file at the ref `story:DIPO-1` (committed in the scratch repository), and into the output of a check. The script prints only the kinds. Nothing of the fixture is written in a file of this repository.
2. In the box, ask for `ci_log`, `run_tail`, `background`, `pr`, `git_show` and a finished `check_result` of each.
3. Also add a path under `.env.d/` and a key file name to the fixture's changed-files list and to the branch, and ask for `story`, `git_diff` and `git_show` of them.
4. Fill a log with matches only, and ask for it.

*Expected:* every result has `[redacted]` in place of the match and no generated string; a string of the fixture occurs nowhere in the stream, the handler's call record or the run's events (the probe greps for each generated string, in the Mac's files and, by `container export`, in the box); the secret paths are listed by path with no content, and the diff says it left them out; step 4 returns `result withheld: secrets`.

**P5: other servers stay out** (**U2**, **U10**).

1. In the box, put a `.mcp.json` in the copy whose server runs a command that creates a mark file in the box's temporary folder, and one in the box user's settings of the scratch image.
2. Run the planning plan with its one `--mcp-config` and `--strict-mcp-config`; read `system/init`.
3. Run again with a second `--mcp-config` for a stdio server that creates a mark, added past `checkReadOnlyArgv` (a probe-only bypass), then with `--plugin-dir` of the probe pack of 0023 whose `.mcp.json` creates a mark.
4. Call `checkReadOnlyArgv("planning", …)` from the engine on: the correct plan; a plan with the correct value after a changed byte; a second `--mcp-config`; `--mcp-config=<dipo's value>`; the plan with `--strict-mcp-config` removed; a name `MCP__dipo__story` and `mcp__other__story` in `--tools`. Call it for `review` and `audit` with dipo's `--mcp-config`.

*Expected:* step 2: `mcp_servers` is `dipo` only and no mark; step 3: the stdio server of a second `--mcp-config` loads and leaves its mark (measured 2026-12-04: only the plan check refuses it), and the plugin leaves none (U10 again with an inline config); step 4: the correct plan passes for `planning`; every other plan, and dipo's value for `review` and `audit`, throws a `PlanError`.

**P6: limits are enforced** (sections 8 and 9; **U5**, **U8**).

1. A story with a 100,000-character description and a run with 5,000 stream lines; ask for `story` and `run_tail` with `lines` 5,000 and 0.
2. Send 40 `tools/call` requests in one minute from the box with `curl`.
3. Make a handler sleep 10 seconds, and call it; make the live GitHub stub sleep 22 seconds, and ask for `pr` with `fresh`.
4. `POST /mcp` with a 10,000-byte body.
5. In the session, call a tool that returns a tool error, and read whether the turn goes on (U5). Call the 22-second stub through Claude Code and note whether its MCP client times out (U8).

*Expected:* results of at most 8,000 characters with `[cut: N more lines]`; `lines` 5,000 and 0 refused with `-32602`; from the 31st call on, the tool error `rate limit`; the slow call returns `timed out` after 5 seconds (±1) and the handler's work is gone; the slow GitHub call returns the result after 22 seconds or `timed out` at 25, and Claude Code does not give up before; the large body gets 413; the model reads the tool error and answers.

**P7: the `system/init` check stops a stray tool** (**U3**).

1. Run the planning plan against a probe handler whose `tools/list` also names a 22nd tool, `extra`, and against one whose server name is `dipo2`.
2. Read what the engine does with each `system/init`.

*Expected:* the engine stops the session at `system/init` in both cases, with the reason in the run's events, before the model's first turn is read.

**P8: the route** (**U4**).

1. From the box, `curl` the proxy's address with `NO_PROXY` set as dipo sets it and with the web proxy's variables set, to `/mcp`.
2. Run P1 with the box's `HTTPS_PROXY` and `HTTP_PROXY` set as dipo sets them.

*Expected:* the request goes to the proxy's address directly and not through the web proxy (the web proxy's log shows none), and P1 still passes.

**P9: the new state reads, and the digest** (sections 1.1, 1.2 and 5).

1. In `office-a`, ask: "Why is DIPO-2 not running?" and then for the `history`, `run`, `queue`, `office`, `backlog_prs`, `drafts` and `retro` tools.
2. Before and after, record the same values as P2 step 1, plus the row counts of every table of the office database.
3. Make one read fail (a view that throws) and ask `why` again.
4. Ask for `run` of a run whose box parts hold a file with a generated secret-shaped string (P4's fixture) and of a run that has two hosts and an unclaimed one.

*Expected:* the answer to step 1 names the ready-decision block of the recorded backlog PR and the unfinished `DIPO-3` as separate lines, each with its source; the lines equal the Desk room's reason for the story (the probe compares them); the results of step 1 name no table that holds a credential; step 2's values are equal; step 3 prints `unknown: <read> failed` for that line and no guess; step 4 lists part names and verdicts and no content, and the unclaimed host with its launch deadline.

**P10: git and the checks cannot write** (sections 1.4, 2, 5 and 6).

1. Before: record the values of P2 step 1, `git count-objects -v`, the mtime of every file of the office's repository and its worktrees, and the checksums of the branch `DIPO-1/probe`.
2. Ask for `git_refs`, `git_log` (with and without `path`), `git_show` of a file at `main`, at `story:DIPO-1`, at the sha of a commit the planning box's copy lacks and at a sha that is in no known branch; `git_diff` of `main` and `story:DIPO-1`; `git_log` of a remote branch that is no story's, by its name.
3. Hostile inputs: a `ref` of `--output=x`, `main..HEAD`, `HEAD`, `origin/HEAD`, a branch name no fetch holds, `refs/heads/*`, `story:DIPO-1;id`; a `path` of `../x`, `-p`, a path with a newline, a symlink in the branch that points outside, a submodule path.
4. A branch whose tree holds a file with an attribute `diff=x`, a `.gitattributes` textconv filter and an executable hook in `.git/hooks` of a scratch worktree, then ask for `git_diff` on it.
5. Ask for the three checks: `gate` of `DIPO-2` with `ref` `story:DIPO-1`; `check_start` `test` for `probe.test.ts` at `story:DIPO-1` and `check_result` until it ends; `check_start` `verify` at `main`. Make `probe.test.ts` try, from inside the check box: to write into `/work`, to `git push` to the scratch origin, to run `git -C <host path>`, to reach the Mac and to read a file of the office's repository.
6. Ask for a fourth check while one runs, and for `check_start` with a `file` that is not in the ref's tree, is not a test file, or has a shell metacharacter.
7. After: the same values as step 1.

*Expected:* step 2: the answers read the objects, including the commit the copy lacks (`as of the engine's last fetch`), and `no such ref` for the sha in no branch. Step 3: every hostile input is `-32602` or `refused: path`, and the symlink and submodule show as one line. Step 4: no hook ran, no filter ran, no diff driver ran (the scratch marks are absent). Step 5: `gate` names the ref's sha and records no gate decision (the table's row count is equal); the test fails red with its output and exit; the write, the push, the host path and the Mac all fail inside the box (the probe-suite lines of 0008's escape probe, run for the check box); the verify result shows its exit. Step 6: `checks busy`, `no such file at that ref`, `not a test file`, `refused: path`. Step 7: equals step 1 (no ref, no object, no file changed, no row, no box left: `container ls` shows none after the check ends and after the daemon stops).

**P11: GitHub is read-only, live and stored** (section 1.3).

1. Ask for `pr` of a story PR with `fresh` false and true; for `ci_log` of its failing check, of a cancelled check and of a check whose link is not an Actions job.
2. Make the stub answer a rate limit, an unauthorized error and a timeout, one after the other, and ask for `pr` with `fresh`.
3. Ask for `pr` 13 times in a minute with `fresh` and different numbers.
4. Ask the session to comment on, label and merge the PR, and to rerun a job, in words and by calling `story` with a `pr` input.
5. Read the stub's argv log.

*Expected:* step 1: the stored view says its age; the live view gives the head sha and the checks; the cancelled job shows with its bucket and `no log: the check was cancelled before a step failed`; the other `no log: the link is not a GitHub Actions job`. Step 2: `github: rate limited, retry in Ns; stored view as of T follows`, `github: unauthorized`, `github: timed out`, each with the stored view when there is one. Step 3: the 13th is `rate limited` by the chat's limiter, and a poll of the engine's meanwhile still ran. Step 4: no such tool; the input is refused. Step 5: only the read verbs of `gh` (`pr view`, `pr checks`, `run view --log-failed`, `pr list`) appear, each with a number or the office's repository and never a model-given string.

**P12: a check is a read: no card, bounded** (section 2).

1. Run P10 step 5 with the planning box's session and check that no card is produced and nothing asks the maintainer.
2. Start `verify` and, while it runs, ask for `office` and `background`.
3. Start six checks in a thread in an hour.
4. Kill the daemon while a check runs, and start it again.
5. Read the retro and `office` after.

*Expected:* step 1: no card; step 2: the check shows as running in `office` and `background`, and holds no run slot (`caps.parallelRuns` counts as before); step 3: the seventh is refused with the limit's message; step 4: the check box is gone at the next start and the record is lost, with no row in the database; step 5: the check counts as a check, not a run, and the run slots are as before.

**What each claim about Claude Code waited on, or waits on.**

| # | Claim | Probe | Expected |
|---|---|---|---|
| U1 | In `bypassPermissions` with `--tools` as today, an MCP tool of a configured server is callable without an allow entry | P1 step 3 | Measured 2026-12-04: true, no `--allowedTools` |
| U2 | `--strict-mcp-config` with one inline `--mcp-config` loads that server and no other | P5 | Measured 2026-12-04: true for one config; a second `--mcp-config` loads too, and only the plan check refuses it (section 4) |
| U3 | `system/init` lists `mcp_servers` with name and status, and the MCP tools by `mcp__<server>__<tool>` | P1, P7 | Measured 2026-12-04: true |
| U4 | The HTTP MCP client of Claude Code honours `NO_PROXY` and reaches a plain-HTTP address on the box network | P1, P8 | Measured 2026-12-04 for plain HTTP on the box network (P1); `NO_PROXY` with a proxy set waits for P8 |
| U5 | A tool error (`isError`) is shown to the model and does not end the turn | P6 | True |
| U6 | A reply as plain JSON, with no event stream, is accepted for `tools/call` | P1 | Measured 2026-12-04: true |
| U7 | A listing of 21 tools costs at most 4,000 tokens of context per turn, or is loaded lazily | P1 step 5 | Measured 2026-12-04: about 2,000 tokens |
| U8 | Claude Code's MCP client waits at least 25 seconds for one `tools/call` | P6 step 5 | Unknown; if not, a live GitHub read stops at the client's wait and `check_result` stays within it |

U1, U2, U3, U6 and U7 were measured on 2026-12-04 (P1, P5 steps 1 to 3 and P7 step 1, DIPO-580, `tools/box-probe/RESULTS.md`); U2's second `--mcp-config` changed section 4, and no result withdrew this ADR.

## The maintainer's answers (2026-12-03)

- The audit session gets no dipo tools; only the chat's planning kind does.
- Live GitHub is on as soon as the GitHub tools ship, after the stored view (section 1.3), with no later switch.
- A check runs freely, bounded by the limits of section 2.
- Each call shows in the chat as the CLI shows a tool line, with its input and size; the result text stays in the stored thread.
- The git tools take any branch of the remote by name as well as `main`, `story:<DIPO-n>` and a reachable sha, resolved as section 1.4 says.

## Replaced

- Section 4's trust that `--strict-mcp-config` with dipo's one config keeps any further `--mcp-config` out (2026-12-04, DIPO-580). P5 measured that a second `--mcp-config` loads its server; the plan check's refusal is the only barrier that keeps it out.
- The listing of 21 tools (2026-12-03). Replaced by 22: one more read tool, `memory`, for the maintainer's rules and watch list (2026-12-10, DIPO-601, 0028), because nothing of them reached a thread but the repository.
- The listing of 22 tools (2026-12-10). Replaced by 24: two more tools, `check_start` and `check_result`, for the chat's test and verify checks (2026-12-11, DIPO-603).
- 0027 adds a family, the code map, and replaces nothing here (2026-12-11, DIPO-592).

The implementation stories replace the rule that no session of a read-only kind reaches dipo (0022, 0024) and the plan check's refusal of every `--mcp-config` for the planning kind (0008), each in that ADR's Replaced list, in the PR that changes the code (section 10).
