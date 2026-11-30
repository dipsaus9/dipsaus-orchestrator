---
id: DIPO-538
title: >-
  Desk IDEAS section: chat asides and quick ideas while audited, and rejected
  ones with the reason
status: Done
assignee: []
created_date: '2026-11-13 13:04'
updated_date: '2026-11-30 14:06'
labels:
  - 'tier:L'
  - 'role:developer'
milestone: m-6
dependencies:
  - DIPO-529
references:
  - packages/cli/src/ideas-command.ts
  - packages/tui/src/desk.tsx
  - packages/tui/src/home.tsx
  - packages/engine/src/overview/desk.ts
  - packages/engine/src/records/ideas.ts
  - packages/engine/src/run/asides.ts
  - packages/engine/src/run/idea-audits.ts
  - packages/engine/src/run/idea-answers.ts
  - packages/engine/src/records/retro.ts
  - packages/engine/src/db/migrations
  - packages/contract/src/office.ts
  - packages/contract/schema/events.schema.json
  - packages/tui/src/desk-preview.ts
  - packages/tui/src/desk.test.tsx
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0007-state-database.md
  - docs/decisions/0009-tui.md
modified_files:
  - docs/decisions/0007-state-database.md
  - docs/decisions/0009-tui.md
  - docs/decisions/0022-planning-sessions.md
  - packages/cli/src/ideas-command.test.ts
  - packages/cli/src/ideas-command.ts
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/src/db/migrations/0019-dismissed-rejected-ideas.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/overview/desk.ts
  - packages/engine/src/records/ideas.ts
  - packages/engine/src/records/retro.ts
  - packages/engine/src/run/idea-answers.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/db/rejected-ideas-migration.test.ts
  - packages/engine/test/records/retro.test.ts
  - packages/engine/test/run/idea-answers.test.ts
  - packages/engine/test/run/ideas.test.ts
  - packages/tui/src/attention.ts
  - packages/tui/src/desk-preview.test.ts
  - packages/tui/src/desk-preview.ts
  - packages/tui/src/desk.test.tsx
  - packages/tui/src/desk.tsx
  - packages/tui/src/home.tsx
  - packages/tui/src/keys.ts
  - packages/tui/src/retro.tsx
type: feature
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the ideas my chats and I raise to show on the Desk as soon as they arrive, with what the audit decided, so that I can follow each idea without leaving the TUI or running the CLI.

An aside from a chat or a quick idea is held as an idea and audited before the maintainer sees it (packages/engine/src/run/asides.ts:1-6; idea-audits.ts:247). Only a passed idea reaches the Desk, as a PROPOSED STORY item (overview/desk.ts:917-945). A held idea and a rejected one never show in the TUI: the Desk refreshes on idea.passed and idea.answered only (packages/tui/src/desk.tsx:89-103), and no event says an idea was held or rejected (contract office.ts:1730-1748). The engine already reads every idea with its state, reason, attempts and last problem (ideaViews, records/ideas.ts:344; office.ideas, contract office.ts:1281).

What to build:
- A new Desk group, IDEAS, built in overview/desk.ts right after the proposals group. It lists the ideas with origin aside or quick only (worker proposals and reviewer findings stay as today) that are held, or that were rejected and not dismissed.
- A held idea's row shows the title, with `auditing` and its origin words below it (ideaOriginWords). Its preview shows the whole text, since when, and, if an audit missed it, the attempts and last problem. It has no actions: it is read only and nothing skips the audit.
- A rejected idea's row shows the title, with `rejected by the audit` or `rejected by code` below it. Its preview shows the reason in full. It has one action, idea.dismiss (dipo idea dismiss <id>), bound as PROPOSED STORY binds it.
- A passed idea leaves IDEAS and shows in PROPOSALS as today.
- idea.dismiss (run/idea-answers.ts:312-339) also accepts a rejected aside or quick idea that is not answered yet: it stores answer dismissed and emits idea.answered. A rejected worker proposal or reviewer finding still fails with idea.notOpen as today.
- New office events idea.held (from holdIdea for an aside or quick idea that is newly held) and idea.rejected (from rejectIdea, by code or by the audit), in the contract and its schema files. The TUI adds both to DESK_EVENTS.
- IDEAS items count neither in the NEEDS YOU number (needsYou, desk.tsx:249) nor in the ! attention list of DIPO-529.
- The TUI names the group IDEAS · from your chats and you, or IDEAS when narrow (groupName, desk.tsx:255).
- The retro count of proposed stories you dismissed counts passed ideas only (records/retro.ts:514-517), so dismissing a rejected idea does not change it.
- A migration marks every aside or quick idea that was rejected before this change as dismissed, so the section starts empty of old rejections.
- The ADR lines below are rewritten in the same PR.

## What it does not do
- Does not list worker proposals or reviewer findings before they pass
- Does not let you accept, edit or skip the audit of a held idea
- Does not change the audit itself, its rules or when it runs
- Does not show the ideas inside the chat; DRAFT-18's chat-side view is left out
- Does not add a new mock; the section uses the Desk's existing header and row shape

