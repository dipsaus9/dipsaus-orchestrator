# dipo for Mac

The native Mac app (ADR 0030): a SwiftUI shell on the dipo CLI. Every place and every action is a
`dipo` command; the app runs the binary and reads its `--json` output (`docs/design/dipo-v3/cli-json.md`).
It has no other way into the daemon, and every screen shows the command it is made of, with Copy.

It needs macOS 15 or later on Apple silicon and the Swift toolchain. The Command Line Tools are
enough; Xcode is not needed. The package is outside the Bun workspace, so `bun run verify` does not
build or test it.

## Build

```sh
bun run mac:build          # apps/mac/dist/dipo.app, release, signed ad hoc
```

`apps/mac/scripts/bundle.sh` does the same from any directory.

## Run with fixtures (no daemon)

```sh
bun run mac:run            # DIPO_APP_FIXTURES=Fixtures swift run DipoApp
```

With `DIPO_APP_FIXTURES` set to a directory, the app answers every command from JSON files in it
instead of running `dipo`. A file is named by the command's leading words joined by `-`:
`board.json`, `desk.json`, `story-DIPO-643.json`, `why-DIPO-535.json`, and
`daemon-logs-DIPO-535.json` for `dipo daemon logs --story DIPO-535`. A file that holds an `error`
object answers as a failed command (`ready-DIPO-654.json` shows a failed action). A file with
`"$printed": true` answers as a command that printed `stdout`/`stderr` and exited with `exit`, as
existing commands such as `desk` print their errors on stderr. An action without a file succeeds
with a "Done (fixture)" message.

Other states lay a folder over the root:

- `DIPO_APP_FIXTURE_STATE=<name>` reads `Fixtures/states/<name>/` first: `clear` (nothing needs
  you), `board-quiet`, `board-paused`, `daemon-stopped`, `updating`, `health-problem`, `story-done`, `no-office`.
- Picking another office reads `Fixtures/offices/<office id>/` first (the presentations office
  shows a new office's profile card).

Fixture mode keeps its settings (office, pins) apart from the real app's.

## Run against the real CLI

Open `dist/dipo.app`, or `swift run DipoApp` from `apps/mac`. An app opened from Finder has
launchd's short environment, so the app reads your login shell's whole environment once per
session (`$SHELL -ilc 'env -0'`, at most 5 seconds, never retried) and runs every command in it. It
finds `dipo` in this order: the path set in Settings (⌘,), `dipo` on that PATH, then
`~/.local/bin/dipo`.

Every command runs with `DIPO_NO_DAEMON_START=1`, so nothing the app reads or does starts the
daemon. When the daemon is stopped the window says so; its "Start dipo" button is the one place
that runs `dipo daemon start`, without that variable. Office commands get `--office <id>` from
`dipo offices`; with no office, no office command runs and the window says so. The pulse is read
for as long as the app runs (every 3 seconds while the window is visible, every 30 while it is not),
so the menu bar count stays live. The place on screen is read every 3 seconds and at once after an
action, slow places (Plan, Insights, Briefing) less often, and not at all while the window is
hidden, minimised or covered.

An action runs its `argv` from the JSON and appends only what you choose or type: a `choice`
(`--budget +25%`) and its `text` (after its flag, or at the end for `position: "end"`). An action
with `confirm: true`, and every doctor fix, asks in a sheet first. Single-letter keys do nothing
while a text field has the focus.

The app posts no notifications: the daemon's banner stays the one notifier. The menu bar item
shows the count and the asks.

## Keys

`⌘1` to `⌘6` move between Desk, Board, Shape, Plan, Insights and Health; `⌘K` jumps (`#535` opens a
story); `⌘J` opens the chat inspector; `⌘0` the offices; `⌘R` reads again. On the Desk `↑` and `↓`
move between asks. Each button shows its key: lowercase keys read, capitals spend, start, merge or
destroy (`A` approve, `B` send back, `S` start, `R` resume, `T` top up, `Y` set Ready, `U` update,
`F` file, `D` drop), as the JSON's actions name them.

## Test

```sh
bun run mac:test           # apps/mac/scripts/test.sh: swift test with swift-testing
```

With only the Command Line Tools, swift-testing lives outside the default framework path, so
`scripts/test.sh` adds the flags; with Xcode, plain `swift test` works. The tests decode every
fixture (and the CLI's golden fixtures in `packages/cli/test/fixtures/app/` once they exist), check
the argv the app builds, the fixture runner, the real runner against a stand-in `dipo` script, the
Desk's focus, and that an action reads the place again at once. Temporary files go under
`DIPO_TMP` (fallback `/tmp`).

## Snapshots

```sh
bun run mac:snapshots      # apps/mac/dist/snapshots/*.png, 1440×900 at 2x
```

`DipoSnapshots` renders each place and state from the fixtures with SwiftUI's `ImageRenderer`,
named like the design's frames (`docs/design/dipo-v3/frames/`), to compare the two. Scroll views
and text inputs draw as static views in a snapshot.

## Layout

- `Sources/DipoKit`: the models of the CLI's JSON (tolerant: unknown fields ignored, missing ones
  nil, a bad list element dropped, open enums keep new values), the runners (real and fixture),
  and the observable session and polling stores.
- `Sources/DipoUI`: the SwiftUI views, shared by the app and the snapshot tool.
- `Sources/DipoApp`: the app: window, menu bar item, settings, menu commands.
- `Sources/DipoSnapshots`: the snapshot tool.
- `Fixtures`: sample JSON for every command and state, matching the design's sample content.

Shape, the chat, away rules and alerts have no CLI command yet; the app shows them as "later".
