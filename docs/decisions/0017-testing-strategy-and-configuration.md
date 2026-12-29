# 0017 Testing strategy and configuration format

Status: accepted. First written 2026-10-10 (spike DIPO-14). Rewritten 2026-10-24 for the simplified design. The research behind the rewrite is in `docs/research/2026-10-24-simplification-audit.md`.

## Decision in short

- **Tests never call Claude.** They replay recorded Claude Code sessions through the real adapter.
- **Tests use real tools.** git and the Backlog CLI run for real in temporary directories.
- **Tests stay deterministic.** Time and ids are injected.
- **Configuration** is YAML in `.dipo/`, validated by strict zod schemas. It holds only keys that code reads, and every key has a default.

## Part 1. Testing

### 1. Test layers

All tests are plain `bun test` files using `describe`, `it` and `expect`, except the Mac app's Swift tests, which run with `bun run mac:test` on macOS, outside `bun run verify` (0030). Golden files are compared with `toEqual`, and rewritten only with `DIPO_UPDATE_GOLDEN=1`.

| Layer | Covers | Where |
|---|---|---|
| Unit | Pure logic: the Ready gate, selection, slugs, caps, config parsing, the stream parser, the scrubber | Next to the source, `*.test.ts` |
| Contract | The zod schemas: fixtures parse, old fixtures still parse, the generated JSON Schema files are current, every recording parses | `packages/contract/test/`, `packages/engine/test/contract/` |
| Engine | The engine as one unit, with the fake worker, a real `dipo.db` in a temporary state directory, an injected clock and ids, and real git and Backlog fixtures | `packages/engine/test/engine/` |
| Integration | Our wrappers on real temporary repositories: git, the Backlog CLI, the scan, the daemon and client over a real socket, the box backend on macOS | `packages/*/test/integration/` |
| TUI | Ink components rendered from golden event logs | `packages/tui/test/` |
| Live | Real Claude: capturing recordings, and the maintainer's live smoke run before a release (0016) | `tools/recordings/`, never a test file |

- **CI-only tests.** Files named `*.ci.test.ts` register their tests only when `DIPO_TEST_CI=1`, which a lint rule checks. CI sets it. Local `bun test` stays under about 60 seconds, and a slow or timing-sensitive test goes CI only. Correctness rules never go CI only.
- **Timeouts.** Bun's default per-test timeout stays. The CI command passes each test's CI timeout on the command line. A slow test sets its own with `it(name, fn, ms)`.
- **Isolation from the live daemon.** Every test process carries `DIPO_TEST=1`, and its own `DIPO_HOME` and `DIPO_RUNTIME_DIR` under `DIPO_TMP` (fallback `/tmp`), from `packages/testkit/src/test-env.ts`. With that marker, dipo refuses the maintainer's real state, log and runtime folders. Temp paths stay short, because a socket path must fit 100 bytes (0005).
- **No automated end-to-end run.** The whole loop against real GitHub and a real box is proven by the maintainer's hand runs and the release smoke run (0016), not by a test: GitHub's macOS runners cannot run Apple `container`, and the box tests (`*.box.test.ts`) run only by hand with `DIPO_TEST_BOX=1`. The maintainer chose this on 2026-11-02.

### 2. The fake worker

The fake replaces the **subprocess**, not the adapter. The platform module's spawn is injectable. In tests it returns a process whose output and exit come from a recording, the real Claude adapter parses it (0008), and the real engine reacts. For engine tests that need no Claude detail, a `ScriptedWorker` emits worker events directly. A contract test checks that every script could come from a recording.

**Recordings.** One directory per scenario: `packages/engine/test/recordings/claude-cli/<scenario>/`, holding `stream.jsonl` and `meta.json`.
- Each line of `stream.jsonl` is `{ t, ch: stdout | stderr | exit, data }`. (Older recordings may carry `hook` lines from before 2026-10-24; replay ignores them.)
- `meta.json` holds the Claude Code version, the flags, the capture date, the prompt's size and hash (never the prompt), the expected outcome, and `synthetic` or `derivedFrom` when the recording was not captured live.

**Replay.** The fake advances the injected clock by the recorded time steps instead of sleeping. SIGINT jumps to the recorded tail, and SIGTERM ends with exit 143 and no result.

**Scenarios** cover what the engine decides from a session's output:
- success, with tools and subagents;
- the CLI's turn backstop and the engine's token cap;
- an interrupt, a SIGTERM, a stream cut mid-line, zeroed crash totals;
- a rejected plan limit and an API retry;
- `apiKeySource` not `none`, and an unplanned model;
- a start failure (auth, billing, start-up), an invalid report, a prompt that is too long;
- a stall, a compaction, a blocked report with a question;
- stream drift.

Scenarios whose outcome code decides from git, CI or the reviewer are engine tests with a successful recording, not special recordings.

**Capture.** `bun run recordings:capture <scenario>` is a dev script, never a test:
1. It builds a synthetic fixture repository in a temp directory, never a real project.
2. It runs `claude` with the launch plan the adapter itself builds.
3. It holds every line in memory, then scrubs it and writes only the scrubbed result. The raw stream never touches disk.

