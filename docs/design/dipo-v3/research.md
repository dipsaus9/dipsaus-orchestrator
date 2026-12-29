# dipo v3: the research behind the design

Three studies, made on 2026-12-29. The raw notes stay outside the repository: they quote the maintainer's private sessions at length. This file keeps what the design rests on: counts, a few short quotes, and the external sources.

## 1. The maintainer's own use (October to December 2026)

Sources: 1,378 typed prompts in this repository, 544 messages of the main Claude Code session that drove dipo (November to December), 116 messages of the session that built a talk outside dipo, the gap logs in `docs/research/`, and the maintainer's saved working preferences. Counts are keyword counts and overlap.

| # | Need | Evidence | How the answer was found |
|---|---|---|---|
| 1 | Why did this story stop, in one true cause | ~70 messages; 80 parks in five weeks, 35 of them `ambiguous-spec`, some misnamed; one story asked about 8 times in a morning | The Claude session read the park note, the PR, checks, logs, dipo's database and the code |
| 2 | What is running now and how it goes | ~49 messages, 25 exact "Status?"; setup showed only "phase setup" | `dipo desk` (269 command lines), `dipo daemon status` (158), `ps` (282), `gh pr view` (371) |
| 3 | The next action, with the exact command and what happens after | ~43 messages | The session wrote the command; the TUI answer path failed for days |
| 4 | Refined to Ready to running without guessing | ~46 messages; 122 s before the first start reply | `dipo ready`, `run --dry-run`, asking |
| 5 | dipo's own health in plain words | ~42 messages | Pasted `dipo daemon status` and refusals |
| 6 | A Desk to trust: only real, current items | ~28; ghost merge items; a merge gate unseen for 4 hours | Asked the session to check the desk against GitHub |
| 7 | Purpose and cause before the options | ~18 plus four standing rules | Asked again |
| 8 | A chat that behaves like Claude Code | ~22 in four bursts | Used the Claude CLI instead |
| 9 | Proof that it is really done | ~19; 25 of 78 early done reports admitted a gap, 63% of later ones carry a deviation | The session checked claims against git and tests |
| 10 | Follow one item through its life | ~22 ("where is it now?") | The session read the backlog lane log and GitHub |
| 11 | Hand off with scoped permission, a report on return | ~18 grants, ~11 catch-up questions; 39 of 128 October runs at night | The session drove dipo and reported back |
| 12 | Speed and machine load | ~14 | `uptime`, `ps` |
| 13 | See and judge the result directly | 8 messages, 9 screenshots; ~80% of the talk session | Files opened by hand; the talk built outside dipo |
| 14 | Plan progress | ~16 | Asked the session |
| 15 | Who did this | ~12 | Asked the session |

Cost was asked about rarely (~5 messages), and then about why the budget stopped a story and whether the subscription would run out, not as a wish for a dollar dashboard.

What worked and must stay: one list of what waits on you (when it is right); status as a short table per story (state, waiting on, next result due, next step); one recommendation with the exact command and what follows; the cause with its evidence and honesty when unsure; park and keep going; dipo fixing its own gaps while the maintainer is away; ideas audited before they reach the Desk; silent banners; the loop of research, a clear proposal, then trying and judging on the live result.

Working style that shapes the UX: decides fast when the proposal is clear, asks "why" in chains when it is not; refers to work by bare number; tests behaviour and does not review code; works in parallel and leaves for hours with a scoped permission; takes the fastest path when in a hurry, even outside dipo.

His own summary, 2026-12-29: keeping the overview is the hardest part, because the human gets the hardest questions back at a very fast pace.

## 2. What dipo shows today (inventory of `main`, 31a002789)

