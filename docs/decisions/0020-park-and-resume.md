# 0020 Park, resume and the maintainer's desk

Status: accepted. First written 2026-10-17 (spike DIPO-132). Rewritten 2026-10-24 for the simplified design: one waiting state, one resume path, no causes, no scope requests.

## Decision in short

A story that cannot go on is **Parked** with one of the eight reasons in 0001. Parked is the only waiting state. `dipo resume` is the only way back, apart from one resume code does by itself after a plan limit (section 6), and every resume works the same way. The maintainer's other actions on a story are `park`, `drop`, `discard`, `steer` and `answer`. Everything that waits on the maintainer is one ordered list, the desk.

## How a run ends

A run ends in one of three ways, and every other word for an ending is a detail:

- `done`: its story is Done, merged by dipo or by hand, or finished outside dipo (section 7);
- `parked`, with one of the eight reasons;
- `dropped`: its story was dropped or discarded (section 5).

A parked run reopens on resume. The run's outcome row keeps what retro needs (0007).

## 1. Parking

- **What a park writes.** dipo sets the story's status to `Parked` with the reason and a one-line detail, through the Backlog CLI on the story branch, and pushes it. Backlog.md owns this fact (0001). One transaction then ends the run, records the park detail on the run and emits `story.parked`.
- **The detail is text.** A park has a reason and a one-line detail, such as "turn cap 61 of 60" or "conflict in packages/engine/src/run/park.ts". There is no cause vocabulary, and code never decides anything from the detail.
- **The box stays.** A parked story keeps its branch and its box. dipo stops the box while the story waits and starts it again on resume (0008).
- **The structured summary.** In the same commit, dipo appends one block to the task's implementation notes, built from stored facts: date, reason, detail, criteria met of total, loops of cap, review rounds, budget used of limit, and the last pushed commit.
- **By the maintainer.** `dipo park <id> --note <why>` parks any story that is Refined, Ready, In Progress or In Review, with reason `by-maintainer`. A running worker is stopped first. A story with no run is parked through the backlog lane (0010). This replaces the former stop, hold and pause.

## 2. One resume path

`dipo resume <id> [--note <text>] [--budget +<n>% | +<tokens>]`:

1. **Check, without writing anything.** The story is Parked. What its reason requires is present (the table below). Nothing of its run is still alive. The office does not have starts paused (section 6).
2. **Lift the park.** dipo sets the status back to the one the story had before, on the story branch, and appends one line to the implementation notes: date, resumed, grants, and the first line of the note.
3. **One transaction.** The park is resolved with the note, grants are recorded (section 3), the run is reopened and the open question is closed.
4. **Next session.** A new developer session of the same run starts in the story's box, with a handoff (0014). Its first message is the reason's feedback, then the note. A story parked with no run (from Refined or Ready) only gets its status back; the next `dipo run` picks it up through the pickup check (0012).

| Reason | Resume requires | First message |
|---|---|---|
| `ambiguous-spec` | `--note` with the answer, or `dipo answer <question> --text` | The question and the answer |
| `review-blocked` | `--note` with a direction. Or `dipo approve <id> --note` overrides the verdict (0002) | The blocking findings, then the note |
| `budget-exceeded` | `--budget` and `--note` | "The maintainer raised your budget by n", then the note |
| `verify-failing` | Nothing; note optional | The last red check or verify output, then the note |
| `conflict` | Nothing; note optional | The conflicting paths, then the note |
| `scope-violation` | Not resumable. A part that touched a protected file or held a secret means the box can no longer be trusted, so the way on is `dipo discard` and a new run (0008) | None |
| `by-maintainer` | Nothing; note optional | "Resumed by the maintainer", then the note |
| `worker-failed` | Nothing; note optional | The last error, then the note |

A resume of a story whose reviewer was the one that stopped (a reviewer cap or a failed reviewer session) starts a fresh review of the same head instead of a developer session (0002).

## 3. Caps and grants