**Scrubbing.** The repository is public, so the scrubber works from an allowlist per channel and message type. It keeps the structural fields, ids, usage numbers and every field the adapter maps to a decision. Every other string becomes `[redacted sha256:<12 hex> len:<n>]`.
- **Normalised.** Ids become stable placeholders. Paths become `${WORKDIR}`, `${HOME}` and the like.
- **Unknown types** are redacted whole and reported.
- **A secret scan** for known token shapes and the real home path aborts the capture on any hit. It also runs as a unit test over every committed recording.

**Refresh** is on demand: after a Claude Code minor update, an adapter drift notice (0008), or a change to the adapter. `bun run recordings:status` lists recordings older than the installed Claude Code.

### 3. Real repositories

- **Temp repositories.** `withTempRepo` creates a repository under a short temp path, applies a fixture tree, and removes it afterwards unless `DIPO_TEST_KEEP=1`.
- **Isolated git.** Every git call in tests runs with `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`, `HOME` set to the temp directory, fixed authors and dates, and no signing.
- **A real remote.** A bare repository in the temp directory is `origin`, so push and fetch are real, with no network.
- **The Backlog CLI** is the pinned `backlog.md` devDependency. A fixture project generated by that CLI is checked in, and tests change it only through the CLI, as the product does.
- **A clean environment.** Tests run with no `ANTHROPIC_*`, `CLAUDE_*` or `GH_*` variables and no network.

### 4. Determinism

- **Time.** The engine reads time only through an injected `Clock`, and a lint rule bans `Date.now`, `new Date()` and global timers outside the platform module.
- **Ids** come from an injected `IdSource`; tests use sequential ids.
- **Order.** `bunfig.toml` sets `randomize = true`, and `retry` stays 0: a flaky test is a bug.

## Part 2. Configuration

### 5. Format and files

YAML 1.2, parsed with `Bun.YAML.parse` behind the platform module and validated with zod. YAML gives comments, readable nesting, the same format as Backlog.md's `config.yml`, and the natural frontmatter for role files.

```
<repo>/.dipo/
  office.yaml        # the office's configuration (committed)
  roles/<name>.md    # a role: YAML frontmatter plus instructions (committed)
  memory.md          # the standing rules of the chat's memory, one per line (committed)
  .gitignore         # office.local.yaml
  office.local.yaml  # machine-local; never committed
<state>/config.yaml  # software settings: daemon.autostart, spend alerts, notify.desk (0005, 0009)
```

`dipo config migrate` writes the checkout's `office.yaml`; that file reaches the base through a PR, and the daemon reads it once the PR merges.

A sample `office.yaml`. Every key is optional and has a default; the keys and their meaning belong to the ADRs named in the comments.

```yaml
# yaml-language-server: $schema=https://<release-url>/office.schema.json
version: 16
tiers:            # 0008
  S: { model: sonnet, effort: low,    budgetTokens: 500000,  maxTurns: 90,  maxMinutes: 45,  loops: 3 }
  M: { model: sonnet, effort: medium, budgetTokens: 800000,  maxTurns: 200, maxMinutes: 90,  loops: 5 }
  L: { model: opus,   effort: high,   budgetTokens: 2000000, maxTurns: 300, maxMinutes: 180, loops: 8 }
review: { model: opus, effort: high, maxRounds: 3, maxTurns: 60, maxMinutes: 30, budgetTokens: 200000 }  # 0002
caps: { parallelRuns: 3, ciAttempts: 2, conflictAttempts: 2 }      # 0002
merge: { autoMerge: true, waitLabels: [], checksWaitMinutes: 30 }  # 0002
nextUp: { autoStart: none }                                        # 0010
box: { files: [], localPorts: [] }                                 # 0008
scan: { model: sonnet, effort: low, budgetTokens: 100000, maxMinutes: 5 }  # 0013
story: { bannedPhrases: [...], securityPhrases: [...] }            # 0012
prompt: { contractMax: 12000 }                                     # 0014
base: main                                                         # 0010
worktree: { root: "../{repo}.worktrees" }                          # 0010
scripts: { verify: bun run verify }                                # 0013
```

**Role files.** `.dipo/roles/<name>.md` holds one role. The name is the file name without `.md` and is a role name: lowercase letters, digits and hyphens, starting with a letter. `reviewer`, `assistant`, `planner`, `auditor` and `scanner` are reserved because they stay engine code (`planner` stays reserved so that no file takes the name of the role the assistant replaced, 0026); a file with one of them is an error. The file is YAML frontmatter between `---` lines, then the instructions as Markdown. The frontmatter keys:

- `version`: required integer, `1` (section 7).
- `purpose`: required, one line.
- `model`, `effort`: optional; they override the tier's for this role (vision). They are read and kept; a later story uses them.
- `kind`: optional, one of `code`, `design` or `docs` (0001); a file without it is a code role. Any other value is an error naming the file, the key and the three values. The Ready gate's roster carries each role's kind, and a role that is not `code` is a non-code role.

