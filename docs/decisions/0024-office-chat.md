# 0024 Office chat

Status: accepted. First written 2026-11-28 from the maintainer's answers to the chat and activity proposals (`docs/design/chat-and-activity/spec.md`, P1 to P4). It changes the planning session of 0022 and is the conversation layer of M5 (0003).

## Decision in short

<<<<<<< a91e3c33f2daf2d4bcdf0cb9226cb7399dc7285d
The chat is dipo's voice in the office: the one place the maintainer talks to dipo about whatever is in front of them. Each office has one standing chat, held in threads. Every message carries the place it is written from, a room and a focused item, and code builds the facts for that place; no kind is chosen. The chat explains and helps the maintainer decide, fix, plan and improve the process. It never acts. It reads the desk, the queue, the office's health, a story, a pull request's checks and a failing job's log on GitHub, and the repository's branches, log, files and diffs through dipo's read tools (0025), and runs a test file or the office's verify in a check box of dipo's with `check_start` and `check_result`, each call shown in the chat as a tool line, and it may offer action cards, and the maintainer's yes sends one of them as the maintainer's own command. It has a memory: the maintainer's standing rules and a short watch list come with a thread's first message and by the `memory` tool, and only a card the maintainer confirms changes them (0028).
=======
The chat is dipo's voice in the office: the one place the maintainer talks to dipo about whatever is in front of them. Each office has one standing chat, held in threads. Every message carries the place it is written from, a room and a focused item, and code builds the facts for that place; no kind is chosen. The chat explains and helps the maintainer decide, fix, plan and improve the process. It never acts. It reads the desk, the queue, the office's health, a story, a pull request's checks and a failing job's log on GitHub, and the repository's branches, log, files and diffs through dipo's read tools (0025), each call shown in the chat as a tool line, and it may offer action cards, and the maintainer's yes sends one of them as the maintainer's own command. It has a memory: the maintainer's standing rules and a short watch list come with a thread's first message and by the `memory` tool, and only a card the maintainer confirms changes them (0028). A small fix it proposes is filed and started as a story when the maintainer says yes (0026).
>>>>>>> 3180ff0bc62e21451ef6d293977d50101365e721

## 1. Purpose

The chat is for:

- **Explaining.** Why a story waits, why a run loops, why CI is red, what a change does, what something cost. It reads the facts the rooms show, and fetches them again, fresher, with the read tools `desk`, `queue`, `office`, `story`, `history`, `run`, `run_tail`, `background`, `backlog_prs`, `drafts`, `retro`, `why`, `pr`, `ci_log` and `memory`, and `git_refs`, `git_log`, `git_show` and `git_diff` for the repository as it is now (0025), and `code_map` and `code_symbol` for the code map, where something is built, which decision it follows and who imports it (0027), naming the tool it used; it answers with file and line.
- **Helping to decide.** On a merge, a question, a park or a proposal it says what the choice means and what it unblocks, and can draft the answer, the note or the top-up.
- **Helping to fix.** On a failing run or check it reads the stream, verify and CI output and proposes a steer, a resume with a note, a fix (a `fix` proposal, 0026) or a story.
- **Planning.** It files, splits, refines and edits stories and takes them through the Ready step (0022).
- **Improving the process.** In Retro and Roles it reads the numbers and the role files and proposes changes to stories, roles and preferences.

What it is not:

<<<<<<< a91e3c33f2daf2d4bcdf0cb9226cb7399dc7285d
- **Not an actor.** It sends no command by itself. Every action is a card or a proposal (0022) that asks the maintainer in the chat, as the CLI asks before a tool runs. A read through dipo's tools changes nothing and sends no command, so it is no action; a check dipo runs for the chat (`check_start`, `check_result`, 0025) is a read too: it runs in a box with no way back to the repository, within its limits per office and thread, and sends no command. A fix is a proposal: the maintainer's yes files it as a story, and a developer session builds it (0026).
=======
- **Not an actor.** It sends no command by itself. Every action is a card or a proposal (0022) that asks the maintainer in the chat, as the CLI asks before a tool runs. A read through dipo's tools changes nothing and sends no command, so it is no action. A fix is a proposal: the maintainer's yes files it as a story and, once its filing lands Ready, dipo starts it as `dipo run <ID>` would, with origin `chat`; a developer session builds it (0026). The thread follows it with one line, `fix · filing…`, then `filed DIPO-n · starts when its filing lands` or `filed DIPO-n Refined, not started:` with the gate's first message, then started, merged or parked.
>>>>>>> 3180ff0bc62e21451ef6d293977d50101365e721
- **Not a second dashboard.** State lives in the rooms. The chat explains it and never repeats it as a feed.
- **Not a replacement for keys.** Every verb keeps its key in its room. The chat adds a way to understand, not a second way to act.
- **Not a guesser.** It answers from facts code built, from the repository, from the code map and from what it reads by tool, as of the time each result says. It says when it does not know, and it gives no estimated times.

## 2. One standing chat, in threads

