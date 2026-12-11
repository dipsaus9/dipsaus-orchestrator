# 0028 The chat's memory of decisions and gaps

Status: accepted on 2026-12-07 from the maintainer's answers to its open questions (at the end). First written 2026-12-04 (spike DIPO-585) from spike S4 of `docs/research/2026-12-01-chat-assistant.md` (section 5, requirements H1 and F4) and the road to v0.1 (`docs/research/2026-12-03-road-to-v0.1.md`, section 2.4, the retro note). It builds on 0024 (the chat), 0025 (its read tools) and 0026 (command cards). Until its implementation stories land, the code and the other ADRs stand as they are: each thread starts from the base copy and the facts of its place, and nothing carries across threads except what is in the repository (0022, 0024).

## Decision in short

- The chat keeps **two things** across threads (section 1): the maintainer's **rules** (decisions that stand, such as "the code wins over a stale mock") and a **watch list** of gaps seen but not yet worth a story. The retro notes of M8 are a third source, read as they are and not copied.
- **Rules live in the repository**, in one file `.dipo/memory.md`, changed only through a reviewed backlog-lane PR. The **watch list lives in dipo's state database**, as ideas held in a new state `watching` (section 2). Neither is the only copy of a story fact: a watch item that becomes a story is a story on the backlog, and the item keeps only a link to it.
- The chat **writes nothing by itself** (section 3). It proposes a `memory` card for a rule and a command card for a watch item; the maintainer's yes sends it as the maintainer's own command (0024, 0026, J1).
- A thread gets memory **in its first message and by one more tool** on 0025's endpoint (section 4): the rules in full within a size, the watch list as its newest lines, and the rest by `memory`.
- The maintainer **sees, changes and removes** every entry with a key or a command, and a stale entry is shown as stale and never dropped by code (section 5).

## 1. What is kept

**Options.**

- A. Everything the thread says: a summary of each thread, carried forward. Large, and it repeats what 0022's planning record, the repository and the backlog already hold. A summary also drifts from what was decided.
- **B. Two kinds only, each one entry per line of fact (recommended).**
  - A **rule** is a decision the maintainer made that should hold in a later thread: one statement of at most 240 characters, the date it was decided, and optionally a path or an ADR number it rests on. Example: "The code wins over a stale mock; check the mock's date against the keys." A rule is not a decision record: a rule that changes a decision of `docs/decisions/` is a decision note for the maintainer (0014) and the decision file is changed by the maintainer's own approval (CLAUDE.md).
  - A **watch item** is a gap the chat saw that the maintainer chose not to file yet: a title, one line of evidence with its file and line, the dates it was seen, and the thread that first noted it.
- C. Only rules. Leaves F4 (a watch list that is visible and survives across threads) unmet.

**The retro note** of M8 (a short note per retro in the repository, `docs/research/2026-12-03-road-to-v0.1.md` section 2.4) is not copied into memory. A thread reads it from the base copy and through the git tools (0025, section 1.4). The first message names the newest note by path and date, and nothing else of it; the chat reads the note when the place is Retro or the maintainer asks for the last retro. A finding of a retro that the maintainer confirmed as a rule becomes a rule by the same card as any other.

**How the watch list differs from the tech-debt milestone.** Tech debt (0003) holds **stories**: each has criteria, a tier, a place on the backlog and can run. It replaced a not-now list that grew without a limit and held things nobody had to decide. The watch list holds what is **not yet a story**: one sighting, a doubt, a gap whose cost is unknown. It is therefore small and has a way out:

- at most 20 items; a 21st is refused until one is dropped or filed;
- an item seen three times (counted by code from the sightings the maintainer confirmed, section 3) is offered as a tech-debt story card by the chat, never filed by itself (F4: it files a gap only on a yes, or when the gap recurs);
- an item not seen for `memory.watchDays` (default 60) shows as stale (section 5).

It is also not an idea in the old sense: an incoming idea is audited by code and a session before it reaches the maintainer (0022, section 3). A watch item is the maintainer's own "not yet", so it skips the audit while it is `watching`; when it is offered as a story it goes through the audit like any idea.

## 2. Where it lives

**Options.**

