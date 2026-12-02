---
id: DIPO-573
title: 'Tier S runs on sonnet with a 500,000-token budget'
status: Done
assignee: []
created_date: '2026-12-02 10:36'
updated_date: '2026-12-02 11:34'
labels:
  - 'tier:S'
  - 'role:developer'
milestone: m-1
dependencies: []
references:
  - packages/engine/src/config/schema.ts
  - packages/engine/test/config/schema.test.ts
  - packages/engine/test/config/load.test.ts
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
modified_files:
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0017-testing-strategy-and-configuration.md
  - packages/engine/src/config/schema.ts
  - packages/engine/test/config/load.test.ts
  - packages/engine/test/config/schema.test.ts
  - packages/engine/test/run/run-office.ts
type: enhancement
ordinal: 530000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want tier S stories to run on sonnet with a larger token budget so that small features stop parking for questions and budget and reach merge without me.

Why (2026-12-02, maintainer): the retro shows 12 tier S features with 24 parks between them (17 ambiguous-spec, 7 budget-exceeded), about 2 per story, against 0.4 per story for tier M features (26 parks over 62 stories). An S feature took 25.5 h from Ready to merged on average, against 13.8 h for M. Tier S bugs did well (11 stories, 2 parks), so the model and budget, not the size of the work, are what fail on features. DIPO-571, tier S, spent 400,194 tokens against a 300,000 cap. The maintainer chose to change the built-in default for every office, not an override in one office's config.

Change:

- OFFICE_DEFAULTS.tiers.S in packages/engine/src/config/schema.ts becomes model sonnet, effort low, budgetTokens 500_000. maxTurns 90, maxMinutes 45 and loops 3 stay.
- ADR 0008 section 8's S row says so, with one Replaced line for the old row and why. ADR 0017's sample office.yaml S line says so, and so does the copy of that sample in packages/engine/test/config/load.test.ts.
- packages/engine/test/config/schema.test.ts's 'carry the ADR values' test checks tiers.S as it already checks tiers.M.

An office whose office.yaml sets tiers.S keeps its own values, because objects merge per key (0017). The reviewer's tier settings (review.tiers) are a separate setting and stay as they are.

## What it does not do
- Does not change tier M or L, or the reviewer's tier settings in review.tiers
- Does not re-tier any open story; S stories keep their tier label
- Does not change turns, minutes or loops for tier S
- Does not touch caps of runs already started, which keep the caps they started with

## ADR lines that change
- docs/decisions/0008-worker-adapter.md, 8. Tiers to caps: "| S | haiku | low | 300,000 | 90 | 45 | 3 |" becomes: | S | sonnet | low | 500,000 | 90 | 45 | 3 |
- docs/decisions/0008-worker-adapter.md, Replaced: new line: Tier S on haiku with 300,000 tokens. Replaced by sonnet with 500,000 tokens (2026-12-02), because tier S features parked about twice per story, five times the rate of tier M features.
- docs/decisions/0017-testing-strategy-and-configuration.md, Configuration sample: "S: { model: haiku,  effort: low,    budgetTokens: 300000,  maxTurns: 90,  maxMinutes: 45,  loops: 3 }" becomes: S: { model: sonnet, effort: low,    budgetTokens: 500000,  maxTurns: 90,  maxMinutes: 45,  loops: 3 }

## Risks and choices
- spend: Every tier S story, bugs and chores included, runs on sonnet with up to 500,000 tokens; S bugs and chores already did well on haiku, so their spend rises for little gain.
- other: Every office that does not override tiers.S gets the change once it merges, not only this office.
- other: The gap between S and M shrinks to effort and caps; if S still parks after a week, raising effort, or making features M, is the next lever.

```dipo
branch: "DIPO-573/tier-s-runs-sonnet-500-000-token-budget"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) OFFICE_DEFAULTS.tiers.S equals sonnet, low, 500,000 tokens, 90 turns, 45 minutes, 3 loops"
    - kind: "automated"
      check: "(unit) the 0017 sample with the new S line parses with no warning and resolves tiers.S to the defaults"
    - kind: "automated"
      check: "(unit) an office.yaml setting only tiers.S.model resolves to that model with the new default budget and the other default caps"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 OFFICE_DEFAULTS.tiers.S is model sonnet, effort low, budgetTokens 500000, maxTurns 90, maxMinutes 45 and loops 3
- [x] #2 The S row of ADR 0008 section 8 reads sonnet, low, 500,000, 90, 45, 3, and the section's Replaced list has one line for the old haiku row with the reason
- [x] #3 The S line of ADR 0017's sample office.yaml and of SAMPLE_0017 in load.test.ts carry the same values as the defaults
- [x] #4 The defaults test in schema.test.ts checks the whole tiers.S object against these values
- [x] #5 An office.yaml that sets tiers.S.model still overrides the new default model, and the other keys keep the new defaults
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-02 11:34 UTC
- Criteria met: 5 of 5 (as the worker reported them)
- Loops: 0; CI attempts: 1 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 2, failed 0
- Budget used: 132,097 of 300,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 1
<!-- SECTION:FINAL_SUMMARY:END -->
