# 0002 Review, testing and merge

Status: accepted. First written 2026-10-09. Rewritten 2026-10-24 for the simplified design; it now also holds the review loop (former 0019) and the merge of story PRs (formerly in 0010 and 0016). The research behind the rewrite is in `docs/research/2026-10-24-simplification-audit.md`.

## Who decides

1. **A bot reviews the code.** A reviewer session judges each pushed head against the story's Story line (0012), criteria and test plan. It is a separate session from the developer and never sees the developer's reasoning.
2. **The maintainer tests behaviour, only when they choose to.** They run the software instead of reading code. A story the maintainer flags **test before merge** waits for their test.
3. **The maintainer keeps merge authority.** dipo merges by itself only after the reviewer approved and the required checks passed, on a story nobody asked to wait for (section 7).

Code decides everything between the two model sessions: when the PR opens, whether a finding blocks, what feedback goes back, when a story merges.

## 1. The loop

From the developer's done report to Done:

1. **Done report.** The worker reports `done`. The report gate checks the valid report: every automated test-plan entry is covered, and no conflict markers are left. A miss is feedback (section 5). A report that does not parse or does not match the schema never reaches the gate: it gets one correction turn, then the story parks `worker-failed` (0008). dipo takes the last part out of the box (0008) and runs the office's verify in the box (section 4) unless the run is a design or docs run, which skips it; red is feedback too.
2. **Conflict check.** dipo checks the branch against the base with `git merge-tree`. A conflict is feedback (section 6).
3. **In Review.** dipo ticks the criteria reported `met` (not those reported `ci`, which only CI on the story PR can show; the close-out ticks them, step 7) and sets the status `In Review` through the Backlog CLI, commits and pushes. Then it opens the story PR, or updates it if one is already open (section 2).
4. **Review while CI runs.** The reviewer reviews the pushed head (section 3) while CI runs on it (section 4). The close-out waits for that CI to be green on every gate, so the close-out push never cancels it, and the close-out head takes CI's light closeout run (0016).
5. **Back to the developer.** A blocked verdict, red required checks, a conflict or a maintainer reject start one fix round (section 5), and the loop starts again at step 1.
6. **Merge gate.** With the review approved, the merge gate opens. It is decided by rule at once, or it waits for the maintainer and opens only once the required checks are green on the head (section 7).
7. **Merge.** dipo makes the close-out commit, which also ticks the criteria the run's last report marked `ci` (stored on the run, so a daemon restart keeps them), and asks GitHub to merge when green. The one Done check sees the merge and tears down (section 8).

The run is one run per claim. Its active period ends at In Review and reopens for every fix round, so caps and usage add up across rounds without story-level sums.

## 2. The story PR

- **When it opens.** The PR opens at the first In Review push, ready for review rather than as a draft. dipo looks for an open PR with the story branch as head before it creates one, so a crash never opens a second PR. A failed create is a notice, and the PR poll retries it.
- **Title.** Code builds it from the story as `<type>(<ID>): <subject>` (0016). `feature` and `enhancement` map to `feat`, `bug` to `fix`, `docs` and `spike` to `docs`, and everything else to `chore`. The subject is cut to 100 characters on a word boundary.
- **Body.** Code builds it from facts, with no model text: the Story line, the criteria ticked as the task file has them, the test plan, the references, and a status block (review, required checks, merge). It is rewritten only when the rendered text changes.
- **Review comments.** After each round, dipo posts one PR comment built from the stored verdict: criteria with evidence, findings with `file:line` and the quoted line, and the summary. It never edits or deletes an earlier comment. Before posting, code replaces every value from the env files dipo copied into the box with `[redacted]`. The repository is public, so the comment is public.
- **Hand changes.** dipo never merges a head it did not push. If someone pushes to the branch, the story stays out of the merge, and the desk shows the PR with two ways on: merge by hand, or `dipo discard`. A PR closed on GitHub without a merge parks the story `by-maintainer` with the detail "PR #n closed on GitHub". A resume opens a new PR that names the closed one.

## 3. The reviewer

