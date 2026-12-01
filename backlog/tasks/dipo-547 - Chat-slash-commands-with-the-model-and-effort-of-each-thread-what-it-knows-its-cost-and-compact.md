---
id: DIPO-547
title: >-
  Chat: slash commands, with the model and effort of each thread, what it knows,
  its cost and compact
status: Parked
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 10:47'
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
park:
  reason: "scope-violation"
  from: "In Review"
  note: "The part the worker delivered changes protected files: the story store's folder, with the story's task file; dipo's configuration (.dipo/); CI configuration (.github/); Bun's configuration (bunfig.toml). dipo committed and pushed nothing, and the change stays in the box. Only dipo or the maintainer writes these files."
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The / list opens, narrows and completes as 03-input-menus.txt shows, with exactly the commands of spec.md
- [x] #2 /model and /effort set the thread's own model and effort; chat.model and chat.effort are the office defaults, with planning.model and planning.effort as an alias for one release
- [x] #3 /context shows the facts dipo sent exactly as sent and what the thread can look up; /cost and /compact work as 04-pickers.txt shows
- [x] #4 The captions named in the test plan pass expectScreen
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 10:47 UTC: by-maintainer
- Detail: The reviewer's host stopped at its launch deadline (no daemon claimed it) and no verdict was written.
- Run: run_01M8RB03BZ3NJPZ2GNGEN3NCFE
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 2 of 5; CI attempts: 0 of 2
- Review rounds: 1, failed 0 of 3
- Budget used: 547,401 of 800,000 tokens; 196 of 200 turns; 147 of 90 minutes
- Last good commit: 3059627466c9c16d7019646da6b4733d44572a45

Resumed 2026-12-01 10:47 UTC; grants: none; note: none

Parked 2026-12-01 10:47 UTC: scope-violation
- Detail: The part the worker delivered changes protected files: the story store's folder, with the story's task file; dipo's configuration (.dipo/); CI configuration (.github/); Bun's configuration (bunfig.to…
- Run: run_01M8RB03BZ3NJPZ2GNGEN3NCFE
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 2 of 5; CI attempts: 0 of 2
- Review rounds: 1, failed 0 of 3
- Budget used: 547,401 of 800,000 tokens; 196 of 200 turns; 147 of 90 minutes
- Last good commit: 3b867dbf43bd422cc0e76b2c2b4e6cb5c1b2ef4d
<!-- SECTION:NOTES:END -->
