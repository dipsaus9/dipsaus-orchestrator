# dipo v3: the CLI's JSON, which the Mac app reads

The Mac app is a shell on the CLI (0030). This file is the contract between them: every command the app runs, and the JSON it prints with `--json`. The engine computes every value; the CLI prints it; the app draws it.

## Rules for every command

- `--office <id>` picks the office; without it the CLI picks as it does today.
- With `--json` the command prints exactly one JSON object on stdout and nothing else. It always has `"v": 1` and `"at"` (epoch milliseconds when the engine built it).
- On failure, the exit code is not 0 and stdout holds `{ "v": 1, "error": { "code": "<code>", "message": "<one sentence>" } }`. The message is written for the maintainer.
- Times are epoch milliseconds. Money is US dollars as a number. Shares are 0 to 1.
- `tone` is one of `"ok"`, `"warn"`, `"bad"`, `"dim"`, `"plain"`: the app colours by it and always shows the text too.
- `story` is the display id (`"DIPO-643"`). An action is `{ "key": "A", "label": "Approve", "primary": true, "command": ["approve", "DIPO-641"], "needsText": false, "textFlag": "--note" }`: the app runs `dipo` with `command` (plus `textFlag` and the typed text when `needsText`, plus `--yes` where the CLI asks).
- Unknown fields are ignored by the app; a field may be added without changing `v`.

## `dipo offices --json`

```json
{ "v": 1, "at": 0, "spendTodayAll": 5.3,
  "offices": [ { "id": "o1", "name": "dipsaus-orchestrator", "path": "/…", "current": true,
                 "forYou": 3, "running": 2, "spendToday": 4.1 } ] }
```

## `dipo pulse --json`

The toolbar line and the menu bar count.

```json
{ "v": 1, "at": 0, "office": "dipsaus-orchestrator",
  "daemon": "live",                      // live | stopped | recovering | updating | unreachable
  "forYou": 3, "running": 2,
  "held": { "count": 1, "reason": "4 asks wait on you; your limit is 3" },   // or null
  "paused": null,                        // or { "reason": "plan limit", "until": 0 }
  "spendToday": 4.1, "planWindowShare": 0.38,                               // share or null
  "calm": "2 running, both on track · 1 slot free · nothing failed since 08:30" }
```

## `dipo desk --json` (new fields)

The existing output stays; v3 adds `asks`, ordered by the engine, one per thing that waits.

```json
{ "asks": [
  { "id": "desk-item-id", "kind": "MERGE", "story": "DIPO-641", "lane": "blocks",   // blocks | ready | later
    "laneText": "holds up work", "since": 0,
    "question": "Approve the wording of ADR 0029?",
    "why": "It is a decision record, so its wording is yours to read. Review and CI are green.",
    "rows": [ { "label": "Proof", "text": "Review approved in round 2 · CI 14 of 14", "tone": "ok" } ],
    "options": [],                       // ANSWER: [ { "label": "Per run", "detail": "…" } ], free text always allowed
    "recommended": null,                 // or { "action": "A", "rule": "review passed and checks green" }
    "actions": [ { "key": "A", "label": "Approve", "primary": true, "command": ["approve", "DIPO-641"] } ],
    "command": "dipo approve DIPO-641" } ],
  "later": { "count": 4, "kinds": { "proposals": 2, "insights": 1, "rules": 1 } } }
```

For an ANSWER ask, the app sends the chosen option's label (or the typed text) with the ask's answer action, whose `command` ends where `--text` goes.

## `dipo board --json`

```json
{ "v": 1, "at": 0, "slots": { "used": 2, "total": 3 },
  "held": null, "paused": null,
  "inFlight": [ { "story": "DIPO-643", "title": "…",
      "cells": { "build": { "text": "loop 2 of 8 · 38% of budget", "tone": "plain" },
                 "review": null, "ci": null, "merge": null },
      "waitingOn": { "who": "you", "text": "you: a question", "tone": "warn" } } ],
  "ready": [ { "story": "DIPO-644", "title": "…", "state": "next",    // next | ready | waits
      "reason": "Earliest milestone (m-7), priority high, shares no files with running stories",
      "after": null, "actions": [ { "key": "S", "label": "Start", "primary": true, "command": ["run", "DIPO-644"] } ] } ],
  "notReady": [ { "story": "DIPO-650", "title": "…", "state": "gate",  // gate | refined
      "reason": "Ready gate rule R20 fails: it has no test plan", "actions": [] } ] }
```

`who` is one of `you`, `ci`, `reviewer`, `slot`, `main`, `budget`, `backlog-pr`, `dependency`, `nothing`.

## `dipo story <id> --json`

