# 0003 Milestones and quality bar

Status: accepted. First written 2026-10-09. Rewritten 2026-10-24 after the simplification audit (`docs/research/2026-10-24-simplification-audit.md`).

## Quality bar

This is a long-lived project, not a proof of concept.

- Architecture is decided in an ADR before the code it governs.
- Each milestone is production quality for its scope. A narrow scope is fine; throwaway code is not.
- A shortcut is allowed only when it is recorded as debt, with a reason.
- Tests and a verify command exist from the first line of code.

## How the design stays small

The project grew to about 137k source lines in 15 days, with up to 40 amendments per ADR. These rules keep that from happening again.

1. **Build at the milestone, not before.** Code for a milestone that has not started, or infrastructure no current flow uses, is not built. Ideas for later go into the milestone list below, not into the code.
2. **Delete before adding.** A story that fixes a gap names the mechanism it replaces and removes it. A story that only adds a mechanism beside an existing one for the same goal fails review.
3. **One mechanism per goal** (0001). Before a new state, vocabulary, table, config key or command is added, the story shows that no existing one serves the goal.
4. **ADRs describe what runs.** A changed decision rewrites the ADR body in the PR that makes the change, and the maintainer approves the wording there (0002). The ADR keeps a short "Replaced" list, one line per earlier decision and why it went. There is no amendment log; git keeps the history.
5. **Code cites ADRs by number only,** never by section, so rewriting an ADR never leaves comments stale.
6. **One decision, one ADR.** Each decision lives in exactly one ADR. Other ADRs cite it by number and never restate or contradict it, and every ADR is as compact as its decisions allow.

## Milestones

