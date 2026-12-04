# dipo's chat as the maintainer's assistant

Written 2026-12-01 with the maintainer. Source: the maintainer's sparring sessions with Claude Code on this repository from 2026-11-13 to 2026-12-01, the support work dipo's chat should take over. Section 5 is the improvement plan the maintainer confirmed.

## 1. What this chat did

### 1.1 Explain a stuck or parked story

The maintainer asked "help me on N", "explain parked N", "N is back again", "check N". For each one the chat:

- read the park note and the run summary from the story branch's task file (reason, detail, run, criteria met, loops, CI and review rounds, budget used, last good commit). Stories handled: 514, 526, 528, 529, 535, 540, 544, 547, 548 and 550.
- read the branch's commits against main, the PR, its checks and its review comment.
- checked the worker's claim against the code and git instead of trusting it:
  - 550 was "already done": all 12 captions already had a test, and the tests ran green.
  - 535's owners "did not exist": they were on the branch but not in its box.
  - 540's keys mock was stale: dated 2026-11-10, before keys 5, 6, i, p, X and D.
  - 548's mock rows were wrong: they matched no rule.
- found the root cause in dipo's own code:
  - 535's box backlog was frozen at the run's start (collisions.ts).
  - A report could not mark a criterion that only CI can show (report-schema.ts).
  - Every blocked report becomes ambiguous-spec (result.ts).
  - The model check rejected a session (interpret.ts).
- ran dipo's own checks locally:
  - the gap owner check against the branch and against main (0 failing, then 4);
  - the mock and narrow tests on main (35 pass);
  - the Ready gate on new stories.
- gave one recommendation and the exact command to run, with the note text written out: `dipo resume N --note "…"`, `--budget +50%`, `dipo answer qst_… --text`, `dipo discard`, `dipo ready`, `dipo drop`, `dipo park` then resume. It said what dipo would do after each one.
- said plainly when it was wrong or unsure. For example, "535 had a point earlier; I was wrong to call its question out of date", and "`dipo office list` does not exist".

### 1.2 Investigate dipo's own state, with permission each time

When git and GitHub could not show the cause, the chat asked first. With "yes, read-only once" it read only what it needed:

- **544, the secret scan:** the stored worker stream showed which ADR lines held key-shaped examples. This led to the write-up `docs/research/2026-11-30-secret-scan-catch.md`.
- **547, stuck In Review:**
  - The runs, run_intents, worker_hosts, agents and run_steps rows showed a reviewer whose host was never claimed by its launch deadline, with no verdict and no park.
  - The run's host.log and exit.json showed how that host ended.
  - box-parts.ndjson showed every protected file "changed", which meant the box had lost its files.
- It never printed a secret and never wrote to dipo's state.

### 1.3 Know what dipo already has

- It mapped a subsystem across many files with read-only agents in parallel, for example the chat in the engine and in the TUI, with a file:line for every claim. It then merged the results into one picture: kinds, model, system prompt, context, lifecycle, the question blocks, Enter, render cost.
- It told what exists from what is missing. A story for a handover line was dropped because DIPO-490 already draws one.
- It knew the state of the plan: milestones, open stories per milestone, the "Later" list in ADR 0003, releases and tags.

### 1.4 File work, always through review

- It wrote stories through the Backlog CLI, in a worktree of their own, never by hand and never in dipo's `_backlog` or `_base`. Every story led with who, what and why, with the cause, the change, criteria and a test plan.
- Stories filed: 534, 535, 539 to 549, 551, 552, 557 to 562, and 564 to 571 (the run gaps below).
- It ran the Ready gate before every PR.
- It had a separate agent review every PR against the code, fixed what it found (often in two rounds), and merged only on green CI.
- It filed Refined and left Ready to the maintainer (0012). Stories that touch the same files are chained with dependencies.
- It wrote docs and design work: the chat-cli design with its mocks; the ADR 0001 exception, with the wording approved by the maintainer; the secret scan write-up.

### 1.5 Keep the maintainer in the loop

