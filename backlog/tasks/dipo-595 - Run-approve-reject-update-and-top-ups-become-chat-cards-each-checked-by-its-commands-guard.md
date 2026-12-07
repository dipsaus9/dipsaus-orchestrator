---
id: DIPO-595
title: >-
  Run, approve, reject, update and top-ups become chat cards, each checked by
  its command's guard
status: Refined
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-07 12:37'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-594
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0009-tui.md
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/merge/commands.ts
  - packages/engine/src/update/self-update.ts
  - packages/engine/src/create/update-service.ts
  - packages/engine/src/run/starts-paused.ts
  - packages/contract/src/work.ts
  - packages/tui/src/chat-cards.ts
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 552000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to run a story, approve or reject a gate, top up a budget, update dipo and resume paused starts from a card in the chat, each refused by the same guard its command uses, so that I stop copying commands and the chat never offers one that would fail.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers: a fix is a story one card files and starts (option C), approve and reject cards are bound to the gate and the head, the filing review is an audit-kind session of at most two rounds, and section 3's seven fix limits stay unchanged. This story is its second part, the card table and the precheck (0026 section 9). DIPO-578 and DIPO-576 are Done, so the update card ships here.

Change, as 0026 sections 5.1 and 5.2 say (option B for the table, option C for the precheck):

- The table of line forms in `run/chat-cards.ts` (`resolveLine`) gains `dipo run <ID>`, `--budget +<n>%|+<tokens>` on `dipo resume`, `dipo approve <ID> [--note]`, `dipo reject <ID> --note`, `dipo update` and `dipo daemon resume-starts`, each with exactly its flags. `drop`, `discard`, `test`, `test pass`, `test fail`, `office *`, `daemon stop` and `restart`, `config migrate`, `login` and every other line stay copy-only.
- One precheck per command, taken out of its handler: `work.resume` and `work.run` (`create/commands.ts`), `gate.approve` and `gate.reject` (`merge/commands.ts`), `daemon.update` (`update/self-update.ts`, `offer` and `busy`) and `daemon.resumeStarts`. Each is pure over the office's state and returns ok or the refusal the command gives; the handler calls it before it acts, and the card calls it when the answer is read and again at the Yes. A refused card shows the refusal in its place, as 0024 shows an invalid one. Nothing is sent by a precheck.
- What each precheck holds is 0026 section 5.2's list: resume (Parked, not scope-violation, a budget-exceeded park needs a top-up, starts not paused), run (Ready on the base, passes the pickup check, a slot free), approve and reject (a gate waits for the maintainer), update (the update's own check), resume-starts (starts paused).
- An approve or reject card carries the gate id and the head's short sha. A new head between the card and the Yes refuses the Yes with "the head moved: review the new gate". The release-path gate stays refused by `gate.approve` (0002).
- A resume card with a top-up shows the caps before and after, as the CLI does.
- The L1 contract gains a section on the wider card table (0014).
- ADR lines of 0026 section 9 for the cards: 0024 line 67 (validated by the command's precheck, which the card and the command share), line 68 (approve and reject carry the gate and the head; a moved head refuses the Yes), line 69 (the wider table; test pass and fail record the maintainer's own test), and a Replaced line for DIPO-578's table; 0002 lines 100 to 105 (approve and reject may come from a card with origin chat, for the gate and head it names); 0009 line 69 (no key changes; the card is a second way to send the same command).
- Probe: the maintainer runs 0026's P9 (an update from a card ends the thread's session and the thread goes on) by hand at this story's test gate; the builder records the result in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-595/cards-precheck"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) each new line form resolves to its command with exactly its flags on a fixture office; each precheck returns the same refusal its handler returns for the same state, at read and at the Yes"
    - kind: "automated"
      check: "(unit) copy-only lines (drop, discard, test, test pass, test fail and lines outside the table) never run, and lines with an extra flag, a chained second command, a quoted command in a note, a wrapper such as sh -c or env, or a variable are refused"
    - kind: "automated"
      check: "(unit) against the real gate handler, an approve card whose head moved before the Yes is refused with the head moved message and sends nothing, and a precheck that throws refuses its card"
    - kind: "manual"
      check: "run 0026's probe P9 on a scratch office: offer dipo update as a card idle and with a run, answer Yes with no run, then send a message in the same thread"
      expect: "refused with 1 story run while a run is open; with none the update runs, the thread's box is gone, and a fresh session answers from the thread's record"
    - kind: "manual"
      check: "ask the chat to approve a story waiting on the merge gate, then push a new commit to its branch and answer Yes"
      expect: "the Yes is refused with the head moved: review the new gate"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 a card runs dipo run, resume with a budget top-up, approve, reject, update and daemon resume-starts on Yes, each through one precheck its handler also calls, run at read and again at the Yes
- [ ] #2 the old barrier still catches what it caught: drop, discard, test, test pass, test fail and every line outside the table stay copy-only, and each handler refuses what it refused before, with a test for each
- [ ] #3 each bypass form is refused with a test: an extra flag, chaining a second command, quoting a command inside a note, a wrapper such as sh -c or env, and indirection through a variable
- [ ] #4 fail-closed on the real path: an approve or reject card whose head moved before the Yes is refused by the real gate handler with the head moved message, and a precheck that throws refuses its card
- [ ] #5 0024's lines 67 to 69, 0002's maintainer actions and 0009's keys line describe the card table and the shared precheck, with 0024's Replaced line for DIPO-578's table
- [ ] #6 the story says the maintainer runs P9 at its test gate and the builder records it in tools/box-probe/RESULTS.md
<!-- AC:END -->
