---
id: DIPO-593
title: >-
  The chat tells which story built a file or a name, read from git's history
  when asked
status: In Progress
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-11 10:29'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-592
references:
  - docs/decisions/0027-code-map.md
  - docs/decisions/0025-chat-dipo-tools.md
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/git/hardened.ts
  - tools/box-probe/RESULTS.md
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
modified_files:
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0027-code-map.md
  - packages/engine/src/git/index.ts
  - packages/engine/src/git/objects.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/run/chat-tools-built.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - tools/box-probe/RESULTS.md
priority: high
type: feature
ordinal: 550000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to tell me which story built a file or a function and which files a story changed, so that I get the story, the PR and the files without scanning git history by hand.

Why (2026-12-07, maintainer): ADR 0027 was accepted on 2026-12-07; its third decision asks git for story, commit and files on demand through one tool, `code_built`, and stores no table. The map and its two lookup tools come first, in the story this depends on.

Change, as 0027 sections 3 and 4 say:

- The tool `code_built` on 0025's endpoint, in `chat-tools.ts` and `PLANNING_DIPO_TOOLS`, with input `story`, or `path`, or `name` with `path` (a name without a path is refused). Three fixed git reads over objects through the engine's hardened git, the argv fixed in code and the input only in its argument slot:
  - by story: `git log` with `--grep` on `(DIPO-n)` as a fixed string, with names and statuses of the changed files;
  - by path: the commits that touched the path, each line with the story id read from its squash subject (`abc123 #901 DIPO-571 fix ...`); a subject with no story shows none;
  - by name: `git log -S<name>` limited to that one path, the commit that added or removed the name.
- 0025's ref rules, its secret-path rules, the 8,000-character cut, at most 30 commits with `[cut: N more]`, the first line `as of <short sha> (<age>)`, and the 5-second timeout of a git read with `timed out`.
- The tool sentence of the L1 contract (`prompts/contract/assistant-box.md`, as DIPO-594 renamed it) adds `code_built`, with its golden file `packages/engine/test/prompts/golden/system-assistant-box-assistant.md`.
- ADR lines of 0027 section 7 for this tool: 0025's Decision in short names `code_built` with the code map family, its tables a row for `code_built` and the sentence that it is the reverse of `git_log`, section 8 the 30-commit limit, section 9 that a search by name has the git read's 5 seconds.

Probe P2 of 0027, measured 2026-12-07 on main: `git log -S<name> -- <path>` takes 21 to 26 ms on the files with the longest history (about 100 commits), a whole-repository `-S` without a path 577 ms, `--grep '(DIPO-571)'` with names 23 ms. So 0025's 5-second git timeout and the 30-commit cap stand, no new limit is needed, and a search by name always requires a path.

The fourth question of probe P1 of 0027 ("which story built the model proxy's count?") is asked by the maintainer at this story's test gate; the builder records the result in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-593/chat-code-built"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) on a fixture repository under DIPO_TMP with squash-titled commits, code_built by story lists that story's commits with changed files, by path shows the story id on each line and none for a chore(main) subject, by name with a path finds the commit that added the name"
    - kind: "automated"
      check: "(unit) code_built refuses a name without a path, a path with .. or a leading -, and an unknown story id; a secret path's content is never shown; output keeps 8,000 characters and 30 commits with [cut: N more]; a read past 5 seconds returns timed out"
    - kind: "manual"
      check: "probe P1 of 0027, fourth question: ask the chat which story built the model proxy's count"
      expect: "the chat answers with the story, PR and commit from a dipo - code_built (MCP) line; result recorded in tools/box-probe/RESULTS.md"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 code_built by story lists the commits whose subject holds (DIPO-n) with their changed files and statuses, read by git log --grep through the hardened git
- [x] #2 code_built by path shows each commit's story id from its squash subject, and none where the subject names no story
- [x] #3 code_built by name runs git log -S limited to one path, and a name without a path is refused
- [x] #4 results keep 0025's ref and secret-path rules, 8,000 characters, 30 commits with a stated cut and the 5-second timeout, and 0025's lines for code_built are changed
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 10:27 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 121,788 of 500,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
