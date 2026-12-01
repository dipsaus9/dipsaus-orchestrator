// Migration 21: the criterion numbers a run's latest accepted report marks ci, shown only by CI on
// the story PR (0008, 0002, DIPO-552), and the criteria of each done report with their evidence, for
// the reviewer's task message. The close-out ticks the ci ones, so they survive a daemon restart
// between In Review and the merge. Empty for a run whose report marked none.

import type { SqlMigration } from "../migrations";

export const criteriaCi: SqlMigration = {
  version: 21,
  name: "criteria ci",
  sql: `
alter table runs add column criteria_ci text;
alter table done_reports add column criteria text;
`,
};
