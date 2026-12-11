# 0027 The code map the chat queries, and which story built what

Status: accepted on 2026-12-07 from the maintainer's answers to its decisions (at the end). First written 2026-12-04 (spike DIPO-584, S3 of M7), from `docs/research/2026-12-01-chat-assistant.md` (requirements D1 to D3, test T3). It builds on 0025 (the chat's tools) and 0014 (budgets and the context provider). The git object reader of 0025 (DIPO-588, `packages/engine/src/git/objects.ts`) is the read path `code_built` reuses; `code_map` and `code_symbol` run since 2026-12-11 (DIPO-592: `packages/engine/src/run/code-map.ts`, the two tools and the two sentences of section 6), and `code_built` since 2026-12-11 (DIPO-593: `chat-tools.ts`, with the reads in the object reader); until the other implementation stories land, the code and the other ADRs stand as they are.

## Decision in short

- dipo keeps a **code map** of its own repository: for each source file a **card** (package, path, purpose, ADRs cited, exports) and, for each exported symbol, the files that import it. Code builds it from the files at one commit, with no model and no new dependency, in memory, and rebuilds it when the base moves (section 2).
- The chat reads it through **three tools** on 0025's endpoint, `code_map`, `code_symbol` and `code_built`, cut to 0025's sizes. The map is never put into a prompt (section 4).
- **Which story built what** is not stored. `code_built` asks git's objects, on demand, for a story's commits and files, for the commits that touched a path, and for the commit that added a name (section 3).
- The plan (D3) stays with 0025's state tools and the base copy; the map does not hold it (section 5).
- The chat reads source only for what a card or an import line cannot say (section 6).
- The **Later item** "a codegraph context backend" is reworded: if workers ever get a map, it is this one, measured against the default provider; no external codegraph tool is added (section 7).

What was measured is on this repository on 2026-12-04, with probes P2 and P3 on 2026-12-07, and is in section 8. Claims about the chat's behaviour with these tools are **unmeasured**; section 10 names the probe.

## 1. What the map holds (D1)

**Question.** The chat re-read code each time (T3) because nothing told it, without reading, which module does what, which decision it follows and who uses it. What is the smallest map that answers "does X exist?", "where is Y decided?" and "who uses Z?"

**Options.**

- A. Only the file list (`git ls-files`) and Grep. This is today's state: every question is a search and a read, and a name's users are found by grepping again.
- **B. Cards and importers (recommended).** Per file: package, path, purpose (the first comment of the file, which 648 of 654 files have), the ADR numbers its comments cite, its exported names. Per exported name: the files that import it by name. It answers D1's packages, modules, purpose, ADRs, key symbols and callers, at the level of an import, not of a call.
- C. Calls: for each function, the functions it calls and is called by, from a type checker. The most exact; it needs the compiler's program API. The repository's `typescript` is 7.0.2, which ships a native `tsc` and no in-process JavaScript API (measured: `import * as ts` gives no `ts.sys`, so a checker could not be started). The native API's server protocol is a second moving part for one gain, calls through methods and aliases.
- D. An external codegraph tool (the Later item of 0003, `docs/research/2026-10-comparable-tools.md`). A dependency with its own store and its own parser, for a repository whose conventions code can read: files are ES modules, exports start the line, and headers carry the purpose.

**Recommended: B.** One mechanism, nothing new to install, and the card is built from what the maintainer's code already writes (header comments, ADR numbers in comments, which 0003 rule 5 keeps as numbers only). A symbol's "callers" are its **importers**, and the tool says so in its output: a file that imports a name is not proof that it calls it. A function used only inside its own file shows no importer.

