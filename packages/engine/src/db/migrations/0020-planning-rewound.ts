// Migration 20: the entry kind `rewound` in a planning record (0024, DIPO-549). A rewind of a chat
// thread adds one; its `subject` is the number of the maintainer's message the thread went back
// before. The messages and answers from that entry on, up to the rewind, stay in the record and are
// not part of the thread's history any more. SQLite cannot change a check constraint in place, so
// `planning_records` is built again and its rows copied. No table refers to it.

import type { SqlMigration } from "../migrations";

export const planningRewound: SqlMigration = {
  version: 20,
  name: "planning rewound",
  sql: `
create table planning_records_next (
  office_id text not null references offices (office_id),
  session_id text not null,
  seq integer not null,
  kind text not null check (kind in ('goal', 'choice', 'story', 'question', 'started', 'ended',
    'message', 'answer', 'rewound')),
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