- **Who.** A built-in `reviewer` role, used only for reviews. It is always a fresh session and is never resumed.
- **Model and caps.** It has its own caps, separate from the story's: model `opus` and effort `high` by default, which the office config may set per story tier from the story's `tier:` label (`review.tiers`, a tier left out takes the office-wide values), and per session a turn, minute and token cap from the office config. Reviewer usage is reported per story, but it never uses the developer's budget.
- **Where it runs.** In a read-only box of its own (0008), never the developer's. The box holds a `git archive` copy of the pushed head and nothing else: no `box.files`, so no secrets. Its tools are read, glob, grep, web search and web fetch, with no shell, no write and no `gh`. Its web traffic goes through the box web proxy like any box. No session has hooks. The assistant's thread (0026) runs in a read-only box made the same way, with a copy of the base branch's tip and the backlog instead of the pushed head, and the same tools (0008). So does each audit of incoming ideas (0022): a session kind of its own with exactly the planning session's tools, the office's `audit.model` (Sonnet by default) and one structured answer; and so does each review of a proposal before its card asks (0026), the same kind with its own prompt and answer. None holds a run slot.
- **What it receives.** The story, its criteria and test plan, the resolved unknowns, the diff of the branch against its start commit, and the previous round's findings. It also gets each criterion's reported status (`met`, `unmet` or `ci`) with its evidence, the developer's test-plan statuses and its deviations from the done report, marked as the developer's words. It marks a `ci` criterion met when the CI-only test or job its evidence names is in the change and checks it, and unmet, with a blocking finding, when the evidence names none. It never gets the developer's reasoning, notes or transcript.
- **The report and the verdict.** The reviewer returns one result per criterion (`met`, `unmet` or `maintainer`), findings and a summary. Code validates the report against the reviewed commit and computes the verdict. A finding blocks only when it is one of these four kinds and its evidence checks out:
  - `scope`: content beyond the Story line and criteria, with a quoted changed line.
  - `test`: an automated test-plan entry with no test, naming the entry.
  - `correctness`: a problem at a quoted changed line.
  - `security`: a problem at a quoted changed line.

  The verdict is `blocked` when a criterion is `unmet` or a validated blocking finding exists, and `approved` otherwise. A criterion marked `maintainer` does not block, but it makes the merge wait for the maintainer. A blocking finding whose evidence does not check out gets one correction turn, after which it counts as advisory. Advisory findings never block. Each advisory finding is also held as an idea of the run (0022): it is audited with the run's other ideas once the run is merged or parked, first by code and then by the audit session, and only an idea that passes reaches the maintainer.
- **Workflow changes.** A change that removes, skips or weakens a workflow job, step, trigger or required check is a blocking correctness finding, quoted at the nearest changed line of the head.
- **Rounds.** A round is one reviewer session that returns a valid report. The cap counts failed rounds only: after the third blocked round the story parks `review-blocked`. A verdict is keyed on the code tree, which is the tree without the story's own task file. A head whose tree already has a verdict in this claim gets no new review, so commits that change only the task file never start one.
- **Failures.** An invalid report gets one correction turn. A crash gets one fresh session for the same round, which is not counted. A second crash, or a reviewer cap, parks the story `worker-failed`. A review never uses the story's budget.

## 4. Verify in the box, required checks last