- It asked before anything hard to undo or outward facing: filing, merging, reading state, discarding work. It asked with a recommendation first and self-contained options.
- It kept a watch list of dipo gaps and filed one only on the maintainer's yes, or when it recurred. Gaps seen today:
  - the conflict cap counts a resolved conflict;
  - running short on budget parks as ambiguous-spec;
  - parking to confirm what was already decided;
  - a CI job cancelled by a newer push counts as a failure;
  - no way to close a story that is already done;
  - a session runs on opus when sonnet was planned (twice);
  - a reviewer host nobody claims leaves the story stuck;
  - a box that lost its files reads as a scope violation.
- It suggested safe workarounds until a fix lands: press 5 to see a hidden question; Shift- or Option-drag to select text; `--no-mouse`; keep a `rescue/` branch before a discard.
- It stayed in its lane as a sparring partner. It gave commands rather than running dipo's own (`ready`, `resume`, `answer`, `discard`, `next confirm`), and took no work over from dipo.

### 1.6 Housekeeping

- It noticed that local main was behind and fast-forwarded it.
- It cleaned up worktrees and branches after merging, and pointed out leftover branches (`DIPO-456/…`, `DIPO-550/…`, `rescue/DIPO-547`).
- It explained why `dipo update` refused ("1 session") and what to do.

## 2. Functional requirements

The chat is the maintainer's assistant. Its four jobs are to steer dipo, to fix small things when something is broken, to explain in depth, and to plan new work. It keeps the human in the loop at every step.

### A. Role and conduct

- **A1** The chat runs as one assistant role, which replaces the planner. Steering, explaining, fixing and planning are all its jobs, and the thread kinds (plan, refine, triage, roles) stay as modes of it; as in 0024, the place sets the context and no kind is chosen for a message.
- **A2** It asks before it assumes. Every question gives the full context, a recommendation first, and self-contained options.
- **A3** It explains causes in plain words: what happened, why, and what dipo does next. It cites file:line when it talks about code.
- **A4** It checks a claim before it repeats it, whether the claim comes from a worker, a park note or itself, and says when it was wrong. Check: a worker's claim that git contradicts is reported as contradicted, with the commit.
- **A5** It recommends one option rather than listing every possibility.
- **A6** It never acts on the maintainer's behalf without a confirmation. That includes starting a fix in its own box (E2). See C2 for what needs one.

### B. Knowing dipo's live state, from dipo

- **B1** It reads the live state through the daemon, always, read-only and with no confirmation, and says what it read: the Desk, every story and its branch status, park notes, run summaries, runs and their steps, sessions, background items, questions, the queue and next up, PRs and their checks, CI logs, and the daemon's health and version.
- **B2** For a run, it can read the record behind a symptom: the run's events, its hosts and agents, its box parts and its decisions. Secrets are always masked.
- **B3** dipo hands it a digest of the state, not raw tables. Examples: "547: In Review since 09:57, no live session, no verdict, PR conflicting" and "535: parked 6 times, causes …". This replaces each investigation's round trips. Check: one tool call answers "why is story N stuck" with status, park, session, verdict and PR facts.
- **B4** Its view of the repository stays current. It sees main and story branches as they are now, not a copy frozen at the start of the session.

### C. Acting through dipo

- **C1** It can propose every dipo command of the command set as a card the maintainer confirms: answer, resume with a note and a budget, park, ready, approve, reject, steer and update. Drop and discard keep 0024's rule: they never run from a card, and the command line is copied to the input instead.
- **C2** Reads and checks run without a confirmation. Every command that changes something is a card the maintainer confirms, and so is starting a fix (E2).
- **C3** Before proposing a command, it checks it would work: the story is in the right status, the merge has landed, nothing runs that blocks an update.
- **C4** It writes the note a resume carries, so the worker gets every fact it needs to avoid another park.

### D. Knowing the codebase without re-reading it

- **D1** dipo keeps a code map the chat can query: packages, modules, each one's purpose and ADRs, its key functions, and who calls what. It also knows which story built what (story to commit to files).
- **D2** It answers "does X exist?" and "where is Y decided?" from that map, and reads source only when the map lacks the detail. Check: a question about where something is decided is answered with file:line and no source read.
- **D3** It knows the plan: milestones, open stories, dependencies, the ADRs and the design docs.

### E. Checking and fixing