- No read carries a story's description, criteria or test plan (only its Story line reaches the Queue's gate preview); the reader's criteria show `✓ 3 <evidence>` without the criterion's words.
- Enter on a story opens the reader on the Desk and in the Retro, and the last run on the Floor and in the Queue; a story that never ran opens nothing from the Queue.
- Run steps and phase times, CI attempts, past parks, answered questions, gate history, per-role cost and box state reach only the chat's tools. Fix-round feedback, health history, review validation notes and proxy traffic reach no surface at all.
- "What needs me" is counted in four places that can disagree. The TUI opens on the Floor. The Since band is lost after a restart. Ten desk kinds share a glyph. Banners fire for every kind.
- Keys and labels have drifted (handlers in about a dozen files); `n` has five meanings; the rule that capitals spend does not hold.
- The chat holds the most and is the hardest to reach; a pending card replaces the input; no input can move its cursor.
- The TUI and CLI each have what the other lacks (daemon status, dry run, ideas and stats only in the CLI; diff, prompt, chain, milestones, retro, roles and chat only in the TUI).
- 30 questions the developer must leave dipo to answer, most of them answerable from data dipo already records.

## 3. External research

Tools (checked on their own pages unless marked secondary):

- Claude Code agent view: attention-first grouping ("Needs input", "Ready for review" on top), the question in the row, peek and reply without attaching, the count in the terminal tab title. https://code.claude.com/docs/en/agent-view
- GitHub Copilot coding agent and mission control: steering applied after the current tool call; the PR as the unit of review; "Approve and run workflows" as a gate; a list of warning signs. https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/track-copilot-sessions
- OpenAI Codex: evidence through citations of terminal logs and test output; unattended automations land in a review queue. https://openai.com/index/introducing-codex/ and https://openai.com/index/introducing-the-codex-app/
- Cursor: agents attach videos, screenshots and logs as proof. https://cursor.com/blog/agent-computer-use
- Devin: confidence before work, correlated with merge rate; session insights that name failure shapes and rewrite the prompt; review findings with a lifecycle. https://docs.devin.ai/product-guides/session-insights and https://docs.devin.ai/work-with-devin/devin-review
- Factory Missions: planning as "a conversation, not a one-shot prompt", milestones and success criteria approved before code. https://docs.factory.com/missions/overview
- Linear agents: a fixed vocabulary of agent activity, platform-derived "unresponsive" and "stale" states, the human stays the owner. https://linear.app/developers/agent-best-practices
- Kiro: requirements, design and tasks approved in stages, each task traced to a requirement (secondary). https://kiro.dev/blog/introducing-kiro/
- Airflow grid view (the same step across many runs), Temporal (pending activities, retry attempts), Buildkite (a "waiting for input" group), PagerDuty (high and low urgency), Google SRE (every page actionable), k9s and lazygit (place-specific help) (secondary).
- Several local wrappers around one vendor's agent have shut down since 2025; a tool's value has to sit in what the vendor does not build: the backlog, the gates, the spec, the budgets.

Research on supervising automation:

- Bainbridge, "Ironies of Automation" (1983, read from summaries): people cannot keep watching where little happens; monitoring erodes the skill to intervene.
- Parasuraman and Manzey (2010, abstract): complacency and automation bias rise under multi-task load.
- Lee and See (2004, abstract): design for trust that matches how trustworthy the system is.
- Endsley (summary): situation awareness is perceiving, understanding and projecting; more data is not better.
- Adamczyk and Bailey (2004), Iqbal and Bailey (2010), Horvitz et al. (2005): interruptions at coarse task boundaries cost little; holding an alert until a break or a maximum delay helps.
- Weiser and Brown, calm technology (1995): most status belongs in the periphery.
- The dark cockpit (aviation): all annunciators off when normal, amber only on a deviation.
- Anthropic, "Measuring AI agent autonomy in practice" (2026): experienced users approve less step by step and intervene more when something goes wrong; it recommends trustworthy visibility and simple ways to intervene. https://www.anthropic.com/research/measuring-agent-autonomy
- METR (2025): experienced developers were slower with AI on their own repositories while believing they were faster. https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/
- Developer accounts of parallel agents (Simon Willison, Armin Ronacher): review is the bottleneck. A secondary account: four agents done in 25 minutes, review and merge took three hours. https://simonwillison.net/2025/Oct/5/parallel-coding-agents/
