// Migration 21 (DIPO-551): `runs.box_view_sha`, the commit whose story folders a run's box holds.
// A run made before it holds none, and what is recorded is what a restarted daemon reads.

import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { OfficeId, RunId } from "@dipsaus-orchestrator/contract";
import { ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import { openStateDatabase } from "../../src/db/database";
import { MIGRATIONS } from "../../src/db/schema";
import { findRun, recordBoxView } from "../../src/records";
import { localMounts, memoryLogger } from "./helpers";

const OFFICE = OfficeId.parse("off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D");
const RUN = RunId.parse("run_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D");
const MERGE = "c".repeat(40);

function options(dir: string, migrations: typeof MIGRATIONS, clock: ManualClock) {
  return {
    stateDir: join(dir, "state"),
    logger: memoryLogger(),
    readMounts: localMounts,
    clock,
    engineVersion: "0.0.0-test",
    migrations,
  };
}

describe("the box's view of a run at the upgrade to migration 21 (DIPO-551)", () => {
  it("holds none for a run made before, and keeps the last copied merge across a restart", () =>
    withTempDir(async (dir) => {
      const clock = new ManualClock();
      const before = await openStateDatabase(options(dir, MIGRATIONS.slice(0, 20), clock));
      try {
        const db = before.connection;
        db.immediate(() => {
          db.run(
            `insert into offices (office_id, path, display_name, added_at, next_seq)
             values ($office, '/repos/demo', 'demo', 0, 1)`,
            { office: OFFICE },
          );
          db.run(
            `insert into runs (office_id, run_id, kind, role, model, budget_unit, budget_limit,
               loop_cap, config_hash, started_at)
             values ($office, $run, 'session', 'planner', 'haiku', 'tokens', 1, 1, 'h', 0)`,
            { office: OFFICE, run: RUN },
          );
        });
      } finally {
        before.close();
      }

      const upgraded = await openStateDatabase(options(dir, MIGRATIONS, clock));
      try {
        const office = upgraded.office(OFFICE);
        expect(findRun(office, RUN)?.boxViewSha).toBeNull();
        office.immediate(() => recordBoxView(office, RUN, MERGE));
      } finally {
        upgraded.close();
      }

      const restarted = await openStateDatabase(options(dir, MIGRATIONS, clock));
      try {
        expect(findRun(restarted.office(OFFICE), RUN)?.boxViewSha).toBe(MERGE);
      } finally {
        restarted.close();
      }
    }));
});