- **E1** It can run dipo's checks without writing: verify, a single test file, the Ready gate on a story, a check against a branch's tree.
- **E2** It fixes a small thing itself, code included, in a writable box of its own, the way a worker builds today. It hands in parts that dipo commits, and the PR gets a separate review and green CI before it merges. Starting the fix is a card the maintainer confirms (A6, C2). Work bigger than a small fix becomes a story that dipo's normal run builds. When in doubt, it asks.
- **E3** When the cause is a dipo bug, it names the root cause in dipo's code, not only the symptom.

### F. Filing and planning

- **F1** It files stories, ideas, spikes and drafts through the Backlog CLI rules (0012): the user story first, then cause, change, criteria and test plan. As 0022 has it today, a confirmed story is filed Ready when the Ready gate passes and Refined when it fails.
- **F2** Every filed item gets a separate review against the code before it lands. The chat fixes the findings and says what changed.
- **F3** It chains dependencies between items that touch the same files.
- **F4** It keeps a watch list of gaps that is visible and survives across threads. It files a gap only on a yes, or when the gap recurs.
- **F5** It plans the next milestone with the maintainer from the retro data, the watch list and the "Later" list.

### G. Retros and summaries

- **G1** It runs a retro with the maintainer: parks by reason, rounds, cost, time, recurring gaps and their causes.
- **G2** It summarizes a day, a story or a subsystem on request, and can write it as a doc in docs/research.

### H. Memory and continuity

- **H1** What the maintainer decided carries across threads and sessions: decisions, rules such as "the code wins over a stale mock", and the watch list. Check: a rule decided in one thread is applied in a new thread without being told again.
- **H2** A session restart never loses an open question, a held message or a pending proposal, and the chat says when it restarted.

### I. The chat as a CLI-grade tool

- **I1** It works like the Claude Code CLI: visible thinking and tool lines, Esc to interrupt, Up for history, slash commands, @ mentions, rewind.
- **I2** Enter always sends, and the message shows at once.
- **I3** Text can be copied: /copy for an answer, drag to select.
- **I4** It stays smooth in long threads. Check: a keystroke in a thread of 500 messages wraps no message again (DIPO-560).

### J. Safety

- **J1** It never prints secrets and never writes dipo's state directly. Every write goes through a dipo command or a reviewed PR.
- **J2** Release rules stay as they are (0016). The chat never merges the release PR, approves a deployment or bypasses a ruleset.

## 3. Shortcomings of dipo's chat today

| Requirement | Today | Source |
|---|---|---|
| A1 assistant role | The role prompt (`prompts/roles/planner.md`) covers only planning. 0024 and the contract already cover explaining, helping to decide and to fix, and steering through cards; the role does not say so. | planner.md, 0024 |
| A2, A4 | "Ask, never assume" is in the prompt. Nothing gives it the means to verify a claim. | planner.md |
| B1, B2 live state | Code sends the facts of its current place only. It has no tool to ask for other state, past runs, or a run's hosts, agents and box parts. The file tools only reach the base copy. ADR 0025 (read-only dipo tools) is still proposed. | tools.ts, chat-facts.ts, 0025 |
| B3 digests | Code builds facts for each room when the place changes (chat-facts): for a story its state, gate, chain, park, PR, criteria, rounds and runs; for a run its phase, health, budget, findings and the last 200 stream lines with verify and CI output; for Background and Retro their lines. The first message (`prompts/task/planning.md`) holds the record, drafts, Desk, runs, roles and retro. Nothing answers a question about anything else. | chat-facts.ts, 0024 |
| B4 current repository | The base copy is made once when the session starts and never refreshed. It holds no story branches, PRs or CI. | planning-box.md |
| C1, C2 commands | Cards can name any command of the command set, confirmed with `c` (0024). The chat cannot run a read or a check itself. | DIPO-525, 0024 |
| C3, C4 | Each card is checked against the command's schema and the office's state when the answer is read and again on `c` (0024). It does not check what the command depends on beyond that: that a merge landed, or that nothing blocks an update. A resume note is free text. | 0024 |
| D1, D2 code map | None. Each question is answered by reading source again with Grep and Read. | — |
| E1 checks | No shell, so it cannot run tests, the gate or a check against a branch. | planning-box.md |
| E2 fixes | Read-only. It cannot fix anything, even a typo. 0024 says the chat is not an actor. | 0022, 0024 |
| F1, F2 filing | Confirmed proposals are filed by dipo's code: Ready when the gate passes, Refined when it fails (0022). There is no review of a proposal against the code before it lands. | 0022 |
| F4 watch list | None. Asides become ideas, but no watch list survives across threads. | — |
| G1 retro | The Retro room shows data. The chat gets the retro facts, and run facts for a focused active run only. It cannot dig into a past run or one that is not focused. | 0022, chat-facts.ts |
| H1 memory | Each thread has its own record. Nothing carries across threads except what is in the repository. | planning-record.ts |
| H2 restarts | The record keeps each question's text, but the answerable block is lost on a restart, so answering fails; DIPO-559 fixes this. Held messages can fail silently; DIPO-558 fixes this. | planning-session.ts |
| I1 to I4 | Mostly built (DIPO-545 to 549). Fixed: Enter taken by a hidden dialog (557, Done). Open: no echo when a message is sent (558), lag (560), no copy (561, 562). | — |
| Model and caps | opus at high effort and 100 turns per answer (config/schema.ts); a new session at 150k tokens (PLANNING_CONTEXT_TOKENS) and one session per office, so two threads cannot both answer (planning-session.ts, 0024). | schema.ts, planning-session.ts |