- **One chat per office.** Its conversation is a list of threads. A thread is what a planning session was: a title, its decisions, the stories it filed, and its record (0022). `/new` starts a thread. Nothing refuses a new one while another is open.
- **Closing.** `/end` closes a thread with the Ready step of 0022: it lists each story the thread filed that stayed Refined, with the gate's first message. A thread idle for `planning.idleHours` (a day) closes by itself. Closing the TUI closes nothing: the thread waits and is shown again when the TUI opens. What was confirmed is already filed when a thread closes.
- **One answer at a time.** One Claude session answers per office at a time. A message sent while it answers waits in the chat as `queued · sends when the answer ends`. The chat holds no run slot (0002).
- **Commands in the chat.** `/new`, `/end`, `/threads` (the threads, each with its filed stories), `/general` (asks without the place), `/here` (adds the focused item to the place) and `/memory` (lists the maintainer's rules with their `check` marks and the watch list with its sightings, age and `stale` or `due` marks, read from `office.memory`; it is drawn in the TUI and sends nothing to the model).

The box, the model, the interviewing standard, the decision record and the one-Claude-session rule are 0022's and hold unchanged.

## 3. Context, not kind

- **Each message carries its place**: the room the maintainer is in and the focused item, if any (`chat.message` with `context: { room, item? }`). Nothing else chooses what the chat reads.
- **Code builds the facts for that place** and gives them to Claude as text, from the same engine views the room shows:

  | Place | Facts code builds |
  |---|---|
  | Desk | the focused item, its reason, what it blocks, the actions it offers |
  | Floor and Run | the story's phase, health, criteria, stream tail, verify and CI output, findings, budget |
  | Queue | the Ready gate's messages, the chain, the lists of `now` or `plan`, the focused milestone's counts |
  | Story reader | the story, its review rounds and findings |
  | Retro | the numbers of the period on screen (0022) |
  | Roles | the roster, the role files that fail to load, recent runs per role (0022) |
  | Background | the item and its log tail |

  Each message's facts also carry one line built by code about the session's copy of the base branch, which is made once and never refreshed (0022): `base is <short sha> (<age>), your copy is <short sha>`, so the chat reads the base with `git_show` instead of Read when they differ.

  The session may fetch the same facts again, fresher, with the tools `desk`, `queue`, `office`, `story`, `history`, `run`, `run_tail`, `background`, `backlog_prs`, `drafts`, `retro`, `why`, `pr` and `ci_log`, and read any branch, commit, file and diff of the repository with `git_refs`, `git_log`, `git_show` and `git_diff`, as of the engine's last fetch (0025): each result is built by the same views, cut, scrubbed and headed by what it is and as of when. A call shows in the chat as a tool line `dipo - <tool> (MCP)` with its input and the size of its result, or its error; the result's text stays in the stored thread, and the run records each call without text (`chat.call`). `why` answers why a story waits in one digest in the Desk's order, its verdict the Desk's own reason. `pr` and `ci_log` give what dipo stored of a pull request and its CI log with the age of each, and read GitHub live when the call says `fresh`, through a read-only interface and not through dipo's own PR calls. Other facts of the office follow in later tools of 0025.

- **The first message holds the chat's memory** (0028), in a `memory` section before the facts of the place: the maintainer's standing rules from `.dipo/memory.md` on the base, in full up to 4,000 characters or the newest with a marker that names the tool, and the 10 newest watch items with their sightings and age, about 6,000 characters in all. Code marks a rule `check` and a watch item `stale` or `due`; the chat names a rule when it decides an answer, and a rule that conflicts with the code or an ADR is a finding, not an order. The `memory` tool reads the rest.
- **The record keeps the kind** of each thread as a value, as it did before, so old threads read the same. A new message has no kind; its context is its place.
- **Every proposal kind is allowed in any place.** The place sets the facts, not which proposals may be made. A story proposal from the Roles room and a role proposal from the Retro room are valid if their schema is.
- **Preferences and rules are not written by the chat.** A preference it suggests is text in its answer; the maintainer edits `.dipo/planning.md` by hand (0022). A rule is a `memory` card the maintainer confirms (0028).

## 4. Action cards

An answer may carry five kinds of action card besides the story, fix, role and memory proposals of 0022 and 0026 (a memory proposal changes a standing rule, 0028):

- `steer`: a text for a running worker, sent as the steer command of its run.
- `answer`: the text answering a question that parks a run.
- `resume`: a parked story, resumed with a note.
- `ready`: a Refined story set Ready; the Ready gate decides it as on any Ready step.
- `command`: one other command of the command set, named by the line it would send.

The rules:

- **Asked as the CLI asks.** Every proposal that waits for a decision asks first, then the open cards, one at a time and each in the order it came, in the place of the input: the card's kind, its command or text, the engine's one line on what it does, a question and three numbered choices, 1 Yes, 2 Copy (Edit for a proposal) and 3 No, and tell dipo what to do differently (esc), which puts the cursor in the input. 3 on a proposal declines it (0022); 3 on a card puts it away in the TUI and sends `chat.cardDecline` with the thread, the card's number, its kind and its target (esc does the same, and so does 2 on a copy-only card): the engine keeps the decline in the thread's record, so a restart and the handover keep it, and the thread's next message carries one line before it, built by code and apart from the place's facts, that names the declined card and says not to offer it again unless asked. The line goes once, whether or not the place changed. 2 on a card with no text to copy, such as a resume with no note, copies nothing and the card stays.
- **Validated.** Every card is validated by its command's precheck, which the card and the command share (0026): one pure function over the office's state that returns the refusal the command gives, called by the command before it acts and by the card when its answer is read and again at the Yes, so the chat never offers a command its own handler would refuse. A steer card is offered only for a story that runs, and says when its text waits for the next session's first message; a ready card says what the stored gate decision for the story's current content is, or that the gate decides. A precheck that cannot be made refuses the card. An invalid or refused card shows the reason in place of the card.
- **Sent by the maintainer.** An approve or reject card carries the gate id and the short sha of the head its precheck read, and shows both; a head that moved since refuses the Yes with "the head moved: review the new gate" and sends nothing. 1 on a steer, answer, resume or ready card sends the command as the maintainer's own command with origin `chat`, which the events and the run record. The card turns into one line in place, `◌ steer · DIPO-n · sending…`, then `✓ sent` with the time or `✗ … not sent:` with the reason and `^R` to try again; a steer to a story that no longer runs is tried again with `^R` as the note of a resume. The chat never sends one on its own.
- **A command card runs when its line is in the table.** At turn end the engine resolves a `command` card's line by a fixed table of line forms, each with exactly its flags: `dipo park <ID> --note <text>`, `dipo resume <ID> [--note <text>] [--budget +<n>%|+<tokens>]`, `dipo run <ID>`, `dipo ready <ID>...`, `dipo approve <ID> [--note <text>]`, `dipo reject <ID> --note <text>`, `dipo update`, `dipo daemon resume-starts`, `dipo next confirm <ID>`, `dipo next decline <ID>`, `dipo idea accept <idea>`, `dipo idea dismiss <idea>`, `dipo note dismiss <note>` and the watch list's `dipo watchlist add "<title>" --evidence "<file:line> <text>"`, `dipo watchlist seen <idea>`, `dipo watchlist drop <idea>` and `dipo watchlist file <idea>` (0028). A note is one double-quoted string or one word. The card's view then carries the contract command and args as `run`, and 1 Yes sends them as the maintainer's own command with origin `chat`, as any other card does; the command's own checks decide. A resume card with a top-up shows the run's caps before and after it, as `dipo resume --budget` does, and its Yes confirms the top-up; a run card that its precheck says would be skipped, or that no slot is free for, is refused with the reason. An approve or reject card is refused when no merge gate of the story waits for the maintainer, and an approve when only a hand merge decides the gate (the release path, 0002); an update card when the base has no engine commits after the running build or a story run or session is open in any office; a resume-starts card when the office's starts are not paused. Each is refused by the precheck its command calls. A story the office does not know refuses the card. `dipo test pass` and `fail` record the maintainer's own test (0002), so they stay copy-only; drop and discard ask again at their own prompt, and every other line stays copy-only: such a card asks "Do you want to copy it?" with two choices, 1 Copy the command and 2 No, and tell dipo what to do differently (esc). A drop or discard line keeps 1 opening the existing prompt for that story, which asks again, so drop and discard never run from a card.
- **Nothing else acts.** The chat's box has dipo's read tools (0025) and none that acts, so a card is the only way an answer reaches the engine.

## Replaced

The planning sessions and their rules that this ADR changes are in 0022's Replaced list.

- The chat's commands without a way to see its memory (2026-12-11, DIPO-602). Replaced by `/memory`, drawn by the TUI from `office.memory` and sent to no model (0028).
- The rule that no tool in the chat's box calls dipo, and that the chat's facts are only those given with its message (2026-12-05, DIPO-582). Replaced by dipo's read tools of 0025, which read and never act; the chat's box has them and none that acts.
- The rule that nothing carries across threads except the repository (2026-11-28). Replaced by the memory of the maintainer's rules and watch list, in a thread's first message and by the `memory` tool (2026-12-10, DIPO-601, 0028); a rule changes only by a confirmed card and a reviewed backlog PR.
- A card's No that only put the card away in the TUI and told the engine nothing (2026-12-04, DIPO-579). Replaced by `chat.cardDecline`, kept in the thread's record and carried once by the next message.
- The card module's own state checks for steer, answer, park, ready, next, idea and note cards, a second copy of what each command refuses (2026-12-09, DIPO-605). Replaced by the command's precheck, which the card and the command share.
- The table of line forms of DIPO-578 without approve, reject, update and resume-starts, which were copy-only (2026-12-08, DIPO-604). Replaced by the table with those four lines, each held to its command's precheck, and an approve or reject bound to the gate and the head the card showed.
- A command card that was only copied, whatever its line (2026-12-03, DIPO-578). Replaced by the table of line forms that a card's Yes runs, with every other line copy-only.
- A card confirmed with the key `c` (2026-11-28). Replaced by the card that asks as the CLI asks, with numbered choices (2026-12-01, DIPO-546, `docs/design/chat-cli/`).
