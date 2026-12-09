---
id: DIPO-605
title: The chat's existing cards are checked by the same precheck as their command
status: Done
assignee: []
created_date: '2026-12-07 12:46'
updated_date: '2026-12-09 15:51'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-595
  - DIPO-604
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0009-tui.md
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/park.ts
  - packages/tui/src/chat-cards.ts
  - packages/engine/src/commands/registry.ts
modified_files:
  - docs/decisions/0024-office-chat.md
  - packages/engine/src/create/commands.ts
  - packages/engine/src/questions/answers.ts
  - packages/engine/src/run-state/answer-precheck.ts
  - packages/engine/src/run/card-prechecks.ts
  - packages/engine/src/run/chat-cards.ts
  - packages/engine/src/run/idea-answers.ts
  - packages/engine/src/run/intervene.ts
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/planning.ts
  - packages/engine/src/run/ready-stories.ts
  - packages/engine/test/merge/commands.test.ts
  - packages/engine/test/questions/worker-questions.test.ts
  - packages/engine/test/run/chat-cards.test.ts
  - packages/engine/test/run/idea-answers.test.ts
  - packages/engine/test/run/intervene.test.ts
  - packages/engine/test/run/next-up.test.ts
  - packages/engine/test/run/planning.test.ts
  - packages/engine/test/run/resume-parks.test.ts
  - packages/engine/test/run/story-ready.test.ts
priority: high
type: feature
ordinal: 562000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat's steer, answer, park, ready, next, idea and note cards checked by the same precheck their command runs, so that a card I see would not fail when I answer yes and the card and the command never disagree.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers; section 5.2 (option C) has every card use its command's precheck. Today 0024 checks these cards against the schema and the office's state only, a second copy of each command's rules that misses what the command itself refuses (0001). This is the last of the three stories of the card table and precheck: DIPO-595 built the shared precheck for run and resume, DIPO-604 added approve, reject, update and resume-starts.

Change, as 0026 section 5.2 says:

- Prechecks taken out of their handlers as DIPO-595 does, pure over the office's state, called by the handler before it acts and by the card at read and at the Yes: `steer` (the story is In Progress; a steer sent between two sessions goes with the next session's first message, and the card says so), `answer` (the question is open), `park` (Refined, Ready, In Progress or In Review), `ready` (Refined, its filing PR merged, no edit open in the lane; the card adds the stored gate decision for its current content when there is one (0009), and says "the gate decides" when there is none), `next confirm` and `next decline` (a NEXT UP item for the story), `idea` and `note` (the item is open).
- `run/chat-cards.ts` calls each card's precheck in place of its own state checks for these kinds, which are removed (0001: one mechanism). A refused card shows the refusal in its place, as 0024 shows an invalid one; a precheck that throws refuses its card.
- ADR line of 0026 section 9: 0024 line 67 is rewritten whole: every card is validated by its command's precheck, which the card and the command share, when the answer is read and again at the Yes. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- No probe: 0026 names none for this part.

- The handlers whose prechecks move are found through `packages/engine/src/commands/registry.ts`, where each command's `register` adds its handler; `park` is in `packages/engine/src/run/park.ts`.

```dipo
branch: "DIPO-605/cards-shared-precheck"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the steer, answer, park, ready, next confirm, next decline, idea and note prechecks each return the same refusal their handler returns for the same state, at read and at the Yes"
    - kind: "automated"
      check: "(unit) each card the old state checks refused is still refused; a state change between the read and the Yes refuses the Yes; a line naming another story than the card, a chained second command or a quoted command in a note is refused"
    - kind: "automated"
      check: "(unit) against the real handlers of a fixture office, a card whose precheck refuses or throws sends nothing"
    - kind: "manual"
      check: "ask the chat to set Ready a Refined story whose filing PR has not merged, and answer Yes on its card"
      expect: "the card shows the ready command's own refusal in its place and nothing is sent"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the steer, answer, park, ready, next confirm, next decline, idea and note cards each call their command's precheck at read and at the Yes, and the card module's own state checks for them are removed
- [x] #2 the old barrier still catches what it caught: each card the old state checks refused (a steer to a story not In Progress, an answer to a closed question, a park of a Done story, a ready before the filing merged, a next with no NEXT UP item, a closed idea or note) is still refused, with a test for each
- [x] #3 each bypass form is refused with a test: a state change between the read and the Yes, a line naming another story than the card, a chained second command, and a quoted command inside a note
- [x] #4 fail-closed on the real path: against the real handlers, a card whose precheck refuses or throws sends nothing
- [x] #5 0024's line 67 says every card is validated by its command's precheck, shared by the card and the command
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-09 15:51 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 321,783 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