```json
{ "v": 1, "at": 0, "story": "DIPO-643", "title": "…", "tier": "M", "milestone": "m-7", "role": "developer",
  "lifecycle": "In Progress", "storyLine": "As maintainer I want …", "description": "…",
  "now": { "text": "Loop 2 · waiting on your answer since 10:02", "tone": "warn" },
  "timeline": [ { "step": "filed", "state": "done", "at": 0, "ref": "#1045" } ],   // done | now | todo | failed
  "criteria": [ { "n": 1, "text": "…", "proof": { "kind": "review", "text": "Review round 2", "tone": "ok" } } ],
  "rounds": { "loops": { "used": 2, "cap": 8 }, "reviewRounds": { "used": 0, "cap": 3, "failed": 0 },
              "fixRounds": { "count": 1, "sources": { "verify": 1, "ci": 0, "review": 0, "conflict": 0 } },
              "ciAttempts": { "used": 0, "cap": 3 },
              "budget": { "share": 0.41, "tokens": 410000, "tokenLimit": 1000000,
                          "minutes": 27, "minuteCap": 60, "turns": 12, "turnCap": 80 } },
  "steers": [ { "at": 0, "text": "…", "state": "read", "note": "acted on: changed views/story.ts" } ],
  "history": [ { "at": 0, "text": "Verify failed: 2 tests in story-cost.test.ts", "actor": "dipo" } ],
  "cost": [ { "role": "developer", "usd": 2.7, "tokens": 259000 } ],
  "live": [ { "at": 0, "text": "bun test story-cost.test.ts · 2 pass" } ],
  "pr": { "number": 1047, "url": "…", "state": "open" },
  "diagnosis": null,                    // the `dipo why` object when the story is stopped or not starting
  "actions": [ { "key": "R", "label": "Resume", "primary": false, "command": ["resume", "DIPO-643"] } ] }
```

`proof.kind` is `test`, `ci`, `review`, `worker` (only the worker's word) or `none`. `actor` is `dipo`, `assistant`, `you`, a role name, or `outside`.

## `dipo why <id> [--json]`

One diagnosis: the first rule that matches in a fixed table of causes. Without `--json` it prints the same as plain lines.

```json
{ "v": 1, "at": 0, "story": "DIPO-535", "state": "stopped",           // stopped | not-starting | running | waiting | done
  "cause": "The box's copy of the backlog froze at the run's start.",
  "rule": "box-view-behind",              // the rule that matched, or "unknown"
  "checked": [ "The box's view is 4 commits behind the base", "The stories it asks about exist on main" ],
  "pattern": { "name": "retry-loop", "text": "the same question 3 times, with no new evidence" },   // or null
  "tried": [ "Resume with a note at 08:40", "Resume with a note at 09:15" ],
  "recommended": { "action": "F", "rule": "third stop with the same cause" },                    // or null
  "actions": [] }
```

`pattern.name` is one of `stuck-alone`, `underspecified`, `retry-loop`, `environment`, `budget`.

## `dipo logs <id> [--around-stop] [--lines <n>] [--json]`

The daemon log lines of the story's runs. JSON: `{ "v": 1, "at": 0, "story": "…", "lines": [ { "at": 0, "level": "info", "text": "…" } ] }`.

## `dipo briefing [--since <time>] --json`

`--since` takes an epoch, `HH:MM` (today) or a duration (`9h`); without it, the time the caller passes is required (the app keeps when the maintainer last looked).

```json
{ "v": 1, "at": 0, "since": 0,
  "merged": [ { "story": "DIPO-645", "title": "…", "by": "rule" } ],
  "stopped": [ { "story": "DIPO-651", "cause": "plan limit", "resolved": "resumed by rule at 07:00" } ],
  "byRule": [ "Reran 1 host-failed CI job" ],
  "spent": 11.4,
  "groups": [ { "title": "Merge gate", "detail": "TALK-14 wording", "count": 1, "kind": "MERGE" } ],
  "order": [ 0, 1, 2 ], "orderReason": "the gate frees a finished story first" }
```

## `dipo doctor [--json]`

```json
{ "v": 1, "at": 0, "worst": "warn",
  "parts": [ { "name": "daemon", "state": "ok", "word": "ok", "text": "Up 3 days · build cdbb19e",
               "fix": { "text": "Update waits until no box runs", "command": ["update", "--yes"] } } ] }
```

`name` is `daemon`, `offices`, `boxes`, `machine`, `outside`; `state` is `ok`, `warn` or `down`. `dipo doctor` works when the daemon is stopped: the daemon part then says so and its fix is `["daemon", "start"]`.

## `dipo insights [--days <n>] --json`

```json
{ "v": 1, "at": 0, "days": 30,
  "stages": [ { "story": "DIPO-641", "ms": { "ready": 0, "build": 0, "review": 0, "ci": 0, "merge": 0 } } ],
  "rounds": [ { "label": "1 review round", "count": 17 } ],
  "patterns": [ { "name": "environment", "count": 9 } ],
  "findings": [ { "text": "Review was the slowest stage for 3 of the last 5 stories." } ] }
```

## `dipo plan --json`

```json
{ "v": 1, "at": 0,
  "milestones": [ { "id": "m-7", "title": "Assistant", "done": 20, "inFlight": 3, "left": 12, "note": "ADR 0029 waits on your answers" } ],
  "roles": [ { "name": "developer", "purpose": "…", "done": 30, "parked": 4 } ],
  "rules": [ { "text": "…" } ] }
```

## Actions the app runs

The CLI's existing commands, unchanged: `approve`, `reject --note`, `answer --text`, `run`, `ready`, `resume [--note] [--budget]`, `steer`, `drop`, `test`, `test pass|fail`, `next confirm|decline`, `idea accept|dismiss`, `note dismiss`, `update --yes`, `daemon start`, `daemon resume-starts`.
