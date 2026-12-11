// Migration 28: the start of a confirmed fix (0026, DIPO-598). `fix_starts` keeps what became of
// each filing the chat journaled with a start: `started`, `refused` (the pickup check said why; not
// tried again) or `cancelled` (the story was parked or dropped before it started). A filing with no
// row waits. The story's `origin` admits `fix`, and a planning record admits the entry `fix-start`,
// which tells the thread why a fix did not start. SQLite cannot change a check constraint in
// place: `stories.origin` is added again as a column with the wider check, and `planning_records`
// is built again with its rows copied. No table refers to the latter.

import type { SqlMigration } from "../migrations";

export const fixStarts: SqlMigration = {
  version: 28,
  name: "fix starts",
  sql: `
create table fix_starts (
  office_id text not null references offices (office_id),
  op_id integer not null,
  story_key text not null,
  state text not null check (state in ('started', 'refused', 'cancelled')),
  why text,
  decided_at integer not null,
  primary key (office_id, op_id)
) strict;

alter table stories add column origin_next text
  check (origin_next in ('planned', 'proposal', 'finding', 'aside', 'quick', 'fix'));
update stories set origin_next = origin;
alter table stories drop column origin;
alter table stories rename column origin_next to origin;

create table planning_records_next (
  office_id text not null references offices (office_id),
  session_id text not null,
  seq integer not null,
  kind text not null check (kind in ('goal', 'choice', 'story', 'question', 'started', 'ended',
    'message', 'answer', 'rewound', 'settings', 'failed', 'declined', 'fix-start')),
  run_id text,
  subject text,
  proposal integer,
  output_offset integer,
  text text not null,
  at integer not null,
  primary key (office_id, session_id, seq)
) strict;

insert into planning_records_next (office_id, session_id, seq, kind, run_id, subject, proposal,
    output_offset, text, at)
  select office_id, session_id, seq, kind, run_id, subject, proposal, output_offset, text, at
  from planning_records;

drop table planning_records;

alter table planning_records_next rename to planning_records;
`,
};
