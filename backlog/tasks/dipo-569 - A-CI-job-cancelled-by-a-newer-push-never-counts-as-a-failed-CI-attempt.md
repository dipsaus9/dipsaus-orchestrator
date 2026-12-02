---
id: DIPO-569
title: A CI job cancelled by a newer push never counts as a failed CI attempt
status: Done
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-02 09:55'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/src/story-pr/checks.ts
  - packages/engine/src/story-pr/ci-class.ts
modified_files:
  - packages/engine/src/story-pr/prs.ts
  - packages/engine/test/story-pr/ci.test.ts
priority: high
type: feature
ordinal: 526000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a CI run that GitHub cancelled because a newer push replaced it to be rerun or ignored, so that a story never spends a CI attempt or asks me to read an empty log for it.

Why (2026-12-01, maintainer): On DIPO-535's PR the smoke job of an older head was cancelled when the next push started a new run (the CI workflow has concurrency with cancel-in-progress); ci-ok runs with if: always(), sees a cancelled job and fails, so GitHub reports it failed. dipo counted a CI attempt and the worker asked me to open the log. checks.ts and isFailed (packages/engine/src/story-pr/checks.ts, packages/engine/src/story-pr/prs.ts) count cancel as failed, #readRed reads the cancelled log, no INFRA_PATTERNS entry matches it (packages/engine/src/story-pr/ci-class.ts), so it is the code's failure; the only stale-head guard compares two separate reads (onHead in prs.ts, an empty host head counting as on head). The same happened to DIPO-558 and DIPO-556 the same day in another form: their smoke (darwin-arm64) job never got a macOS runner, waited 15 minutes, and was cancelled with no runner and no steps; dipo counted both CI attempts and parked a finished story. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- In #readRed a failed check whose bucket is cancel is class infra without reading its log, so a red head whose failures are all cancellations, including a job cancelled before it got a runner (no runner, no steps) and a job stopped by its timeout-minutes, goes through the existing rerun path (DIPO-465) and counts no attempt, still capped by CI_RERUNS_PER_HEAD; a hanging test thus reruns up to that cap, then counts. A cancel the maintainer made by hand reruns too, which is intended: a story PR is dipo's. This replaces the code class for cancelled jobs.
- #red reads the PR head again before it appends a ci step; a red for a head that is no longer the tip counts nothing. An empty host head is not on head: the watch stays pending and reads again on its next poll.

```dipo
branch: "DIPO-569/ci-cancel-not-red"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a red head whose only failed jobs are cancelled reruns and counts no CI attempt"
    - kind: "automated"
      check: "(unit) a job cancelled with no runner and no steps reruns and counts no CI attempt"
    - kind: "automated"
      check: "(unit) a red read for a head that is no longer the PR tip appends no ci step"
    - kind: "automated"
      check: "(unit) an empty host head reads no checks as on head, and the watch stays pending without hanging"
    - kind: "automated"
      check: "(unit) a head cancelled more often than CI_RERUNS_PER_HEAD turns red and counts one attempt, and a real failure next to a cancelled job is still the code's"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A red head whose failures are all cancellations, also without a runner or by timeout, is rerun and counts no CI attempt, within the rerun cap
- [x] #2 A red read for a head that is no longer the PR tip counts nothing, and an empty host head is not on head
- [x] #3 A real failure beside a cancelled job still counts
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-02 09:55 UTC
- Criteria met: 3 of 3 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 78,859 of 300,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
