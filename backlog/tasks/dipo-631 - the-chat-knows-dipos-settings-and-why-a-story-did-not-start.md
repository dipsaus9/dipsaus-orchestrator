---
id: DIPO-631
title: the chat knows dipo's settings and why a story did not start
status: Done
assignee: []
created_date: '2026-12-13 09:48'
updated_date: '2026-12-13 20:52'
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
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/tui/src/palette.tsx
  - docs/decisions/0025-chat-dipo-tools.md
modified_files:
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/config/settings.ts
  - packages/engine/src/create/runs.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/views/history.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - packages/engine/test/run/chat-tools-settings.test.ts
priority: medium
type: feature
ordinal: 584000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the office chat to know dipo's own settings and why a story did not start, and tell me how to change or fix them, so that I ask the chat instead of searching the code or another session.

Why (2026-12-13, maintainer, field test of a new office): two questions today went to a separate Claude session because the chat could not answer them: "How to change the dipo privacy settings?" (the answer is a palette entry and a local file the chat has never heard of) and "it takes long for the setup when running stories" (the boxes installed without the package cache, and TALK-8's install failed twice before its worker started). The maintainer: "Dipo chat should know about it and how to fix this. Maybe add it in the mcp?"

In the code: the chat's tools (packages/engine/src/run/chat-tools.ts, 0025) cover stories, the desk, the queue, the office's health, PRs, CI, git, runs, the background, drafts, the retro, memory, checks, gates and the code map. None shows the office's configuration (packages/engine/src/config/schema.ts: privacy, caps, merge, models and the rest; the run profile's confirmations, packages/engine/src/scan/) or how each is changed: the TUI palette (`Privacy: what dipo stores…`, packages/tui/src/palette.tsx, the only setting with one; it sends `office.setPrivacy`), `.dipo/office.local.yaml` on this Mac (the keys of `OfficeLocalFileSchema`: timeouts, privacy, retention), or the repository's `.dipo/office.yaml` by a story. No `dipo` command changes a setting. The `history` tool (packages/engine/src/views/history.ts `storyHistory`) shows runs, parks, gates and review rounds, but not a start that stopped in setup (the claim's setup-failed notice, packages/engine/src/worktree/claim.ts; the claim row keeps `release_reason = 'setup-failed'`) or a run that ran without the package cache (`run.packageCacheSkipped`). Both are `engine.notice` rows in `change_log`, keyed by story, which retention removes after `retention.days`.

Change:

- A new chat tool `settings`: every office setting dipo reads, with its current value, the key's own description or its section's, and where it is changed (`.dipo/office.local.yaml` on this Mac, or `.dipo/office.yaml` by a story; for a key with a palette entry, that entry). Code builds the list from the config schema and its file schemas; a table in engine config names only the keys with a palette entry, with the entry's text, so the engine imports nothing from the TUI. Values from the repository are `fenced`.
- The chat names where a setting is changed and proposes a story for an `office.yaml` change, as it proposes any story. It never writes a setting itself.
- `history` shows a start that stopped in setup, with its reason (and the install's output lines once DIPO-630 adds them), and a run that ran without the package cache, with the reason.

- ADR 0025 is rewritten: the settings tool in the tool table and in `PLANNING_DIPO_TOOLS` with the new count, and the history row with setup stops and cache skips.

Not in this story: new CLI commands for palette-only settings, and settings of the daemon (log level, autostart).

```dipo
branch: "DIPO-631/chat-settings"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) the settings tool lists privacy.storePrompts with its value and the palette entry, caps.parallelRuns with its value and where it is changed; fails on main"
    - kind: "automated"
      check: "(unit) every leaf key of the config schema maps to office.local.yaml or office.yaml; a palette-table key that is not in the schema fails the test"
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
- [x] #1 A settings chat tool lists every office setting with its value, its description and where it is changed, built by code from the config and file schemas, with repository values fenced
- [x] #2 A palette table in engine config names only the keys with a palette entry, and a key in it that the schema lacks fails a test
- [x] #3 The chat names where a setting is changed (the palette entry, .dipo/office.local.yaml, or .dipo/office.yaml by a story); it never changes a setting itself
- [x] #4 The history tool shows a start that stopped in setup with its reason, and a run without the package cache with its reason
- [x] #5 ADR 0025 lists the settings tool, the new tool count and the wider history row
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-13 20:52 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 116,621 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
