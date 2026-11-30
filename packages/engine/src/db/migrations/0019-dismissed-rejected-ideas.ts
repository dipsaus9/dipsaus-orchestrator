// Migration 19: the desk's IDEAS (0022, DIPO-538) lists a chat's aside or a quick idea that was
// rejected until the maintainer dismisses it. Those rejected before it are marked dismissed, at
// the time they were decided, so the section starts empty of old rejections; they stay rejected,
// with their reasons, for retro.

import type { SqlMigration } from "../migrations";

export const dismissedRejectedIdeas: SqlMigration = {
  version: 19,
  name: "dismissed rejected ideas",
  sql: `
update ideas set answer = 'dismissed', answered_at = coalesce(decided_at, updated_at)
 where state = 'rejected' and origin in ('aside', 'quick') and answer is null;
`,
};
