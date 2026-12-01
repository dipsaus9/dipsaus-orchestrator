---
id: DIPO-548
title: 'Chat: @ file mentions from the base copy'
status: In Progress
assignee: []
created_date: '2026-11-30 17:21'
updated_date: '2026-12-01 08:19'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-5
dependencies:
  - DIPO-546
references:
  - docs/design/chat-cli/spec.md
  - docs/design/chat-cli/screens/03-input-menus.txt
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/context/secrets.ts
priority: high
type: feature
ordinal: 506000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want to point the chat at a file with @, so that it reads exactly the file I mean instead of searching for it.

03-input-menus.txt, the @ caption. `@` lists the paths of the read-only base copy the session reads, matched on any part of the path; tab completes; the chosen path goes into the message as `@path`. `chat.message` carries the mentioned paths; the engine reads each from the base copy and adds its text to the message within the 0014 budget. A secret file name (packages/engine/src/context/secrets.ts) is listed by path only and never read.

Design: docs/design/chat-cli/ (spec.md and the screens it names). The mocks win; a cell difference is a bug (DIPO-520). A run short of budget hands what passes and lists the rest (DIPO-534).

```dipo
branch: "DIPO-548/chat-file-mentions"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(integration) the @ caption of 03-input-menus.txt passes expectScreen"
    - kind: "automated"
      check: "(unit) a message with @path carries the path and the engine adds the file's text within the budget; a secret file is never read"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 @ lists and completes base copy paths as 03-input-menus.txt shows
- [ ] #2 A mentioned file's text goes with the message within the 0014 budget; a secret file name is never read
<!-- AC:END -->
