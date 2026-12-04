// Migration 26: the entry kind `declined` in a planning record (0024, DIPO-579). A card the maintainer
// said No to is kept by one; its `subject` is `<n> <kind>`, its `proposal` the card number and its
// `text` the target. SQLite cannot change a check constraint in place, so `planning_records` is
// built again and its rows copied. No table refers to it.

import type { SqlMigration } from "../migrations";

export const planningDeclined: SqlMigration = {
  version: 26,
  name: "planning declined",
  sql: `
create table planning_records_next (
  office_id text not null references offices (office_id),
  session_id text not null,
  seq integer not null,
  kind text not null check (kind in ('goal', 'choice', 'story', 'question', 'started', 'ended',
    'message', 'answer', 'rewound', 'settings', 'failed', 'declined')),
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
