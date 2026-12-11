---
id: DIPO-623
title: dipo reads the base again as soon as it sees its own PR merged
status: Refined
assignee: []
created_date: '2026-12-11 15:12'
updated_date: '2026-12-11 15:12'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-11
dependencies: []
references:
  - packages/engine/src/stories/feature.ts
  - packages/engine/src/backlog/lane/lane.ts
  - packages/engine/src/backlog/lane/planning.ts
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/src/worktree/done.ts
  - packages/engine/src/run/next-up.ts
  - packages/engine/src/run/work-run.ts
  - packages/engine/src/run/planning-session.ts
priority: high
type: bug
ordinal: 576000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want dipo to read the base again as soon as it sees a PR of its own merged, so that what it offers, starts and edits agrees with what it just merged and I never have to wait up to five minutes and try again.

Why (2026-12-11, maintainer, field test of a new office): three times in one afternoon dipo did not know a merge it had just recorded itself, each time until its next base fetch (`polling.fetchSeconds`, default 300):

- NEXT UP offered TALK-2 ("waiting on TALK-1") right after TALK-1's story PR #5 merged at 15:04:28 UTC; the confirm failed with `run.notStarted: a dependency is not Done on the base`. Next up treated the dependency as Done while `work.run` decided from the base as last fetched (packages/engine/src/run/work-run.ts, the `dependency` skip). It started after the next fetch.
- A planning edit of TALK-5, filed by the same session through backlog PR #10 (merged 14:59 UTC), was refused with `planning.storyUnknown: This office has no task TALK-5 to edit`: `#revisable` (packages/engine/src/run/planning-session.ts) reads the office index, which follows the base as last fetched.
- On 2026-12-10 two NEXT UP confirms answered ok and started nothing shortly after the maintainer's Ready PR merged (DIPO-613 investigates that one).

The base is fetched by the poll (packages/engine/src/stories/feature.ts) and, since DIPO-104, by the office's story refresh (`StoryIndex.refresh`, registered as the story refresh) when an office command names a story the office does not know. dipo records its own merges in two places, and neither fetches the base:

- A backlog PR: the lane notices the merge inside a flush (run from the backlog PR sync on the poll), and `#refreshMerged` (packages/engine/src/backlog/lane/lane.ts, DIPO-360) re-reads each merged operation's story by its key. A `file` operation is journaled without a key (packages/engine/src/backlog/lane/planning.ts), so a newly filed story is skipped until the next poll indexes it: the TALK-5 case.
- A story PR: the PR poll (packages/engine/src/story-pr/prs.ts, `finishStoryPr`) or the Done poll (packages/engine/src/worktree/done.ts, `recordMerged`) records the merge; next up then counts it (its newest PR recorded merged) while `work.run` reads the stale base: the TALK-2 case.

Change:

- When dipo records that a backlog PR or a story PR of the office merged, it runs the office's DIPO-104 story refresh once (fetch, index, shared with a refresh already running), so the index, NEXT UP and `work.run` read the merged base from then on. No new fetch path: the lane and the two story PR recorders call the registered refresh.
- `#refreshMerged`'s per-key re-read is replaced by that refresh, which also indexes a newly filed story that has no key yet (one mechanism); its DIPO-360 tests keep passing.
- The refresh's `REFRESH_FETCH_FRESH_MS` throttle keeps a burst of merges to one fetch.
- A fetch that fails leaves the poll as it is and logs once at warn; nothing else changes.

This replaces the per-command fetches other stories proposed for the same cause: DIPO-622's fetch before a planning edit is dropped in favour of this one mechanism.

Not in this story: the poll interval itself, and why next up and `work.run` read dependencies from different sources (they agree once the base is fresh).

```dipo
branch: "DIPO-623/fetch-after-own-merge"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a story PR recorded merged by the PR poll: the office's story refresh runs once and the index reads the merged base, so a story depending on it is offered and its confirm starts it; fails on main"
    - kind: "automated"
      check: "(unit) a backlog PR recorded merged: the story refresh runs once and a planning edit of a story that PR filed is accepted; fails on main"
    - kind: "automated"
      check: "(unit) two merges recorded within the throttle: one fetch; a refresh already running is shared"
    - kind: "automated"
      check: "(unit) the refresh's fetch fails: one warn line, the poll goes on, nothing else changes"
    - kind: "manual"
      check: "in an office, let dipo merge a story PR that another Ready story depends on, then confirm the dependent from NEXT UP within a minute"
      expect: "it starts at once, without waiting for the next poll"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 When dipo records a merged backlog PR or story PR, the office's story refresh (DIPO-104) runs once, so the index reads the merged base
- [ ] #2 A story whose dependency dipo just merged starts on its first confirm, and a planning edit of a story the session just filed is accepted
- [ ] #3 A burst of merges fetches once, and a failed fetch only logs a warning
<!-- AC:END -->