The frontmatter is a strict schema as in section 6: an unknown key is an error naming the file, the key path and that the key may need a newer dipo. Allowed tools are not a key; the adapter names the tools per kind (0008). The body is the role's instructions, and an empty body is an error. The files are read at the base commit from git's objects, never the checkout, as `office.yaml` is, and again when they change on the base through the same poll. An invalid file leaves only that role out of the roster and raises one notice naming the file and the problem; the other roles and the office's runs are unaffected.

**The memory file.** `.dipo/memory.md` holds the maintainer's standing rules (0028): Markdown with one rule per line, `- <text> (<YYYY-MM-DD>)` and an optional `[path]` or `[ADR n]` after the day; blank lines and `#` headings are free. A rule's text is at most 240 characters and the file holds at most 40 rules. It is read at the base commit from git's objects, as the role files are, and again when it changes on the base. A line that is not a rule, a text over 240 characters and a 41st rule leave out that line only and raise one notice naming the file and the line; a missing file is no rules. The structural check of a backlog PR (0010) applies the same parser and refuses a file with such a line. Its two settings are `memory.ruleDays` (default 180) and `memory.watchDays` (default 60), the days after which a rule or a watch item shows as stale (0028); both are defaults of the schema, so an office file that does not set them needs no re-pin, and one that does is refused by a binary without them until dipo is rebuilt and pinned again.

**The seed.** The developer role starts as a file. Office init (0010) writes `.dipo/roles/developer.md` with `version: 1`, a one-line purpose and the bundled developer instructions as the body, and adds `role:developer` to every open story without a role label. Both steps are planned only while the base's `.dipo/roles/` holds no role file, and each is target-state, so a second init adds no commit. The bundled text stays in the binary as the seed text.

### 6. Precedence and validation

- **Precedence**, lowest to highest: built-in defaults, then `office.yaml`, then the allowlisted keys of `office.local.yaml`, then flags on a single command. Objects merge per key, and lists and scalars replace. There is no user-level layer, because offices are isolated.
- **The local file** accepts only `timeouts.*`, `privacy.*` and `retention.*`. `privacy.*` and `retention.*` are accepted only there: in the committed file they are an error that names the key and points to the local file.
- **Strict schemas.** `z.strictObject` turns an unknown key into an error that names the file, the key path and "this key may need a newer dipo". An office with an invalid file starts no new runs and shows the error; other offices are unaffected.
- **When config is read.** At daemon start, on `office.reloadConfig`, and whenever a fetch changes the file on the base. The base commit (`refs/remotes/<remote>/<base>`) is the one source of the committed `office.yaml` at each of these, never the maintainer's checkout; only `office.local.yaml` is read from the checkout, and a repository with no remote base ref yet reads the checkout with a notice until the first fetch creates the ref. A run keeps the configuration snapshot it started with (`runs.config_hash`, 0007).
- **JSON Schema.** The schemas are exported to `office.schema.json` and `config.schema.json` for editor completion. A contract test fails when the committed files differ from the export.

### 7. Versioning

- Every file has a required integer `version`. A file newer than the binary is refused with "upgrade dipo". A file older than the binary reads is refused with the version it holds, the one it needs, and what to do.
- **One squash before 1.0.** The office file is at version 16 and `config.yaml` at version 4. They keep only the keys code reads, and every key has a default. The upgrades from earlier versions were dropped before 1.0 (2026-11-03), so the binary reads only these versions.
- **After that,** adding a key with a default needs no version bump. A version changes only when a key's meaning or shape changes. The binary then carries the upgrade from the version before as a list of steps that the load and `dipo config migrate` both apply; the list is empty now, so `dipo config migrate` reports a current file as current and refuses an older one with the load's message.
- **Rewriting a file.** Only `dipo config migrate` rewrites a configuration file. It uses the `yaml` library's document API, which keeps comments, and the change shows as a normal git diff. One exception: the privacy toggle rewrites `office.local.yaml` at the current version, through the same function; it drops that file's comments and puts a header on top.

## Replaced

- A version bump for every added key (2026-10-12). It produced 13 office versions in 15 days. Replaced by the reset to version 14 and defaults (2026-10-24).
- The migration of office files from versions 1 to 15 with warnings for retired keys, and `config.yaml` versions 1 to 3 (2026-10-24). Replaced by the squash: an older file is refused (2026-11-03).
- About 150 office keys across 17 sections, including `permissions`, `sandbox`, `storyPr`, `mergeSlot.requiredChecks`, `scope.*`, `worker.plugins`, `worker.web`, and `worktree.files`, `ports`, `env` and `post_create`. Each served a mechanism that is gone (2026-10-24).
- `sandbox.toolchainReadPaths` in the local file, with its `.npmrc` checks (2026-10-18). Gone with the Mac sandbox (0008).
- Recordings and scenarios for the permission wait, `needs-permission`, credit holds and the Mac sandbox safety checks (2026-10-10, 2026-10-12). Gone with the box (0008); the escape probe is the box's safety test.
- Recording usage kept for 0014's measurement. The measurement left 0014 (2026-10-24); the usage fields are still kept for the usage arithmetic tests.
- Every test a plain `bun test` file (2026-10-10). The Mac app's Swift tests run apart, on macOS (0030, 2026-12-29).
