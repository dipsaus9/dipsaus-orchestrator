# 0030 The Mac app, a shell on the CLI

Status: accepted on 2026-12-29 from the maintainer's decisions of that day (section 5), which approved the design in `docs/design/dipo-v3/` and asked to build it. The wording is approved under the maintainer's standing permission for ADR wording.

## Decision in short

- **One native Mac app** is dipo's interface for the maintainer: SwiftUI, in `apps/mac` outside the Bun workspace, built with Swift Package Manager and assembled into `dipo.app`. The Bun daemon stays the engine (0004, 0005).
- **The app is a shell on the CLI.** Every place and every action of the app is a `dipo` command first. The app runs the `dipo` binary and reads its `--json` output; it has no other way into the daemon. Whatever the app shows, `dipo <command> --json` prints, so Claude sessions keep driving dipo through the CLI and a screen can always be reproduced from a terminal.
- **The engine computes, the CLI prints, the app draws.** Each view the app shows is an engine read in the contract (0005), printed by one CLI command; neither the CLI nor the app derives a count, order, cause or recommendation (0009's thin-client rule, applied to both). Two commands read outside the daemon because they must work when it is stopped: `dipo doctor` (built on `dipo daemon status` and the machine's load) and `dipo daemon logs` (the log files).
- **The TUI stays** as it is until the app works for the maintainer's daily use; a later decision retires it. Until then 0009 holds for the TUI unchanged.
- **No terminal plugin** for now; Claude sessions use the CLI.

## 1. Why a shell on the CLI

The maintainer drives dipo largely through a Claude Code session that calls the CLI, and that is where status and troubleshooting worked (`docs/design/dipo-v3/research.md`). An app with its own path into the daemon would grow powers and facts the CLI lacks, and a screen could no longer be reproduced by a session. Running the CLI keeps one mechanism (0001): one set of commands, one vocabulary, one place where a view is printed.

Options weighed:

- **A. The app runs the CLI and reads `--json` (chosen).** One mechanism; parity by construction; every screen shows the command it is made of. Cost: a process per read, so the app polls only the place on screen (every 3 seconds, and at once after an action) instead of streaming; the load is measured once the app runs, and a combined read is added if it is too high.
- B. The app speaks the daemon's socket protocol like the TUI. Faster and live, but a second client of the contract in a second language, and nothing keeps the CLI equal to it.
- C. A web UI in a native shell. Rejected by the maintainer on 2026-12-29: it must feel native.

## 2. The app

- **SwiftUI, macOS 15 or later**, one window with a sidebar (Desk, Board, Shape, Plan, Insights, Health, pinned stories, Briefing), a toolbar with the office picker, the pulse and a jump field (`⌘K`), and a menu bar item with the count and the asks, part of the same app. Keys: `⌘1` to `⌘6` move between places; lowercase reads, capitals spend, start, merge or destroy (`docs/design/dipo-v3/spec.md`).
- **The binary and its environment.** An app opened from Finder gets launchd's `PATH`, which lacks `~/.local/bin` and Homebrew. The app resolves the `dipo` path and the environment once from a login shell (or a path set in its settings) and runs every command with it. Every read sets `DIPO_NO_DAEMON_START=1`, so a poll never starts the daemon; only the app's explicit "Start dipo" runs `dipo daemon start`.
- **The JSON it reads** is described in `docs/design/dipo-v3/cli-json.md`. The contract's zod schemas are the source (0004): each command commits a golden JSON fixture that `bun test` validates against its schema and the Swift tests decode. Compatibility follows the binary's version (`dipo --version --json`, 0005). The app passes `--office` on every office command, appends nothing to an action's argv but the text the maintainer typed, and shows a failed command's own message. A field the app does not know is ignored; a missing field shows as unknown, never guessed.
- **Alerts.** The daemon's banner (`desk-notify.ts`) stays the one notifier; the app posts no notifications in the first cut.
- **Building and testing** are local: `bun run mac:build` assembles `apps/mac/dist/dipo.app` (Info.plist, bundle id, ad-hoc signature); `bun run mac:test` runs the Swift tests. Both need macOS with the Swift toolchain, and they sit outside `bun run verify` (0017). dipo's own Linux boxes cannot build SwiftUI, so changes to `apps/mac` are built by a builder on the Mac, or tested by the maintainer at the test gate, until a later decision gives boxes a way to build Swift. CI runs no Swift job yet, and the app is not in a release yet (0016).

## 3. What the engine and CLI add

New engine reads and the CLI commands that print them, each with `--json`: `dipo offices`, `dipo pulse`, `dipo board`, `dipo story <id>`, `dipo why <id>`, `dipo briefing --since`, `dipo doctor`, `dipo insights`, `dipo plan`; new fields on each item of `dipo desk --json` and on each desk action (the full argv); and `--story`, `--around-stop` and `--json` on `dipo daemon logs`. Their shapes are in `cli-json.md`.

`dipo why` is built on the why digest the chat's `why` tool already reads (0025): the digest gains one diagnosis, the first rule that matches in a fixed table of causes, with what it checked, the run's pattern, what was tried and a recommendation where a rule makes one. The chat and the CLI read the same digest; the TUI is unchanged.

## 4. Not in the first cut

Shape (0029 is proposed), the chat, away rules, held-for-you, night quiet and the app's own settings have no command yet; the app shows those places as marked "later" states. Actions that need an id typed at a terminal (`discard`, `drop --delete-branch`) stay CLI-only.

## 5. The maintainer's decisions of 2026-12-29

One interface, not two; native SwiftUI over a web UI; the app is a shell on the CLI and everything stays callable; troubleshooting must be quick; the Desk shows one thing at a time; the TUI stays until the app works; no terminal plugin for now; "build it fully". The open items of the design's section 9 take their recommended answers, recorded in `spec.md`; 9.11 (the menu bar item) is in, as part of the one app: the approved frames include it (frame 11).

## What this changes in other decisions

0004 (one language, the repository layout: `apps/mac` is the Swift exception), 0017 (the Swift tests run apart), 0016 (the app is not released yet), 0003 (a desktop client leaves Later) and 0005 (the desktop client opens no listener). Each of those files says so and carries a Replaced line.

## Replaced

- (none: this is a new decision)
