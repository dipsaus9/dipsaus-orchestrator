# dipo v3: spec

Status: direction, for the maintainer's decisions (section 9). Written 2026-12-29 from three studies of the same day (`research.md`): an inventory of every user-facing feature on `main` (31a002789), research on agent orchestration tools and on supervising automation, and the maintainer's own use of dipo from October to December. It does not keep today's rooms because they exist: each feature is taken apart and rebuilt from what a developer who runs dipo needs to see.

## 1. The problem in one sentence

The maintainer, 2026-12-29: "The biggest downside is keeping the overview. As a human we suddenly get the hardest questions back at a very fast pace, which makes it very hard to make choices."

dipo already does the work. What it does not do yet is protect the one scarce thing in the office: the developer's attention. Today:

- To answer one "Status?", the Claude session that drove dipo joined six sources: `dipo desk`, `dipo daemon status` and `logs`, `gh pr view` and `checks`, `ps` and dipo's database through `sqlite3`. Between November and December it ran `gh pr view` 371 times, `ps` 282 times, `dipo desk` 269 times and `sqlite3` 184 times. No dipo screen held the answer.
- The most asked question was why something stopped (about 70 messages, 80 parks in five weeks), and dipo's own answer was often a list of possible causes, or the wrong one.
- A developer cannot read a story in dipo: no read carries its description, criteria or test plan (inventory, finding 1).
- "What needs me" is counted in four places that can disagree, and the TUI opens on the Floor, not on what needs you.
- When the work did not fit dipo's shape (a talk's slides, built by trying and judging), or time was short, the maintainer left dipo for a plain Claude Code session.

## 2. The idea: the pass

The maintainer's own analogy, from the talk: a kitchen with temp cooks and a head chef who tastes, and the trouble starts at 300 dishes. In a real kitchen the head chef does not cook and does not watch every pan. They stand at **the pass**, the counter where every plate stops before it goes out. Tickets come in on a rail, the cooks work, and a plate reaches the chef only when it is ready to judge. The chef calls out what to fire next and sends a plate back with one sentence. When the kitchen runs well, the pass is quiet.

dipo v3 is that counter. The developer is at the pass, dipo runs the kitchen, and the design decides what reaches the counter, when, and in what form. The office words stay where they work (offices, roles, the Desk); the pass is the guiding image, not a new vocabulary.

## 3. Principles

