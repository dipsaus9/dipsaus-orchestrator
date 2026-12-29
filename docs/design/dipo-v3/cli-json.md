# dipo v3: the CLI's JSON, which the Mac app reads

The Mac app is a shell on the CLI (0030). This file says which commands the app runs and what their `--json` prints. **The contract's zod schemas are the source of truth** (0004, 0005): each new read's result schema lives in `packages/contract`, and each command commits a golden JSON fixture under `packages/cli/test/fixtures/app/<command>.json` that `bun test` validates against the schema and the Swift tests decode. Where this prose and the schema differ, the schema wins and this file is corrected.

## Rules

- **Office.** The app's working directory is never an office, so the app passes `--office <id>` (an `off_<ulid>` from `dipo offices`) on every office command. Commands that are not office commands (`offices`, `doctor`, `daemon …`, `--version`) take none.
- **One object.** With `--json`, a new command prints exactly one JSON object on stdout, with `"at"` (epoch milliseconds when the engine built it). Compatibility follows the binary's version (`dipo --version --json`, 0005); there is no separate schema version. Existing commands keep their output; only the additions below change them.
- **Failure.** For the new commands, an object with an `error` key (`{ "error": { "code": "…", "message": "…" } }`, the message written for the maintainer) marks a failure, on stdout. Exit codes are per command, as today (for example `daemon status` exits 1 or 3 with a status object, and `gate` and `run` exit 1 on a normal refusal); the app reads the object, not the exit code alone. Existing `--json` commands (`desk`, `ideas`, `office profile`) keep printing errors on stderr; the app shows that text.
- **No daemon start from a read.** `DIPO_NO_DAEMON_START=1` is a per-process override of the existing `daemon.autostart` setting (as if it were false), not a second switch. With it in the environment, a command that would start the daemon fails with `error.code: "daemon.stopped"` instead. The app sets it on every read; only its explicit "Start dipo" runs `dipo daemon start`, without it.
- **Units.** Times are epoch milliseconds in new fields (existing fields keep their format). Money is US dollars. Shares are 0 to 1. `tone` is `ok`, `warn`, `bad`, `dim` or `plain`; the app always shows the text too.
- **Actions.** An action carries its whole argv: `{ "key": "A", "label": "Approve", "primary": true, "argv": ["approve", "DIPO-641", "--office", "off_…"], "text": null }`. `text` is null, or `{ "flag": "--note" }` / `{ "flag": "--text" }` when the typed text follows a flag, or `{ "position": "end" }` when it is a positional argument (`steer`). `--yes` is already in `argv` where the CLI would ask, and such an action carries `"confirm": true` (from `commands.describe`): the app shows its own confirm sheet before it runs it. The app appends nothing but the typed text. Commands that need the id typed at a terminal (`discard`, `drop --delete-branch`) are never offered as actions.
- **Ids.** `story` is the display id (`"DIPO-643"`). Unknown fields are ignored by the app.

## `dipo offices --json` (new; not an office command)

```json
{ "at": 0, "spendTodayAll": 5.3,
  "offices": [ { "id": "off_01J…", "name": "dipsaus-orchestrator", "path": "/…",
                 "forYou": 3, "running": 2, "spendToday": 4.1 } ] }
```

## `dipo pulse --json` (new)

The toolbar line and the menu bar count.

```json
{ "at": 0, "office": "dipsaus-orchestrator",
  "daemon": "running",                   // starting | recovering | running | draining (0005), or stopped | unresponsive
  "forYou": 3, "running": 2,
  "held": null,                          // { "count": 1, "reason": "…" } once held-for-you is built
  "paused": null,                        // { "reason": "plan limit", "until": 0 } while starts are paused
  "spendToday": 4.1,
  "calm": "2 running, both on track · 1 slot free · nothing failed since 08:30" }
```

## `dipo desk --json` (existing; fields added to each item)

The output stays an array of `DeskItem`, in the engine's order. Each item gains:

- `itemKey`: the item's stable key (`deskItemKey`, as the daemon's banner uses). (`key` stays the story key and `question` the question id.)
- `lane`: `blocks`, `ready` or `later`, and `laneText` (`"holds up work"`, `"a worker waits"`, `"ready to judge"`).
- `sinceMs`: `since` as epoch milliseconds (`since` keeps its ISO string).
- `ask` and `why`: the ask in one line and its reason in one line.
- `rows`: `[{ "label": "Proof", "text": "…", "tone": "ok" }]`.
- `options`: for an answer, `[{ "label": "Per run", "detail": "…" }]`; free text is always allowed.
- `recommended`: `{ "key": "A", "rule": "…" }` only where a rule makes one; never on a gate that waits for the maintainer to read decision wording.
- Each existing `DeskAction` gains `key`, `label`, `primary`, `argv` and `text` (above); its `command` and `cli` stay.

## `dipo board --json` (new)

```json
{ "at": 0, "slots": { "used": 2, "total": 3 }, "held": null, "paused": null,
  "inFlight": [ { "story": "DIPO-643", "title": "…",
      "cells": { "build": { "text": "loop 2 of 8 · 38% of budget", "tone": "plain" }, "review": null, "ci": null, "merge": null },
      "waitingOn": { "who": "you", "text": "you: a question", "tone": "warn" } } ],
  "ready": [ { "story": "DIPO-644", "title": "…", "state": "next",    // next | ready | waits
      "reason": "Earliest milestone (m-7), priority high, shares no files with running stories",
      "after": null, "actions": [ { "key": "S", "label": "Start", "primary": true, "argv": ["run", "DIPO-644", "--office", "off_…"], "text": null } ] } ],
  "notReady": [ { "story": "DIPO-650", "title": "…", "state": "gate",  // gate | refined
      "reason": "Ready gate rule R20 fails: it has no test plan", "actions": [] } ] }
```

`who` is `you`, `ci`, `reviewer`, `slot`, `main`, `budget`, `backlog-pr`, `dependency` or `nothing`.

## `dipo story <id> --json` (new)

```json
{ "at": 0, "story": "DIPO-643", "title": "…", "tier": "M", "milestone": "m-7", "role": "developer",
  "lifecycle": "In Progress", "storyLine": "…", "description": "…",
  "now": { "text": "Loop 2 · waiting on your answer since 10:02", "tone": "warn" },
  "timeline": [ { "step": "filed", "state": "done", "at": 0, "ref": "#1045" } ],   // done | now | todo | failed
  "criteria": [ { "n": 1, "text": "…", "proof": { "kind": "review", "text": "Review round 2", "tone": "ok" } } ],
  "rounds": { "loops": { "used": 2, "cap": 8 }, "reviewRounds": { "used": 0, "cap": 3, "failed": 0 },
              "fixRounds": { "count": 1, "sources": { "verify": 1, "ci": 0, "review": 0, "conflict": 0 } },
              "ciAttempts": { "used": 0, "cap": 3 },
              "budget": { "share": 0.41, "tokens": 410000, "tokenLimit": 1000000,
                          "minutes": 27, "minuteCap": 60, "turns": 12, "turnCap": 80 } },
  "steers": [ { "at": 0, "text": "…", "state": "read" } ],           // pending | sent | read
  "history": [ { "at": 0, "text": "…", "actor": "dipo" } ],
  "cost": [ { "role": "developer", "usd": 2.7, "tokens": 259000 } ],
  "live": [ { "at": 0, "text": "…" } ],
  "pr": { "number": 1047, "url": "…", "state": "open" },
  "diagnosis": null,
  "actions": [] }
```