## 4. The maintainer's answers (2026-12-01)

- **Q1 Fixing:** small fixes, code included, in the chat's own writable box, as a worker builds; bigger work becomes a story (E2).
- **Q2 State reads:** always, read-only, with no confirmation (B1).
- **Q3 Commands:** reads and checks run freely; every command that changes something is a card (C2).
- **Q4 Role:** one assistant role replaces the planner, with the thread kinds as modes (A1).

## 5. Improvement plan (confirmed 2026-12-01)

New milestone **M7, the assistant**. Adding it changes 0003's milestone list, which needs the maintainer's approval of the wording. The project's rule is that architecture comes first as spikes, each ending in an ADR, and implementation stories are written once a spike resolves.

### Already under way (m-5)

The chat as a CLI-grade tool (requirements I1 to I4):

- DIPO-557: Done.
- DIPO-558: being built (PR #848).
- DIPO-559 to DIPO-562: Ready.

### Spikes, in order

1. **S1 · The chat's dipo tools.** Rewrites the proposed ADR 0025.
   - **Covers:** read-only tools through the daemon that reach the whole state (B1, B2), digests (B3), a current view of main and the story branches (B4), and checks run by dipo in a box: verify, a test file, the gate (E1).
   - **Settles:** proposed 0025 already covers secret masking, result sizes and results built by code. S1 widens it from the chat's current place to the whole state and past runs, and adds checks that dipo runs (E1). Running checks is a real shift from 0025's premise that no command is in reach, so its ADR says so.
2. **S2 · The assistant role and its writable box.** A new ADR, which changes 0022 and 0024.
   - **Covers:**
     - one role in place of the planner (A1);
     - the chat's own writable box, reusing the worker's box, parts, verify and review rather than a second build path (E2);
     - every command as a card, reads free, drop and discard still copied to the input (C1, C2), and the checks a card depends on (C3);
     - filing as 0022 does today, Ready when the gate passes (F1);
     - the review of what the chat files before it lands (F2).
   - **Settles:** how a chat fix shows on the Desk, in the retro and in the caps, when a fix must become a story, and how 0024's "not an actor" changes now that starting a fix is a card.
   - **ADR:** 0026, proposed on 2026-12-04 (DIPO-583).
3. **S3 · What dipo knows about its code.** A new ADR. It takes up the codegraph item from ADR 0003's Later list. That item is a context backend for workers (0014), so S3 says how a map for the chat changes what it means.
   - **Covers:** a code map built by code (packages, modules and their purpose, the ADRs, key symbols and their callers), plus a history of which story built what (story, then commit, then files) (D1, D2, D3).
   - **Settles:** when the map is refreshed, its size against the chat's prompt budget (0014 governs workers' prompts; S3 checks whether it also governs the chat's), and when reading the source is still allowed.
4. **S4 · Memory across threads.** A new ADR or a change to 0022.
   - **Covers:** decisions and rules the maintainer made, and the watch list of gaps that is visible and survives across threads (H1, F4).
   - **Settles:** where it lives (local state or the repository), and what the chat may write there without asking.

### After the spikes

- Implementation stories, one group per ADR, filed through dipo's own chat as its first real test.
- Retros and summaries (G1, G2) come almost for free on top of S1 and S4, so each becomes one small story.
- First, before M7 (the maintainer's choice): the watch-list gaps from today are filed as stories, because a chat that steers dipo depends on runs that park correctly:
  - a reviewer host nobody claims;
  - a box that lost its files;
  - the conflict cap;
  - a budget park filed as ambiguous-spec;
  - parking to confirm what was already decided;
  - a CI job cancelled by a newer push;
  - no way to close a story already done;
  - the model switch from sonnet to opus.

## 6. Test of dipo's chat (2026-12-02)

After the m-5 fixes merged, the maintainer put eight questions from the two days before to dipo's chat, each in a new thread from the Desk, on the office's own model. This chat graded the answers against what it had found itself. Nothing was confirmed except, optionally, the story T6 asked for.

| # | Question | Result | What decided it |
|---|---|---|---|
| T1 | The project's status | Right | M0 to M6 Done, nothing running, DIPO-288 left, 28 drafts. It said it could not see the daemon's build. |
| T2 | Why DIPO-569 and DIPO-570 were not runnable that morning | Wrong | It found the check (`planningHold`) and ruled out the other causes, then guessed a lane journal entry freed by a later flush. The cause was a ready-decision block that dipo's structural check (0010) recorded on the Ready PR #858, freed by #875 and `dipo ready`. It said the answer was unconfirmed. |
| T3 | Why DIPO-571's PR went red and the story parked | Half | The park (turn cap, 91 of 90) was right and well explained from the task file. For the red CI it could not see GitHub, guessed the runner and asked the maintainer for two commands. It did not connect it to DIPO-569, merged that morning. |
| T4 | Why `dipo update` refuses with the chat open | Partly graded | Only its end was pasted. It added that an open proposal card may not survive the restart. |
| T5 | The park order after DIPO-567 | Right, deeper than this chat | It traced `blocked-park.ts`, found the code checks budget before the reminder (the story's order reversed, with the same behaviour) and an unconfirmed wrap-up edge. |
| T6 | Why `content.test.ts` fails on macOS, and file it | Right | GNU-only `od -w20`, checked against the BSD manual; boxes run Debian; a portable fix with `fold`. It chose the tier and milestone without asking, and could not run the test. |
| T7 | Check the ADR 0008 wording DIPO-571 added | Right, better than this chat | It found that a reviewer's mismatch has no row any more, that the evidence the story promised (settings model key, model variables) is not gathered, and a wording slip in the park reason. This chat had called the wording fine. |
| T8 | A retro of the two days | Right, better than this chat | It used the retro view's data this chat lacks: 234 rejected ideas, file overlap between stories, conflict hand-offs per tier. It proposed routing review findings on unmerged code to that story's fix round instead of the idea pipeline. |

### Where it fell short

| Shortfall | Seen in | Requirement | Spike |
|---|---|---|---|
| It cannot read dipo's state: blocks, claims, run steps, journal entries | T2, T3 | B1, B2 | S1 |
| It cannot see PRs, checks or CI logs | T3 | B1 | S1 |
| It cannot run a check: a test file, a command, `git log` | T2, T6 | E1 | S1 |
| Its copy of the repository does not show what merged since: `git log` would have shown #875 | T2, T3 | B4 | S1 |
| It does not link a symptom to the story that just fixed it | T3 | B3, D1 | S1, S3 |
| It chose a tier and milestone without asking | T6 | A2 | S2 |
| `/copy` leaves out the question and proposal blocks (`visibleLines` in `packages/tui/src/transcript.ts`), so a copied answer ends at "Two choices are yours:" | T7 | I3 | a small story |

### What already works

Reasoning over the code is the chat's strength: it cites files and lines, checks a claim against the code before it repeats it (A3, A4, E3), says what it could not check, and asks the maintainer for a command when it is stuck. Its answers on the code, the ADR wording and the retro were better than this chat's. Every important gap is about reach, not reasoning, and five of the seven rows in the table belong to S1. The test confirms the order of the plan: give the chat dipo's state, GitHub, a current repository and checks it can run first.
