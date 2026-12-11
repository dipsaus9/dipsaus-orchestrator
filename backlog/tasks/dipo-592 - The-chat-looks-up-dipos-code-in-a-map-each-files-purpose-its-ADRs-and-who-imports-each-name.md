---
id: DIPO-592
title: >-
  The chat looks up dipo's code in a map: each file's purpose, its ADRs and who
  imports each name
status: In Progress
assignee: []
created_date: '2026-12-07 12:32'
updated_date: '2026-12-11 09:43'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-7
dependencies:
  - DIPO-588
  - DIPO-582
  - DIPO-594
references:
  - docs/decisions/0027-code-map.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0003-milestones-and-quality-bar.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0022-planning-sessions.md
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/src/git/hardened.ts
  - packages/engine/src/git/index.ts
  - packages/engine/test/prompts/planning-contract.test.ts
  - tools/box-probe/RESULTS.md
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
modified_files:
  - docs/decisions/0003-milestones-and-quality-bar.md
  - docs/decisions/0014-worker-prompt-assembly.md
  - docs/decisions/0022-planning-sessions.md
  - docs/decisions/0024-office-chat.md
  - docs/decisions/0025-chat-dipo-tools.md
  - docs/decisions/0027-code-map.md
  - packages/engine/src/git/objects.ts
  - packages/engine/src/prompts/contract/assistant-box.md
  - packages/engine/src/run/chat-tools.ts
  - packages/engine/src/run/code-map.ts
  - packages/engine/src/workers/claude-cli/tools.ts
  - packages/engine/test/prompts/golden/system-assistant-box-assistant.md
  - packages/engine/test/prompts/planning-contract.test.ts
  - packages/engine/test/run/chat-tools-history.test.ts
  - packages/engine/test/run/code-map.test.ts
priority: high
type: feature
ordinal: 549000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the chat to answer where something is built, which decision it follows and who uses it from a map of the code, so that it stops reading the same files again for every such question and quotes a file and line instead.

Why (2026-12-07, maintainer): ADR 0027 was accepted on 2026-12-07 with its six recommended decisions: cards and importers (no call graph, no external tool), built in memory from git objects at the base commit (no stored index), the plan left to 0025's tools, 0025's sizes for the chat rather than 0014's budgets, and the Later item reworded to this map. This story builds the map and its two lookup tools; `code_built` follows in its own story.

Change, as 0027 sections 1, 2, 4, 6 and 7 say:

- A new engine module for the code map. It reads the tracked source files under `packages/` that are not tests (`*.test.ts`, `*.test.tsx`, `test/`) at the base commit with `git cat-file --batch` over `<sha>:<path>`, the argv fixed in code, through the hardened object read path of the git-tools story this depends on (`packages/engine/src/git/hardened.ts`); never a worktree.
- A card per file: package, path, purpose (the file's first comment), the `(00nn)` ADR numbers its comments cite with each ADR's title read from `docs/decisions/` at the same commit (`follows 0024 Office chat`), and its exported names. Per exported name: the files that import it by name, with the line of the import. Named imports with `type` forms and `as` are read; a module resolves from a relative path or from `@dipsaus-orchestrator/<package>` to its `src` (index or subpath). Barrels are followed (`export { x } from`, `export * from`), and a re-export `as` maps the alias to its defining name both ways. Namespace imports, dynamic imports and names reached through an object are not seen.
- The map is held in memory and cached by the base sha: the first call after the base moved rebuilds it; nothing is stored, no timer.
- The tools `code_map` (`package`, `path` prefix, `query`, all optional) and `code_symbol` (`name`, `path` optional) on 0025's endpoint, added to `chat-tools.ts` and to `PLANNING_DIPO_TOOLS`, each result through `emit`: first line `as of <short sha> (<age>)`, 8,000 characters, lists of at most 30 with `[cut: N more]`, a card's exports at most 12 then `+N`, a `query` over 30 matches says how many more and asks for a narrower `package` or `path`. Results say `importers`, never `callers`; an empty list says `no named importer found`.
- The L1 contract (`prompts/contract/assistant-box.md`, as DIPO-594 renamed it) gains the two sentences of 0027 section 6: ask the map first for where, whether and who; read source when the question is how. Its golden file changes with it (0014).
- ADR lines of 0027 section 7 for these two tools: 0003's M7 line adds the code map after "a current repository", and the Later item "a codegraph context backend measured against the default" becomes "the map of 0027 offered to a worker's context provider, measured against the default provider"; 0014 section 5 gains the sentence that the chat reaches the map by tool, a developer's pack does not use it and 0014's budgets are a worker's, and its Replaced line on the codegraph backend adds "the map of 0027 is its subject"; 0024's "Explaining" and "Not a guesser" lines and 0022's "What it knows" add the code map; 0025's Decision in short gains the code map as a sixth family, its tables a row each for `code_map` and `code_symbol`, section 8 the per-kind limits (30 cards, 30 importers), section 9 that the build's time is not a call's limit, section 10 these lines, and its Replaced list a note that 0027 adds a family and replaces nothing. Line numbers are those of the ADR's base (2026-12-03/04) and may have moved; find each line by its quoted text.

Probe P3 of 0027, measured 2026-12-07 on main (913 commits, 657 source files): following barrels raises names with at least one importer from 2,887 to 3,242 (355 names go from zero to at least one) and import edges from 6,056 to 7,910 (+31%). Re-exports rename: `HARDENED_CONFIG` is `HARDENED_GIT_CONFIG` re-exported `as` in `packages/engine/src/git/hardened.ts` and `packages/engine/src/git/index.ts`, so `code_symbol` follows `as` aliases in both directions.

Probe P1 of 0027 (the T3 questions) is run by the maintainer by hand at this story's test gate, the first three questions here and the fourth with `code_built`; the builder records the results in tools/box-probe/RESULTS.md.

```dipo
branch: "DIPO-592/chat-code-map"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) on a fixture repository under DIPO_TMP, the map has a card per non-test source file with package, purpose, ADR numbers with titles and exports, and importers per name through relative and @dipsaus-orchestrator paths, barrels (export { x } from, export * from) and as aliases"
    - kind: "automated"
      check: "(unit) built from this repository's HEAD tree, code_symbol HARDENED_CONFIG finds HARDENED_GIT_CONFIG in packages/engine/src/git/hardened.ts and counts the alias's importers for it, and code_symbol HARDENED_GIT_CONFIG lists the alias"
    - kind: "automated"
      check: "(unit) code_map and code_symbol golden outputs: as of line, 30-item cuts with [cut: N more], exports cut at 12 with +N, a query over 30 matches asking for a narrower package or path, no named importer found; a second call at the same base sha does not rebuild, a moved base does"
    - kind: "automated"
      check: "(unit) the L1 contract test matches packages/engine/test/prompts/golden/system-assistant-box-assistant.md with the two code-map sentences"
    - kind: "manual"
      check: "probe P1 of 0027: ask the chat where the secret scan is decided, whether isSecretPath exists, and who uses HARDENED_CONFIG"
      expect: "each answer cites a file and line from a dipo - code_map or dipo - code_symbol (MCP) line, with no Read of source; results recorded in tools/box-probe/RESULTS.md"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 the map is built in memory from git objects at the base commit through the hardened read path, one card per non-test source file with package, purpose, ADR numbers with titles and exports, and is rebuilt only when the base sha changes
- [x] #2 importers follow barrels (export { x } from, export * from) and as aliases both ways: code_symbol HARDENED_CONFIG finds HARDENED_GIT_CONFIG and counts the alias's importers for it, proven by a test on this repository's tree
- [x] #3 code_map and code_symbol are served on dipo's endpoint and listed in PLANNING_DIPO_TOOLS, each result starts with as of <short sha> (<age>), says importers, and keeps 0025's 8,000 characters and 30 items with a stated cut
- [x] #4 the assistant's L1 contract holds the two sentences to ask the map first and read source for how, and its golden file matches
- [x] #5 the ADR lines of 0027 section 7 for these two tools are changed in 0003, 0014, 0024, 0022 and 0025, the Later item reworded to the map of 0027
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-11 09:34 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 231,417 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
