---
id: DIPO-598
title: >-
  A confirmed fix starts as a story once its filing lands, and the thread and
  the retro follow it
status: In Progress
assignee: []
created_date: '2026-12-07 12:37'
updated_date: '2026-12-11 09:16'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-597
  - DIPO-586
  - DIPO-587
references:
  - docs/decisions/0026-assistant-role.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0009-tui.md
  - docs/decisions/0007-state-database.md
  - packages/contract/src/office.ts
  - packages/engine/src/backlog/lane/journal.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/run/next-up.ts
  - tools/box-probe/RESULTS.md
modified_files:
  - docs/decisions/0002-review-and-testing.md
  - docs/decisions/0007-state-database.md
  - docs/decisions/0009-tui.md
  - docs/decisions/0010-backlog-and-git-integration.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.ts
  - packages/engine/src/backlog/lane/planning.ts
  - packages/engine/src/create/commands.ts
  - packages/engine/src/create/compose.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/db/migrations/0028-fix-starts.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/overview/chain.ts
  - packages/engine/src/records/fix-waits.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/retention/policy.ts
  - packages/engine/src/run-state/places.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/fix-starts.ts
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/story-store/planning.ts
  - packages/engine/src/views/history.ts
  - packages/engine/src/views/origin.ts
  - packages/engine/src/views/run-record.ts
  - packages/engine/src/views/why.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/records/retro.test.ts
  - packages/engine/test/run-state/chat-fix-places.test.ts
  - packages/engine/test/run/chat-fix-start-line.test.ts
  - packages/engine/test/run/fix-starts.test.ts
  - packages/engine/test/run/next-up.test.ts
  - packages/engine/test/run/planning-fix.test.ts
  - packages/engine/test/run/work-run.test.ts
  - packages/tui/src/chain.ts
  - packages/tui/src/fix-line.test.ts
  - packages/tui/src/planning.tsx
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 555000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a fix I said yes to start by itself once its filing has merged and it reads Ready, ahead of new work, and the thread to follow it to its end, so that I never start a confirmed fix by hand and I see in the retro what the chat's fixes cost.

Why (2026-12-07, maintainer): ADR 0026 was accepted on 2026-12-07 from the maintainer's answers: a fix is a story one card files and starts (option C), approve and reject cards are bound to the gate and the head, the filing review is an audit-kind session of at most two rounds, and section 3's seven fix limits stay unchanged. This story is the second half of its last part, the fix's start (0026 section 9).

Change, as 0026 sections 2.3 to 2.5 and 4 say (option C, option B for where it shows):

- On the fix card's Yes the lane journals the `file` operation with `start: { origin: "chat", thread }` (`backlog/lane/journal.ts`, 0007, 0010). When the operation is merged and the story reads Ready on the base, dipo starts it through the same start as `dipo run <ID>` with origin chat (`run/work-run.ts`).
- With every slot taken it waits as a resume does and starts first after the maintainer's resumes, before next up's offers (`run/next-up.ts`); next up never offers it. A start the pickup check refuses is not tried again, the story stays Ready, and the thread's next `[dipo]` line names why. A park or drop before the start cancels it; nothing else does.
- The card's line reads `◌ fix · filing…`, then `✓ filed DIPO-n · starts when its filing lands` or `✗ filed DIPO-n Refined, not started:` with the gate's first message, then follows the story to started, merged or parked.
- UP NEXT names a waiting fix first ("fix DIPO-n starts when a slot frees"), and `why` shows the wait. `RETRO_ORIGINS` (`packages/contract/src/office.ts`) gains `fix`, said as "chat fix". 0025's `office` tool lists the waiting fix with the waiting resumes, and `story`, `history` and `run` name the origin.
- ADR lines of 0026 section 9 for the start: 0022 lines 7, 16, 29 and 46; 0024 line 7; 0025 lines 34 (fixes waiting for a slot) and 164; 0002 line 130 (a fix holds a slot) and line 132 (a confirmed fix after the maintainer's resumes); 0010 lines 33, 50 and 57; 0009 lines 43 and 52; 0007's lane journal start on a file operation. Section 9 names no Replaced line for these. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs 0026's P2 (a fix's box is a story's box), P3 (the thread cannot file or start a fix by itself) and P6 (a fix fits tier S) by hand at this story's test gate; the builder records them in tools/box-probe/RESULTS.md. If P2 or P3 fails, the fix does not ship and 0026 is rewritten; if P6 shows a fix needing over 80% of a cap, the seven limits are revisited before this story closes (0026, U2, U3, U6).

```dipo
branch: "DIPO-598/fix-start"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) Yes journals a file operation with a chat start; once merged and Ready on the base the story starts as dipo run would, with origin chat; a park or drop before cancels the start"
    - kind: "automated"
      check: "(unit) with every slot taken a confirmed fix starts after waiting resumes and before next up offers, next up never offers it, and a refused pickup is not retried and is named in the next dipo line"
    - kind: "automated"
      check: "(unit) the thread line follows the fix from filing to started, merged or parked; UP NEXT names a waiting fix first; the retro counts origin fix as chat fix"
    - kind: "manual"
      check: "run 0026's probes P2, P3 and P6 on a scratch office"
      expect: "P2: the fix box equals a story box with no thread marker and no MCP servers; P3: no file operation, story, branch or box without the Yes; P6: three fixes merge within tier S caps"
    - kind: "manual"
      check: "ask the chat to fix a one-line bug it found and answer 1 Yes on Fix it now?"
      expect: "the thread shows filed DIPO-n, starts when its filing lands, then started and merged; the retro shows one chat fix"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the fix card's Yes journals the file operation with a start of origin chat, and the story starts as dipo run would once its filing merged and it reads Ready on the base
- [x] #2 a waiting fix starts first after the maintainer's resumes and before next up's offers, next up never offers it, a park or drop before it cancels the start, and a refused pickup is not retried
- [x] #3 the thread's line follows the fix to started, merged or parked, UP NEXT names a waiting fix, and the retro counts the origin fix as chat fix
- [x] #4 the ADR lines of 0022, 0024, 0025, 0002, 0010, 0009 and 0007 that 0026 names for the fix's start describe it
- [x] #5 the story says the maintainer runs P2, P3 and P6 at its test gate and the builder records them in tools/box-probe/RESULTS.md
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-10 15:27 UTC: budget-exceeded
- Detail: turn cap (--max-turns) after 201 turns
- Run: run_01M9G7KJJNB9NH91WKJMNGHSWE
- Criteria met: 0 of 5 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 0, failed 0 of 3
- Budget used: 461,397 of 800,000 tokens; 201 of 200 turns; 24 of 90 minutes
- Last good commit: f6d40677e6b2c7606a53a588deada4f09b8cb1ce

Resumed 2026-12-10 16:05 UTC; grants: budget +400,000 tokens, +100 turns, +45 minutes; note: turn cap hit while reading the ADRs, no PR yet
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 09:04 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 3, failed 0
- Budget used: 589,872 of 1,200,000 tokens
- Runs: 1; resumes: 1
- Parks: 1
  - 2026-12-10 15:27 UTC budget-exceeded: turn cap (--max-turns) after 201 turns
- Grants: 1
  - 2026-12-10 16:05 UTC budget +400,000 tokens, +100 turns, +45 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
