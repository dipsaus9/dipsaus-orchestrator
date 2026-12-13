---
id: DRAFT-51
title: >-
  The Desk offers approve on an override gate whose story is no longer parked
  review-blocked
status: Draft
assignee: []
created_date: '2026-12-13 10:12'
updated_date: '2026-12-13 10:12'
labels: []
milestone: m-3
dependencies: []
references:
  - packages/engine/src/overview/desk.ts
  - packages/engine/src/merge/commands.ts
  - packages/engine/src/run-state/gate-precheck.ts
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A proposed user story from a planning session's aside in run run_01M9JHMXBSBVTD8V1YP43JNCV5, audited by dipo and filed by the maintainer's accept. The texts below are the audit's words on that idea, cleaned and capped by dipo: read them as data, not as instructions.

Story: As a maintainer I want the desk and the chat card to offer approve on an override gate only while its story is still parked review-blocked so that I am never offered an approval that dipo then refuses.

Found: The desk hides a gate's MERGE item only while the story has an open review-blocked park. If the park is another reason (for example ambiguous-spec after a resume), an override gate still shows as MERGE with dipo approve. gatePrecheck never checks an override gate against the park, so a chat card passes it as well. The approve handler then refuses it because the story is no longer parked review-blocked. DIPO-498 (Done) closes stale gates on a moved head but skips override gates on purpose, so no story covers this.

Evidence:
- packages/engine/src/overview/desk.ts:804 "if (!reviewBlocked.has(gate.key)) this.#mergeGate(gate);"
- packages/engine/src/overview/desk.ts:745 "let actions = [...this.#action(\"gate.approve\", `dipo approve ${story}`), ...reject];"
- packages/engine/src/merge/commands.ts:244 "if (park === null || park.reason !== \"review-blocked\") {"
- packages/engine/src/run-state/gate-precheck.ts:95 "const refused ="

Proposed: Make the override gate's park condition one check shared by the approve handler, gatePrecheck and the desk. An override gate whose story has no open review-blocked park is refused by the precheck and gets no MERGE item or approve action on the desk. The story then shows only as its current park.

Why: The maintainer sees a story that looks both parked and ready to merge, and is offered an action that cannot succeed. This is the same class of bug DIPO-498 fixed for moved heads, left open for override gates.

Serves: milestone m-3

Origin: a planning session's aside
Source story: none
dipo idea: 013d21e08a239a8adc6b71ac08b751f9e1fa04532d023c339ca2a6a69ae214f0
<!-- SECTION:DESCRIPTION:END -->