**What B misses, and what the build must handle.** A named import (`import { a, b as c } from "..."`, with `type` forms) is read; the module is resolved from a relative path, or from a `@dipsaus-orchestrator/<package>` path to its `src` (the package's `index`, or the subpath). The implementation story must follow a barrel's re-export (`export { x } from`, `export * from`, and an import that the file exports again, `export { x as y }`) so that the importer of a barrel counts for the defining file; a name renamed with `as` is found by either name and its importers count for the defining name. The spike's measurement did not follow them, and its importer counts are a lower bound. Namespace imports (`import * as`), dynamic imports and a name reached through an object are not seen; a card's exports are shown, an importer list that is empty says `no named importer found`, and the chat then Greps.

**What it is built from.** Source files under `packages/` that are not tests (`*.test.ts`, `*.test.tsx`, `test/`), at one commit. The ADRs a card cites are the `(00nn)` numbers in its comments; the ADR's own title is added from `docs/decisions/` so a card reads `follows 0024 Office chat`. Docs, designs and tests are not in the map: they are files the chat Reads or Greps, and a test is found through `git_show` or the base copy.

## 2. When it is built, and what it costs

**Options.**

- A. A persisted index in the state database or a file, updated on each merge. A second copy of facts the repository holds (0007 keeps story facts out of being the only copy, and an index is only ever a copy), with a stale case to detect, which 0014 already dropped once for the codegraph (its "stale-index detection").
- **B. Built in memory from git objects at the base's commit, and kept while the base commit is the same (recommended).** The first tool call after the base moved builds it; the result is tagged `as of <short sha>`.
- C. Built from a worktree. Refused: 0025 reads the repository through objects and never a worktree.

**Recommended: B.** The build reads the tracked source blobs with `git cat-file --batch` over `<ref>:<path>`, the argv fixed in code, through the engine's hardened git (`packages/engine/src/git/hardened.ts`), as 0025 section 1.4 reads. The map of a story's tip is not built: a story's change shows through `git_diff` (0025) until it merges.

**Measured** (section 8): reading all source blobs from git takes 73 ms and the parse and index 15 to 21 ms once the text is in memory, so a build is below 0.1 s on 654 files and 6.7 MB. The cost of an in-memory map is its text, about 0.6 MB of strings, built once per base commit. A larger repository grows linearly; at the size class XL of 0014 (5,000 files) a build is under 1 s. No timer, no schedule, no invalidation beyond the base's sha.

## 3. Which story built what

**Question.** What does a story-to-commit-to-files index add beyond 0025's `git_log`?

**What `git_log` and `git_show` already give** (0025 section 1.4). `git_log` with a `path` gives the commits that touched it, each with its subject and the PR number of a squash title; since PR titles are `type(DIPO-n): title` (0016), the story of the commit that last changed a file is already in the line. `git_show` with no `path` gives a commit's message and changed file names.

**What they do not give.**

1. The other direction: all files of a story (`git_log` has no filter by subject, so the chat would list 60 lines and scan them by eye, and the commit may be older than 60).
2. Where a name came from: the commit that added `parkStory` is not the latest commit of its file.
3. A story whose squash title has no story scope (`chore(main)`, `backlog` PRs) or whose files a later PR renamed; the map shows the file's current card, the history shows its past.

**Options.**

- A. Nothing new. The chat chains `git_log` and `git_show`. It cannot answer (1) and (2) within 0025's sizes (60 lines, 30 items).
- B. A stored table story to commit to files in the state database, filled when a PR merges. A second copy of git, wrong for every commit made before the table existed and for any commit made outside dipo, and 0007 says local state is never the only copy of a story fact.
- **C. One tool, `code_built`, that runs three fixed git reads over objects when asked (recommended):** by story (`git log --grep` on `(DIPO-n)` with names and statuses), by path (the same as `git_log`, with the story id of each commit read from its subject, so a line reads `abc123 #901 DIPO-571 fix …`) and by name (`git log -S<name>` limited to one path, so "which story added this function" has an answer). The argv is fixed in code, the input only in an argument slot, with 0025's ref rules, the secret-path rules and the 8,000-character cut, and the same hardened git. It stores nothing; the history is git's.

**Recommended: C.** It adds what `git_log` lacks (the reverse, the added-in commit and the story id on each line) and no store. Where a squash title names no story, the line shows none, and the chat says so.

**Cost.** `git log --name-only` over a root commit listing the whole tree took 3 ms here; the box held one commit. A `-S` search reads every blob change in a path's history, and is bounded by 0025's 5-second timeout for a git read (section 9 of 0025) with the line `timed out` on a miss. Probe P2 of section 10 measured the three reads on the maintainer's repository (section 8): a search by name takes 21 to 26 ms with its path and 577 ms without one, and a search by story 23 ms, so 0025's limits stand and the search by name keeps its path.

## 4. How the chat queries it

Three tools on 0025's endpoint, with its transport, rate, timeout and scrub; each result is built by engine code and cut to 8,000 characters, lists to `CHAT_LIST_MAX` (30) with `[cut: N more]` (0025 section 8). All read the one in-memory map or git's objects and write nothing, so 0025's "impossible by construction" holds for them: no new port.

| Tool | Input | Returns |
|---|---|---|
| `code_map` | `package` (optional), `path` (a prefix, optional), `query` (a word, optional) | with nothing: the packages, each with its file count and the line of its role; with a `package` or `path`: its cards, one line each (path, purpose, ADR numbers); with `query`: the cards whose path, purpose or exported names contain the word, case-folded, in order of the match's place (path, name, purpose) |
| `code_symbol` | `name`, `path` (optional, to tell apart a name defined twice) | where it is exported (path and line), its kind, the module's purpose and ADRs, and its importers: path with the line of the import, at most 30 |
| `code_built` | `story` or `path` or (`name` and `path`) | section 3, at most 30 commits |

Every result starts with `as of <short sha> (<age>)`, the base commit the map was built from (0025 shows `base is <sha>, your copy is <sha>` in the facts), and the cards say `importers`, not `callers`. A `query` that matches more than 30 cards says how many more and asks for a narrower `package` or `path`, so the cut never hides a match by silence. A card shows an export list of at most 12 names, then `+N`.

**Size against the chat's prompt.** The map is **not in the prompt**: its text is 0.1 MB of exports, 0.08 MB of cards and 0.47 MB of importer lines (section 8), which is above any prompt budget of 0014. Only a result enters the chat's context, as 0025 section 8 bounds it, at most 8,000 characters. The chat's first message gains no line, because a tool's description names the three tools and the model asks when it needs one.

**Does 0014 govern the chat's budget?** 0014's budgets are per section of a **developer's** task message, by project size class, chosen by code because a developer's context is built once, before the session. The chat has a place's facts (`chat-facts.ts`) and then fetches what it needs by tool, so its measure is per result, which 0025 section 8 already fixes and which takes 0014's per-item numbers as its yardstick. Recommended: 0014 does not govern the chat's budget; 0025 does, and the three tools follow it. 0014 stays as it is for a worker's context pack.

## 5. The plan (D3)

D3 is the milestones, the open stories, their dependencies, and the ADRs and designs. Options: A, build a plan index in the map; **B, read it through 0025's `story`, `queue`, `desk` and `history` tools and the base copy (recommended)**. The plan changes by the hour and lives in the backlog, which is the source of truth; an index in the map would be a second copy that is stale after every story. The map only joins a card's ADR numbers to their titles, because an ADR changes rarely and sits in the same commit. A question of "what is open on M7" is a state read, and "where is X decided" is a `code_map` query that names the ADR, and then a Read of it.

## 6. When the chat still reads the source (D2)

The chat answers from the map **where a card or an importer line is the answer**: does X exist (`code_map` `query`, `code_symbol`), where is Y decided (the card's ADR numbers, then the ADR in the base copy), who uses Z (importers), which story built it (`code_built`). It reads source (Read, Grep, `git_show`) when the question is **how**: what a function does, why a check fails, what an argument means, whether a call is made through an object or a namespace (the map does not see it), or what changed in a story (`git_diff`). A reading that the map's cards led it to is quoted with file and line, as 0024 says. The chat's planning prompt (engine code) holds this in two sentences, so that it asks the map first; code does not force it, because a question is free text.

D2's check is the one of the research: a question about where something is decided is answered with a file and a line and no source read. P1 of section 10 runs it.

## 7. The Later item and the lines the decision changes

**The Later item** "a codegraph context backend measured against the default" (0003, line 44; 0014 section 5, "The optional codegraph backend", in its Replaced list at line 143).

- A. Keep it as it is. Then dipo would hold two ways to know its code, an external tool for workers and this map for the chat: two mechanisms for one goal (0001, 0003).
- B. Remove it. A map for workers is real, though unmeasured: a developer's pack is by recency and references, and a worker still greps.
- **C. Reword it (recommended):** "the map of 0027 offered to a worker's context provider, measured against the default provider". No external tool and no second parser; the experiment is the same, and its subject is the one map. It is built at its milestone and not before (0003 rule 1): this spike builds nothing for workers.

None of these files changes in the story that writes this ADR. They change in the implementation stories, written after the maintainer accepts 0027. The lines are those on the base of 2026-12-04.

- **0003** (`docs/decisions/0003-milestones-and-quality-bar.md`):
  - line 44 (the Later list): "a codegraph context backend measured against the default" becomes the reworded item of option C;
  - line 34 (M7): adds the code map and the three tools to what the assistant reads, after "a current repository".
- **0014** (`docs/decisions/0014-worker-prompt-assembly.md`):
  - lines 107 to 117 (section 5, the context provider): one sentence that the chat reaches the code map through tools (0027), that a developer's pack does not use it, and that 0014's budgets are a worker's;
  - line 143 (the Replaced list, the codegraph backend): "Moved to Later (0003)" adds "the map of 0027 is its subject".
- **0025** (`docs/decisions/0025-chat-dipo-tools.md`):
  - line 7 (Decision in short): "the five families" become six: the code map is the sixth, beside git (section 1.4), with the three tools;
  - lines 24 to 29 and 113 to 116 (section 1, the tables): one table row each for `code_map`, `code_symbol` and `code_built`, and the sentence that `code_built` is the reverse of `git_log`;
  - line 255 (section 8, "Size"): the three tools' per-kind limits (30 cards, 30 importers, 30 commits);
  - line 264 and following (section 9, "Limits"): the build's time is not a call's limit, and a `code_built` search by name has the git read's 5 seconds;
  - section 10 (line 271 on): the list adds the lines of this section's list;
  - the Replaced list: nothing is replaced; 0027 adds a family, as a note.
- **0024** (`docs/decisions/0024-office-chat.md`): line 13 ("Explaining") and line 24 ("Not a guesser") add "the code map" to what it reads by tool, as 0025's lines of section 10 do.
- **0022** (`docs/decisions/0022-planning-sessions.md`): line 12 ("What it knows") adds the code map.

Code in the implementation stories: a module in the engine for the map (build, cache by the base sha, the three handlers, with their golden outputs), the tools' registration with 0025's endpoint, the two sentences of the planning prompt (and its golden file, 0014), and tests that read this repository's real files.

## 8. Measurement

On 2026-12-04, on this repository's base commit (one commit in the box), on a 14-core arm64 Linux box, Bun 1.4.4. The scripts were throwaway ones outside the repository, to be rewritten as the implementation's tests.

| What | Value |
|---|---|
| Tracked files under `packages/`, source (not tests) | 654 (`.ts` and `.tsx`, tests excluded) |
| All tracked TypeScript files, tests included | 1,473, 14.65 MB |
| Source blobs read through `git cat-file --batch` | 6.7 MB, 73 ms |
| Parse and index in memory (regex over `export` lines and named `import`s) | 15 to 21 ms, three runs |
| Files with a header comment | 648 of 654 |
| Exported names | 5,859 (engine 81,110 of 109,203 bytes of export text) |
| Imported names with at least one importer | 3,363 |
| Import edges (name, file) | 7,868 |
| Text of the exports, one line per file | 109,203 bytes |
| Text of the cards (path and purpose line) | 82,855 bytes |
| Text of the importer lines | 473,415 bytes |
| Build of the whole map, read plus index | under 0.1 s |
| Files that cite an ADR number in a comment | 492 |
| A type-checker call graph | not measured: the `typescript` 7.0.2 package has no in-process API |
| History: `git log --name-only` on one root commit | 3 ms (136 KB of output); the reads of `code_built` on the real history are P2's, below |

The import counts are a lower bound (section 1: barrels are not followed).

**Probes P2 and P3, 2026-12-07,** on the maintainer's clone at `b821e0f9` (913 commits on `main`, 657 source files, 5,765 exported names), on macOS on Apple silicon, Bun 1.4.4, with throwaway scripts outside the repository.

| What | Value |
|---|---|
| P2: `git log -S<name> -- <path>` on the three source files with the longest history (92 to 100 commits each) | 21 to 26 ms, 1 to 2 commits, under 220 bytes |
| P2: the same search with no path | 577 ms |
| P2: `git log --name-status --grep='(DIPO-571)'` | 23 ms |
| P3: exported names with at least one named importer, barrels not followed | 2,887 |
| P3: the same, barrels (`export { } from`, `export * from`) followed | 3,242 (355 names go from none to at least one) |
| P3: import edges (name, file), not followed and followed | 6,056 and 7,910 (+31%) |
| P3: files that re-export | 70 |

P2 says 0025's 5-second timeout and the cap of 30 commits hold for `code_built`, and that a path makes a search by name about 25 times cheaper. P3 counts with a different pattern from the spike's script, so its absolute numbers differ from the table above; the gain from following barrels is what it measures. P3 did not follow the third form of section 1, an import that its file exports again: it counted such a name as the exporting file's own. One renames the name: `packages/engine/src/git/hardened.ts` imports `HARDENED_GIT_CONFIG` (defined in `packages/contract/src/git-hardening.ts`) and exports it as `HARDENED_CONFIG`, so the followed count is still a lower bound for the defining files. The numbers say a map is small enough to hold in memory and cheap enough to build when the base moves; none of them needs a stored index.

## 9. What changes for the maintainer

Nothing the maintainer must do. A question about where something is built or decided, which today the chat answers by reading files again, is answered from a card, with the ADR's number and title; and a question about a story's change is answered by `code_built`, with the story, the PR and the files.

## 10. Probes, before the implementation stories

- **P1 (D2).** On the real repository with the three tools served, ask the questions of T3: "where is the secret scan decided?", "does `isSecretPath` exist?", "who uses `HARDENED_CONFIG`?", "which story built the model proxy's count?". Expected: each answered with file and line from a result of the tools, with no Read of source for the first three. Measured: nothing yet.
- **P2 (cost).** `code_built` by name (`git log -S`) on the maintainer's full clone, on a path with a long history; the time and the size of the output, to set the limit of section 3. Measured on 2026-12-07 (section 8).
- **P3 (importers).** The same importer count with barrels followed, compared with the lower bound of section 8; how many names change from zero to at least one importer. Measured on 2026-12-07 (section 8).

## The maintainer's answers (2026-12-07)

The maintainer took the six recommended decisions:

1. The map holds cards and importers; no call graph, no external tool (section 1, B).
2. Built in memory from git objects at the base commit; no stored index (section 2, B).
3. Story to commit to files is asked of git on demand through `code_built`; no stored table (section 3, C).
4. The plan stays with 0025's tools; the map holds none of it (section 5, B).
5. 0014's budgets do not govern the chat; 0025's sizes do (section 4).
6. The Later item is reworded to the map of this ADR (section 7, C).

The probes of section 10 run before the implementation stories set their limits.

## Replaced

The implementation stories reword the Later item of 0003 and add a family to 0025, each in that ADR's body, in the PR that changes the code (section 7).