- A. Local state only (0007). One place, quick to write, no PR. But the rules are the maintainer's decisions and are lost with the machine or a re-clone, and a second machine or clone starts empty. 0007 says a local copy of a story fact is never the only copy; a rule is not a story fact, but losing one defeats H1.
- B. The repository only, both kinds, in `.dipo/memory.md`. Survives a re-clone and is reviewed. But a sighting of a watch item would need a backlog PR each time, and recurrence would be churn in the history: the file would change for every "seen again".
- **C. Rules in the repository, the watch list in the database (recommended).**
  - Rules change rarely and are the maintainer's word: a reviewed file, next to `.dipo/planning.md` (preferences, 0022) and the roles, travels with the repository and is read from the base copy. A thread cannot read a rule that is not on the base, which is the right meaning of "decided".
  - The watch list changes often and is the chat's working state: it belongs in the office's local state (0007), keyed by office, written by the daemon alone. It reuses the `ideas` records (0007, group Ideas) with a new state `watching` and two more fields, the sighting dates and the story it became: one mechanism for "a thing noticed that is not yet a story". A lost database loses a few `watching` items, and nothing a story needs.
  - The retention rule keeps every idea (0007, section 8); a `watching` item is kept until dropped or filed, and the 20 limit bounds it.
- D. Both kinds in both places, one a mirror of the other. Two sources of truth and a reconcile rule for a thing that is not a story fact: more mechanism than the goal needs.

**The file.** `.dipo/memory.md` is Markdown with one rule per line (`- <text> (<date>)`, with an optional `[path]` or `[ADR n]`), at most 40 rules. A malformed line is shown in the Roles room's way (the roster's load problems, 0022) and skipped by the first message with a notice. Code validates it, as it validates a role file (0017).

## 3. What the chat may write

The chat never writes dipo's state except through a command the maintainer confirms or a reviewed PR (J1, 0025 section 6). That holds here; nothing in this ADR gives the chat a write tool.

**Options.**

- A. The chat appends to memory by itself and shows what it kept. Quick, but a wrong rule would apply in every later thread before anyone saw it, and it breaks J1.
- **B. Every write is a card the maintainer confirms (recommended).**
  - A **rule**: a `memory` proposal, a new kind beside the story and role proposals (0022). It carries `add`, `edit` or `remove`, the rule's text and one line of why. A confirm is filed by the planning lane (0010) as a PR that changes `.dipo/memory.md` only; it needs no Ready gate. It is reviewed as any backlog PR; the rule applies in threads once the PR has merged.
  - A **watch item**: `dipo watchlist add`, `dipo watchlist seen`, `dipo watchlist drop` and `dipo watchlist file` are commands of the command set, each a line form in 0026's table of command cards. The card carries the exact line; the maintainer's yes runs it as their own command. `watchlist file` turns the item into a story proposal that goes through 0022's confirm, and marks the item with the story it became.
- C. A free write for the watch list only (a note is low risk). It would be the one write the chat makes alone, which the maintainer would have to learn as an exception.

Without asking, the chat may **offer**: a card in its answer, the moment it applies a rule it was not told in this thread, or notes a gap. It may say that it applied a rule and which. It may not write.

## 4. How it reaches a thread

**Options.**

- A. In the first message only. The chat sees it at once and spends no call, but a long memory costs input every thread and a change during a thread is missed.
- B. By a tool only. Small first message, but the chat must know to ask; a rule it never looked up is a rule it did not apply, and H1's check is exactly that.
- **C. Both (recommended).**
  - **The first message** gets a `memory` section before the facts of the place. It holds the rules in full when they fit in 4,000 characters, otherwise the newest rules that fit with a marker that names the tool; and the 10 newest watch items, one line each of at most 160 characters with its sightings and age. The path and date of the newest retro note are left out until M8 defines where retro notes live; the story that adds them adds that line (DIPO-601). The section is part of the first message, so it is not in L1 and L2, whose hash holds no dates or counts (0014, caching).
  - **A tool `memory`** on 0025's endpoint: input `kind` (`rules`, `watch` or `all`, default `all`) and, for `watch`, an optional `state` (`watching`, `stale`, `filed`); it returns every entry, cut and scrubbed like any result (0025, sections 7 and 8). It reads the base copy for rules, the query-only connection for the watch list, so it reads what a card changed in this thread once the PR has merged.
  - The section's size is at most about 6,000 characters in all. The planning prompt's L1 says: standing rules apply; name the rule when one decides an answer; a rule that conflicts with the code or an ADR is a finding, not an order, and the chat says so and offers the card to change it.

## 5. Show, change, remove and go stale

- **Show.** `/memory` in the chat lists the rules and the watch list. The Roles room shows the rules as it shows `.dipo/planning.md`, and the Retro room shows the watch list with its sightings. The Desk shows a stale or malformed entry in its notices.
- **Change and remove.** A rule is edited by hand in the file (as `.dipo/planning.md` is) or by a `memory` card; a watch item by its key in its room or by `dipo watchlist`. The maintainer decides every change.
- **Stale.** By code, from facts it knows:
  - a rule whose named path no longer exists or whose ADR is gone, or that was decided more than `memory.ruleDays` (default 180) ago, is shown as `check`;
  - a watch item not seen for `memory.watchDays` (60) is shown as `stale`;
  - the chat offers to drop or renew a stale entry at the next retro and when the place is Retro, as a card. Code never drops or rewrites an entry by itself.