`proof.kind` is `review` (a reviewer finding or criterion result), `ci` (a CI-marked criterion), `worker` (only the worker's report) or `none`. `actor` is `dipo`, `assistant`, `you`, a role name, or `outside`. A value dipo does not record is null, never guessed.

## `dipo why <id> [--json]` (new)

Built on the existing why digest (views/why.ts, 0025): the digest gains one diagnosis, the first rule that matches in a fixed table of causes. The chat's `why` tool reads the same digest, so the two never disagree; the TUI is unchanged.

```json
{ "at": 0, "story": "DIPO-535", "state": "stopped",           // stopped | not-starting | running | waiting | done
  "cause": "…", "rule": "box-view-behind",                     // or "unknown"
  "checked": [ "…" ],
  "pattern": { "name": "retry-loop", "text": "…" },             // stuck-alone | underspecified | retry-loop | environment | budget, or null
  "tried": [ "…" ],
  "recommended": { "key": "F", "rule": "third stop with the same cause" },   // or null
  "actions": [] }
```

## `dipo daemon logs --story <id> [--around-stop] [--lines <n>] [--json]` (flags added)

The log lines of the story's runs. JSON: `{ "at": 0, "story": "…", "lines": [ { "at": 0, "level": "info", "text": "…" } ] }`. Reads the log files; works with the daemon stopped.

## `dipo briefing --since <time> --json` (new)

`--since` is required: an epoch, `HH:MM` (today) or a duration (`9h`). The app passes when the maintainer last looked.

```json
{ "at": 0, "since": 0,
  "merged": [ { "story": "DIPO-645", "title": "…", "by": "rule" } ],
  "stopped": [ { "story": "DIPO-651", "cause": "…", "resolved": "…" } ],
  "byRule": [ "Reran 1 host-failed CI job" ],
  "spent": 11.4,
  "groups": [ { "title": "Merge gate", "detail": "TALK-14 wording", "count": 1, "kind": "MERGE" } ],
  "order": [ 0, 1, 2 ], "orderReason": "…" }
```

## `dipo doctor [--json]` (new; not an office command)

Built on `daemon status` (it does not repeat it) plus what the daemon reports when it runs, and the machine's load from the OS. Works with the daemon stopped.

```json
{ "at": 0, "worst": "warn",
  "parts": [ { "name": "daemon", "state": "ok", "word": "ok", "text": "Running 3 days · build cdbb19e",
               "fix": { "text": "Update waits until no box runs", "argv": ["update", "--yes", "--office", "off_…"] } } ] }
```

`name` is `daemon`, `offices`, `boxes`, `machine` or `outside`; `state` is `ok`, `warn` or `down`. `outside` holds only what dipo records (starts paused by the plan limit, the proxy and Safe-Chain state); a service dipo does not watch is not shown.

## `dipo insights [--days <n>] --json` (new)

```json
{ "at": 0, "days": 30,
  "stages": [ { "story": "DIPO-641", "ms": { "ready": 0, "build": 0, "review": 0, "ci": 0, "merge": 0 } } ],
  "rounds": [ { "label": "1 review round", "count": 17 } ],
  "patterns": [ { "name": "environment", "count": 9 } ],
  "findings": [ { "text": "…" } ] }
```

## `dipo plan --json` (new)

```json
{ "at": 0,
  "milestones": [ { "id": "m-7", "title": "Assistant", "done": 20, "inFlight": 3, "left": 12,
                    "blockedBy": [ "DIPO-641 waits on you" ] } ],
  "roles": [ { "name": "developer", "purpose": "…", "done": 30, "parked": 4 } ],
  "rules": [ { "text": "…" } ] }
```

`rules` are the lines of the office's `.dipo/memory.md`; `blockedBy` lists the milestone's stories that wait, with what they wait on.

## Actions and their output

The app runs the existing commands with each action's `argv` and shows the command's own message (stdout or stderr) after it: `approve`, `reject --note`, `answer --text`, `run`, `ready`, `resume [--note] [--budget]`, `steer`, `test`, `test pass|fail`, `next confirm|decline`, `idea accept|dismiss`, `note dismiss`, `update --yes`, `daemon start`, `daemon resume-starts`.

## Not in the first cut

No command exists yet for Shape (ADR 0029 is proposed), the chat, away rules, held-for-you, night quiet and the app's own settings. The app shows these places as clearly marked "later" states, and posts no notifications: the daemon's banner stays the one notifier (`desk-notify.ts`).