- **Caps are fixed at run start.** Tokens, turns, minutes, loops, review rounds, CI attempts and conflict attempts come from the tier when the run starts and are stored on the run. A tier edit affects new runs only.
- **A grant is the only way a cap grows.** There are two kinds:
  - `budget`: the `--budget` top-up. It grows tokens, turns and minutes by the same share of the run's starting caps, because the cap that fires is often the turn cap, not the token cap. A top-up too small to clear the cap that fired is refused, with the smallest share that would.
  - `round`: one more round of the cap that fired (loops, review rounds, CI attempts or conflict attempts). A resume of a story parked on such a cap adds it.
- **Every grant is a recorded fact** with the note, the maintainer, the time and the caps before and after. Nothing grows by itself: no per-round allowance, no implicit share.
- **The reviewer has its own caps** (0002), separate from the story's, so a review never eats into the developer's budget.

## 4. Questions

- A worker that needs a decision reports `blocked` with a question. dipo stores it as a question on the run and emits `question.asked`.
<<<<<<< 1603c7c67fa0372db7457575aa39843e5055abc6
- **Now:** the story parks `ambiguous-spec` at once, except that the first question in the session after an answer resume gets one feedback turn quoting the resolved question and answer (once per resume, stored); a second blocked report parks. The orchestrating Claude session that builds dipo, or the maintainer, answers with `dipo answer <question> --text <answer>`, which resumes the story.
=======
- **Now:** the story parks `ambiguous-spec` at once, unless a conflict hand-off is open: then the report goes through the run's turn queue, and after the turn's parts are taken the hand-off is judged on the branch tip with the check of done. A tip with nothing unresolved resolves it and the report parks as above; a tip that still holds markers or unchanged binary conflicts fails it, and the failure that reaches the conflict cap parks `conflict`, naming the paths unresolved at the tip (0002). The orchestrating Claude session that builds dipo, or the maintainer, answers with `dipo answer <question> --text <answer>`, which resumes the story.
>>>>>>> acf404721c1ddc98c8c61c717d9982f0166af10d
- **Later** (0003): while the maintainer has declared themselves online, the worker waits a fixed time on stdin for the answer before it parks. Presence is a fact the maintainer sets, never the presence of a TUI.
- **An answer is a story fact.** dipo writes it into the story as a resolved unknown, in the resume commit, so every later session sees it (0014).
- An answer always goes through `--text`, so an answer that happens to read "allow" is never taken as a decision.

## 5. Drop, discard and steer

| Command | From | What it does |
|---|---|---|
| `dipo drop <id> [--delete-branch]` | Draft, Refined, Ready, Parked | Archives the story as Removed through the backlog lane, closes its PR with a comment, and deletes its box. The branch is kept unless `--delete-branch` is given. Refused while another live story depends on it |
| `dipo discard <id> --note <why>` | In Progress, In Review, Parked, or the leftovers of a story Done elsewhere | Shows what is lost (commits not on the base), then stops the worker, closes the PR, deletes the box and the branch, and moves the story back to Refined, so it must pass the Ready gate again |
| `dipo steer <id> <text>` | In Progress, Parked | Sends the text to the developer through the one feedback path (0002). A steer to a parked story is stored and sent on resume, and so is one the session ended or parked before reading (0008). A steer is never sent to the reviewer |

- **Remote branches.** dipo deletes a remote branch only when its tip is one dipo pushed, and pushes the delete with a lease on that tip. Any other tip is kept and named.
- **Confirmation.** `discard`, and `drop --delete-branch`, ask for the typed story id after showing the loss.
- **Maintainer text.** Every text the maintainer sends a worker (note, answer, steer) goes in a template and never starts a message, so it can never begin with `/`.

## 6. Starts paused

Some problems belong to the office, not to a story: the subscription's plan limit, or a broken Claude CLI or box token. For these the office has one state, **starts paused**, with a reason and, when known, a time. While it holds, no new session starts in that office. The desk shows it with what lifts it. It lifts by itself when its condition clears (the reset time passes, the check passes again), or with `dipo daemon resume-starts`. A pause for the box token is the exception: it lifts only when a new box login (`dipo login box`) replaces the token, so a token that may have leaked is never waved away.