- **Limits.** Rules at most 40 and watch items at most 20, so memory cannot grow into the first message's whole budget.

## 6. What changes in the other decisions

None of these files changes in the story that writes this ADR. They change in the implementation stories, written after the maintainer accepts 0028. The lines are those on the base of 2026-12-04.

- **0022** (`docs/decisions/0022-planning-sessions.md`):
  - line 12 ("What it knows"): adds the rules, the newest watch items and the newest retro note's path, given as text, and the tool `memory`;
  - line 13 ("How it works with the maintainer"): says that the office file `.dipo/memory.md` holds standing rules, beside `.dipo/planning.md`'s preferences, and that a rule applies until the maintainer changes it;
  - line 18 ("Threads"): a thread's end loses no rule or watch item;
  - section 2 (lines 21 to 30): a `memory` proposal is a new kind, filed through the planning lane with no Ready gate;
  - section 3 (lines 32 to 42): an idea may be held `watching` without an audit until it is offered as a story;
  - section 4 (line 44, Retro): the retro's note and the watch list are shown there.
- **0024** (`docs/decisions/0024-office-chat.md`):
  - line 7 (Decision in short): the chat has a memory, one more sentence;
  - section 2 (lines 26 to 33): the chat's commands gain `/memory`;
  - section 3 (lines 35 to 52): the facts for the place gain the memory section; line 52 ("Preferences are not written by the chat") covers rules too, by card only;
  - section 4 (lines 54 to 70): the action cards gain the `memory` card and the `watch` command lines (with 0026's table); line 70 ("Nothing else acts") is unchanged in meaning;
  - the Replaced list: one line that nothing carried across threads except the repository.
- **0007** (`docs/decisions/0007-state-database.md`):
  - line 66 (the Ideas row): a held idea may be `watching`, with its sighting dates, the story it became and the 20 limit;
  - section 8 (lines 99 to 106, retention): a `watching` item is kept until dropped or filed;
  - section 6's table (lines 86 to 93): no new row, because a watch item is not a story fact.
- **0014** (`docs/decisions/0014-worker-prompt-assembly.md`):
  - line 14 (L1 row) and the planning prompt's L1: the rule on applying standing rules, and that a conflict is a finding;
  - line 22 (golden files): the rendered planning L1 changes, and a sample first message with its memory section is a golden file;
  - line 96 (caching): the memory section is in the first message, not in L1 or L2.
- **0025** (`docs/decisions/0025-chat-dipo-tools.md`):
  - line 8 and the table of section 1.1 (lines 28 to 42): one more read tool, `memory`, and the count of tools in `PLANNING_DIPO_TOOLS` (line 195, now 21) goes up by one;
  - section 1.5 and section 8: its result is cut like the others;
  - section 10 (line 271 on): the lines of this list change as above.

Also by name, with their lines found when the stories are written: 0010 (the planning lane files a change to `.dipo/memory.md`), 0016 (whether a PR that changes only `.dipo/memory.md` and the backlog takes the light path) and 0017 (the file and its two settings, `memory.ruleDays` and `memory.watchDays`).

## The maintainer's answers (2026-12-07)

- The rules live in the repository, in `.dipo/memory.md` (option C of section 2); the watch list lives in the state database.
- The watch list holds at most 20 items, offers a tech-debt story card after three sightings and shows an item as stale after 60 days, as section 1 says.
- A `memory` card needs no Ready step: the reviewed backlog-lane PR is enough.

## Replaced

The implementation stories replace the rule that nothing carries across threads except the repository, in the PR that changes the code. The rules file and the `memory` card landed with DIPO-599 (2026-12-07) and the watch list with its four commands with DIPO-600 (2026-12-08), and the first message's memory section and the `memory` tool with DIPO-601 (2026-12-10); `/memory`, the Roles and Retro views and the Desk's notices landed with DIPO-602 (2026-12-11).

- The watch list's commands named `dipo watch add`, `seen`, `drop` and `file` (2026-12-04). Replaced by `dipo watchlist` (2026-12-07, DIPO-600), because `dipo watch [<id>]` already follows a story's run; `dipo watch` is unchanged.
- The path and date of the newest retro note in the first message's memory section (2026-12-04). Left out of the section (2026-12-10, DIPO-601), because M8 has not defined where retro notes live; the M8 retro-note story adds that line.