## ADR lines that change
- docs/decisions/0022-planning-sessions.md, 3. Ideas are audited before they reach the maintainer: "Until its audit passes, dipo holds it as an idea, neither a draft nor a desk item, and records where it came from." becomes: Until its audit passes, dipo holds it as an idea, never a draft, and records where it came from; a thread's aside or a quick idea shows read only in the Desk's IDEAS section while it waits.
- docs/decisions/0022-planning-sessions.md, 3. Ideas are audited before they reach the maintainer: "never reaches the desk. dipo keeps it with the audit's reason; the retro view shows how many were rejected and why, and each stays findable." becomes: from a worker or a reviewer never reaches the desk; a rejected aside or quick idea stays in IDEAS with its reason until dismissed. dipo keeps each with its reason; the retro shows them, and each stays findable.
- docs/decisions/0007-state-database.md, Tables (Ideas row): "A passed idea holds the maintainer's answer (accepted, with the draft it was filed as, or dismissed, kept for retro) (0020)" becomes: A passed idea holds the maintainer's answer (accepted, with the draft it was filed as, or dismissed, kept for retro) (0020); a rejected aside or quick idea holds dismissed once dismissed from the Desk (0022)
- docs/decisions/0009-tui.md, 3. Views: new line: - **IDEAS on the Desk.** Asides and quick ideas waiting for their audit, read only, and the rejected ones with the reason until dismissed; they count in neither NEEDS YOU nor the ! list.

## Risks and choices
- guard-loosened: Held ideas now reach the Desk before the audit, read only; 0022 kept them off it entirely
- tier: L: contract events, an engine desk group, a dismiss change, a migration, the retro query, TUI and three ADRs; one PR may be heavy
- other: Waits on DIPO-529, which is running and builds the ! attention list this story must keep IDEAS out of
- other: The migration marks old rejected asides and quick ideas dismissed; they stay in the retro's rejected list but read as dismissed
- other: Dismissed is reused as the answer of a rejected idea; anything else that reads answer without checking the state may need the same filter as retro

```dipo
branch: "DIPO-538/desk-ideas-section-chat-asides-quick"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the desk read lists a held aside and a held quick idea in the IDEAS group with no action, and leaves out a held worker proposal and reviewer finding"
    - kind: "automated"
      check: "(unit) a rejected aside shows in IDEAS with its reason and the idea.dismiss action; after the dismiss it is gone and its answer is dismissed"
    - kind: "automated"
      check: "(unit) idea.dismiss on a rejected reviewer finding fails with idea.notOpen; on a held idea it fails as today"
    - kind: "automated"
      check: "(unit) holding an aside emits idea.held and rejecting it, by code and by the audit, emits idea.rejected; the TUI's DESK_EVENTS holds both"
    - kind: "automated"
      check: "(unit) the retro's dismissed count leaves out a dismissed rejected idea"
    - kind: "automated"
      check: "(unit) the migration marks old rejected asides and quick ideas dismissed and leaves held, passed and worker ideas alone"
    - kind: "automated"
      check: "(unit) the Desk draws the IDEAS header and rows, and needsYou leaves IDEAS items out"
    - kind: "manual"
      check: "In a real terminal, add a quick idea from the Desk and wait for its audit"
      expect: "The idea shows in IDEAS as auditing at once, then moves to PROPOSALS if it passes, or shows as rejected with the reason until you dismiss it"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A new aside from a chat or a new quick idea shows in the Desk's IDEAS section as auditing without a restart, driven by the new idea.held event
- [x] #2 A held idea's preview shows its full text, origin and since when, and the missed-audit count with the last problem when an audit missed it
- [x] #3 A held idea in IDEAS has no action, and no key or command skips its audit
- [x] #4 When the audit or code rejects an aside or quick idea, it shows in IDEAS as rejected, with the reason in its preview, driven by the new idea.rejected event
- [x] #5 Dismissing a rejected idea from the Desk or with dipo idea dismiss removes it from IDEAS and stores it as dismissed
- [x] #6 dipo idea dismiss on a rejected worker proposal or reviewer finding still fails with idea.notOpen
- [x] #7 A passed idea leaves IDEAS and shows in PROPOSALS as today
- [x] #8 Worker proposals and reviewer findings never show in IDEAS, held or rejected
- [x] #9 IDEAS items are left out of the NEEDS YOU count and out of the ! attention list
- [x] #10 The retro's proposed stories you dismissed count is unchanged by dismissing a rejected idea
- [x] #11 After the migration, asides and quick ideas rejected before this change do not show in IDEAS
- [x] #12 docs/decisions/0022, 0007 and 0009 carry the rewritten lines listed in the story's summary
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-11-30 14:06 UTC
- Criteria met: 12 of 12 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 253,039 of 2,000,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
