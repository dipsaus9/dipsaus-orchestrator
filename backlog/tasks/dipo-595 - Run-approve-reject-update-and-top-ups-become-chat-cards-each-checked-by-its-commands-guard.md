---
id: DIPO-595
title: >-
  Run and resume with a budget top-up become chat cards, checked by the same
  precheck as their command
status: Done
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-08 07:24'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-594
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0009-tui.md
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/run/starts-paused.ts
  - packages/contract/src/work.ts
  - packages/tui/src/chat-cards.ts
  - docs/design/chat-cli/screens/02-chat-card.txt
modified_files:
  - docs/decisions/0009-tui.md
  - docs/decisions/0024-office-chat.md
  - docs/design/chat-cli/screens/06-chat-card-top-up.txt
  - docs/design/chat-cli/spec.md
  - packages/cli/src/resume-command.test.ts
  - packages/cli/src/resume-command.ts
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/run/card-prechecks.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/park-resume.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/resumption.ts
  - packages/engine/src/run/work-resume.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/run/chat-cards.test.ts
  - packages/engine/test/run/resume-parks.test.ts
  - packages/engine/test/run/work-run.test.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-cards.ts
  - packages/tui/src/chat-cli.test.tsx
  - packages/tui/src/chat-talk.ts
priority: high
type: feature
ordinal: 552000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to run a story and resume one with a budget top-up from a card in the chat, each refused by the same precheck its command uses, so that I stop copying those commands and the chat never offers one that would fail.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers: a fix is a story one card files and starts (option C), approve and reject cards are bound to the gate and the head, the filing review is an audit-kind session of at most two rounds, and section 3's seven fix limits stay unchanged. This story is its second part, the card table and the precheck (0026 section 9), split in three to fit tier M: this story widens the table and takes out the shared precheck for run and resume; DIPO-604 adds approve, reject, update and resume-starts; DIPO-605 moves the existing card lines onto their commands' prechecks.

Change, as 0026 sections 5.1 and 5.2 say (option B for the table, option C for the precheck):

- The table of line forms in `run/chat-cards.ts` (`resolveLine`) gains `dipo run <ID>` and `--budget +<n>%|+<tokens>` on `dipo resume`, each with exactly its flags. `drop`, `discard`, `test`, `test pass`, `test fail`, `office *`, `daemon stop` and `restart`, `config migrate`, `login` and every other line stay copy-only.
- The shared precheck: one pure function per command over the office's state that returns ok or the refusal the command gives, taken out of its handler; the handler calls it before it acts, and the card calls it when the answer is read and again at the Yes. A refused card shows the refusal in its place, as 0024 shows an invalid one; a precheck that throws refuses its card. Nothing is sent by a precheck. This story takes out `work.resume` and `work.run` (`create/commands.ts`); DIPO-604 and DIPO-605 reuse the same shape for the other commands.
- What each precheck holds is 0026 section 5.2's list: resume (Parked, not scope-violation, a budget-exceeded park needs a top-up, starts not paused), run (Ready on the base, passes the pickup check, a slot free; otherwise the card says it would be skipped and why).
- A resume card with a top-up shows the caps before and after, as the CLI does.
- The L1 contract (`prompts/contract/assistant-box.md` of DIPO-594) gains a section on the wider card table, with its golden file (0014).
- `docs/design/chat-cli/screens/` gains the screen of the new command cards (0026).
- ADR lines of 0026 section 9 for this part: 0024 line 67 names that the run and resume cards are validated by their command's precheck, which the card and the command share (DIPO-605 rewrites the whole line once every card uses one); 0024 line 69 adds run and the top-up to the table; 0009 line 69 (no key changes; the card is a second way to send the same command). Line 68, 0002's lines and 0024's Replaced line for DIPO-578's table come with DIPO-604. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- No probe: 0026's P9 (the update card) comes with DIPO-604.

```dipo
branch: "DIPO-595/cards-precheck"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) dipo run <ID> and dipo resume <ID> --budget +20% resolve to their commands with exactly their flags on a fixture office; the run and resume prechecks return the same refusal their handlers return for the same state, at read and at the Yes; a top-up card shows the caps before and after"
    - kind: "automated"
      check: "(unit) copy-only lines (drop, discard, test, test pass, test fail and lines outside the table) never run, and lines with an extra flag, a chained second command, a quoted command in a note, a wrapper such as sh -c or env, or a variable are refused"
    - kind: "automated"
      check: "(unit) against the real resume handler, a budget-exceeded park with no top-up is refused at the Yes and sends nothing, and a precheck that throws refuses its card"
    - kind: "manual"
      check: "ask the chat to resume a story parked on its budget and answer Yes on the card with a top-up"
      expect: "the card shows the caps before and after, and the story resumes with the higher cap"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 a card runs dipo run and dipo resume with a budget top-up on Yes, each through one precheck its handler also calls, run at read and again at the Yes, and a top-up card shows the caps before and after
- [x] #2 the old barrier still catches what it caught: drop, discard, test, test pass, test fail and every line outside the table stay copy-only, and the run and resume handlers refuse what they refused before, with a test for each
- [x] #3 each bypass form is refused with a test: an extra flag, chaining a second command, quoting a command inside a note, a wrapper such as sh -c or env, and indirection through a variable
- [x] #4 fail-closed on the real path: a resume card the real resume handler's precheck refuses sends nothing, and a precheck that throws refuses its card
- [x] #5 0024's lines 67 and 69 and 0009's keys line name the run and resume cards and the shared precheck, and docs/design/chat-cli/screens/ shows the new command cards
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-08 07:24 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 286,400 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
