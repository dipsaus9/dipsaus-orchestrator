---
id: DIPO-533
title: Back off when the daemon asks the TUI to reload again and again
status: In Progress
assignee: []
created_date: '2026-11-30 10:10'
updated_date: '2026-11-30 10:33'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-4
dependencies: []
references:
  - packages/client/src/store/office-store.ts
priority: low
type: bug
ordinal: 494000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want the TUI to back off when the daemon keeps asking it to reload, so that a daemon in a bad state cannot make my client reload and resubscribe in a tight loop.

Split off DIPO-437 on 2026-11-30 (maintainer); it came from the M1 close-out review (2026-11-02, M1-10) by way of DIPO-438. The review did not show the loop happens; it is a risk.

On `stream.resetRequired` the office store in packages/client/src/store/office-store.ts reloads and subscribes again at once, for the office stream (`#reload`) and the software stream (`#reloadSoftware`), with no backoff and no cap. A daemon that answers every new subscription with `stream.resetRequired` makes the client reload as fast as it can. The fix uses the store's retry backoff (`#scheduleRetry`, `streamRetryDelay`, DIPO-327) for a second reset within a short window; a first reset still reloads at once, and a stream that runs again starts the backoff over, as it does today.

```dipo
branch: "DIPO-533/reset-reload-backoff"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a first stream.resetRequired reloads at once; a second within the window waits streamRetryDelay; a fake clock shows no reload before it"
    - kind: "automated"
      check: "(unit) the office and the software stream both back off, and a stream that runs again resets the backoff"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A first stream.resetRequired reloads at once, as today
- [ ] #2 A second stream.resetRequired within a short window reloads only after the store's retry backoff, for the office and the software stream
- [ ] #3 A stream that runs again starts the backoff over
<!-- AC:END -->
