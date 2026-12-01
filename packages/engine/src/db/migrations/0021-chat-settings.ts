// Migration 21: the chat's per-thread settings and the facts it sent (0024, DIPO-547). Two entry
// kinds in a planning record: `settings` (`/model` and `/effort`: the subject is `model` or
// `effort`, the text its value) and `facts` (the `<context>` block of a message, exactly as sent).
// SQLite cannot change a check constraint in place, so `planning_records` is built again and its
// rows copied, as migrations 12 and 20 did. No table refers to it.

import type { SqlMigration } from "../migrations";

export const chatSettings: SqlMigration = {
  version: 21,
  name: "chat settings",
  sql: `
create table planning_records_next (
  office_id text not null references offices (office_id),
  session_id text not null,
  seq integer not null,
  kind text not null check (kind in ('goal', 'choice', 'story', 'question', 'started', 'ended',
    'message', 'answer', 'rewound', 'settings', 'facts')),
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
