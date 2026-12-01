// The migrations compiled into the binary (0007). Append new steps; never edit or reorder a merged
// one, because its checksum is recorded in every database it ran on.

import type { Migration } from "./migrations";
import { base } from "./migrations/0001-base";
import { nextUpDeclines } from "./migrations/0002-next-up-declines";
import { ideas } from "./migrations/0003-ideas";
import { planningRecords } from "./migrations/0004-planning-records";
import { runStarts } from "./migrations/0005-run-starts";
import { proposedStories } from "./migrations/0006-proposed-stories";
import { retro } from "./migrations/0007-retro";
import { ciRerunSteps } from "./migrations/0008-ci-rerun-steps";
import { partSteps } from "./migrations/0009-part-steps";
import { mergedParks } from "./migrations/0010-merged-parks";
import { proxyRefusals } from "./migrations/0011-proxy-refusals";
import { planningMessages } from "./migrations/0012-planning-messages";
import { mirrorGateHash } from "./migrations/0013-mirror-gate-hash";
import { runRoles } from "./migrations/0014-run-roles";
import { runRoleKind } from "./migrations/0015-run-role-kind";
import { gateRosterHash } from "./migrations/0016-gate-roster-hash";
import { storyMilestone } from "./migrations/0017-story-milestone";
import { storyPickup } from "./migrations/0018-story-pickup";
import { dismissedRejectedIdeas } from "./migrations/0019-dismissed-rejected-ideas";
import { planningRewound } from "./migrations/0020-planning-rewound";
<<<<<<< 99ebeec5d93b3ffbf4ebf293acdd9916618abfd7
import { criteriaCi } from "./migrations/0021-criteria-ci";
=======
import { runBoxView } from "./migrations/0021-run-box-view";
>>>>>>> 935b7c1228f2de740f9f1c97e9c5d8a390771fba

/**
 * Software-wide tables (0007). Every other table is office-scoped and has `office_id` as the first
 * column of its primary key.
 */
export const SOFTWARE_TABLES: ReadonlySet<string> = new Set(["offices", "schema_migrations"]);

export const MIGRATIONS: readonly Migration[] = [
  base,
  nextUpDeclines,
  ideas,
  planningRecords,
  runStarts,
  proposedStories,
  retro,
  ciRerunSteps,
  partSteps,
  mergedParks,
  proxyRefusals,
  planningMessages,
  mirrorGateHash,
  runRoles,
  runRoleKind,
  gateRosterHash,
  storyMilestone,
  storyPickup,
  dismissedRejectedIdeas,
  planningRewound,
<<<<<<< 99ebeec5d93b3ffbf4ebf293acdd9916618abfd7
  criteriaCi,
=======
  runBoxView,
>>>>>>> 935b7c1228f2de740f9f1c97e9c5d8a390771fba
];
