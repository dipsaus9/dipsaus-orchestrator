// Migration 19 (DIPO-538): the desk's IDEAS lists a rejected aside or quick idea until it is
// dismissed, so the asides and quick ideas rejected before the upgrade are marked dismissed, at the
// time they were decided; held, passed and worker ideas are left as they were.

import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { OfficeId } from "@dipsaus-orchestrator/contract";
import { ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import { openStateDatabase } from "../../src/db/database";
import { MIGRATIONS } from "../../src/db/schema";
import { deskIdeas } from "../../src/records/ideas";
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

describe("the rejected ideas at the upgrade to migration 19 (DIPO-538)", () => {
  it("marks old rejected asides and quick ideas dismissed, and leaves held, passed and worker ideas alone (test 6)", () =>
    withTempDir(async (dir) => {
      const clock = new ManualClock();
      const before = await openStateDatabase(options(dir, MIGRATIONS.slice(0, 18), clock));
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
            ["a1", "aside", "rejected", "audit", "covered", null],
            ["q1", "quick", "rejected", "code", "a duplicate", null],
            ["a2", "aside", "held", null, null, null],
            ["q2", "quick", "passed", "audit", null, null],
            ["q3", "quick", "passed", "audit", null, "accepted"],
            ["p1", "proposal", "rejected", "audit", "covered", null],
            ["f1", "finding", "rejected", "code", "covered", null],
          ];
          for (const [id, origin, state, by, reason, answer] of rows) {
            db.run(
              `insert into ideas (office_id, idea_id, origin, title, body, state, decided_by, reason,
                 proposal, answer, created_at, updated_at, decided_at)
               values ($office, $id, $origin, $id, 'b', $state, $by, $reason, $proposal, $answer,
                 1, 7, $decided)`,
              {
                office: OFFICE,
                id,
                origin,
                state,
                by,
                reason,
                proposal: state === "passed" ? "{}" : null,
                answer,
                decided: state === "held" ? null : 5,
              },
            );
          }
        });
      } finally {
        before.close();
      }

      const state = await openStateDatabase(options(dir, MIGRATIONS, clock));
      try {
        const office = state.office(OFFICE);
        expect(
          office.all<{
            idea_id: string;
            state: string;
            answer: string | null;
            answered_at: number | null;
          }>(
            `select idea_id, state, answer, answered_at from ideas where office_id = $office_id
              order by idea_id`,
          ),
        ).toEqual([
          { idea_id: "a1", state: "rejected", answer: "dismissed", answered_at: 5 },
          { idea_id: "a2", state: "held", answer: null, answered_at: null },
          { idea_id: "f1", state: "rejected", answer: null, answered_at: null },
          { idea_id: "p1", state: "rejected", answer: null, answered_at: null },
          { idea_id: "q1", state: "rejected", answer: "dismissed", answered_at: 5 },
          { idea_id: "q2", state: "passed", answer: null, answered_at: null },
          { idea_id: "q3", state: "passed", answer: "accepted", answered_at: null },
        ]);
        // IDEAS starts with the held aside only: no old rejection.
        expect(deskIdeas(office).map((idea) => idea.id)).toEqual(["a2"]);
      } finally {
        state.close();
      }
    }));
});