Each principle names its evidence (E: the maintainer's use, X: external research, I: the inventory; see `research.md`).

1. **Attention is the budget that matters.** dipo spends the developer's minutes the way it spends tokens: on purpose, counted and capped. It starts fewer stories when more reviews already wait than the developer can take (X: review, not agent count, is the bottleneck; four agents done in 25 minutes, review took three hours).
2. **Quiet when normal, loud only on a deviation.** A story that is on track takes one dim line. Only what deviates gets colour and a place on the counter. One key shows the full state on demand (X: dark cockpit, calm technology, vigilance; E: "Status?" asked 25 times because nothing said "all is well").
3. **One question at a time, complete, at a good moment.** Every ask says what it is, why it matters, the cause, the options with their effect, one recommendation, the exact action, and what happens next. Non-urgent asks wait for a break or a maximum delay; only what blocks a lane interrupts (E: "explain it in full instead of A or B", 66 one-word answers when a proposal was clear; X: bounded deferral, interruptions at task boundaries).
4. **Facts by code; words by a model, labelled.** Every status line is computed from records. A worker's or the assistant's own words appear only as "the worker says" or "the assistant thinks" (X: model-written status as an anti-pattern; E: 63% of done reports carry a deviation).
5. **One true cause.** A stop shows one cause with its evidence and how sure dipo is, never a list of possibilities. If dipo does not know, it says so and says what it checked (E: `--dry-run` listed four causes and the real one was none of them; "budget parks as ambiguous-spec").
6. **Show, don't claim.** "Done" carries proof per criterion, and behaviour carries a picture: a screenshot, a terminal recording, a live preview. The developer tests behaviour and does not review code, so dipo brings the behaviour to the developer (E: "I review by testing mostly"; X: Cursor's artifacts, Codex's citations, test tampering).
7. **Everything has one home.** Every story, run, idea and gate has one page, and every mention anywhere opens that page with the same key. A bare number is enough: `535` (E: 15% of messages name a story by number; I: Enter does something different in each room).
8. **Hand off, and take back.** The developer leaves with a scoped mandate and comes back to a briefing, not to 40 loose questions (E: 18 dated permission grants, "40 questions in the morning").
9. **dipo answers for itself.** Its own health, build, update, boxes and the machine's load are a place, in plain words, with the fix (E: about 42 messages about the daemon, updates and restarts).
10. **One model, the best surface per job.** The same records and commands reach the terminal, a local web view, the notification centre and the phone. The terminal is for overview and steering; pictures, diffs and previews go where they can be seen (the maintainer's answer of 2026-12-29: every form is open).

## 4. Surfaces

| Surface | What it is for | Never |
|---|---|---|
| **Terminal (TUI)** | The counter: overview, decisions, steering, the chat. Keyboard first. | A place where only the TUI can act: every action is a contract command the CLI has too |
| **Local web view** (`dipo open`, served by the daemon on `127.0.0.1` with a per-session token) | What a terminal draws badly: the story page with a real diff viewer, screenshots and recordings, a tryout's live preview, charts in Insights, the spec draft | A second engine. It reads the same views and sends the same commands |
| **Peripheral signals** | The terminal tab title (`2 for you · dipo`), a menu bar item with the count and the next decision, silent banners by urgency class | Sound, a banner for routine progress, an action button that spends or merges |
| **Phone** (later, through the web view over a private network the developer sets up) | The Desk only: read a decision, answer it, read the briefing | Anything a phone screen cannot show whole |
| **CLI** | Scripts, the agent sessions that drive dipo, and every action of the TUI with the same name | A different vocabulary from the TUI |

## 5. The map

```
 dipo / dipsaus-orchestrator                 ▲ 2 for you · 3 running · 1 held · $4.10 today · plan ok until Thu
 1 Desk 2   2 Board 7   3 Shape   4 Plan   5 Insights   6 Health ●   ·  chat ⇥  ·  535 ⏎ jumps to a story
```

| Key | Place | Answers |
|---|---|---|
| `1` | **Desk** | What waits on me, in what order, and what do I say? |
| `2` | **Board** | What is the kitchen doing, and what is off? (today's Floor and Queue in one) |
| `3` | **Shape** | What are we working out before it becomes a story? (ADR 0029) |
| `4` | **Plan** | How far are we, and what is left to the next goal? |
| `5` | **Insights** | Where did time and money go, and what should change? (today's Retro) |
| `6` | **Health** | Is dipo itself well, and is the machine coping? |
| `⏎` on any id, or a typed number | **Story page** | Everything about one story, from idea to merge |
| `⇥` | **Chat** | Ask, explain, plan, steer; present in every place |
| `O` | **Offices** | Every office at a glance |

The TUI opens on the Desk when anything waits, on the Board otherwise, and on the **Briefing** when the developer has been away (section 6.11).

## 6. Every feature, rebuilt

Each feature: **today** (from the inventory), **what the evidence says**, **v3**.

### 6.1 The pulse (header)

- **Today.** `dipo / office`, `! N for you`, background chip, daemon chip, spend, clock. The count disagrees with the Desk's in some cases; usage-limit alerts never show in the TUI.
- **Evidence.** "Status?" 25 times; cost asked about 5 times, but the plan limit stopped work several times without warning.
- **v3.** One line, computed by the engine, the same text in the tab title, the menu bar and the phone: what waits on you, what runs, what is held and why, spend today, and a **forecast** of the plan limit ("plan ok until Thu", amber when it will run out before the Ready work is done). `+N elsewhere` names other offices. There is one count of "for you", defined once in the engine (section 7).

### 6.2 The Desk: the counter

- **Today.** A list of desk items of 20 kinds, ten of which share one glyph, with a preview. Some kinds offer commands no key sends. The Since band is lost after a restart. Ghost MERGE items once lingered for a month. macOS banners fire for every kind.
- **Evidence.** The desk is the most-used dipo read (269 command lines) and the maintainer wants it fixed, not replaced. The 4-hour unseen merge gate, the idle overnight lane, "I keep getting these prompts but talk-1 is already merged".
- **v3.** Three lanes, ordered by the engine:
  1. **Blocking now**: something that stops a lane or wastes a slot (a parked story holding a box, a merge gate with green checks, a question a running worker waits on). These may interrupt.
  2. **Ready for you**: plates at the pass: a story to test, a decision with a deadline. Batched: "3 stories are ready to test together, about 20 minutes" (the maintainer's own way: one hand-test session per wave).
  3. **When you have a moment**: proposals, ideas, insights, rule changes. Never interrupts; folded when lane 1 is not empty.

  Every item is a **decision card** (section 6.3). An item that is no longer true is gone within one poll; the engine re-checks an item against GitHub and git before it shows it, and a card that cannot be acted on is a bug the engine reports, not a row. The Desk ends with a line that tells the developer they are done: "Nothing else needs you. Next result due: DIPO-641 review, about 14:20."

### 6.3 The decision card

- **Today.** A preview per kind with key hints; the chat's cards replace the chat input; the answer path once failed in the TUI and worked in the CLI.
- **Evidence.** What worked best in three months: one recommendation, the exact command with the note written out, and what dipo does next. "Do that" followed.
- **v3.** One shape for every ask, in every surface:

```
 MERGE DIPO-641 · blocks nothing · since 09:12
 Decide in ADR 0029 how the assistant shapes a spec with helper agents
 Why you: it adds a decision record, and the merge gate leaves decision wording to you.
 Proof   review approved, round 2 · CI 14/14 green · changes 2 files, +533
 Choose  ▸ a  Approve    merges now; the ADR lands as proposed, its 11 questions come to you next
           r  Send back  with one sentence; the worker gets it as your words
           ?  Ask the chat about it first (the card stays)
 dipo recommends a: the review found nothing, and approving decides only the wording.
```

  The recommendation is computed where code can (the review passed, the checks are green) and labelled "the assistant thinks" where a model wrote it. Free text is always possible. Asking about a card never removes it.

### 6.4 The Board: the kitchen

- **Today.** The Floor (running stories, background, up next) and the Queue (Ready, waiting, plan) are two rooms; Enter opens a run on one and nothing on the other for a story that never ran; "phase setup" with no step, time or output.
- **Evidence.** "I started talk 7 but I cant see what is happening"; "If a process is running I want to be able to view what is happening"; ~46 messages about getting from Refined to Ready to running.
- **v3.** One board, rows are stories, columns are stages, read left to right:

```
            SHAPE   READY   BUILD          REVIEW      CI        MERGE     waiting on
 DIPO-642           ·       ▸ install 2:10                                 —
 DIPO-643           ·       ▸ loop 2 · 38%                                 —
 DIPO-641                                  ✓ round 2   ✓ 14/14   ▲ you     you, since 09:12
 TALK-12            ▲ gate R12 fails: no test plan                         you (when you have a moment)
 DIPO-644           ● next · starts when a slot frees (1 held: 2 reviews already wait on you)
```

  Quiet rows are dim; a deviation is amber with its one cause. Every cell is a fact: the setup step and its time, the loop and budget share, the review round, the CI attempt. **Waiting on** is a column of its own, always filled for a row that does not move: you, CI, the reviewer, main, the budget reset, a slot. The capacity line says why starts are held, including "held for you": when the reviews that wait on the developer pass a threshold the developer sets, dipo stops starting new work (principle 1).

  `Space` peeks at a row: the current step, the last meaningful output lines, how close the run is to each of its caps (turns, minutes, tokens), and the steer box. `⏎` opens the story page. `g` toggles the **grid**: the same stages for the last 20 stories, cells coloured by duration, so a stage that is always slow shows itself (X: Airflow's grid).

### 6.5 The story page

- **Today.** A story reader (Story, Criteria, Reviews, Runs, Diff tabs) that cannot show the story's own text, a Run room for the live run, and facts scattered over chat tools: parks, answers, gate history, CI attempts, per-role cost.
- **Evidence.** Need 10, "trace one item through its life" (~22 messages): "you just proposed an idea that I accepted, where is it now?"; need 1, why it stopped; need 9, proof.
- **v3.** One page per story, in the TUI and, richer, in the web view:

```
 DIPO-641  Decide in ADR 0029 how the assistant shapes a spec …        tier L · m-7 · role developer
 idea 12-21 ─ filed 12-23 ─ ready 12-23 ─ build 09:02 ─ review ✓ 09:12 ─ CI ✓ ─ ▲ merge gate (you)
 NOW      waiting on you since 09:12 · the next step is yours (Desk)
 STORY    We need to decide how the assistant shapes a spec … so that …
 CRITERIA ✓ proven   1  0029 written, status proposed, each question answered     review round 2, §2–§7
          ✓ proven   2  lists the lines that would change                         review round 2, §11
          ◐ claimed  3  probes for each claim about a box                         the worker says; not run
 PROOF    review round 2 approved (opus, $0.41) · CI 14/14 · no tests changed
 CHANGES  2 files · +533 −0 · by criterion ▸   commits per part ▸   diff ▸ (web view: d)
 HISTORY  round 1 blocked: 2 findings (fixed) · no parks · no questions
 COST     $3.11: developer $2.70 · reviewer $0.41 · 338k tokens of 2.0M
 WHO      filed by the assistant on your confirm · built by role developer · gate by you
```

  The timeline is the story's whole life, idea included, with who did each step (dipo's code, the assistant, a worker role, you, a builder). Criteria carry an evidence state: **proven** (a test, a CI job, a reviewer finding with a place), **claimed** (only the worker's word), **unproven**. A code check flags tests that were deleted, skipped or weakened before the reviewer runs (X: test tampering). History holds every past park with its resume note, every answered question with its answer, every top-up, every fix round with what dipo sent the worker and from which source (verify, CI, review, conflict). All of it is recorded today; v3 shows it.

### 6.6 Why it stopped: the diagnosis

- **Today.** A park reason (eight kinds) with a detail line, a list of skip reasons in `--dry-run`, and the chat's `why` tool.
- **Evidence.** The biggest need (~70 messages). "Again 535" eight times in one morning; "every blocked report becomes ambiguous-spec"; "the desk said only `bun install exited 1`" when a certificate had expired.
- **v3.** Every stop, skip and refusal becomes one **diagnosis** on the story page and on its Desk card:

```
 STOPPED  DIPO-535 · parked 3rd time today · same cause as 08:40 and 09:15
 Cause    the box's copy of the backlog froze at the run's start (checked: box view sha
          older than the base by 4 commits; the stories it asks about exist on main)
 Shape    retry loop: the same question 3 times, no new evidence
 Tried    resume with note (08:40), resume with note (09:15)
 Do       ▸ a  stop retrying and file a dipo bug with this evidence (recommended)
            r  resume once more with the base refreshed
```

  The cause is the first rule that matches in a fixed table of causes, each with its evidence, ordered so a specific cause wins over a generic one. When no rule matches, the card says "cause unknown" and lists what dipo checked, and the assistant may add a labelled guess. A **shape** names the pattern from the run's own numbers: stuck alone (high spend, no questions), underspecified (many questions, little spend), retry loop (the same failure again), environment (a box or install step failed), budget (it ran out while making progress) (X: Devin's session insights). A third stop with the same cause is never offered as "resume" first.

### 6.7 Live work: peek, steer, stream

- **Today.** The Run room's stream with folded thoughts, a steer prompt whose sent line is lost on restart, the prompt tab (opt-in), no turn or minute caps shown.
- **Evidence.** Wanting to see what is happening; the steer and answer paths that failed in the TUI.
- **v3.** Peek first, stream second. A steer is queued and delivered at the worker's next tool boundary, and the page shows it as `pending → delivered → acted on`, kept after a restart. The stream is behind `s`, with times per line and a filter for tool calls, errors and verify output. Caps show as distance ("27 of 60 minutes, 41% of budget").

### 6.8 Shape: the studio

- **Today.** Not built; ADR 0029 is proposed.
- **Evidence.** The talk built outside dipo: about 80 remarks on a live deck; "first defining real specs together".
- **v3.** The shape page, best in the web view: the **spec draft** on the left (goal, decisions with why, approved and rejected versions, facts, sources), the **helpers** on the right (researcher findings, the tryout's live preview with its round log, the tester's failures with steps), and a **readiness** line computed by code (criteria with evidence, unknowns, references, overlaps, similar past stories and how they went). Remarks typed at the preview go to the tryout as the developer's words (ADR 0029). "Write stories from this spec" ends the shape. A tryout's previews stay as the proof a promoted story starts from.

### 6.9 Plan

- **Today.** The Queue's plan view (milestones with counts).
- **Evidence.** "How is m6 going?", "How many stories until that stage?" (~16).
- **v3.** Milestones as progress bars with what is left, what blocks, and a forecast from the office's own lead times ("at the last 30 days' pace, m-7 closes around 9 Jan"), labelled as an estimate. The road to the next goal the developer set (v0.1) as one line of milestones. Dependencies as a small graph for the selected milestone.

### 6.10 Insights (today's Retro)

- **Today.** Headline, by tier, by type, park bars, origins. The engine computes rework, rejected ideas and per-stage counts that are never drawn.
- **Evidence.** dipo's chat reasoned well over retro data (T8); "How often does a story get parked due to budget caps? How would we avoid this?"
- **v3.** Measure, don't feel. Lead time per story and where it went (stage grid), the developer's own minutes (answers, tests, reviews) next to the agents', review rounds and their causes, cost per role and per model, the failure shapes of 6.6, rework. Each insight that suggests a change becomes a card in the Desk's third lane ("budget parks on tier M doubled this month; raise M to 1.5M?").

### 6.11 The briefing

- **Today.** The Since band (counts and lines), lost after a TUI restart; the ticker keeps only recent events in memory.
- **Evidence.** "So I'm back. Do you know what was the last status?" (~11 catch-up questions); "I wake up in the morning with 40 questions".
- **v3.** When the developer returns after a set idle time, the TUI opens on a briefing, also sent to the phone if they want: what merged (with proof), what stopped and why (diagnoses grouped by cause), what dipo did under the mandate, what was spent, and the decisions waiting, **grouped and ordered** with one suggested path through them ("3 answers about the same ADR, 2 tests of one wave, 1 merge"). Forty questions become six groups. The briefing is built from the change log, so it survives restarts.

### 6.12 Away mode: the mandate

- **Today.** Not in dipo: the maintainer gives a Claude session dated permissions in chat ("you are allowed to merge", "approve ADR wording yourself", "file what I mention").
- **Evidence.** About 18 grants; "You continue dipo … When I get back I want it fixed."
- **v3.** `dipo away until 18:00` with a mandate chosen from fixed grants (merge stories that pass review and CI of tier S, approve decision-record wording, resume a park whose cause is a host failure, file the gaps it sees, never releases). The pulse shows `away · mandate S-merge, gaps` while it holds. Everything done under the mandate is marked in the timeline and listed in the briefing. Night hours are quiet by default: asks that are not blocking wait for the morning.

### 6.13 Health: dipo itself

- **Today.** `dipo daemon status` (CLI only), the loading screens, UPDATE DIPO on the Desk; engine notices the TUI ignores; the restart after an update that left the daemon stopped.
- **Evidence.** ~42 messages: "It looks like dipo crashed?", "By opening dipo there are already 3 warnings?", "My PC got super slow".
- **v3.** A place with five parts, each a sentence and a fix: the daemon (up, recovering, its build against main, an update ready), the offices (loaded, scan state), the boxes (running, their CPU and memory), the machine (load, free memory, how many more boxes fit), and the outside (GitHub reachable, the plan limit, the proxy and Safe-Chain). A self-check (`dipo doctor`) runs the same checks from the CLI. The `6 Health ●` mark in the map turns amber only on a problem.

### 6.14 The chat: the conductor

- **Today.** Rich (threads, cards, tools, memory, rewind) but reached mostly in full screen, where the footer and palette are gone; a pending card replaces the input; the composer cannot move its cursor.
- **Evidence.** ~22 messages to make it behave like Claude Code (Enter, scroll, copy, folded tool output, visible thinking, context); it reasons well; its gaps are reach.
- **v3.** Present in every place as a panel the developer opens with `⇥`, aware of the focused item. It explains, diagnoses with the same tools the pages use, plans and shapes, and runs **plays**: named sequences such as "ship what is Ready", "drain the reviews", "shape this idea", which it shows as their commands before they run (X: playbook delegation). Its actions are always cards (principle 3). The composer is a real editor. Asking about a card never hides it.

### 6.15 Actions, keys and the palette

- **Today.** Handlers in about a dozen files; the footer, `?` overlay and palette miss working keys and show wrong ones; `n` has five meanings; the "capitals spend" rule does not hold.
- **v3.** One action registry, from which the footer, the `?` overlay, the palette, the CLI help and the web view's buttons are all generated. Each action has one name used everywhere (`approve`, `send back`, `resume`, `steer`, `test`, `shape`). Keys: digits move between places, lowercase acts on the focused item, capitals spend or destroy, `⏎` opens, `Space` peeks, `⇥` opens the chat, `?` shows only this place's keys, `:` searches actions, and a typed number jumps to a story.

### 6.16 Notifications

- **Today.** A banner for every desk kind, no setting per kind, no click action.
- **Evidence.** Silent banners only, for input needed and for notable actions; "I didn't see a notification but also didn't check".
- **v3.** Two classes: **now** (blocking, the Desk's first lane) and **later** (everything else, delivered when the developer is at a break: they finished an answer, switched place, or a maximum delay passed; or only in the briefing). Silent by default. A banner opens the card it is about. The tab title and the menu bar carry the count without any banner.

### 6.17 Offices

- **Today.** An Offices view with spend and waits per office; switching was slow once and buggy once.
- **v3.** The pulse line of every office in one list, with what waits in each, and the Desk's first lane across all offices in one place ("2 for you here, 1 in talk"). Switching keeps each office's place.

### 6.18 Who did this

- **Today.** Not shown; "Is dipo doing this or is this yours?"
- **v3.** Every timeline step, card and line carries its actor: `dipo` (code), `assistant`, a role (`developer`, `reviewer`), `you`, or an outside agent (a builder session). Words a model wrote carry its label (principle 4).

## 7. What the engine adds

The pages show facts dipo records today; most of v3 is reaching them. The additions, each a contract change: one `attention` view (the Desk's three lanes, the pulse count, the urgency class of each item, the held-for-you state); a `story.page` read (the story's own text, criteria with evidence state, the timeline from the change log, history of parks, answers, top-ups, fix-round feedback, gates and tests, cost per role); a `diagnosis` per stop from a fixed cause table; per-step times and caps distance for live runs; a `briefing` read from the change log; the `away` mandate as grants the gates read; a `health` view joining `daemon.status`, notices, boxes and machine load; the action registry as data; and the web view, served by the daemon, reading only these views.

## 8. What stays

- Code drives; the engine computes every count, order, cause and recommendation that code can (0001).
- The TUI and the web view render; they never derive state (0009).
- Gates, review, CI and merge stay as they are; v3 changes what the developer sees and how fast they can act, not who decides.
- The chat never acts on its own (0024, 0026).
- Colour is never the only signal; every state has a glyph and a word; nothing the developer must judge is cut.

## 9. Decisions for the maintainer

1. **Names.** Keep Desk; replace Floor and Queue by one Board; Retro becomes Insights; add Shape, Plan, Health as places. Or keep today's names and change only what they show.
2. **The web view.** A local web view served by the daemon for the story page, diffs, pictures, previews and charts. It widens what the daemon serves (a token-guarded local port), so it touches 0006 and 0009.
3. **Held for you.** dipo holds new starts when the reviews and tests that wait on you pass a threshold you set. Default off, or on at 3?
4. **Away mode.** A mandate made of fixed grants, which gates read, replacing permissions given in a chat. Which grants belong in the first set?
5. **Night quiet.** Non-blocking asks wait until morning by default. Which hours?
6. **The phone.** Through the web view over a private network you set up, or through Remote Control, or not in the first cut?
7. **Order.** Recommended: first the story page and the diagnosis (needs 1, 9 and 10, about 110 messages of evidence), then the Desk's lanes and the briefing, then the Board, then Health, then the web view, then Shape (after ADR 0029 is accepted).
