---
id: DIPO-588
title: 'The chat reads every branch, commit and diff of the repository as it is now'
status: Done
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-11 08:35'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-582
references:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0027-code-map.md
  - packages/engine/src/git/hardened.ts
  - packages/engine/src/git/runner.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/context/secrets.ts
  - .oxlintrc.json
  - test/lint-boundaries/lint-chat-tools.test.ts
  - tools/box-probe/mcp-probe.sh
  - tools/box-probe/RESULTS.md
modified_files:
  - .oxlintrc.json
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0027-code-map.md
  - packages/engine/src/create/runs.ts
  - packages/engine/src/git/index.ts
  - packages/engine/src/git/objects.ts
  - packages/engine/src/git/office.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/run/chat-facts.ts
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/planning-session.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/box/mcp-endpoint.test.ts
  - packages/engine/test/git/objects.test.ts
  - packages/engine/test/git/scratch.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/run/chat-tools-git.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - packages/engine/test/run/chat-tools.test.ts
  - test/lint-boundaries/fixtures/chat-tools-read-imports.ts
  - test/lint-boundaries/fixtures/chat-tools-write-imports.ts
  - test/lint-boundaries/lint-chat-tools.test.ts
  - tools/box-probe/RESULTS.md
  - tools/box-probe/mcp-probe.sh
priority: high
type: feature
ordinal: 545000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to read the repository's branches, log, files and diffs as they are now, through a guard that lets only fixed object reads run, so that it sees this morning's merge and a story branch without asking me to run git.

Why (2026-12-07, maintainer): wave 3 of ADR 0025 (accepted 2026-12-03). The chat-assistant tests T2 and T6 showed the chat could not run `git log` nor see a PR merged that morning, because its base copy is made once per session (0022). The maintainer answered that the git tools take any branch of the remote by name as well as `main`, `story:<DIPO-n>` and a reachable sha.

Change, as 0025 sections 1.4, 6, 7 and 8 say:

- One git object reader in packages/engine/src/git/ on the engine's hardened git (packages/engine/src/git/hardened.ts: `HARDENED_CONFIG`, `GIT_DIR` and `GIT_COMMON_DIR` from recorded paths, a repository location, never a worktree). Its allow list is `cat-file`, `log`, `diff`, `rev-parse`, `for-each-ref` and `merge-base`, the argv fixed in code, input only in argument slots after `--`, with `--no-textconv`, `--no-ext-diff`, no pager and no pathspec magic; any other subcommand throws before it starts. It never fetches or writes a ref. It is an exported engine function, not private to the chat module: the code-map story of 0027 reuses this read path (its `code_built` adds `log --grep` and `log -S` reads).
- One ref resolver: `main` (the office's base branch), `story:<DIPO-n>`, a remote branch name matched exactly against `for-each-ref` of the remote's branches as last fetched (symbolic refs left out), or a 40-hex sha that `merge-base --is-ancestor` finds reachable from one of them. Only the resolved sha reaches git. A path is repository-relative, at most 300 characters, with no `..`, no leading `-` and no NUL; a path `isSecretPath` names is listed without content, and a diff leaves it out and says so.
- The tools `git_refs`, `git_log` (`ref`, `path`, `lines` 1 to 60), `git_show` (`ref`, `path`, `from`, `lines` 1 to 200; binary files, submodules and links as one line) and `git_diff` (`base`, `head`, `path`; at most 40 files and 8,000 characters) of 0025 section 1.4, each result saying `as of the engine's last fetch at T`, each added to `PLANNING_DIPO_TOOLS`. The `ReadContext` gains the object reader; the lint boundary still forbids the git write module.
- Each message's facts (packages/engine/src/run/chat-facts.ts) carry one line built by code: `base is <short sha> (<age>), your copy is <short sha>`.
- Decisions: 0022 line 11 (the copy is made once and not refreshed; the git tools read the current tree), 0024 lines 13 and 38 to 47 (the git tools and the base-copy line), and 0025's status line. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.
- Probes: the maintainer runs P10 steps 1 to 4 and 7 (the git part), P3 step 1 for `git_show` of `story:DIPO-900`, and P4 steps 1 to 3 for `git_show` and `git_diff` by hand at this story's test gate, with DIPO-580's probe script extended for them; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-588/chat-tools-git"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) on a scratch repository built by the test, git_refs, git_log, git_show and git_diff answer for main, story:<id>, a remote branch name and a reachable sha, including a commit the base copy lacks; a sha in no known branch is no such ref"
    - kind: "automated"
      check: "(unit) the object reader throws before it starts for any subcommand off its allow list; each hostile ref and path of P10 step 3 is refused with -32602 or refused: path; a textconv filter, a diff driver and a hook in the scratch repository leave no mark"
    - kind: "automated"
      check: "(unit) a secret path is listed without content and left out of a diff; git_diff stays within 40 files and 8,000 characters; the facts carry the base-copy line"
    - kind: "manual"
      check: "run DIPO-580's probe script extended with P10 steps 1 to 4 and 7, P3 step 1 for git_show and P4 for git_show and git_diff"
      expect: "each probe prints its expected lines as matched: no ref, object, file or row changed; no hook, filter or driver ran; no office-b marker; no generated secret in a result"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the chat calls git_refs, git_log, git_show and git_diff and each answers from git's objects through one exported engine reader, as of the engine's last fetch, within 0025's sizes
- [x] #2 the old barrier still catches what it did: the lint boundary forbids the git write module, and the reader still catches every subcommand off its allow list, each with a test
- [x] #3 bypass forms are refused, each with a test: a ref with an option, a range, HEAD, a pattern or a chained command; a path with .., a leading -, a newline or a link outside
- [x] #4 a fail-closed test on the real path: a scratch repository with a textconv filter, a diff driver and a hook runs none of them and no ref or object changes
- [x] #5 the facts carry the base-copy line, 0022 and 0024's lines name the git tools, and the story names its probes for tools/box-probe/RESULTS.md
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Parked 2026-12-10 16:03 UTC: budget-exceeded
- Detail: time cap reached: 331 of 90 minutes since the worker started
- Run: run_01M98A0QBVMJYCMTZWR397G6WS
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0 of 5; CI attempts: 0 of 2
- Review rounds: 2, failed 0 of 3
- Budget used: 407,403 of 800,000 tokens; 158 of 200 turns; 332 of 90 minutes
- Last good commit: fe9519fc1cab5f2406f76154f91df29a20ecedbf

Resumed 2026-12-10 16:05 UTC; grants: budget +2,400,000 tokens, +600 turns, +270 minutes; note: reopened by DIPO-611 for its conflict round; the time cap counted while the run sat ended done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 08:35 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 2; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 6, failed 2
- Budget used: 527,807 of 3,200,000 tokens
- Runs: 1; resumes: 1
- Parks: 1
  - 2026-12-10 16:03 UTC budget-exceeded: time cap reached: 331 of 90 minutes since the worker started
- Grants: 1
  - 2026-12-10 16:05 UTC budget +2,400,000 tokens, +600 turns, +270 minutes
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
