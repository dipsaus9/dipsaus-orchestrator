---
id: DIPO-631
title: the chat knows dipo's settings and why a story did not start
status: Refined
assignee: []
created_date: '2026-12-13 09:48'
updated_date: '2026-12-13 09:48'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-11
dependencies:
  - DIPO-630
references:
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/config/schema.ts
  - packages/engine/src/views/history.ts
  - packages/engine/src/worktree/claim.ts
  - packages/tui/src/palette.tsx
priority: medium
type: feature
ordinal: 584000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the office chat to know dipo's own settings and why a story did not start, and tell me how to change or fix them, so that I ask the chat instead of searching the code or another session.

Why (2026-12-13, maintainer, field test of a new office): two questions today went to a separate Claude session because the chat could not answer them: "How to change the dipo privacy settings?" (the answer is a palette entry and a local file the chat has never heard of) and "it takes long for the setup when running stories" (the boxes installed without the package cache, and TALK-8's install failed twice before its worker started). The maintainer: "Dipo chat should know about it and how to fix this. Maybe add it in the mcp?"

In the code: the chat's tools (packages/engine/src/run/chat-tools.ts, 0025) cover stories, the desk, the queue, the office's health, PRs, CI, git, runs, the background, drafts, the retro, memory, checks, gates and the code map. None shows the office's configuration (packages/engine/src/config/schema.ts: privacy, caps, merge, models and the rest; the run profile's confirmations, packages/engine/src/scan/) or how each is changed: the TUI palette (`Privacy: what dipo stores…`, packages/tui/src/palette.tsx), a `dipo office …` command, or the repository's `.dipo/office.yaml` by story. The `history` tool (packages/engine/src/views/history.ts `storyHistory`) shows runs, parks, gates and review rounds, but not a start that stopped in setup (the claim's setup-failed notice, packages/engine/src/worktree/claim.ts) or a run that ran without the package cache (`run.packageCacheSkipped`).

Change:

- A new chat tool `settings`: every office setting dipo reads, with its current value, one line on what it does, and where it is changed (the TUI palette entry, the `dipo` command, `.dipo/office.local.yaml` on this Mac, or `.dipo/office.yaml` by a story). Code builds the list from the config schema and one table of where each key is changed, so a new key without an entry fails a test.
- The chat proposes a change as it proposes any command: a command card for a setting with a `dipo` command, which the maintainer confirms; for a palette-only setting it names the palette entry. It never writes a setting itself.
- `history` shows a start that stopped in setup, with its reason (and the install's output lines once DIPO-630 adds them), and a run that ran without the package cache, with the reason.

Not in this story: new CLI commands for palette-only settings, and settings of the daemon (log level, autostart).

```dipo
branch: "DIPO-631/chat-settings"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the settings tool lists privacy.storePrompts with its value and the palette entry, caps.parallelRuns with its value and where it is changed; fails on main"
    - kind: "automated"
      check: "(unit) every key of the config schema has a where-to-change entry; a schema key without one fails the test"
    - kind: "automated"
      check: "(unit) history of a story whose start stopped in setup shows the stop and its reason; a run with run.packageCacheSkipped shows that reason"
    - kind: "manual"
      check: "in a planning chat ask: how do I stop dipo storing prompts?"
      expect: "the chat names the setting, its value and the palette entry, from the settings tool"
    - kind: "manual"
      check: "in a planning chat ask why a story that stopped in setup did not start"
      expect: "the chat gives the reason from history and a fix to try"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A settings chat tool lists every office setting with its value, what it does and where it is changed, built by code from the config schema
- [ ] #2 A schema key without a where-to-change entry fails a test
- [ ] #3 The chat proposes a setting change as a command card or names the palette entry; it never changes a setting itself
- [ ] #4 The history tool shows a start that stopped in setup with its reason, and a run without the package cache with its reason
<!-- AC:END -->