A session already running when the plan limit hits ends, and its story parks `worker-failed` with the detail "plan limit until <time>". When the office's starts paused lifts, dipo resumes exactly those parks by itself. This is the one resume that needs no command: no cap grows, nobody has to decide anything, and code knows both the cause and the time. That way overnight work continues after the reset.

## 7. A story finished outside dipo

A story can reach Done without dipo, for example when it was finished by hand on another branch. The one Done check (0002) also covers this case. When the story's status on the base is `Done` while dipo holds a claim on it, dipo:

1. Releases the claim and ends the run. An open park is resolved as `done-elsewhere`. A live worker is not stopped; the desk shows it, and the release happens at the run's next end.
2. Closes dipo's open PR with a comment naming the base commit.
3. Deletes the box, and deletes the branch when it adds nothing to the base.
4. Keeps a branch with commits not on the base as a desk item, "leftovers". `dipo discard` removes them after showing the loss. Leftovers are never deleted by themselves.

**A story whose PR merged while it was parked.** A story PR can merge while its story is parked, for example when GitHub's auto-merge merges the commit that parked it. The merge is the fact: the one Done check (0002) answers merged. Once no worker of its run is live, the Done poll resolves the park as `merged`, ends the run done, and deletes the box and the branch as for any merged story. The base still says Parked, because the story PR carried the park there, so once the claim is released dipo sets the story Done, with its park record removed, through its backlog PR, which merges once its check passes (0012). Until the base says Done, the desk shows one line saying the story's PR merged while it was parked. A parked story whose branch moved past the merged head with work the base lacks keeps its park and its claim.

## 8. Proposals and proposed stories

A worker may add up to three proposals to any report: a follow-up, a spike or a tool it would need. Each carries a Story line of the shape 0012 R05 checks. A proposal whose line fails never parks the story: a done report sends such lines back once per run, with each problem and without spending a loop; a line that still fails, or one with no turn left, drops that proposal with a notice that carries its words, and the rest of the report goes on. A proposal is never done in place, and it never goes to the desk by itself: dipo holds it as an idea of its run (0022), audited first by code and then by a short audit session once the run is merged or parked. `dipo ideas` lists the held, passed and rejected ideas with their reasons.

