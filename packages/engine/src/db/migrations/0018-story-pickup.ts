// Migration 18: the priority and ordinal of a story as Backlog.md printed them (0007, DIPO-532), so
// `office.milestones` lists what can start in the engine's next-up order without reading every
// task again. Empty until the story is read again, which the next pass of the index does.

import type { SqlMigration } from "../migrations";

export const storyPickup: SqlMigration = {
  version: 18,
  name: "story pickup order",
  sql: `
alter table stories add column priority text;
alter table stories add column ordinal real;
`,
};
