---
id: DIPO-604
title: >-
  Approve, reject, update and resume-starts become chat cards, approve bound to
  gate and head
status: In Progress
assignee: []
created_date: '2026-12-07 12:46'
updated_date: '2026-12-09 09:19'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-595
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0002-review-and-testing.md
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/merge/commands.ts
  - packages/engine/src/update/self-update.ts
  - packages/engine/src/create/update-service.ts
  - packages/engine/src/run/starts-paused.ts
  - packages/tui/src/chat-cards.ts
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0024-office-chat.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/src/office.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/control.ts
  - packages/engine/src/create/steps.ts
  - packages/engine/src/merge/commands.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/run-state/gate-precheck.ts
  - packages/engine/src/run-state/gates.ts
  - packages/engine/src/run/card-prechecks.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/starts-paused.ts
  - packages/engine/src/update/self-update.ts
  - packages/engine/test/create/control.test.ts
  - packages/engine/test/merge/commands.test.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/run/chat-cards.test.ts
  - packages/engine/test/run/resume-parks.test.ts
  - packages/engine/test/update/self-update.test.ts
  - packages/tui/src/chat-cards.test.tsx
  - packages/tui/src/chat-cards.ts
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 561000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to approve or reject a gate, update dipo and resume paused starts from a card in the chat, each refused by the same precheck its command uses and an approve bound to the head I was shown, so that I act from the chat and never approve a head I did not see.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers: approve and reject cards are bound to the gate and the head. This is the second of the three stories of its card table and precheck (0026 section 9): DIPO-595 widened the table and took out the shared precheck for run and resume; this story adds approve, reject, update and resume-starts; DIPO-605 moves the existing cards onto their commands' prechecks. DIPO-578 and DIPO-576 are Done, so the update card ships here.

Change, as 0026 sections 5.1 and 5.2 say (option B for the table, option C for the precheck):

- The table of line forms in `run/chat-cards.ts` (`resolveLine`) gains `dipo approve <ID> [--note]`, `dipo reject <ID> --note`, `dipo update` and `dipo daemon resume-starts`, each with exactly its flags. `test pass` and `test fail` record the maintainer's own test and stay copy-only.
- Prechecks taken out of their handlers as DIPO-595 does for run and resume, pure over the office's state, called by the handler before it acts and by the card at read and at the Yes: `gate.approve` and `gate.reject` (`merge/commands.ts`): a gate waits for the maintainer; `daemon.update` (`update/self-update.ts`, `offer` and `busy`): the office's base has engine commits after the running build, the daemon runs and is not updating, and no story run or session is open in any office; `daemon.resumeStarts`: the office's starts are paused.
- An approve or reject card carries the gate id and the head's short sha. A new head between the card and the Yes refuses the Yes with "the head moved: review the new gate". The release-path gate stays refused by `gate.approve` (0002).
- The L1 contract's section on the card table (DIPO-595) adds these lines, with its golden file (0014).
- ADR lines of 0026 section 9 for these cards: 0024 line 68 (approve and reject carry the gate and the head; a moved head refuses the Yes), line 69 (the table holds approve, reject, update and resume-starts; test pass and fail record the maintainer's own test), and 0024's Replaced line for DIPO-578's table; 0002 lines 100 to 105 (approve and reject may come from a card with origin chat, for the gate and head it names). Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probe: the maintainer runs 0026's P9 (an update from a card ends the thread's session and the thread goes on) by hand at this story's test gate; the builder records the result in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-604/cards-approve-update"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) dipo approve, reject, update and daemon resume-starts resolve to their commands with exactly their flags on a fixture office; each precheck returns the same refusal its handler returns for the same state, at read and at the Yes"
    - kind: "automated"
      check: "(unit) test pass and test fail stay copy-only; approve, reject and update lines with an extra flag, a chained second command, a quoted command in a note, a wrapper such as sh -c or env, or a variable are refused; the release-path gate is refused by gate.approve"
    - kind: "automated"
      check: "(unit) against the real gate handler, an approve card whose head moved before the Yes is refused with the head moved message and sends nothing"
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
- [x] #1 a card runs dipo approve, reject, update and daemon resume-starts on Yes, each through one precheck its handler also calls, at read and again at the Yes
- [x] #2 the old barrier still catches what it caught: the approve, reject, update and resume-starts handlers refuse what they refused before, the release-path gate stays refused by gate.approve, and test pass and test fail stay copy-only, with a test for each
- [x] #3 each bypass form is refused with a test: an extra flag, chaining a second command, quoting a command inside a note, a wrapper such as sh -c or env, and indirection through a variable
- [x] #4 fail-closed on the real path: an approve or reject card whose head moved before the Yes is refused by the real gate handler with the head moved message and sends nothing
- [x] #5 0024's lines 68 and 69 with its Replaced line for DIPO-578's table, and 0002's maintainer actions, describe these cards
- [x] #6 the story says the maintainer runs P9 at its test gate and the builder records it in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-09 09:09 UTC
- Criteria met: 6 of 6 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 219,190 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
