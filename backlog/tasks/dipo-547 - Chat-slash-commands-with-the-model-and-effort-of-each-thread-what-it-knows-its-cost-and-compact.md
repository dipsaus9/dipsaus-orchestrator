---
id: DIPO-547
title: >-
  Chat: slash commands, with the model and effort of each thread, what it knows,
  its cost and compact
status: Done
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 11:35'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-546
references:
  - docs/design/chat-cli/spec.md
  - docs/design/chat-cli/screens/03-input-menus.txt
  - docs/design/chat-cli/screens/04-pickers.txt
  - packages/engine/src/config/schema.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/planning-session.ts
modified_files:
  - docs/design/chat-cli/screens/03-input-menus.txt
  - docs/design/chat-cli/screens/04-pickers.txt
  - docs/design/chat-cli/spec.md
  - packages/contract/schema/commands.schema.json
  - packages/contract/schema/events.schema.json
  - packages/contract/schema/reads.schema.json
  - packages/contract/schema/work.schema.json
  - packages/contract/src/office.ts
  - packages/contract/src/work.test.ts
  - packages/contract/src/work.ts
  - packages/contract/test/fixtures.ts
  - packages/engine/schema/office.schema.json
  - packages/engine/src/config/load.ts
  - packages/engine/src/config/schema.ts
  - packages/engine/src/db/migrations/0023-planning-settings.ts
  - packages/engine/src/db/schema.ts
  - packages/engine/src/records/planning-record.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/workers/claude-cli/adapter.ts
  - packages/engine/src/workers/claude-cli/chat-choices.ts
  - packages/engine/src/workers/port.ts
  - packages/engine/test/config/load.test.ts
  - packages/engine/test/config/schema.test.ts
  - packages/engine/test/db/migrations.test.ts
  - packages/engine/test/run/chat-slash.test.ts
  - packages/engine/test/run/planning-session.test.ts
  - packages/tui/src/app.tsx
  - packages/tui/src/chat-rows.ts
  - packages/tui/src/chat-slash-state.ts
  - packages/tui/src/chat-slash.test.tsx
  - packages/tui/src/chat-slash.ts
  - packages/tui/src/chat-talk.ts
  - packages/tui/src/mentions.ts
  - packages/tui/src/planning.tsx
  - packages/tui/src/run.tsx
  - packages/tui/test/support/fake-session.ts
  - packages/tui/test/support/mock-screens.ts
  - packages/tui/test/support/setup.tsx
priority: high
type: feature
ordinal: 505000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat's slash commands, so that I can set a thread's model and effort, see exactly what it knows, see its cost and compact it, as in the CLI.

03-input-menus.txt (the `/` list, narrowing, `?` shortcuts) and 04-pickers.txt (/model, /effort, /context, /cost, /compact). Commands: /model, /effort, /context (with `general` and `here`, replacing /general and /here), /clear, /resume (replacing /threads), /compact, /cost, /new, /end, /help. Engine: `chat.settings { model?, effort? }` stored per thread and used from its next model session; `chat.compact` (the 0024 handover on command); /context shows the last `<context>` block exactly as sent (DIPO-524) and the session's own token count. Office keys chat.model and chat.effort replace planning.model and planning.effort, with the old keys read as an alias for one release; a new office key means the pinned binary is rebuilt right after the merge.

Design: docs/design/chat-cli/ (spec.md and the screens it names). The mocks win; a cell difference is a bug (DIPO-520). A run short of budget hands what passes and lists the rest (DIPO-534).

```dipo
branch: "DIPO-547/chat-slash-commands"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) every caption of 03-input-menus.txt except the @ and Up recalls captions, and the /model, /effort, /context, /cost and /compact captions of 04-pickers.txt, pass expectScreen"
    - kind: "automated"
      check: "(unit) /model and /effort store the thread's choice and the next model session uses it; the office's chat.model is the default, planning.model is read as an alias"
    - kind: "automated"
      check: "(unit) /context shows the last context block byte for byte as sent"
    - kind: "automated"
      check: "(unit) /compact starts a fresh session with the handover summary and keeps the thread"
    - kind: "automated"
      check: "(unit) /clear starts a new thread and keeps the old one in /resume; /resume switches thread; /new and /end keep their behaviour; /help lists every command and shortcut"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The / list opens, narrows and completes as 03-input-menus.txt shows, with exactly the commands of spec.md
- [x] #2 /model and /effort set the thread's own model and effort; chat.model and chat.effort are the office defaults, with planning.model and planning.effort as an alias for one release
- [x] #3 /context shows the facts dipo sent exactly as sent and what the thread can look up; /cost and /compact work as 04-pickers.txt shows
- [x] #4 The captions named in the test plan pass expectScreen
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 11:35 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 2; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 1,126,509 of 1,600,000 tokens
- Runs: 2; resumes: 1
- Parks: 2
  - 2026-12-01 10:47 UTC by-maintainer: The reviewer's host stopped at its launch deadline (no daemon claimed it) and no verdict was written.
  - 2026-12-01 10:47 UTC scope-violation: The part the worker delivered changes protected files: the story store's folder, with the story's task file; dipo's configuration (.dipo/); CI configuration (.github/); Bun's configuration (bunfig.to…
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