**The proposed story.** An idea that passed the audit, whatever its origin (a worker's proposal, a reviewer's advisory finding, a planning session's aside, or the maintainer's quick idea from `dipo idea "<text>"` or the desk's `i` key), is one desk item, a proposed story. Its card shows in full what was found with its evidence and source story, the Story line, what is proposed, why, and the milestone it serves or tech debt. `dipo idea accept <id>` (`y`) files it as a Backlog draft through the backlog lane, with its origin, source story and proposed user story in the description, its evidence files as references and the milestone it serves; a tech-debt draft has no milestone and the label `tech-debt`. A draft has no real id and no branch, so it never runs: a triage session (0022) refines it into a Refined story or drops it. `dipo idea dismiss <id>` (`n`) closes it and files nothing; dipo keeps it as dismissed by the maintainer, for retro. Nothing is filed without the maintainer's accept.

**A decision note** a worker adds for a decision record is not an idea: it is its own desk item, which `dipo note dismiss <id>` closes. dipo never writes the decision records; the maintainer adds the note by hand if they agree.

## 9. The desk

`office.desk` is an engine read that returns the items in order, each with the exact command to type, built by code. `dipo desk [--json]` prints it as plain text, and the TUI's desk shows the same read.

Order, by what unblocks work soonest:

1. Setup: the run profile's rows, a pending proposal or a stale confirmation, each with its `dipo office confirm` line.
2. Starts paused, with its reason and what lifts it.
3. Open questions.
4. Merge gates waiting for the maintainer (0002), with the PR link and the reason, plus `dipo approve` and `dipo reject` (or "merge by hand on GitHub" for a release-path PR).
5. Parked stories: `ambiguous-spec`, then `review-blocked` (one row with both `dipo resume --note` and `dipo approve --note`), `budget-exceeded`, `verify-failing`, `conflict`, `scope-violation` and `worker-failed`.
6. Hand actions: a story done elsewhere while its worker lives, leftovers, a backlog PR that failed its check, a planning lane that has waited on a backlog PR for more than 30 minutes, and a park the backlog does not hold.
7. Proposed stories, spikes before follow-ups, then decision notes, then one line per story whose PR merged while it was parked (section 7), with no action.
8. Next up: one Ready story per free run slot, with `dipo next confirm` and `dipo next decline` (0010).
9. Ready to set: one item while Refined stories pass the Ready gate for their current content, with their count and ids and `dipo ready <ID>...`; none when no story passes.
10. Last, the stories parked `by-maintainer`, listed apart as "Parked by you".

The kinds of desk items are listed in this order in the contract, so a client that groups the items by kind keeps the desk's order and never sorts them.

Within a group, items that block the most other stories come first, then the oldest.

## Replaced

<<<<<<< 1603c7c67fa0372db7457575aa39843e5055abc6
- A blocked report with a question parked at once, also right after the maintainer's answer (2026-10-24). Replaced by one reminder of the answer before the first such report parks (2026-12-01, DIPO-568), because a worker asked again what the answer had settled.
=======
- A blocked report that parked at once, failing any open conflict hand-off and naming every path the story's merges ever conflicted (2026-10-24). Replaced by a blocked report that goes through the turn queue and judges the hand-off on the branch tip, naming only the paths unresolved there (2026-12-01, DIPO-566), because a story parked `conflict` with markers that were not there.
>>>>>>> acf404721c1ddc98c8c61c717d9982f0166af10d
- Parks with 11 reasons and 28 causes, and a resume matrix of about 25 rows. Replaced by 8 reasons, a text detail and one resume table (2026-10-24).
- `on-hold`, `pause` and `stop` as separate mechanisms with their own resume paths, plus an `on-hold` label. Replaced by `dipo park` with reason `by-maintainer` (2026-10-24).
- The plan-limit hold and the adapter hold. Replaced by the office's starts paused, with the reasons plan limit and adapter (2026-10-24).
- Seven grant kinds and a per-round review allowance that grew the story's budget. Replaced by two grant kinds and a separate reviewer budget (2026-10-24).
- An implicit +50% top-up on a capped verify. Replaced by: every top-up is a `--budget` command (2026-10-24).
- Native `--resume` versus handoff, chosen by a cost check. Replaced by: a resume always starts a new session in the box with a handoff (2026-10-22, box runs).
- Scope requests, `needs-scope`, the package-of-a-path rule and restricted paths (2026-10-16). Removed when the box made references a forecast (2026-10-21).
- `needs-permission` and its allow-or-deny answers. A box worker has every permission (2026-10-22).
- The web-value gate on the developer's web calls and the domain allowlist idea. The box has open web access and holds no real secrets (2026-10-21). No session has a web gate: the reviewer box holds no secrets either (0008, 2026-10-24).
- A question wait that depended on a TUI being connected (2026-10-21). Replaced by section 4.
- A worker's proposal that went to the desk with no check first (2026-10-24). Replaced by a proposal held as an idea and audited before it reaches the maintainer (0022, 2026-11-06).
- A worker's proposal on the desk as a one-line item, with `dipo propose accept` and `dipo propose dismiss`, and a decision note dismissed by the same command (2026-10-24). Replaced by the proposed story: one desk item per idea that passed the audit, its card in full, with `dipo idea accept` and `dipo idea dismiss`, and a decision note with its own `dipo note dismiss` (2026-11-06).
- A parked story whose own PR merged kept its claim, its branch and its park, with a notice to resolve the park by hand (2026-10-24). Replaced by the park resolved as merged (2026-11-09).
- The run profile's rows among the hand actions, and "Parked by you" right after the other parks (2026-10-24). Replaced by setup first and "Parked by you" last, after next up (2026-11-09).
- No desk item for Refined stories that pass the gate and wait for `dipo ready` (2026-11-13). Replaced by the READY TO SET item after next up.
- The waiting command path with a crash-injection test per command. Idempotency is limited to commands that start or change a run (0005).
