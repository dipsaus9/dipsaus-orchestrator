---
id: DIPO-600
title: >-
  A watch list keeps gaps I chose not to file yet; dipo watchlist adds, sees,
  drops and files them
status: Done
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-09 09:09'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-595
references:
  - docs/decisions/0028-chat-memory.md
  - docs/decisions/0007-state-database.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0026-assistant-role.md
  - packages/engine/src/db/migrations/0003-ideas.ts
  - packages/contract/src/ideas.ts
  - packages/engine/src/records/ideas.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/cli/src/watch-command.ts
  - packages/cli/src/ideas-command.ts
  - packages/cli/src/index.ts
modified_files:
  - docs/decisions/0007-state-database.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0028-chat-memory.md
  - packages/cli/src/ideas-command.test.ts
  - packages/cli/src/ideas-command.ts
  - packages/cli/src/index.ts
  - packages/cli/src/watch-command.test.ts
  - packages/cli/src/watchlist-command.test.ts
  - packages/cli/src/watchlist-command.ts
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/ideas.ts
  - packages/contract/src/office.ts
  - packages/contract/src/work.test.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/db/migrations/0027-watching-ideas.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/records/ideas.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/idea-audits.ts
  - packages/engine/src/run/watchlist.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/db/watching-ideas-migration.test.ts
  - packages/engine/test/run/chat-cards.test.ts
  - packages/engine/test/run/watchlist.test.ts
priority: high
type: feature
ordinal: 557000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a small watch list of gaps the chat saw that I chose not to file yet, each with its sightings, so that a recurring gap becomes a story when it has earned one and nothing I noticed is lost between threads.

Why (2026-12-07, maintainer): the second part of ADR 0028 (accepted 2026-12-07). The maintainer answered that the watch list lives in the state database, holds at most 20 items and offers a tech-debt story card after three sightings.

Change, as 0028 sections 1, 2, 3 and 6 say:

- A migration rebuilds the `ideas` table (`packages/engine/src/db/migrations/0003-ideas.ts`) to admit a new state `watching` with two more fields: the sighting dates and the story it became. A watch item keeps its title, one line of evidence with its file and line, and the thread that first noted it. `IDEA_STATES` in `packages/contract/src/ideas.ts` gains `watching`. A `watching` item skips the audit (0022 section 3).
- Commands of the command set (contract, engine, CLI): `dipo watchlist add "<title>" --evidence "<file:line> <text>"`, `dipo watchlist seen <id>`, `dipo watchlist drop <id>` and `dipo watchlist file <id>`. `add` refuses a 21st `watching` item and names the limit and the two ways out (drop or file). `seen` adds today's sighting. `drop` removes the item. `file` moves the item to `held`, so it goes through the audit like any idea and on to 0022's confirm, and once the story is filed the item records the story it became.
- The command is `dipo watchlist`, not 0028's `dipo watch`: `dipo watch [<id>]` already follows a story's run (`packages/cli/src/watch-command.ts`), and the maintainer chose the name on 2026-12-07. 0028's lines that name `dipo watch add`, `dipo watch seen`, `dipo watch drop` and `dipo watch file`, and the line that changes a watch item `by dipo watch`, are reworded to `dipo watchlist`, with a line in its Replaced list. `dipo watch` is unchanged. The usage text in `packages/cli/src/index.ts` lists `watchlist`.
- Each of the four is a line form in 0026's table of command cards (`packages/engine/src/run/chat-cards.ts`, built by DIPO-595), with exactly its flags, so the maintainer's Yes on a card runs it as the maintainer's own command with origin `chat`.
- Code counts the sightings: an item with three or more is marked as due for a story, so the chat can offer a `watchlist file` card (the offer itself is the prompt's, DIPO-601). Code never files it.
- `office.ideas` and `dipo ideas --state` take `watching`, and each watching item shows its sightings and age.
- ADR lines, each with its Replaced line where 0028 says so: 0007 line 66 (the Ideas row: a held idea may be `watching`, with its sighting dates, the story it became and the 20 limit) and section 8 (a `watching` item is kept until dropped or filed); section 6's table gets no new row. 0022 section 3 (an idea may be held `watching` without an audit until it is offered as a story). Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- No probe: 0028 names none.

```dipo
branch: "DIPO-600/memory-watch-list"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the migration keeps every existing idea and admits state watching with sighting dates and a story link; watchlist add stores the item and its first sighting, and a 21st watching item is refused naming the limit"
    - kind: "automated"
      check: "(unit) watchlist seen adds a sighting and the third marks the item due; watchlist drop removes it; watchlist file moves it to held for the audit and the filed story is linked back to it"
    - kind: "automated"
      check: "(unit) the card table resolves dipo watchlist add, seen, drop and file with exactly their flags and refuses any other flag; dipo watch DIPO-1 still follows the story"
    - kind: "manual"
      check: "in a scratch office run dipo watchlist add \"slow scan\" --evidence \"packages/engine/src/scan/index.ts:1 slow\", dipo watchlist seen <id> twice, then dipo ideas --state watching"
      expect: "the item shows with three sightings and marked due for a story"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 dipo watchlist add stores a watching item with its title, evidence line, thread and first sighting, and refuses a 21st watching item naming the limit
- [x] #2 dipo watchlist seen adds a sighting and the third marks the item due for a story; dipo watchlist drop removes it; dipo watchlist file sends it through the audit and links the story it became
- [x] #3 each of the four watch lines runs from a command card on the maintainer's Yes, and dipo watch keeps following a story's run unchanged
- [x] #4 the lines of 0007 and 0022 that 0028 names describe the watch list, each with its Replaced line where one is due
- [x] #5 0028's lines that name dipo watch for the watch list read dipo watchlist, with a line in its Replaced list
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-09 09:09 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 1; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 227,966 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 2
<!-- SECTION:FINAL_SUMMARY:END -->
