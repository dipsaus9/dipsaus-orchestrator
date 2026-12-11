# dipsaus-orchestrator

Open source, code-driven orchestration product: the maintainer and a model run the maintainer's software products together, like an office or dev team, with AI filling the gaps code cannot. Read `docs/vision.md`, `docs/concepts.md`, `docs/decisions/` and `docs/research/` before making design choices. Ideas from other tools are inspiration only, never copied, except the chat, which follows the Claude Code CLI's chat (0001).

## Status

M0 to M6 are built: on 2026-12-02 every story of M3 (rituals), M4 (roster), M5 (conversation) and M6 (TUI v2, the design in `docs/design/tui-v2/`) is Done. M2 closed on 2026-11-05 after its closing hand test: up to `caps.parallelRuns` stories run at once, each started from a next-up item the maintainer confirms (0002, 0010). M1 closed on 2026-11-02 after its close-out review; the prune toward the rewritten ADRs (`docs/research/2026-10-24-simplification-audit.md`) ended on 2026-11-01, and the prune cutover gate (DIPO-351) passed on 2026-10-29. M7 (assistant) is next: the chat as the maintainer's assistant, planned in `docs/research/2026-12-01-chat-assistant.md`, starting with its spikes (0003). After M7 come M8 (onboarding), M9 (field test) and M10 (release `v0.1.0`), with a standing tech-debt milestone, planned in `docs/research/2026-12-03-road-to-v0.1.md`. The chat, background, Queue and Retro views are designed in `docs/design/chat-and-activity/` (proposals P1 to P9 in its spec.md, answered on 2026-11-28; stories DIPO-520 to DIPO-532 on m-5 and m-6). The chat as the CLI's chat is designed in `docs/design/chat-cli/` (2026-11-30). dipo builds the small stories and builder agents the rest (0002). Stack (0004): TypeScript on Bun, single binary `dipo`, macOS on Apple silicon.

The repository is a Bun workspace (`packages/*`) with the packages `contract`, `engine`, `daemon`, `client`, `tui`, `cli` and the private test helpers `testkit`, all scoped `@dipsaus-orchestrator/*`. Import boundaries (0004) are oxlint rules in `.oxlintrc.json`, proven by `test/lint-boundaries/`. What each package is for, and a story's life, in plain words: `docs/how-dipo-works.md`.

One command checks everything, locally and in workers; CI runs the same checks split into jobs:

```sh
bun run verify   # oxfmt --check, oxlint --deny-warnings, tsc -b, bun test; stops at the first failure
```

`bun run format:fix` rewrites formatting. Tests that only run in CI are named `*.ci.test.ts` and register only when `DIPO_TEST_CI=1`; local `bun test` stays under about 60 seconds. Tests write temp files and sockets only under `DIPO_TMP` (fallback `/tmp`) (0017).

