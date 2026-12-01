// Migration 21: the commit whose story folders a run's box holds (DIPO-551). dipo copies the merges
// of the base into a box and sets it to the last merge it copied; null until then, when the box
// holds the story folders of the run's start commit.

import type { SqlMigration } from "../migrations";

export const runBoxView: SqlMigration = {
  version: 21,
  name: "run box view",
  sql: `
alter table runs add column box_view_sha text;
`,
};
