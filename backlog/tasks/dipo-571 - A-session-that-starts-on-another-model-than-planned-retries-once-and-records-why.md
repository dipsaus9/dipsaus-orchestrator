---
id: DIPO-571
title: >-
  A session that starts on another model than planned retries once and records
  why
status: In Progress
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-02 07:27'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-1
dependencies:
  - DIPO-567
references:
  - packages/engine/src/workers/claude-cli/interpret.ts
  - packages/engine/src/workers/claude-cli/box-plan.ts
  - packages/engine/src/workers/claude-cli/adapter.ts
  - packages/engine/src/workers/claude-cli/result.ts
  - packages/engine/src/run/control.ts
  - packages/engine/src/run/outcome-exits.ts
  - packages/engine/src/run/outcome-types.ts
  - docs/decisions/0008-worker-adapter.md
priority: high
type: feature
ordinal: 528000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a session that Claude starts on another model than dipo asked for to be retried once, and the evidence kept, so that a run does not park on a passing glitch and the cause can be found when it recurs.

Why (2026-12-01, maintainer): Two tier M runs, DIPO-544 and DIPO-547, had a session rejected at init with `model claude-opus-5-5 is not the planned sonnet`, while earlier sessions of the same runs passed. dipo passes --model with the planned model (packages/engine/src/workers/claude-cli/box-plan.ts) and rejects an init model that is neither planned nor already accepted (packages/engine/src/workers/claude-cli/interpret.ts, acceptedModels carried over by nextSessionOptions), then parks worker-failed with one line (packages/engine/src/workers/claude-cli/result.ts). Code cannot show why the CLI chose opus; a tier's budget is tied to its model (0008), so accepting another model stays refused. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- The adapter's init rejection carries a kind next to its reason (model, api-key, tools; packages/engine/src/workers/claude-cli/interpret.ts), and the engine (packages/engine/src/run/control.ts #initRejected, packages/engine/src/run/outcome-exits.ts) restarts the session once only for a model mismatch at init, before any model turn. An api-key rejection keeps pausing starts in every office (0008), and a foreign-tools rejection keeps stopping its planning or audit session (packages/engine/src/run/session-run.ts, audit-session.ts), as today. The ending is built by initRejectedEnding (packages/engine/src/run/outcome-types.ts). A second model mismatch in the run parks worker-failed with a plain cause line: the Claude Code version, the planned and the started model, and that it was retried once. ADR 0008's session-end table gets a row for the retry.
- Each rejected init records its evidence as a run step of kind init-rejected, stored as opaque text the adapter gathers (the Claude specifics stay in the adapter): the init line as received (model, version, any limit fields), the argv model, the model key of the box user's settings file and the model environment variables, the last rate-limit and retry lines, and the accepted models carried in. resume.ts and reattach.ts already pass the previous parse state; a test checks that an accepted switch still holds after a daemon restart, as a check, not a suspected cause.
- If the evidence of the next occurrence does not show the cause, a spike follows.

```dipo
branch: "DIPO-571/model-mismatch-retry"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a model mismatch at init restarts the session once without a park"
    - kind: "automated"
      check: "(unit) a second mismatch parks worker-failed naming the version, the planned and the started model"
    - kind: "automated"
      check: "(unit) an api-key and a foreign-tools rejection do not retry"
    - kind: "automated"
      check: "(unit) a rejected init records an init-rejected step with the init model, the argv model, the version, the settings and environment model and the carried accepted models"
    - kind: "automated"
      check: "(unit) a switch accepted in session 1 survives a daemon restart before session 2"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A model mismatch at init retries the session once; a second one parks worker-failed with the cause; other init rejections do not retry
- [x] #2 Every rejected init records an init-rejected step with the evidence
- [x] #3 An accepted model switch survives a daemon restart, and ADR 0008 has the retry row
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-01 22:08 UTC: budget-exceeded
- Detail: turn cap reached: 91 of 90 turns
- Run: run_01M8SRVX36QF7E0JDB7TE7TAH5
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0 of 3; CI attempts: 0 of 2
- Review rounds: 1, failed 0 of 3
- Budget used: 235,187 of 300,000 tokens; 91 of 90 turns; 9 of 45 minutes
- Last good commit: 005fe31fd16269035ee81111ed037b6d59373358

Resumed 2026-12-02 07:19 UTC; grants: budget +60,000 tokens, +18 turns, +9 minutes; note: Work is done; only the macOS CI runner failed and was rerun.
<!-- SECTION:NOTES:END -->