- **Which checks.** The required checks are the ones GitHub's branch protection or ruleset requires on the base branch. That is one list, owned by GitHub. Every one of them must pass on the head dipo pushed.
- **dipo runs verify.** When the done report passes the report gate, dipo runs the office's verify command in the story's box, as the box user, with a deadline. The box has its own local git repository (0008), so tests that need git pass. A design or docs run skips this: it changes no code, and nothing is recorded for the skip. Red is feedback (section 5); green goes on to the conflict check. The worker may run tests and verify while it works, but only dipo's run counts. The verify also runs in a check box, apart from done, when the chat asks for it with `check_start` (0025); that run is a read of the chat, never part of this loop, and records nothing on a story.
- **The required checks come last.** They must pass on the head that merges: GitHub's auto-merge waits for them on the close-out head, and every close-out waits for them to be green on the reviewed head; a merge gate that waits for the maintainer opens only then. A red verify is caught in the box, so a CI round is rarely the one that finds it.
- **Polling.** One PR poll per office, every `polling.prStateSeconds`, for each story PR whose head has unfinished checks: `gh pr view` (state, head, labels, mergeable) and `gh pr checks`. A head whose checks stay unfinished past a time limit raises one notice, and its polling slows down.
- **Logs.** For each failed check that is a GitHub Actions job, dipo fetches the tail of the failed job's log once per head and attempt, capped, and parses `file:line` locations for the feedback.
- **Infrastructure failures are rerun.** Code reads the failing step of each failed required check's job log, with no model. A download or HTTP 5xx error from GitHub or a tool host, a lost runner or a rate limit is an infrastructure failure. Anything else, a log dipo cannot read and a check that is not a GitHub Actions job count as the code's. An aggregate check such as `ci-ok` that failed only because other jobs of its run failed takes their class. When every failed required check of a head is an infrastructure failure, dipo reruns the failed jobs of their runs and watches the head again, up to 2 times per head. Each rerun is a run step and a notice to the maintainer; it counts no CI attempt and starts no fix round. A third infrastructure red on the same head counts like any red head.
- **Who talks to GitHub.** Only engine code, with the maintainer's `gh` login. Workers and the reviewer never get `gh`.

## 5. One feedback path

Every kind of feedback reaches the developer the same way: as a message to the developer session in its box. That covers the report gate, a red verify in the box, a conflict, a blocked review, red checks, a maintainer reject, a resume note and a steer.

- **Items.** Code builds each item from the failing fact, as text with evidence. Its signature is computed over the fields that identify the failure, never over free text.
- **Send once per head.** An item goes to the worker at most once per pushed head. The same signature on a later head is sent again, marked "still failing after your last change".
- **One fix round per head.** All items for one head go in one round: the run reopens, the status goes back to `In Progress`, and a new developer session in the story's box gets the items with a handoff (0014). A maintainer reject and a conflict are sent at once, because nothing else is pending for them.
- **One cap per source,** all fixed at run start (0020):

  | Source | Cap | At the cap |
  |---|---|---|
  | Report gate refusals and a red verify in the box (a send-back of proposal Story lines alone is not counted, 0020) | Tier `loops` | `verify-failing` |
  | Red required checks, on a reviewed head or a close-out head, except a rerun infrastructure failure (section 4) | CI attempts, default 2 | `verify-failing` |
  | Blocked review | Failed rounds, default 3 | `review-blocked` |
  | Conflict | Failed conflict hand-offs, default 2 | `conflict` |
  | Maintainer reject | None; the budget bounds it | None |

## 6. Conflicts

- **When dipo checks.** Before In Review (section 1, step 2), whenever the PR poll reports GitHub can't merge the PR because of a conflict, and at each pass of dipo's own poll for a story In Review.
- **The hand-off.** dipo merges the base into the story branch in its own git, from objects. It commits the result as git left it, conflict markers included, and copies that commit into the box before the developer's next session. The developer resolves the markers as ordinary work. At done, a conflicted path that still has markers is report gate feedback (section 1), counted against the tier `loops`. A hand-off fails when the developer reports blocked while it is open.
- **Paths the developer must not touch.** dipo resolves the story's own task file itself, taking the base's version and writing the branch's status back. A conflict in another protected path (`backlog/`, `.dipo/`, `.github/`, the Claude settings) parks the story `conflict` at once, naming the paths; for a story labelled ci-change a conflict under .github/workflows/ goes to the developer.
- **No rebase, no force push.** dipo never rewrites a pushed branch.
- **A merge when the base moved.** A box has no route out, so only dipo can bring the base into it. Before the developer's first turn of a resumed session and of each fix round, when the base moved and the branch lacks base commits, dipo merges the base into the branch, clean or with conflicts, the way the hand-off does: committed in its own git, pushed without force, and copied into the box before the developer starts. The developer's first message says the base is already merged, names the files the merge changed, and says the box cannot fetch the base. A story In Review that dipo's poll finds conflicting with the base gets the merge and a conflict hand-off at once. While a developer works, dipo merges the base only on a conflict. GitHub's "require branches to be up to date" setting stays off (0016): dipo does the merge, GitHub does not demand it. The merge commit changes neither the PR's diff against the base nor its squash merge, whose subject stays the PR title.

