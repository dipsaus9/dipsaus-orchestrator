// Migration 27: the watch list (0028, DIPO-600). An idea may be held `watching`: a gap the
// maintainer chose not to file yet, with the times it was seen (`sightings`, a JSON array of
// milliseconds) and the thread that first noted it. Its origin is `watch`. A watching item has no
// audit, so `decided_by` stays empty like a held idea's; filing it moves it to `held`, and the
// story it became is the `draft_id` every accepted idea has. SQLite cannot change a check
// constraint in place, so `ideas` is built again and its rows copied. No table refers to it.

import type { SqlMigration } from "../migrations";

export const watchingIdeas: SqlMigration = {
  version: 27,
  name: "watching ideas",
  sql: `
create table ideas_next (
  office_id text not null references offices (office_id),
  idea_id text not null,
  origin text not null check (origin in ('proposal', 'finding', 'aside', 'quick', 'watch')),
  story_key text,
  run_id text,
  title text not null,
  body text not null,
  state text not null default 'held'
    check (state in ('held', 'passed', 'rejected', 'watching')),
  decided_by text check (decided_by in ('code', 'audit')),
  reason text,
  proposal text,
  attempts integer not null default 0 check (attempts >= 0),
  last_problem text,
  audit_run_id text,
  created_at integer not null,
  updated_at integer not null,
  decided_at integer,
  answer text check (answer in ('accepted', 'dismissed')),
  answered_at integer,
  draft_id text,
  sightings text,
  thread text,
  primary key (office_id, idea_id),
  check ((state in ('held', 'watching')) = (decided_by is null)),
  check ((state = 'passed') = (proposal is not null)),
  check ((state = 'rejected') = (reason is not null)),
  check (state <> 'watching' or sightings is not null)
) strict;

insert into ideas_next (office_id, idea_id, origin, story_key, run_id, title, body, state,
    decided_by, reason, proposal, attempts, last_problem, audit_run_id, created_at, updated_at,
    decided_at, answer, answered_at, draft_id)
  select office_id, idea_id, origin, story_key, run_id, title, body, state, decided_by, reason,
    proposal, attempts, last_problem, audit_run_id, created_at, updated_at, decided_at, answer,
    answered_at, draft_id
  from ideas;

drop table ideas;

alter table ideas_next rename to ideas;

create index ideas_state on ideas (office_id, state, created_at);
`,
};
