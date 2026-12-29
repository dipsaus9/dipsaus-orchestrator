# dipo v3: spec

Status: approved on 2026-12-29 (section 9), to be built as a native Mac app that is a shell on the CLI (0030). Where this file says "web view", read the Mac app; `designs/dipo-v3.html` and `frames/` show the screens as built. Written 2026-12-29 from three studies of the same day (`research.md`): an inventory of every user-facing feature on `main` (31a002789), research on agent orchestration tools and on supervising automation, and the maintainer's own use of dipo from October to December. It does not keep today's places because they exist: each feature is taken apart and rebuilt from what a developer who runs dipo needs to see. Where it brings back something an earlier decision dropped, or changes what an ADR says, section 9 names it as a decision.

## 1. The problem in one sentence

The maintainer, 2026-12-29: "The biggest downside is keeping the overview. As a human we suddenly get the hardest questions back at a very fast pace, which makes it very hard to make choices."

dipo already does the work. What it does not do yet is protect the one scarce thing in the office: the developer's attention. Today:

- To answer one "Status?", the Claude session that drove dipo joined six sources: `dipo desk`, `dipo daemon status` and `logs`, `gh pr view` and `checks`, `ps` and dipo's database through `sqlite3`. Between November and December it ran `gh pr view` 371 times, `ps` 282 times, `dipo desk` 269 times and `sqlite3` 184 times. No dipo screen held the answer.
- The most asked question was why something stopped (about 70 messages, 80 parks in five weeks), and dipo's own answer was often a list of possible causes, or the wrong one.
- A developer cannot read a story in dipo: no read carries its description, criteria or test plan; only its Story line reaches the Queue's gate preview (inventory, finding 1).
- "What needs me" is counted in four places that can disagree, and the TUI opens on the Floor, not on what needs you.
- When the work did not fit dipo's shape (a talk's slides, built by trying and judging), or time was short, the maintainer left dipo for a plain Claude Code session.

## 2. The idea: the pass

The maintainer's own analogy, from the talk: a kitchen with temp cooks and a head chef who tastes, and the trouble starts at 300 dishes. In a real kitchen the head chef does not cook and does not watch every pan. They stand at **the pass**, the counter where every plate stops before it goes out. Tickets come in on a rail, the cooks work, and a plate reaches the chef only when it is ready to judge. The chef calls what to fire next and sends a plate back with one sentence. When the kitchen runs well, the pass is quiet.

dipo v3 is that counter. The developer is at the pass, dipo runs the kitchen, and the design decides what reaches the counter, when, and in what form. The office words stay where they work (offices, roles, the Desk); the pass is the guiding image, not a new vocabulary.

## 3. Principles

Each principle names its evidence (see `research.md`; [S] marks a secondary source, [A] a paper read from its abstract).

