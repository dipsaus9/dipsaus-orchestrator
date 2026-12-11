// Migration 29: the `ci-change` flag a story run carries from its story's labels at claim
// (DIPO-617, 0012 F19). With it the run's parts and catch-ups may write `.github/workflows/`. A
// run row from before, and a story without the label, has none: the workflows stay protected.

import type { SqlMigration } from "../migrations";

export const runCiChange: SqlMigration = {
  version: 29,
  name: "run ci change",
  sql: `
alter table runs add column ci_change integer;
`,
};