CI (0016): `.github/workflows/ci.yml` (jobs `changes` (decides the light path: a PR that changes only backlog `.md` files and `backlog/config.yml`, or a story's close-out on a parent whose CI passed, skips the heavy jobs), `ready-gate` (the Ready gate, plus the 0010 structural check on the light path), `checks` (format, lint and typecheck once, on Linux), `test-shards` (every test file in exactly one shard), `verify` (Linux, 3 shards; CI runs no tests on macOS), each shard running `bun test` on a file list split by `scripts/test-timings.json` (`scripts/test-shards.ts`) with `DIPO_TEST_CI=1`, `shellcheck`, `actionlint`, `dependency-review`, `smoke (darwin-arm64)`, the one target and the one macOS job (0004, 0016), through `.github/actions/smoke`, aggregate `ci-ok`), `.github/workflows/pr-title.yml` (job `pr-title`, runs `scripts/check-pr-title.ts`) and `.github/workflows/audit.yml` (`bun audit` daily and on PRs that touch `bun.lock`; not required).

Release (0016, `docs/release.md`): `.github/workflows/release.yml` is a dry run on `workflow_dispatch` until `v0.1.0`; release-please reads `release-please-config.json` and `.release-please-manifest.json`; `install.sh` installs a release.

Repository settings the maintainer applies by hand on `main` (0016):

- Required status checks: `ci-ok` and `pr-title` (app GitHub Actions).
- `strict` off (since 2026-10-22, 0016): dipo merges `main` into a story's branch itself when `main` moved (0002); GitHub does not demand it.
- Squash merge commit title `PR_TITLE`, squash merge commit message `BLANK`.
- "Allow auto-merge" on, which dipo's merges use (0002).
- Branch ruleset "release path review" (since 2026-10-23, 0016, DIPO-321): pull request required, 0 approvals, "Require review from Code Owners" (`.github/CODEOWNERS`: `.github/`, `install.sh`, the release-please config, `renovate.json`); bypass for repository admins, pull requests only. Agents and dipo never bypass it.

## Prerequisites

- Bun at exactly the version in `.bun-version`. `engines.bun` in `package.json` is the same floor.
- The Backlog CLI installed globally at the version `package.json` pins as a devDependency: `bun add -g backlog.md@<that version>` (it stays on 1.53.x, 0010).
- `git` and `gh`.

Versions are pinned exactly in `package.json`, and Bun's in `.bun-version` (0004); `release.yml` pins the release-please action and CLI. This file lists no versions.

## Rules

- Code drives, AI fills the gaps. If the orchestrator already knows an answer from the backlog, git or its own state, it must not ask a model.
- Anything deterministic is code, never prose for a model to follow.
- Engine is headless. UIs are clients that send commands and read events. No UI imports engine internals.
- Backlog.md/CLI is the source of truth for stories. Never edit task files by hand when the CLI can do it.
- Local work state is per project, kept in one central local database keyed by office (0007), never in the repository, and never the only copy of a story fact.
- Claude is reached only through the worker adapter. Keep Claude specifics out of the engine.
- One mechanism per goal: a fix names the mechanism it replaces and removes it (0001, 0003).
- Decisions that change `docs/decisions/` need the user's explicit approval. Ask when unsure.
- ADRs describe what runs: a changed decision rewrites the ADR body and adds one line to its Replaced list, never an amendment log. Code and docs cite ADRs by number only, never by section (0003).

## Backlog

- Prefix `DIPO`. Milestones `m-0` to `m-10` are M0 to M10 and `m-11` is the standing tech-debt milestone (see `docs/decisions/0003-milestones-and-quality-bar.md`). Backlog.md has no epic type, so milestones play that role.
- Architecture spikes (`--type spike`) each end in an ADR in `docs/decisions/`. Implementation stories are written after the spikes resolve.
- `auto_commit` is off. Commit backlog changes yourself.
- A story that adds or replaces a guard, a deny rule, a sandbox setting or a permission check lists in its criteria: what the old barrier caught, with a test for each; the bypass forms to test (wrappers, quoting, indirection, chaining); and a fail-closed test against the real path rather than a fake. The Ready gate refuses such a story without them (R30).

## Review

- Every PR is reviewed by a separate agent against the story goal before merge. Fix its feedback, then merge. The maintainer tests behavior and does not review code. See `docs/decisions/0002-review-and-testing.md`.

## Releases

- Agents and the orchestrator never merge a PR labelled `autorelease: pending` and never approve a deployment (0016). Only the maintainer merges the release PR and approves the `release` environment.
- Each release waits for the maintainer's live smoke run: one live run of `dipo` built from the release PR's head, confirmed on the release PR before it merges (0016).
- Repository settings, the `release-please` and `release` environments, the `v*` tag ruleset and the release GitHub App are set up by the maintainer by hand (`docs/release.md`). Agents change them, or create tags and releases, only when the maintainer asks.

## Git

- Early bootstrap commits may go to `main`. After the initial backlog exists, work on `<ID>/<slug>` branches and merge by PR.
- Commits are small and scoped. Never `git add -A`. Never skip hooks.
- PR titles use Conventional Commits with the story as scope: `type(DIPO-n): title`, for example `feat(DIPO-21): stream worker events to the TUI` (0016). Without a single story the scope is `backlog` for backlog PRs and `main` for other repository chores (`chore(main): ...`); `deps` is Renovate's.
