# 0030 The Mac app, a shell on the CLI

Status: accepted on 2026-12-29 from the maintainer's decisions of that day (below), which approved the design in `docs/design/dipo-v3/` and asked to build it. The wording is approved under the maintainer's standing permission for ADR wording.

## Decision in short

- **One native Mac app** is dipo's interface for the maintainer: SwiftUI, in `apps/mac`, built with Swift Package Manager into `dipo.app`. The Bun daemon stays the engine (0004, 0006).
- **The app is a shell on the CLI.** Every place and every action of the app is a `dipo` command first. The app runs the `dipo` binary and reads its `--json` output; it has no other way into the daemon. Whatever the app shows, `dipo <command> --json` prints, so Claude sessions keep driving dipo through the CLI and a screen can always be reproduced from a terminal.
- **The engine computes, the CLI prints, the app draws.** Each view the app shows is an engine read in the contract (0005), printed by one CLI command; neither the CLI nor the app derives a count, order, cause or recommendation (0009's thin-client rule, applied to both).
- **The TUI stays** as it is until the app works for the maintainer's daily use; then a later decision retires it. Until then 0009 holds for the TUI unchanged.
- **No terminal plugin** for now; Claude sessions use the CLI.

## 1. Why a shell on the CLI

The maintainer drives dipo largely through a Claude Code session that calls the CLI, and that is where status and troubleshooting worked (`docs/design/dipo-v3/research.md`). An app with its own path into the daemon would grow powers and facts the CLI lacks, and a screen could no longer be reproduced by a session. Running the CLI keeps one mechanism (0001): one set of commands, one vocabulary, one place where a view is printed.

Options weighed:

- **A. The app runs the CLI and reads `--json` (chosen).** One mechanism; parity by construction; every screen shows the command it is made of. Cost: a process per read, so the app polls the place on screen (every 2 seconds, and at once after an action) instead of streaming.
- B. The app speaks the daemon's socket protocol like the TUI. Faster and live, but a second client of the contract in a second language, and nothing keeps the CLI equal to it.
- C. A web UI in a native shell. Rejected by the maintainer on 2026-12-29: it must feel native.

## 2. The app

- **SwiftUI, macOS 15 or later**, one window with a sidebar (Desk, Board, Shape, Plan, Insights, Health, pinned stories, Briefing), a toolbar with the office picker, the pulse and a jump field (`⌘K`), and a menu bar item with the count. Keys: `⌘1` to `⌘6` move between places; lowercase reads, capitals spend, start, merge or destroy (`docs/design/dipo-v3/spec.md`).
- **The binary it runs** is the `dipo` found on `PATH`, or the path set in the app's settings. Each read is `dipo <command> --json [--office <id>]`; each action is the same command the CLI documents, and a failed command shows its own message.
- **The JSON it reads** is specified in `docs/design/dipo-v3/cli-json.md`, versioned with a top-level `v`. A field the app does not know is ignored; a missing field shows as unknown, never guessed.
- **Alerts** are macOS notifications posted by the app for the asks the engine marks `now`; later asks join one alert per interval, none during night quiet. The daemon's own banner (`desk-notify.ts`) stays for TUI users; when the app runs, its setting turns the daemon's banners off so there is one notifier per machine.
- **Building and testing** are local: `bun run mac:build` builds `apps/mac/dist/dipo.app`, `bun run mac:test` runs the Swift tests. Both need macOS with the Swift toolchain. dipo's own Linux boxes cannot build SwiftUI, so stories that change `apps/mac` are built by a builder on the Mac, or tested by the maintainer at the test gate, until a later decision gives boxes a way to build Swift. CI runs no Swift job yet (0016).

## 3. What the engine and CLI add

New engine reads and the CLI commands that print them, each with `--json`: `dipo offices`, `dipo pulse`, `dipo board`, `dipo story <id>`, `dipo why <id>`, `dipo logs <id>`, `dipo briefing`, `dipo doctor`, `dipo insights`, `dipo plan`, and new fields on `dipo desk` (lanes, the question, options, actions with their command). Their shapes are in `cli-json.md`. `dipo why` prints one diagnosis from a fixed table of causes and replaces the cause the TUI and the chat print for a stop (one mechanism).

## 4. The maintainer's decisions of 2026-12-29

One interface, not two; native SwiftUI over a web UI; the app is a shell on the CLI and everything stays callable; troubleshooting must be quick; the Desk shows one thing at a time; the TUI stays until the app works; no terminal plugin for now; "build it fully". The open items of the design's section 9 take their recommended answers, recorded in `spec.md`.

## Replaced

- (none; 0009 keeps describing the TUI until a later decision retires it)
