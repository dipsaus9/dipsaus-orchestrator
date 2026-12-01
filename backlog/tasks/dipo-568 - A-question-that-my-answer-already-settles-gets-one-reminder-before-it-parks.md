---
id: DIPO-568
title: A question that my answer already settles gets one reminder before it parks
status: In Progress
assignee: []
created_date: '2026-12-01 15:14'
updated_date: '2026-12-01 22:07'
labels:
  - 'tier:M'
  - 'role:developer'
milestone: m-1
dependencies:
  - DIPO-567
references:
  - packages/engine/src/run/control.ts
  - packages/engine/src/run/park-resume.ts
  - packages/engine/src/prompts/contract/implement-box.md
  - packages/engine/src/prompts/task/answers.md
  - packages/engine/src/workers/claude-cli/report-schema.ts
  - docs/decisions/0020-park-and-resume.md
  - docs/decisions/0008-worker-adapter.md
modified_files:
  - docs/decisions/0008-worker-adapter.md
  - docs/decisions/0020-park-and-resume.md
  - packages/engine/src/prompts/contract/implement-box.md
  - packages/engine/src/prompts/feedback/answer-reminder.md
  - packages/engine/src/records/park-state.ts
  - packages/engine/src/run/blocked-park.ts
  - packages/engine/src/run/control.ts
  - packages/engine/src/run/feedback.ts
  - packages/engine/test/prompts/golden/system-implement-box-code.md
  - packages/engine/test/prompts/golden/system-implement-box-design.md
  - packages/engine/test/prompts/golden/system-implement-box-developer.md
  - packages/engine/test/prompts/golden/system-implement-box-docs.md
  - packages/engine/test/prompts/system.test.ts
  - packages/engine/test/run/control.test.ts
priority: high
type: feature
ordinal: 525000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Story: As maintainer I want a worker that asks again what my answer already settled to be reminded of my answer once before the story parks, so that I am not asked to confirm what I just decided.

Why (2026-12-01, maintainer): DIPO-535 parked twice right after my resume notes: once asking me to confirm what the note had decided (`Confirm that the CI result on the story PR is the evidence you want for criterion 4`), once with the question `Not applicable: the maintainer already answered ...`. A resume note on a question park is written to the story's unknowns (packages/engine/src/run/park-resume.ts) and reaches the next session as feedback/answer.md and the <answers> section (packages/engine/src/prompts/task/answers.md), but every blocked report with a question parks at once (packages/engine/src/run/control.ts), the contract (packages/engine/src/prompts/contract/implement-box.md) has no rule against asking what <answers> settles, and the optional question field (packages/engine/src/workers/claude-cli/report-schema.ts) gets filled with non-questions. The maintainer chose to fix the run gaps of 2026-12-01 before M7 (docs/research/2026-12-01-chat-assistant.md), because a chat that steers dipo is only as good as runs that park for the right reason.

Change:

- When this run's resume added a resolved unknown to the story, the first blocked report with a question in that session gets one code-built feedback turn instead of a park, decided in the one builder of DIPO-567: it quotes the resolved question and answer and says `If this settles your question, go on; else ask only what it leaves open; with no question, leave question out.` A second blocked report parks as today. The feedback is sent once per resume and stored, so a daemon restart does not send it twice.
- The contract gains two lines: never ask what <answers> settles, and question holds only a question, left out otherwise.
- ADR 0020 (a blocked report parks at once) and ADR 0008's session-end row (blocked with a question parks ambiguous-spec) are rewritten for this one exception, each with one Replaced line.

```dipo
branch: "DIPO-568/answered-question-reminder"
unknowns: []
test_plan:
  entries:
    - kind: "automated"
      check: "(unit) a question in the session after an answer resume gets one feedback turn quoting the resolved unknown"
    - kind: "automated"
      check: "(unit) a second blocked report after that feedback parks ambiguous-spec"
    - kind: "automated"
      check: "(unit) a question in a session with no answer resume parks at once"
    - kind: "automated"
      check: "(unit) the feedback turn is sent once per resume and survives a daemon restart without being sent twice"
    - kind: "automated"
      check: "(unit) the implement contract golden forbids asking what the answers section settles and a question field that holds no question"
```
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After an answer resume, the first blocked report with a question gets one feedback turn quoting the answer; a second one parks
- [x] #2 The feedback is sent once per resume and not again after a daemon restart
- [x] #3 The contract forbids asking what the answers settle and a question field that holds no question
- [x] #4 ADRs 0020 and 0008 describe the exception
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed 2026-12-01 21:58 UTC
- Criteria met: 4 of 4 (as the worker reported them)
- Loops: 0; CI attempts: 0 (red heads, reviewed or closed out, before this close-out)
- Review rounds: 1, failed 0
- Budget used: 85,728 of 800,000 tokens
- Runs: 1; resumes: 0
- Parks: none
- Grants: none
- Web calls: 0 searches, 0 fetches
- Proposals filed: 0
<!-- SECTION:FINAL_SUMMARY:END -->
