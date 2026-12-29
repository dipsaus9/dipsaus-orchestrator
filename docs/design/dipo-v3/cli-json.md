# dipo v3: the CLI's JSON, which the Mac app reads

The Mac app is a shell on the CLI (0030). This file says which commands the app runs and what their `--json` prints, in short. **The schemas are the source**, not this file (0004, 0005): the contract's zod schemas in `packages/contract/src/app-office.ts` (the desk, pulse, board, briefing, insights, plan, `usage.today`, `dipo offices`, `dipo doctor` and the error object) and `packages/contract/src/app-story.ts` (the actions, the story page, the diagnosis and the story's log lines). Each command commits a golden JSON fixture under `packages/cli/test/fixtures/app/<command>.json` that `bun test` parses with its schema to exactly itself and the Swift tests decode; the examples below are cut from those fixtures. Where this prose and a schema differ, the schema wins and this file is corrected.

## Rules

- **Office.** The app's working directory is never an office, so the app passes `--office <id>` (an `off_<ulid>` from `dipo offices`) on every office command. Commands that are not office commands (`offices`, `doctor`, `daemon …`, `--version`) take none.
- **One object.** With `--json`, a new command prints exactly one JSON object on stdout, with `"at"` (epoch milliseconds when the engine built it). Compatibility follows the binary's version (`dipo --version --json`, 0005); there is no separate schema version. Existing commands keep their output; only the additions below change them.
- **Failure.** For the new commands, an object with an `error` key (`{ "error": { "code": "…", "message": "…" } }`, the message written for the maintainer) marks a failure, on stdout. Exit codes are per command, as today (for example `daemon status` exits 1 or 3 with a status object, and `gate` and `run` exit 1 on a normal refusal); the app reads the object, not the exit code alone. Existing `--json` commands (`desk`, `ideas`, `office profile`) keep printing errors on stderr; the app shows that text.
- **No daemon start from a read.** `DIPO_NO_DAEMON_START=1` is a per-process override of the existing `daemon.autostart` setting (as if it were false), not a second switch. With it in the environment, a command that would start the daemon fails with `error.code: "daemon.stopped"` instead. The app sets it on every read; only its explicit "Start dipo" runs `dipo daemon start`, without it.
- **Units.** Times are epoch milliseconds in new fields (existing fields keep their format). Money is US dollars. Shares are 0 to 1. `tone` is `ok`, `warn`, `bad`, `dim` or `plain`; the app always shows the text too.
- **Null.** A value dipo does not record, or cannot read right now, is null, never guessed; each section below names its nullable fields. A field the schema does not mark nullable is always there.
- **Actions** (`AppAction`). An action carries its whole argv: `{ "key": "A", "label": "Approve", "primary": false, "argv": ["approve", "DIPO-641", "--office", "off_…"], "text": null }`. The app runs `dipo <argv…>`, then appends the chosen `choice` (its `flag` and the option's `value`), then the typed text where `text` says:
  - `text` is null (nothing is typed), `{ "flag": "--note" }` or `{ "flag": "--text" }` (the text follows the flag), or `{ "position": "end" }` (a positional argument, as for `steer`). `"required": true` on either object means the command refuses to run without the text, so the app does not run it empty.
  - `choice`, when present, is `{ "flag": "--budget", "options": [ { "label": "+50%", "detail": "500,000 more tokens, 1,500,000 in all", "value": "+50%" } ] }`: the maintainer picks one option before the action runs. The engine builds the options, each with its effect in `detail`.
  - `--yes` is already in `argv` where the CLI would ask, and such an action carries `"confirm": true` (from `commands.describe`): the app shows its own confirm sheet before it runs it. `confirm` is absent otherwise.
  - `primary` marks the action the app draws as the main button; on a gate that waits for the maintainer to read decision wording or a protected path no action is primary (spec 6.3).
  - The app appends nothing but the choice and the typed text. Commands that need the id typed at a terminal (`discard`, `drop --delete-branch`) are never offered as actions.
- **Keys** (spec 6.15). Each command has one key everywhere: capitals spend, start, merge or destroy, lowercase reads and types. `A` approve, `B` send back, `T` top up and resume, `R` resume, `F` file an idea as a draft, `S` start (`run`, `next confirm`, `daemon start`), `Y` set Ready, `U` update, `D` drop, `M` steer, `N` decline a next-up offer, `t` type an answer. Less common ones on the desk and board: `H` hand test, `P` park or pass a test, `X` fail a test, `L` lift the paused starts, `x` dismiss an idea or note, `r` rescan; an office profile's actions use `A`, `E`, `X`, `K`, `N`, `I`, `C` and a digit for `pick`. A key taken earlier on the same item moves to the first free digit, so the keys of one item are unique. Not yet one key everywhere: a diagnosis passes and fails a test with `A` and `B`, starts the test box with `S` and lifts paused starts with `R`.
- **Ids.** `story` is the display id (`"DIPO-643"`). Unknown fields are ignored by the app.

## `dipo offices --json` (new; not an office command)

```json
{ "at": 0, "spendTodayAll": 5.3,
  "offices": [ { "id": "off_01J…", "name": "dipsaus-orchestrator", "path": "/…",
                 "forYou": 3, "running": 2, "spendToday": 4.1 },
               { "id": "off_01J…", "name": "presentations", "path": "/…",
                 "forYou": null, "running": null, "spendToday": null } ] }
```

Schema `OfficesOutput`. The counts and `spendToday` come from each office's pulse and are null when it cannot be read (an office that is not loaded). With no daemon running, the command prints the error object (`daemon.stopped`). `spendTodayAll` is `usage.today`'s total over all offices. Spend is the estimated cost of the UTC day: 0 on a day with no usage, null only when the usage meter cannot be read or tokens were spent with no cost reported (0008).

## `dipo pulse --json` (new)

The toolbar line and the menu bar count.

```json
{ "at": 0, "office": "dipsaus-orchestrator",
  "daemon": "running",                   // starting | recovering | running | draining (0005), or stopped | unresponsive
  "forYou": 3, "running": 2,
  "held": null,                          // always null until held-for-you is built
  "paused": null,                        // { "reason": "plan limit", "until": 0 } while starts are paused; until is null when only a check or you lift it
  "spendToday": 4.1,
  "calm": "2 running, all on track · 1 slot free · nothing stopped in the last 24 hours",
  "later": { "count": 4, "text": "4 when you have a moment · proposals 2 · notes 1 · ideas 1" } }
```

Schema `PulseOutput` (`office.pulse` plus the daemon's state). `later` is the Desk's later lane folded into one line (`text` is `""` when it is empty). While the daemon is stopped or unresponsive nothing is counted: `forYou`, `running`, `spendToday` and `later` are null, `office` is the id asked for and `calm` says how to start it (`pulse-stopped.json`). Spend is as in `dipo offices`: 0 on a day with no usage.

## `dipo desk --json` (existing; fields added to each item)

The output stays an array of `DeskItem`, in the engine's order. Each item gains:

- `itemKey`: the item's stable key (`deskItemKey`, as the daemon's banner uses). (`key` stays the story key and `question` the question id.)
- `lane`: `blocks`, `ready` or `later`, and `laneText` (`"holds up work"`, `"a worker waits"`, `"ready to judge"`).
- `sinceMs`: `since` as epoch milliseconds (`since` keeps its ISO string).
- `ask` and `why`: the ask in one line and its reason in one line.
- `rows`: `[{ "label": "Proof", "text": "…", "tone": "ok" }]`.
- `options`: for an answer, `[{ "label": "Per run", "detail": "…" }]`; free text is always allowed.
- `recommended`: `{ "key": "A", "rule": "…" }` only where a rule makes one, else null; never on a gate that waits for the maintainer to read decision wording or a protected path.
- `fullDetail`: the item's whole detail, which `detail` may shorten.
- Each existing `DeskAction` gains the `AppAction` fields (`key`, `label`, `primary`, `argv`, `text`, and `choice` and `confirm` where they apply); its `command`, `cli` and `consequence` stay.

Schema `AppDeskItem` (an array of it). The read behind it, `office.attention`, also counts `forYou` and folds the later lane; the pulse prints those.

## `dipo board --json` (new)

```json
{ "at": 0, "slots": { "used": 2, "total": 3, "free": 1 }, "held": null, "paused": null,
  "inFlight": [ { "story": "DIPO-643", "title": "…",
      "cells": { "build": { "text": "loop 2 of 8 · 38% of budget", "tone": "plain" }, "review": null, "ci": null, "merge": null },
      "waitingOn": { "who": "you", "text": "you: a question", "tone": "warn" } } ],
  "ready": [ { "story": "DIPO-644", "title": "…", "state": "next",    // next | ready | waits
      "reason": "Earliest milestone (m-7), priority high, shares no files with running stories",
      "after": null, "actions": [ { "key": "S", "label": "Start", "primary": true, "argv": ["run", "DIPO-644", "--office", "off_…"], "text": null } ] },
    { "story": "DIPO-646", "title": "…", "state": "waits", "reason": "…", "after": [ "DIPO-644" ], "actions": [] } ],
  "notReady": [ { "story": "DIPO-650", "title": "…", "state": "gate",  // gate | refined
      "reason": "Ready gate rule R20 fails: it has no test plan", "actions": [] } ] }
```

Schema `officeBoard`. `who` is `you`, `ci`, `reviewer`, `slot`, `main`, `budget`, `backlog-pr`, `dependency` or `nothing`. A cell is null for a stage the story has not reached. `slots.total` and `slots.free` (the slots no story holds) are null without a valid office configuration. `after` lists the stories a `waits` story waits on, and is null for the others. `held` is always null until held-for-you is built.

## `dipo story <id> --json` (new)

```json
{ "at": 0, "story": "DIPO-643", "title": "…", "tier": "M", "milestone": "m-7", "role": "developer",
  "lifecycle": "In Progress", "storyLine": "…", "description": "…",
  "now": { "text": "Loop 2 · waiting on your answer since 10:02", "tone": "warn" },
  "timeline": [ { "step": "filed", "state": "done", "at": 0, "ref": null } ],   // filed | ready | build | review | ci | merge; done | now | todo | failed
  "criteria": [ { "n": 1, "text": "…", "proof": { "kind": "worker", "text": "The worker says it is met; nothing checked it", "tone": "warn" } } ],
  "rounds": { "loops": { "used": 2, "cap": 8 }, "reviewRounds": { "used": 0, "cap": 3, "failed": 0, "note": null },
              "fixRounds": { "count": 1, "sources": { "verify": 1, "ci": 0, "review": 0, "conflict": 0 } },
              "ciAttempts": { "used": 0, "cap": 3, "note": "runs after review" },
              "budget": { "share": 0.41, "tokens": 410000, "tokenLimit": 1000000,
                          "minutes": 27, "minuteCap": 60, "turns": 12, "turnCap": 80 } },
  "steers": [ { "at": 0, "text": "…", "state": "read" } ],           // pending | sent | read
  "history": [ { "at": 0, "text": "…", "actor": "dipo" } ],
  "cost": [ { "role": "developer", "usd": 2.7, "tokens": 259000 } ],
  "live": [ { "at": 0, "text": "…" } ],
  "pr": { "number": 1047, "url": "…", "state": "open" },
  "diagnosis": null,
  "actions": [ { "key": "M", "label": "Steer", "primary": false, "argv": ["steer", "DIPO-643", "--office", "off_…"], "text": { "position": "end" } } ] }
```

Schema `StoryPage` (`story.page`). `proof.kind` is `review` (a reviewer finding or criterion result), `ci` (a CI-marked criterion), `worker` (only the worker's report) or `none`. `actor` is `dipo`, `assistant`, `you`, a role name, or `outside`. Nullable: `tier`, `milestone`, `role`; `storyLine` (null when the story's task file could not be read on the office's base, or it has no Story line) and `description` (null when it could not be read), each criterion's `text` (null then too: the criteria still carry their numbers); a timeline step's `at` and `ref`; `rounds` (before the first run) and its caps, `reviewRounds.note` and `ciAttempts.note`; a steer's `state` (its delivery failed); a cost row's `usd` (no cost reported); `pr`; and `diagnosis` (present only while the story is stopped or not starting). `live` is empty when no run is active.

## `dipo why <id> [--json]` (new)

Built on the existing why digest (views/why.ts, 0025): the digest gains one diagnosis, the first rule that matches in a fixed table of causes. The chat's `why` tool reads the same digest, so the two never disagree; the TUI is unchanged.

```json
{ "at": 0, "story": "DIPO-535", "state": "stopped",           // stopped | not-starting | running | waiting | done
  "cause": "…", "rule": "box-view-behind",                     // or "unknown"
  "checked": [ "…" ],
  "pattern": { "name": "retry-loop", "text": "…" },             // stuck-alone | underspecified | retry-loop | environment | budget, or null
  "tried": [ "…" ],
  "recommended": { "key": "T", "rule": "…" },                 // or null
  "actions": [ { "key": "T", "label": "Top up and resume", "primary": true,
                 "argv": ["resume", "DIPO-535", "--yes", "--office", "off_…"],
                 "text": { "flag": "--note", "required": true },
                 "choice": { "flag": "--budget", "options": [ { "label": "+50%", "detail": "…", "value": "+50%" } ] },
                 "confirm": true } ] }
```

Schema `Diagnosis` (`story.why`); the story page's `diagnosis` is the same object.

## `dipo daemon logs --story <id> [--around-stop] [--lines <n>] [--json]` (flags added)

The log lines of the story's runs. JSON (schema `StoryLogLines`): `{ "at": 0, "story": "DIPO-535", "runs": [ "run_01J…" ], "lines": [ { "at": 0, "level": "info", "text": "…" } ] }`. `runs` are the story's run ids the lines were picked by; null when the daemon could not name them (it was not running), and the lines are then the ones that name the story itself. Reads the log files; works with the daemon stopped.

## `dipo briefing --since <time> --json` (new)

`--since` is required: an epoch, `HH:MM` (today) or a duration (`9h`). The app passes when the maintainer last looked.

```json
{ "at": 0, "since": 0,
  "merged": [ { "story": "DIPO-645", "title": "…", "by": "rule" } ],
  "stopped": [ { "story": "DIPO-651", "cause": "…", "resolved": "…" } ],
  "byRule": [ "Reran host-failed CI jobs 1 time" ],
  "spent": 11.4,
  "groups": [ { "title": "Merge gates", "detail": "DIPO-641", "count": 1, "kind": "MERGE" } ],
  "order": [ 1, 0, 2 ], "orderReason": "…" }
```

Schema `officeBriefing`. `by` is `rule` or `you`; a stop's `resolved` is null while it stands; `spent` is null when no cost was reported; `order` indexes `groups`.

## `dipo doctor [--json]` (new; not an office command)

Built on `daemon status` (it does not repeat it) plus what the daemon reports when it runs, and the machine's load from the OS. Works with the daemon stopped.

```json
{ "at": 0, "worst": "warn",
  "parts": [ { "name": "daemon", "state": "warn", "word": "update", "text": "Running 3d 2h 5m 0s · build cdbb19e · 4 engine commits behind the base of dipsaus-orchestrator",
               "fix": { "key": "U", "label": "Update when no box runs", "primary": true,
                        "argv": ["update", "--yes", "--office", "off_…"], "text": null, "confirm": true } } ] }
```

Schema `DoctorOutput`. `fix` is an `AppAction` (above), or null when there is nothing to run; with the daemon stopped the daemon part's fix is `S` Start dipo (`["daemon", "start"]`) and the parts it cannot know say so with `word: "unknown"` (`doctor-stopped.json`). `name` is `daemon`, `offices`, `boxes`, `machine` or `outside`; `state` is `ok`, `warn` or `down`. `outside` holds only what dipo records (starts paused by the plan limit, the proxy and Safe-Chain state); a service dipo does not watch is not shown.

## `dipo insights [--days <n>] --json` (new)

```json
{ "at": 0, "days": 30,
  "stages": [ { "story": "DIPO-641", "ms": { "ready": 600000, "build": 2700000, "review": 1800000, "ci": 540000, "merge": 120000 } },
              { "story": "DIPO-645", "ms": { "ready": null, "build": 1500000, "review": 900000, "ci": null, "merge": 60000 } } ],
  "rounds": [ { "label": "1 review round", "count": 17 } ],
  "patterns": [ { "name": "worker-failed", "count": 9 } ],
  "findings": [ { "text": "…" } ] }
```

Schema `officeInsights`. A stage's time is null where dipo recorded no start or end for it; `patterns` are the park reasons of the stopped runs.

## `dipo plan --json` (new)

```json
{ "at": 0,
  "milestones": [ { "id": "m-7", "title": "Assistant", "done": 20, "inFlight": 3, "left": 12,
                    "blockedBy": [ "DIPO-646 waits on DIPO-644" ] },
                  { "id": null, "title": "NO MILESTONE", "done": 2, "inFlight": 0, "left": 1, "blockedBy": [] } ],
  "roles": [ { "name": "developer", "purpose": "…", "done": 30, "parked": 4 } ],
  "rules": [ { "text": "…" } ] }
```

Schema `officePlan`. `rules` are the lines of the office's `.dipo/memory.md`; `blockedBy` lists the milestone's stories that wait, with what they wait on; `id` is null for the stories without a milestone.

## The error object

Schema `AppError`: `{ "error": { "code": "daemon.stopped", "message": "no daemon is running (no dipo.pid)" } }` (`error.json`).

## Actions and their output

The app runs the existing commands with each action's `argv` and shows the command's own message (stdout or stderr) after it: `approve`, `reject --note`, `answer --text`, `run`, `ready`, `resume [--note] [--budget]`, `steer`, `park`, `drop`, `test`, `test pass|fail`, `next confirm|decline`, `idea accept|dismiss`, `note dismiss`, `update --yes`, `daemon start`, `daemon resume-starts`.

## Not in the first cut

No command exists yet for Shape (ADR 0029 is proposed), the chat, away rules, held-for-you, night quiet and the app's own settings. The app shows these places as clearly marked "later" states, and posts no notifications: the daemon's banner stays the one notifier (`desk-notify.ts`).
