// Migration 27 (0028, DIPO-600): the watch list. `ideas` is built again to admit the state
// `watching` and the origin `watch`, with the sighting times and the thread; every idea of the
// database before it is kept as it was, and the table's checks still hold.

import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { OfficeId } from "@dipsaus-orchestrator/contract";
import { ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import { openStateDatabase } from "../../src/db/database";
import { MIGRATIONS } from "../../src/db/schema";
import { ideaViews } from "../../src/records/ideas";
import { localMounts, memoryLogger } from "./helpers";

const OFFICE = OfficeId.parse("off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D");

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

const COLUMNS = `idea_id, origin, story_key, run_id, title, body, state, decided_by, reason, proposal,
  attempts, last_problem, audit_run_id, created_at, updated_at, decided_at, answer, answered_at,
  draft_id`;

describe("the ideas at the upgrade to migration 27 (DIPO-600)", () => {
  it("keeps every idea as it was and admits watching items with their sightings and thread", () =>
    withTempDir(async (dir) => {
      const clock = new ManualClock();
      const before = await openStateDatabase(options(dir, MIGRATIONS.slice(0, 26), clock));
      let kept: unknown[] = [];
      try {
        const db = before.connection;
        db.immediate(() => {
          db.run(
            `insert into offices (office_id, path, display_name, added_at, next_seq)
             values ($office, '/repos/demo', 'demo', 0, 1)`,
            { office: OFFICE },
          );
          const rows: [string, string, string, string | null, string | null, string | null][] = [
            // id, origin, state, decided_by, reason, answer
            ["a1", "aside", "rejected", "audit", "covered", "dismissed"],
            ["h1", "proposal", "held", null, null, null],
            ["q2", "quick", "passed", "audit", null, "accepted"],
            ["f1", "finding", "rejected", "code", "covered", null],
          ];
          for (const [id, origin, state, by, reason, answer] of rows) {
            db.run(
              `insert into ideas (office_id, idea_id, origin, title, body, state, decided_by, reason,
                 proposal, answer, answered_at, draft_id, attempts, last_problem, created_at,
                 updated_at, decided_at)
               values ($office, $id, $origin, $id, 'b', $state, $by, $reason, $proposal, $answer,
                 $answered, $draft, 2, 'late', 1, 7, $decided)`,
              {
                office: OFFICE,
                id,
                origin,
                state,
                by,
                reason,
                proposal: state === "passed" ? "{}" : null,
                answer,
                answered: answer === null ? null : 6,
                draft: answer === "accepted" ? "DRAFT-1" : null,
                decided: state === "held" ? null : 5,
              },
            );
          }
        });
        kept = db.all(`select ${COLUMNS} from ideas where office_id = $office order by idea_id`, {
          office: OFFICE,
        });
        expect(kept).toHaveLength(4);
      } finally {
        before.close();
      }

      const after = await openStateDatabase(options(dir, MIGRATIONS, clock));
      try {
        const office = after.office(OFFICE);
        expect(
          office.all(`select ${COLUMNS} from ideas where office_id = $office_id order by idea_id`),
        ).toEqual(kept as never);
        expect(
          office.all<{ sightings: string | null; thread: string | null }>(
            "select sightings, thread from ideas where office_id = $office_id",
          ),
        ).toEqual(Array.from({ length: 4 }, () => ({ sightings: null, thread: null })));

        office.immediate(() => {
          office.run(
            `insert into ideas (office_id, idea_id, origin, title, body, state, created_at,
               updated_at, sightings, thread)
             values ($office_id, 'w1', 'watch', 'Slow scan', 'a.ts:1 slow', 'watching', 10, 10,
               '[10, 20]', 'run_thread')`,
          );
        });
        const watching = ideaViews(office, "watching");
        expect(watching).toHaveLength(1);
        expect(watching[0]).toMatchObject({
          id: "w1",
          origin: "watch",
          state: "watching",
          sightings: [new Date(10).toISOString(), new Date(20).toISOString()],
          thread: "run_thread",
        });
        expect(watching[0]?.due).toBeUndefined();

        // The checks hold: a watching item has sightings and no audit decision.
        const insert = (state: string, by: string | null, sightings: string | null) => () =>
          office.immediate(() =>
            office.run(
              `insert into ideas (office_id, idea_id, origin, title, body, state, decided_by,
                 created_at, updated_at, sightings)
               values ($office_id, 'x' || abs(random()), 'watch', 't', 'b', $state, $by, 1, 1,
                 $sightings)`,
              { state, by, sightings },
            ),
          );
        expect(insert("watching", null, null)).toThrow();
        expect(insert("watching", "audit", "[1]")).toThrow();
        expect(insert("nonsense", null, "[1]")).toThrow();
        expect(insert("held", null, "[1]")).not.toThrow();
      } finally {
        after.close();
      }
    }));
});