1. **Attention is the budget that matters.** dipo spends the developer's minutes the way it spends tokens: on purpose, counted and capped. It can hold new starts when more reviews and tests already wait than the developer can take (external: review, not agent count, is the bottleneck, in the accounts of Simon Willison and Armin Ronacher; one developer's four agents finished in 25 minutes and review took three hours [S]).
2. **Quiet when normal, loud only on a deviation.** A story that is on track takes one dim line. Only what deviates gets a glyph, a word and colour, and a place on the counter. One key shows the full state on demand (external: the dark cockpit [S], calm technology [S], vigilance in Bainbridge [A]; use: "Status?" asked 25 times because nothing said all is well).
3. **One question at a time, complete, at a good moment.** Every ask says what it is, why it matters, the cause, the options with their effect, a recommendation where code can make one, the exact action, and what happens next. Non-urgent asks wait for a break; only what blocks a lane interrupts (use: "If you have a question for me explain it in full instead of asking for A and B", 66 one-word answers when a proposal was clear; external: interruption at task boundaries and bounded deferral [A]).
4. **Facts by code; words by a model, labelled.** Every status line is computed from records. A worker's or the assistant's own words appear only as "the worker says" or "the assistant thinks" (external: model-written status as an anti-pattern; use: 63% of later done reports carry a deviation).
5. **One true cause.** A stop shows one cause with its evidence, never a list of possibilities. If dipo does not know, it says so and says what it checked (use: `--dry-run` listed four possible causes and the real one was none of them; a budget stop reported as `ambiguous-spec`).
6. **Show, don't claim.** "Done" carries what proves each criterion, and behaviour carries a picture where it can: a screenshot, a recording, a live preview. The developer tests behaviour and does not review code, so dipo brings the behaviour to the developer (use: "I review by testing mostly"; external: Cursor's artifacts, Codex's citations, reports of agents weakening tests).
7. **Everything has one home.** Every story, run, idea and gate has one page, and every mention anywhere opens that page with the same key. A story number is enough (use: 15% of messages name a story by number; inventory: Enter does something different in each room).
8. **Hand off, and take back.** The developer leaves knowing what dipo will and will not do, and comes back to a briefing, not to a pile of loose questions (use: about 18 dated permission grants, "I wake up in the morning with 40 questions").
9. **dipo answers for itself.** Its own health, build, update, boxes and the machine's load are a place, in plain words, with the fix (use: about 42 messages about the daemon, updates and restarts).
10. **One model, the best surface per job.** The same views and commands reach the terminal, a local web view, the notification centre and the phone. The terminal is for overview and steering; pictures, diffs and previews go where they can be seen (the maintainer's answer of 2026-12-29: every form is open).

## 4. Surfaces

| Surface | What it is for | Never |
|---|---|---|
| **Terminal (TUI)** | The counter: overview, decisions, steering, the chat. Keyboard first. | A place where only the TUI can act: every action is a contract command the CLI has too |
| **Mac app** (SwiftUI, `apps/mac`, 0030) | The one interface: every place in this spec, pictures, diffs, previews and charts included | A second engine, or a way into the daemon the CLI lacks: it runs `dipo <command> --json` (`cli-json.md`) |
| **Peripheral signals** | The terminal tab title (`2 for you · dipo`), silent banners by urgency class, and optionally a menu bar item | Sound, a banner for routine progress, an action button that spends, merges or approves |
| **Phone** (later) | The Desk's asks that fit a phone whole (an answer, a resume note), and the briefing | A decision whose material a phone cannot show, such as decision wording or a diff |
| **CLI** | Scripts, the agent sessions that drive dipo, and every action of the TUI with the same name | A different vocabulary from the TUI |

## 5. The map

```
 dipo / dipsaus-orchestrator                       ▲ 3 for you · 2 running · ‖ 1 held · $4.10 today
 1 Desk 3   2 Board 7   3 Shape   4 Plan   5 Insights   6 Health ok   0 Offices   ·  ⇥ chat  ·  # story
```

| Key | Place | Answers |
|---|---|---|
| `1` | **Desk** | What waits on me, in what order, and what do I say? |
| `2` | **Board** | What is the kitchen doing, and what is off? (today's Floor and Queue in one) |
| `3` | **Shape** | What are we working out before it becomes a story? (ADR 0029) |
| `4` | **Plan** | How far are we, and what is left to the next goal? |
| `5` | **Insights** | Where did time and money go, and what should change? (today's Retro) |
| `6` | **Health** | Is dipo itself well, and is the machine coping? |
| `0` | **Offices** | Every office at a glance |
| `⏎` on any id, or `#` and a number | **Story page** | Everything about one story, from idea to merge |
| `⇥` | **Chat** | Ask, explain, plan, steer; present in every place |

The TUI opens on the Desk when anything waits, on the Board otherwise, and on the **Briefing** when the developer has been away (section 6.11). Roles and the office's memory live under Plan (section 6.22).

## 6. Every feature, rebuilt

Each feature: **today** (from the inventory), **what the evidence says**, **v3**.

### 6.1 The pulse (header)

- **Today.** `dipo / office`, `! N for you`, background chip, daemon chip, spend, clock. The count disagrees with the Desk's in some cases; usage-limit alerts are engine notices the TUI never shows.
- **Evidence.** "Status?" 25 times; cost asked about 5 times, and then as "why did the budget stop it" and "is the subscription going to run out".
- **v3.** One line, computed by the engine, the same text in the tab title, the menu bar and the phone: what waits on you, what runs, what is held and why, spend today, and the plan limit's state. Whether it may also forecast when the limit runs out is decision 9.8. `+N elsewhere` names other offices. There is one count of "for you", defined once in the engine (section 7).

### 6.2 The Desk: the counter

- **Today.** A list of desk items of 21 kinds in the contract, ten of which share one glyph, with a preview. Some kinds offer commands no key sends. The Since band is lost after a restart. Ghost MERGE items once lingered for a month. macOS banners fire for every kind.
- **Evidence.** The desk is the most-used dipo read (269 command lines) and the maintainer wants it fixed, not replaced. A merge gate unseen for 4 hours, a lane idle overnight on one question, "I keep getting these prompts but talk-1 is already merged".
- **v3.** Three lanes, ordered by the engine (they replace the desk order of 0020, decision 9.3):
  1. **Blocking now**: something that stops a lane or holds a slot or a finished story (a parked story holding a box, a merge gate with green checks, a question a running worker waits on). These may interrupt.
  2. **Ready for you**: plates at the pass: stories to hand test, batched by wave ("2 stories of one wave, test them together", the maintainer's own way of testing).
  3. **When you have a moment**: proposals, ideas, insights, rule changes. Never interrupts; folded while lane 1 has items.

  Every item is a **decision card** (6.3). An item that is no longer true is gone within one poll: the engine re-checks it against GitHub and git before it shows it, and a card that cannot be acted on is a bug the engine reports, not a row. The Desk ends with a line that tells the developer they are done: "Nothing else needs you." Whether it may add when the next result is due is decision 9.8.

### 6.3 The decision card

- **Today.** A preview per kind with key hints; the chat's cards replace the chat input; the answer path once failed in the TUI and worked in the CLI.
- **Evidence.** What worked best in three months: one recommendation, the exact command with the note written out, and what dipo does next. "Do that" followed.
- **v3.** One shape for every ask, in every surface:

```
 ANSWER DIPO-643 · the worker waits · since 10:02
 Criterion 2 says "show the cost". Per run, or split by role?
 Why      the run record has both; the story's context names neither
 Options  ▸ per run        one number on the page; matches the Board
            split by role  developer, reviewer, fix rounds; three numbers
            type your own answer   (↑↓ to choose, ⏎ to send)
 Then     the worker gets your answer as your words and goes on
```

  A recommendation appears only where code can make it (a rule matched, the review passed, the checks are green), and says which rule; one a model wrote is labelled "the assistant thinks". A gate that exists so the developer reads something (decision wording, a protected path) carries no recommendation, only the way to read it. Free text is always possible. Asking about a card never removes it.

### 6.4 The Board: the kitchen

- **Today.** The Floor (running stories, background, up next) and the Queue (Ready, waiting, plan) are two rooms; Enter opens a run on one and nothing on the other for a story that never ran; "phase setup" with no step, time or output.
- **Evidence.** "I started talk 7 but I cant see what is happening"; "If a process is running I want to be able to view what is happening".
- **v3.** One board, rows are stories, columns are stages, read left to right:

```
            READY       BUILD            REVIEW      CI        MERGE     waiting on
 DIPO-642   ·           ▸ install 2:10                                   —
 DIPO-643   ·           ▸ loop 2 · 38%                                   you: a question
 DIPO-641                                ✓ round 2   ✓ 14/14   ▲ gate    you, since 09:12
 DIPO-648                                ✓ round 1   ✓ 14/14   ▲ test    you: hand test
 DIPO-649                                ✓ round 1   ✓ 14/14   ▲ test    you: hand test
 DIPO-650   ▲ gate R20: no test plan                                     you, when free
 DIPO-644   ‖ held for you: 4 asks already wait on you (your limit 3)
```

  Quiet rows are dim; a deviation carries a glyph, a word and colour, with its one cause. Every cell is a fact: the setup step and its time, the loop and budget share, the review round, the CI attempt. **Waiting on** is a column of its own, always filled for a row that does not move: you, CI, the reviewer, main, the budget reset, a slot, a backlog PR (6.21). The footer line says why starts are held, including "held for you" when the asks that wait on the developer pass the limit the developer set (decision 9.4).

  `Space` peeks at a row: the current step, the last meaningful output lines, how close the run is to each of its caps (turns, minutes, tokens), and the steer box. `⏎` opens the story page. `g` toggles the **grid**: the same stages for the last 20 stories, cells marked by duration, so a stage that is always slow shows itself (external: Airflow's grid).

### 6.5 The story page

- **Today.** A story reader (Story, Criteria, Reviews, Runs, Diff tabs) that cannot show the story's own text, a Run room for the live run, and facts spread over the chat's tools: parks, answers, gate history, CI attempts, per-role cost.
- **Evidence.** "Trace one item through its life" (~22 messages: "you just proposed an idea that I accepted, where is it now?"); why it stopped; proof.
- **v3.** One page per story, in the TUI and, richer, in the web view:

```
 DIPO-641  Decide in ADR 0029 how the assistant shapes a spec …        tier L · m-7 · role developer
 idea 12-21 ─ filed 12-23 (backlog PR #1045) ─ ready 12-23 (#1046) ─ build ─ review ✓ ─ CI ✓ ─ ▲ gate
 NOW      waiting on you since 09:12: decision wording is yours to read
 STORY    We need to decide how the assistant shapes a spec … so that …
 CRITERIA 1  0029 written, status proposed, each question answered      review round 2: §2 to §7
          2  lists the lines that would change                          review round 2: §11
          3  probes for each claim about a box                          the worker says; nothing ran it
 PROOF    review round 2 approved · CI 14/14 · no test file changed
 CHANGES  by criterion ▸   commits per part ▸   diff ▸ (web view)
 HISTORY  round 1 blocked: 2 findings, both fixed · no parks · no questions
 COST     developer, reviewer and fix rounds, each with its tokens and cost
 WHO      filed by the assistant on your yes · built by role developer · gate: you
```

  The timeline is the story's whole life, idea included, with each backlog PR it waited in and who did each step (6.18). Each criterion shows what proves it: a test, a CI job, a reviewer finding with its place, or "the worker says" when only the worker's report backs it. Whether these become named evidence states (proven, claimed, unproven) is decision 9.7. History holds every past park with its resume note, every answered question with its answer, every top-up, and every fix round with what dipo sent the worker and from which source (verify, CI, review, conflict). All of it is recorded today; v3 shows it.

### 6.6 Why it stopped: the diagnosis

- **Today.** A park reason (eight kinds) with a detail line, a list of skip reasons in `dipo run --dry-run`, and the chat's `why` tool.
- **Evidence.** The biggest need (~70 messages). One story asked about eight times in one morning; "every blocked report becomes ambiguous-spec"; the desk said only "bun install exited 1" when a certificate had expired.
- **v3.** Every stop, skip and refusal becomes one **diagnosis** on the story page and on its Desk card. It replaces the park detail line, the skip list of `--dry-run` and the `why` tool's own reasoning: one mechanism, which all three surfaces read (decision 9.9).

```
 STOPPED  DIPO-535 · parked 3rd time today · same cause as 08:40 and 09:15
 Cause    the box's copy of the backlog froze at the run's start
          checked: the box's view is 4 commits behind the base; the stories it asks about exist on main
 Pattern  retry loop: the same question 3 times, no new evidence
 Tried    resume with note (08:40), resume with note (09:15)
 Do       F  file a dipo bug with this evidence      (rule: third stop, same cause)
          R  resume once more with the base refreshed
```

  The cause is the first rule that matches in a fixed table of causes, each with its evidence, ordered so a specific cause wins over a generic one. When no rule matches, the card says "cause unknown" and lists what dipo checked; the assistant may add a labelled guess. A **pattern** names the shape of the run from its own numbers: stuck alone (high spend, no questions), underspecified (many questions, little spend), retry loop (the same failure again), environment (a box or install step failed), budget (it ran out while making progress) (external: Devin's session insights). A third stop with the same cause never offers "resume" first.

### 6.7 Live work: peek, steer, stream

- **Today.** The Run room's stream with folded thoughts; a steer the worker reads at its next tool boundary (0008), whose sent line the TUI forgets on restart; the prompt tab (opt-in); turn and minute caps not shown.
- **Evidence.** Wanting to see what is happening; the steer and answer paths that once failed in the TUI.
- **v3.** Peek first, stream second. A steer shows its state, `pending → read → acted on`, kept after a restart (the delivery itself stays as 0008 has it). The stream is behind `l`, with a time per line and a filter for tool calls, errors and verify output. Caps show as distance ("27 of 60 minutes, 41% of budget, 12 of 80 turns").

### 6.8 Shape: the studio

- **Today.** Not built; ADR 0029 is proposed.
- **Evidence.** The talk built outside dipo, where most of about 110 messages were remarks on the live deck; "first defining real specs together".
- **v3.** The shape page, best in the web view: the **spec draft** on the left (goal, decisions with why, approved and rejected versions, facts, sources), the **helpers** on the right (researcher findings, the tryout's live preview with its round log, the tester's failures with steps), and a **readiness** line computed by code (criteria with what proves them, unknowns, references, overlaps, similar past stories and how they went). Remarks typed at the preview go to the tryout as the developer's words (ADR 0029). "Write stories from this spec" ends the shape. It follows ADR 0029 once accepted and adds no rule of its own.

### 6.9 Plan

- **Today.** The Queue's plan view (milestones with counts).
- **Evidence.** "How is m6 going?", "How many stories until that stage?" (~16).
- **v3.** Milestones as progress with what is left and what blocks; the road to the next goal the developer set (v0.1) as one line of milestones; dependencies as a small graph for the selected milestone. A forecast from the office's own lead times is decision 9.8.

### 6.10 Insights (today's Retro)

- **Today.** Headline, by tier, by type, park bars, origins. The engine computes rework, rejected ideas and per-tier counts that are never drawn.
- **Evidence.** dipo's chat reasoned well over retro data; "How often does a storie get parked due to budget caps?" (11-13) and "How would we avoid this in the future?" (11-30)
- **v3.** Measure, don't feel: lead time per story and where it went (the stage grid), review rounds and their causes, cost per role and per model, the patterns of 6.6, rejected ideas and why. The developer's own minutes (answers, tests) next to the agents' need the client's presence (decision 9.6); rework was dropped by tui-v2 decision 26 and comes back only by decision 9.7. An insight that suggests a change becomes a card in the Desk's third lane ("budget stops on tier M doubled this month; raise M?").

### 6.11 The briefing

- **Today.** The Since band (counts and lines), lost after a TUI restart; the ticker keeps only recent events in memory.
- **Evidence.** "So I'm back. Do you know what was the last status?" (~11 catch-up questions); "I wake up in the morning with 40 questions".
- **v3.** A view of everything since a time: what merged (with what proved it), what stopped and why (diagnoses grouped by cause), what dipo did by its own rules (CI reruns, resumes after a plan limit), what was spent, and the asks that wait, **grouped** with a suggested order ("the quick merge first frees a slot"). It is built by the engine from the change log, so it survives restarts. The TUI keeps when the developer last looked on disk, as it already keeps the last room (`viewer.ts`), and passes that time in; the engine needs no notion of who is connected (0009, decision 9.6). Today's Since band keeps that time only in memory, which is why it is lost after a restart.

### 6.12 Leaving: what dipo does while you are away

- **Today.** dipo already merges a story by rule when review and CI pass and no wait reason holds (0002), reruns host-failed CI jobs and resumes after a plan limit by itself. The maintainer additionally gave a Claude session dated permissions in chat for what dipo would not do: merge builder and Code Owner PRs, approve decision wording, file the gaps it saw, run updates.
- **Evidence.** About 18 grants; "You continue dipo … When I get back I want it fixed."
- **v3.** `dipo away until 18:00` makes the existing rules visible and adds a few, chosen by the developer from a fixed list. Each is a rule code can check, never a model's judgment:
  - resume a park whose diagnosis is a host failure from a fixed list (box lost, registry down), at most once per story;
  - top up a budget by a set share for a story whose run is still making progress (new commits, criteria moving);
  - run `dipo update` when nothing runs.

  What stays the developer's, mandate or not: decision wording, protected paths, release PRs, and filing. Gaps dipo sees while the developer is away become cards in the briefing, filed on the developer's yes (0024, 0026). The pulse shows `away until 18:00` while it holds; every action taken under it is marked in the timeline and listed in the briefing. Night hours hold non-blocking banners until the morning (decision 9.5).

### 6.13 Health: dipo itself

- **Today.** `dipo daemon status` (CLI only), the loading screens, UPDATE DIPO on the Desk; engine notices the TUI ignores. After a self-update the box network broke until a manual `dipo daemon restart`, and on 2026-12-21, in the maintainer's session, `dipo daemon restart` after an update reported the daemon as still running and left it stopped.
- **Evidence.** ~42 messages: "It looks like dipo crashed?", "By opening dipo there are already 3 warnings?", "My PC got super slow".
- **v3.** A place with five parts, each a glyph, a word, a sentence and a fix: the daemon (up, recovering, its build against main, an update ready), the offices (loaded, scan state), the boxes (running, their CPU and memory), the machine (load, free memory, how many more boxes fit), and the outside (GitHub, the plan limit, the proxy and Safe-Chain). A self-check (`dipo doctor`) runs the same checks from the CLI. The map shows `6 Health ok`, or the word of the worst part (`6 Health ▲ load`).

### 6.14 The chat: the conductor

- **Today.** Rich (threads, cards, tools, memory, rewind) but reached mostly in full screen, where the footer and palette are gone; a pending card replaces the input; the composer cannot move its cursor; copy was "really important" and hard.
- **Evidence.** ~22 messages to make it behave like Claude Code (Enter, scroll, copy, folded tool output, visible thinking, context); it reasons well; its gaps are reach.
- **v3.** Present in every place as a panel the developer opens with `⇥`, aware of the focused item. It explains, diagnoses with the same views the pages use, plans and shapes, and runs **plays**: named sequences such as "start what is Ready", "go through my tests", "shape this idea", which it shows as their commands before they run (external: playbook delegation [A]). Its actions are always cards (principle 3). The composer is a real editor, and every answer and card can be copied. Asking about a card never hides it.

### 6.15 Actions, keys and the palette

- **Today.** Handlers in about a dozen files; the footer, `?` overlay and palette miss working keys and show wrong ones; `n` has five meanings; the "capitals spend" rule does not hold.
- **v3.** One action registry, from which the footer, the `?` overlay, the palette, the CLI help and the web view's buttons are all generated. Each action has one name and one key everywhere. The rule, without exceptions:
  - digits `0` to `6` move between places; `#` and a number opens a story;
  - lowercase reads and moves: `l` stream, `g` grid, `d` diff or read, `h` history, `t` type an answer;
  - capitals spend, start, merge or destroy: `A` approve, `B` send back, `Y` set Ready, `R` resume, `T` top up, `U` update, `F` file, `D` drop;
  - an answer's options are chosen with `↑↓` and `⏎`, as in Claude Code's questions, so no option takes a key another action has;
  - `⏎` opens, `Space` peeks, `⇥` opens the chat, `?` shows only this place's keys, `:` searches actions.

### 6.16 Notifications

- **Today.** A banner for every desk kind, no setting per kind, no click action.
- **Evidence.** Silent banners only, for input needed and for notable actions; "I didn't see a notification but also didn't check".
- **v3.** Two classes, set by the engine per ask: **now** (the Desk's first lane) and **later** (everything else). The daemon's notifier stays the one notifier (`desk-notify.ts`, posted by the daemon whether or not a TUI is open): a now banner goes at once; later asks are joined into one banner at most once per interval the developer sets ("3 asks wait when you have a moment"), and none during night quiet (9.5). This is bounded deferral without presence, so the engine still does not depend on who is connected (0009). Silent by default. A banner opens the card it is about. The tab title carries the count without any banner.

### 6.17 Offices

- **Today.** An Offices view with spend and waits per office; switching was slow once and buggy once.
- **v3.** The pulse line of every office in one list, with what waits in each, and the Desk's first lane across all offices in one place ("2 for you here, 1 in talk"). Switching keeps each office's place.

### 6.18 Who did this

- **Today.** Not shown; "Is dipo doing this or is this yours?"
- **v3.** Every timeline step, card and line carries its actor: `dipo` (code), `assistant`, a role (`developer`, `reviewer`), `you`, or an outside agent (a builder session that pushed to the repository). Words a model wrote carry its label (principle 4).

### 6.19 Hand testing

- **Today.** `dipo test <id>` starts the product in a test box with a URL forwarded to the Mac and the test plan's manual steps; the checklist overlay records pass or fail per step; it waits up to 60 minutes with no progress output in the CLI.
- **Evidence.** The maintainer's main way of judging ("I review by testing mostly"); one combined test session per wave; screenshots sent to judge the TUI.
- **v3.** The Desk's second lane batches the stories of a wave into one **test session**: each story's steps in order, its URL, what the automated entries already proved, and the worker's pictures of the behaviour beside the step they show (decision 9.10). Pass, fail with one sentence, or skip per step; a fail goes to the worker as the developer's words. Starting a test box shows its steps and time (install, start, ready) instead of a silent wait.

### 6.20 Getting work started

- **Today.** READY TO SET on the Desk sends the developer to the Queue; `dipo ready` opens a backlog PR; a story set Ready waits until dipo has read that PR's merge; `dipo run --dry-run` lists possible skip reasons; the first reply to a start came after 122 seconds.
- **Evidence.** ~46 messages: "a lot of things in the refined lane but not ready. I dont know how I get them into ready. This has to be easier"; "581 backlog is merged right, why cant i start it".
- **v3.** A story that is not Ready shows on its page and on the Board which gate rule it fails, with the rule's own words and the fix, and `Y` sets it Ready from wherever it shows. Between Ready and running, the row says exactly what it waits on: the backlog PR with its number and state, a slot, a dependency, an overlap with a running story, the hold of 6.4. A start answers at once with what it is doing ("claiming the branch", "starting the box"), and the steps follow on the row.

### 6.21 The background: backlog PRs and the lane

- **Today.** A BACKGROUND list on the Floor (story PRs after their run, backlog PRs and tests) and a chip in the header; a pending backlog PR was the most common cause of "where is it now?".
- **v3.** Background work is not a list of its own: it shows where it belongs. A backlog PR is a step on the timeline of each story it carries ("waits in backlog PR #1046, checks running"), a value in the Board's waiting-on column, and a line in Health when the lane itself is stuck.

### 6.22 Roles and memory

- **Today.** A Roles room (key `6`, not in the rooms band) with each role's purpose, kind, model and effort tiers and instructions, and the office's rules from `.dipo/memory.md`, which `/memory` and the Retro also reach.
- **v3.** Both live under Plan, as the office's standing setup: the roster with each role's recent outcomes (computed as the Retro's are), and the rules with when each was added and why. A change is a proposal through the chat, as today.

### 6.23 Onboarding

- **Today.** Office init, the scan and its profile, and the PROFILE desk item; the first run in a new office opened with three warnings.
- **v3.** Out of scope here: M8 designs onboarding. v3 gives it two places to land: Health shows the office's profile and what is unconfirmed, and the first Desk card of a new office is the profile to confirm.

## 7. What the engine adds

The pages show facts dipo records today; most of v3 is reaching them. Every count, order, time and cause below is computed by the engine, so no client derives state (0009). Each is a contract change:

- an `attention` view: the Desk's three lanes, the one "for you" count, each ask's notification class, the held-for-you state, the tab-title line, and the first lane across offices;
- a `story.page` read: the story's own text and criteria, what proves each criterion, the timeline from the change log with backlog PRs and actors, history of parks, answers, top-ups, fix-round feedback, gates and tests, and cost per role;
- a `diagnosis` per stop, skip and refusal, from one fixed cause table, which the park detail, `--dry-run` and the chat's `why` tool all read;
- per-step times and the distance to each cap for live runs, and the stage durations for the grid;
- a `briefing` read from the change log since a time the client passes in;
- the away rules as data the gates read;
- a `health` view joining `daemon.status`, engine notices, boxes and machine load;
- the patterns of 6.6 and the Insights figures;
- the action registry as data;
- if decided: the plan-limit forecast, milestone forecasts and "next result due" (9.8);
- the web view, served by the daemon, reading only these views (9.2).

## 8. What stays

- Code drives; the engine computes every count, order, cause and recommendation that code can (0001).
- The TUI and the web view render; they never derive state (0009).
- Gates, review, CI and merge stay as 0002 has them; decision wording, protected paths and releases stay the developer's.
- The chat never acts on its own, and nothing is filed without the developer's yes (0024, 0026).
- Colour is never the only signal; every state has a glyph and a word; nothing the developer must judge is cut.

## 9. Decisions for the maintainer

Answered on 2026-12-29: the maintainer approved the design and asked to build it. 9.2 is replaced by a native SwiftUI Mac app that is a shell on the CLI (0030); 9.11 (the menu bar item) is in, as part of the one app, and 9.12 (the phone) stays out of the first cut; every other item takes its recommended answer. The TUI stays as it is until the app works.

| # | Decision | Recommended | Touches |
|---|---|---|---|
| 9.1 | **Names.** Keep Desk; one Board for Floor and Queue; Retro becomes Insights; add Shape, Plan and Health; Offices on `0` | Yes | 0009 |
| 9.2 | **The web view**: a token-guarded local port served by the daemon for pictures, diffs, previews and charts | Yes, after the terminal parts | 0006, 0009 |
| 9.3 | **Three Desk lanes** in place of today's desk order | Yes | 0020, 0009 |
| 9.4 | **Held for you**: hold new starts when the tests and reviews waiting on you pass a limit you set | On, at 3 | 0010, 0002 |
| 9.5 | **Away rules and night quiet**: which of 6.12's rules come first, and which hours hold banners | All three rules; 23:00 to 07:00 | 0002, 0020 |
| 9.6 | **Presence stays in the client**: the TUI keeps when you last looked, on disk, and the engine builds the briefing from a time it is given; later banners are joined by the daemon's one notifier on an interval, with no presence | Yes | 0009, 0001 |
| 9.7 | **Evidence and rework come back**: per criterion what proves it (tui-v2 and 0009 hid evidence labels), and rework in Insights (tui-v2 decision 26 dropped it) | Show what proves each criterion; rework later | 0009, tui-v2 decisions 26 and the evidence rule |
| 9.8 | **Estimates come back**: "next result due", the plan-limit forecast, milestone forecasts (tui-v2 decision 24 dropped `~HH:MM`) | Only the plan-limit forecast and "next result due", each marked as an estimate | tui-v2 decision 24 |
| 9.9 | **One diagnosis** replacing the park detail, `--dry-run`'s skip list and the `why` tool's own reasoning | Yes | 0020, 0025, 0001 |
| 9.10 | **Pictures of behaviour**: workers attach screenshots or recordings of what the criteria describe (a browser in the box), and a code check flags deleted, skipped or weakened tests before review | Yes, as two stories; the test check carries CLAUDE.md's guard criteria | 0008, 0021, 0002 |
| 9.11 | **The menu bar item**: a second small app beside the single binary | Not in the first cut; the tab title carries the count | 0004 |
| 9.12 | **The phone**: through the web view over a private network you set up, through Remote Control, or not in the first cut | Not in the first cut | 0006 |
| 9.13 | **Order of building** | The story page and the diagnosis first (needs 1, 9 and 10), then the Desk's lanes, the briefing and getting work started, then the Board, then Health, then the web view, then Shape once ADR 0029 is accepted | |