## 7. The merge gate

The gate opens when the review approved the head. It is decided **by rule**, and recorded, at once: dipo does not wait for the head's checks unless they are already red or one already failed, but the close-out does: it is committed only once they are green on the reviewed head, and the close-out head takes the light closeout run (0016). When one of the reasons below holds as the gate is first decided, the gate instead **waits for the maintainer**, and it opens only once the head's required checks are green, so the maintainer only ever approves something that can merge and no task file reads Done while that gate waits. A wait label, or a release-path change, that arrives after the close-out reopens the gate on the closed-out head, whose Done stands on the branch until the merge or a fix round; the merge still waits for green checks. The gate waits for the maintainer when:

- `merge.autoMerge` is `false` in the office config;
- the story is flagged test before merge, and no test pass is recorded for this head. A flagged story waits for green checks even when a pass was recorded while it was reviewed;
- the reviewer marked a criterion `maintainer`;
- the story passed review only through a maintainer override;
- the PR has a wait label from `merge.waitLabels`;
- the base requires no checks: a read of its required checks succeeded and listed none, so GitHub's auto-merge would not wait for CI;
- the diff changes a path that the base's `CODEOWNERS` gives an owner (the release path). Such a gate is decided only by a hand merge on GitHub: `dipo approve` refuses it, and dipo never merges it or uses `--admin`;
- the diff, read fresh from the merge base to the head with renames as a delete and an add, adds, changes or deletes any file under `docs/decisions/` (any depth, any file type, any letter case), so no ADR change merges without the maintainer's approval of its wording. `dipo approve` decides this gate; when git cannot read the changed files, the gate waits too and nothing merges. A backlog PR that touches `docs/decisions/` gets no auto-merge for the same reason (0010);
- the PR is labelled `autorelease: pending`. dipo never merges such a PR. This rule is in code, and no setting removes it.

The maintainer's actions:

- `dipo approve <id> [--note]`: the gate is approved and the merge goes ahead.
- `dipo reject <id> --note`: a fix round with the note as its item.
- Both may come from a chat card the maintainer answers Yes (0024), with origin `chat`, for the gate and the head the card names: the Yes is refused when the head moved since, and the release-path gate stays refused by `dipo approve`.
- A hand merge on GitHub: the Done check records the gate as approved by the maintainer.
- **Override.** When a story parks `review-blocked`, its merge gate opens as well. `dipo approve <id> --note` overrides the verdict, records the override, and puts the story back In Review on the way to merging. A later code change gets a normal review again.

A gate belongs to one head. A new head from the developer opens a new gate.

## 8. Merging and Done

When the gate is approved and the reviewed head's required checks are green (or no CI ran for a box run's head), dipo:

1. Commits the close-out on the story branch: the final summary (built from facts, 0020) and status `Done`. This commit changes only the task file, so the verdict still holds.
2. Pushes, then runs `gh pr merge --auto --squash --match-head-commit <head>`. GitHub merges once its required checks pass on that head. The PR title is the squash subject.
3. Watches through the PR poll:
   - **Merged:** Done.
   - **Conflict, or red checks:** dipo turns auto-merge off and starts a fix round. The status goes back to In Progress in the next commit, and the next close-out replaces the final summary.
   - **A wait label appears, or a head dipo did not push:** dipo turns auto-merge off and the gate waits again.

**One Done check.** A story is Done when its PR is merged, or when the story reads `Done` on the base while dipo holds a claim (a story finished outside dipo, 0020). One function decides this from the PR poll and the base. Teardown releases the claim and deletes the box and the branch.