- **M0, walking skeleton.** Done. Engine, daemon, database, Claude CLI adapter, minimal TUI, office init and switching, repository scan, caps, tiers and parking. Cutover (DIPO-115): dipo delivers its own stories since then.
- **M1, review and park.** Done (2026-11-02). The story PR, a reviewer session, one feedback loop for review, CI and conflicts, merge on approval, resume for every park reason, the maintainer's commands (park, resume, drop, discard, steer, answer, approve, reject), and `dipo desk`. Then the triage view in the TUI, `dipo test` in a test box, the scan's AI fallback with its confirm command, and daily and monthly spend alerts. Stories carry `slice:m1a` for the unattended loop and `slice:m1b` for the rest.
- **M2, parallel runs.** Done (2026-11-05). Several stories at once, up to `caps.parallelRuns` per office, each in its own box. For each free slot dipo offers the next story on the desk, and the maintainer confirms each one (next up, 0010). The offer shows the files a story shares with the running ones; nothing acts on overlap while stories run, and a conflict is fixed at merge. There is no merge queue: GitHub offers none for a repository owned by a user account, and the maintainer accepted the risk (0002).
- **M3, rituals.** A planning session in the TUI: the maintainer talks with Claude in a read-only box, which plans new work, refines stories and triages drafts, and dipo's code files what the maintainer confirms, with a proposed tier per story (0022). Every incoming idea becomes a draft. A retro view shows park reasons, rounds, cost and time, and where stories came from.
- **M4, roster.** Roles as stored definitions, hiring, a role chosen per story, non-code roles, and the skills and plugins each role brings to its sessions.
- **M5, conversation.** The office chat (0024): dipo's voice in every room, one standing chat per office in threads, which explains, helps decide and fix, plans and improves the process. It maps the maintainer's words to commands only as cards the maintainer confirms, asked as the CLI asks before a tool runs.
- **M6, TUI v2.** The TUI restyled to the maintainer's design in `docs/design/tui-v2/`: colour roles, one frame, one action registry, quieter main screens, the Desk with a preview, one pipeline line per story, the run stream as a table, the story reader, a command palette, the Plan view and the Retro room. It runs alongside M3 to M5: next up offers its stories after those of earlier milestones (0010), and the maintainer may start one at any time.
- **M7, assistant.** The office chat becomes the maintainer's assistant (`docs/research/2026-12-01-chat-assistant.md`). It reads dipo's state, GitHub and a current repository through dipo, with the code map of 0027 (each file's purpose, its ADRs and who imports each name), runs dipo's checks, explains, plans, files and runs retros, and fixes small things in a box of its own. Every change still waits for the maintainer's yes, which the chat asks inline as Claude Code asks for a permission. Four spikes decide how, each ending in an ADR: the chat's dipo tools, the assistant role and its box, what dipo knows about its code, and memory across threads. The implementation stories of each follow its ADR.
- **M8, onboarding.** dipo sets up a project, each step through a card the maintainer confirms (`docs/research/2026-12-03-road-to-v0.1.md`). It runs `backlog init` where no backlog exists, proposes and creates milestones, shows the instructions of its built-in roles and lets the maintainer change them, and takes over an existing backlog: it converts the statuses, and rewrites a story to the story standard (0012) when the maintainer refines it. The folders the Ready gate reads for ADRs and designs are office settings. dipo checks the repository settings the maintainer makes by hand. The retro becomes a ritual in the chat that ends in cards: a tech-debt story, a role or config change, or nothing. A getting-started guide covers an empty folder and an existing backlog. It starts with a spike after M7's ADRs.
- **M9, field test.** The last test before the release, three weeks at most: dipo on a new repository for the maintainer's talks, then on slaydoku, which has its own backlog, and on itself throughout. Every task goes to dipo's chat first, and each gap is fixed or filed. It is done when a milestone planned with dipo closes through dipo alone in both projects, the assistant's graded test is at most one point below Claude Code on each question and never wrong without saying so, and the last retro finds no new blocking gap.
- **M10, release.** `v0.1.0` for the maintainer and a few people: the release path of 0016 from dry run to real, `install.sh` and a Homebrew tap, a README, an install guide, the getting-started guide and a page on daily use. If the tap causes trouble, `v0.1.0` ships with `install.sh` alone and the tap goes to tech debt. Nothing new is built; anything else goes to tech debt.
- **Tech debt.** A standing milestone in every office that never closes, for small bugs and improvements that need no milestone of their own. From an M8 story on, a tech-debt idea is filed on it instead of as a draft with no milestone and the label `tech-debt` (0020, 0022), and next up may offer its stories in any free slot instead of after every other milestone (0010); until then the maintainer starts them by hand.

Until M3, stories are written by hand through the Backlog CLI to the 0012 standard. Until M4 there is one developer role plus the reviewer.

**Later, with no milestone yet:**

- the map of 0027 offered to a worker's context provider, measured against the default provider;
- a Linux box backend;
- a declared "online" presence for live questions;
- another story tracker, such as Jira, behind the `StoryStore` seam (0010);
- an experiment: a full plan written in the story, against a planning session by the worker before Build, measured against each other.
- a personal library of tuned roles to copy into a new office as a starting template (deferred from M4, 2026-11-26).

## Current state

M0 to M6 are built: on 2026-12-02 every story of M3, M4, M5 and M6 is Done. M7 is next, then M8 to M10 and the first release. How this repository is built is in 0002.

## Rationale

The riskiest unknowns were in the execution engine: the daemon, the worker adapter and the boundary between engine and UI. Proving those first meant no ritual UI was built on an engine that did not hold up.

## Replaced

- "Nothing planned for M0 is deferred" (2026-10-12). It pulled pricing catalogs, restore and purge, and an autostart supervisor into the walking skeleton. Replaced by "build at the milestone, not before".
- An amendment log in every ADR. Replaced by rewriting the body plus a "Replaced" list (2026-10-24), because the bodies had stopped describing what runs.
- M1 items that are now implementation details or later work: send-once feedback signatures, evidence on feedback, affected-files test selection and the codegraph backend (moved to Later).
- Track 2 built only by dipo, one story at a time (2026-10-24). Replaced by two lanes, dipo for small stories and builders for the rest (0002), to finish the prune sooner (2026-10-29).
- M1 paused for the prune (2026-10-24 to 2026-11-01): Track 1, the run path, built by builder agents and ending in the prune cutover gate DIPO-351 (passed 2026-10-29), then Track 2. Replaced by the two lanes for all work once the prune ended (2026-11-01).
- M2 items for Mac worktrees (worktree locking, push serialisation, worktrees prepared during batch confirmation). The box replaced the Mac worktree.
- M2 as a pickup loop of dipo's own with batch selection, collision checks on changed files and GitHub's merge queue once merge order mattered. Replaced by a next-up offer per free slot that the maintainer confirms, the shared files shown at the offer, and no merge queue (2026-11-04).
- Stories written with the `dipsaus-ai` skills until M3 (2026-10-24). Their output fails the Ready gate (no `dipo` field block, subtasks), so stories are written by hand through the Backlog CLI (2026-11-03).
- M3 as `plan`, `refine`, `ready` and `estimate` commands, each with its own model interview, and a `retro` command (2026-10-24). Replaced by one planning session with kinds in the TUI, the tier proposal inside it, and a retro view (0022, 2026-11-05).
- A Homebrew tap in Later. Moved into M10 for `v0.1.0` (2026-12-03).
- A web or desktop client in Later (2026-10-10). The native Mac app is decided in 0030 (2026-12-29).
