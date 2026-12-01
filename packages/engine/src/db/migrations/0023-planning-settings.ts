// Migration 23: the entry kind `settings` in a planning record (0024, DIPO-547). `/model` and
// `/effort` of a chat thread add one; its `subject` is the thread's own choices after the command,
// as JSON (`{"model":"sonnet","effort":"low"}`), and the newest one holds. SQLite cannot change a
// check constraint in place, so `planning_records` is built again and its rows copied. No table
// refers to it.

import type { SqlMigration } from "../migrations";

export const planningSettings: SqlMigration = {
  version: 23,
  name: "planning settings",
  sql: `
create table planning_records_next (
  office_id text not null references offices (office_id),
  session_id text not null,
  seq integer not null,
  kind text not null check (kind in ('goal', 'choice', 'story', 'question', 'started', 'ended',
    'message', 'answer', 'rewound', 'settings')),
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