The repository setting "Allow auto-merge" must be on; the maintainer sets it by hand (0016). Stories that run in parallel merge in the order their checks pass, with no merge queue: GitHub offers none for a repository owned by a user account. The maintainer accepted the risk that two PRs, each green on its own, break the base together; the base's CI catches it, and the decision is revisited if it happens. dipo builds no merge slot of its own.

## 9. Testing a story

`dipo test <id>` runs the story's pushed head in a new test box (0008), for a story In Review with a manual test-plan entry, flagged or not. It installs and starts the product, and shows the test plan's manual entries and the URL. A forwarder on the Mac listens on 127.0.0.1 and passes connections to the dev port at the test box's address, starting them from the Mac's address on the box network, so no port is published and the URL works while a VPN routes the box network's range. `dipo test pass <id>` records a pass for that head and decides the story's test gate; a merge gate that waited only for that test is then decided by the pass. `dipo test fail <id> --note <what>` starts a fix round with the note as its item. A new head needs a new test. A test stays open until it is recorded, a new head is pushed, the story is dropped, discarded or merged, or `timeouts.testIdleMinutes` passes; then its box is deleted.

## 10. Capacity

An office runs at most `caps.parallelRuns` stories at once (default 3, set per office in `.dipo/office.yaml`), each in its own box, and besides them one scan session and one assistant session (0008). Neither session holds a run slot: each is a session run with no story, which the slots never count, and a second assistant session is refused while one is open. The filing review of 0026, which checks a proposal before its card asks, is a session run of its own with no story and holds no slot either; the office's reviews run one after the other. Each running story has its own worker place for its developer session and its own reviewer place for its reviewer session, and runs one of the two at a time, so it holds one run slot. A story holds its slot while its developer or reviewer works or starts, and while it waits In Review for its review, so its review never waits for another story. A story that waits for CI, for the maintainer, for GitHub's merge or in a park holds no slot. A fix the chat proposes (0026) is a story and holds a slot like any.

A resume, fix round, conflict hand-off or review that finds every slot taken waits, and counts against the same limit: when a slot frees up, the waiting ones start before any new story, maintainer resumes first, then a fix the maintainer confirmed in the chat (0026), once its filing landed Ready, then fix rounds, conflict hand-offs and reviews, oldest first. Next up never offers such a fix; it waits for its slot, starts as `dipo run <ID>` would with origin `chat`, and a park or drop before the start cancels it. `dipo run` starts a story while others run; a run without story ids starts one story, and named stories each start while a slot is free. How a free slot gets its story is next up (0010). At the limit the story is skipped as `capacity`, with a message that names the limit and the setting.

## Building this repository

- **Two lanes** (maintainer, 2026-10-29). dipo builds the small stories (`tier:S`) itself, one at a time, as it has built its own stories since the cutover (DIPO-115): the orchestrating Claude session starts the runs, answers worker questions and files every gap a run shows as a story. Builder agents build the medium and large ones (`tier:M`, `tier:L`) in parallel, ordered so that stories touching the same code do not run at once. A story that needs a real box test by hand goes to a builder.
- **A pinned binary.** dipo runs from a pinned build, upgraded only after a smoke run of the new build.
- A separate agent reviews every PR against the story goal before it merges. The maintainer does not review code.
- Pull requests that change only `backlog/` merge after dipo's structural check, without the reviewer (0010).
- Dependency update PRs follow 0016's rules.

## Replaced

