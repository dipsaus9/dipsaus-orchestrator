// Migration 17: the milestone a story belongs to, as Backlog.md printed it (0007, DIPO-532), so
// `office.milestones` can group the open stories without reading every task again. Empty until the
// story is read again, which the next pass of the index does.

import type { SqlMigration } from "../migrations";

export const storyMilestone: SqlMigration = {
  version: 17,
  name: "story milestone",
  sql: `
alter table stories add column milestone text;
`,
};
