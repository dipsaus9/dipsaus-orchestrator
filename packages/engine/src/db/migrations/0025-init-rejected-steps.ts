// Migration 25: a run step of kind `init-rejected` for each `system/init` the run's worker failed
// its checks on, valued with the evidence the adapter gathered (0008, DIPO-571). SQLite cannot change
// a check constraint in place, so `run_steps` is built again with the new kind and its rows copied.
// No table refers to `run_steps`.

import type { SqlMigration } from "../migrations";

export const initRejectedSteps: SqlMigration = {
  version: 25,
  name: "init-rejected steps",
  sql: `
create table run_steps_next (
  office_id text not null,
  run_id text not null,
  step integer not null,
  kind text not null check (kind in ('phase', 'loop', 'review', 'review-failed', 'ci',
    'conflict', 'override', 'cap', 'ci-none', 'ci-rerun', 'part', 'init-rejected')),
  value text not null,
  at integer not null,
  primary key (office_id, run_id, step),
  foreign key (office_id, run_id) references runs (office_id, run_id)
) strict;

insert into run_steps_next (office_id, run_id, step, kind, value, at)
  select office_id, run_id, step, kind, value, at from run_steps;

drop table run_steps;

alter table run_steps_next rename to run_steps;
`,
};