- Ticking every reported criterion at In Review, and a report with only met or unmet criteria (2026-10-24). Replaced by ticking the `ci` criteria at the close-out (2026-12-01, DIPO-552): the close-out head merges only on green required checks, so a criterion only CI can show is ticked once CI has passed.
- One developer session and one reviewer session per office, with `work.run`'s `maxAgents` above 1 refused until M2 (2026-10-16). Replaced by up to `caps.parallelRuns` stories at once, each with its own worker and reviewer place (2026-11-04).
- GitHub's merge queue as the next step once merge order mattered with parallel runs (2026-10-24). Replaced by no merge queue (2026-11-04): GitHub offers none for a repository owned by a user account, and the maintainer accepted the risk.
- A merge slot that merged one PR at a time, with a base sync, a re-check loop, a refusal cap and a persisted occupant (2026-10-16). Replaced by GitHub auto-merge (2026-10-24). The slot existed for "require branches to be up to date", which has been off since 2026-10-22.
- The office list of required checks (`mergeSlot.requiredChecks`), joined with GitHub's (2026-10-16). Replaced by GitHub's required checks only (2026-10-24), because auto-merge waits for GitHub's list, and one list has one owner.
- A per-round review allowance that grew the story's budget, so reviewer tokens counted against the story (2026-10-16). Replaced by the reviewer's own caps (2026-10-24).
- A reviewer with a read-only Bash sandbox in the story worktree (2026-10-16), then a reviewer on the Mac fenced by its tool list, permission rules and a web-gate hook (2026-10-21). Replaced by a read-only reviewer box (2026-10-24).
- Verify run by dipo inside an `srt` sandbox (2026-10-10), then CI as the only verify while the box had no git (2026-10-22), with dipo reading the worker's tool calls to see whether it ran verify. Replaced by dipo running verify in the box, which has a local git repository, with the required checks last (2026-10-24).
- The verify in the box at done for every run kind (2026-10-24). Replaced by a skip for design and docs runs, which run no verify at done and record nothing for it (2026-11-26).
- A conflict merge left in progress in a Mac worktree (2026-10-16). Replaced by a merge committed with markers and copied into the box (2026-10-22), since dipo never runs git in a folder a worker can write.
- A building-time sync for tier L and flagged stories. Removed (2026-10-24); a merge without a conflict is not needed.
- No sync without a conflict: dipo merged the base into a branch only when git reported one (2026-10-24). Replaced by a merge whenever the base moved, before a resumed or fix round session, and at once for a story In Review that conflicts (2026-11-08, DIPO-464): DIPO-457 and DIPO-463 got stuck when main changed under them, because their boxes cannot reach main.
- `storyPr.open` to switch story PRs off (2026-10-19). Removed (2026-10-24): every story needs its PR, because the required checks run on it.
- A PR closed on GitHub parked as `stopped` with cause `pr-closed`. Replaced by `by-maintainer` with a detail (2026-10-24).
- A forwarder inside the test box on the box's address, with that address as the test URL (2026-10-22). Replaced by a forwarder on the Mac's loopback (2026-10-28): the Mac does not reach a box address while a VPN routes the box network's range.
- Schema validity in the report gate, a bad report parked `ambiguous-spec`, and markers left at done failing the hand-off (2026-10-24). Replaced by one correction turn and then `worker-failed` for a report that does not parse or match the schema (0008), and by markers as report gate feedback against the tier `loops` (2026-10-28).
- A merge gate that opened only once the required checks were green on the reviewed head, so every story waited for CI twice, on the reviewed head and again on the close-out head (2026-10-24). Replaced by a gate decided by rule that opens on the approved review, with CI once, on the close-out head; a gate that waits for the maintainer still opens only on green checks (2026-10-30).
- Advisory findings kept only on the stored verdict and in the review comment (2026-10-24). Replaced by each advisory finding also held as an idea and audited before it reaches the maintainer (0022, 2026-11-06).
- A story PR that changed `docs/decisions/` and merged by rule after an approved review (2026-10-30). Replaced by a merge gate that waits for the maintainer for any change under `docs/decisions/`, in story PRs and in backlog PRs (2026-10-30).
- Every red head counted as a CI attempt, also when a check failed because GitHub or a tool host failed (2026-10-24). Replaced by a rerun of the failed jobs, up to 2 per head and not counted, when every failed required check is an infrastructure failure (2026-11-08): DIPO-463 parked after two heads that failed only on HTTP 504 downloads.
- A by-rule close-out that did not wait for the reviewed head's checks, so CI ran once but only after the review (2026-10-30). Replaced by a close-out held until green on the reviewed head and a light closeout run (2026-12-11).
