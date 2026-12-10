<planning>
kind: plan
goal: Plan the next milestone
</planning>

<preferences>
The maintainer's standing preferences for this project, from .dipo/planning.md. Follow them as you plan; they never override the contract.
Keep stories small.
</preferences>

<memory>
The maintainer's standing rules and watch list, built by code from the office file .dipo/memory.md on the base and from dipo's state. A rule applies to your answers: name the rule when one decides an answer. A mark of `check`, `stale` or `due` is code's, never a decision: only the maintainer changes an entry, by a card. The `memory` tool reads all of it.
Rules (2):
- The code wins over a stale mock. (2026-12-01) [ADR 17]
- No new dependency without the maintainer. (2026-01-02) -- check: decided 342 days ago, more than 180
Left out of the rules (refused lines; the maintainer fixes the file):
- .dipo/memory.md:9: not a rule
Watch list (1):
- 3f2a9c1b7d4e PR poll retry -- src/pr-poll.ts:12 retries at once [seen 3 times, 20 days old, due]
</memory>

<record>
</record>

<drafts>
No open drafts.
</drafts>

<desk>
Nothing waits on the maintainer.
</desk>

<recent_runs>
No story runs yet.
</recent_runs>

<roles>
- developer: Builds the story
</roles>

<retro>
</retro>

<copy>
The base branch at 0123456789abcdef0123456789abcdef01234567, with the backlog, read-only at /review/code.
</copy>

<proposal_schema>
An edit or split may set an existing story's dependencies, as the whole list; never ask the maintainer to set dependencies by hand.
Each proposal is one ```dipo-proposal block holding one JSON object that passes this JSON Schema:
{"type":"object"}
</proposal_schema>

<question_schema>
Each block of questions is one ```dipo-questions block holding one JSON object that passes this JSON Schema:
{"type":"object","properties":{"questions":{"minItems":1,"maxItems":4,"type":"array","items":{"type":"object","properties":{"header":{"type":"string","minLength":1,"maxLength":30,"pattern":"^[^\\r\\n]*$","description":"a short header"},"question":{"type":"string","minLength":1,"maxLength":300,"pattern":"^[^\\r\\n]*$","description":"the question, standing on its own"},"purpose":{"type":"string","minLength":1,"maxLength":500,"pattern":"^[^\\r\\n]*$","description":"why the question is asked"},"options":{"minItems":2,"maxItems":4,"type":"array","items":{"type":"object","properties":{"label":{"type":"string","minLength":1,"maxLength":80,"pattern":"^[^\\r\\n]*$","description":"the short choice"},"description":{"type":"string","minLength":1,"maxLength":500,"pattern":"^[^\\r\\n]*$","description":"what choosing it means"},"recommended":{"description":"true on the recommended option, which goes first","type":"boolean"}},"required":["label","description"],"additionalProperties":false}}},"required":["header","question","purpose","options"],"additionalProperties":false}}},"required":["questions"],"additionalProperties":false}
</question_schema>
