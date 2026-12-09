// What waited for a place across a restart starts on its own (DIPO-607, 0002): the places drain an
// office once the office manager reports it loaded (`OfficeManager.onLoaded`), not from a load step,
// which runs before the office is registered and so finds none. A drain while the daemon still
// recovers only arms the places' tick; once scheduling is on, the tick starts a pending review and
// a run waiting for its fix round with no other command. A real office manager loads the office
// over a migrated state database built from fixtures under DIPO_TMP; the starters are fakes.

import { describe, expect, it } from "bun:test";

import type { OfficeId, RunId } from "@dipsaus-orchestrator/contract";
import { withTempRepo } from "@dipsaus-orchestrator/testkit";

import type { FeatureModule } from "../../src/commands/registry";
import type { OfficeHandle } from "../../src/db/office";
import {
  PLACE_TICK_MS,
  Places,
  type PlaceStart,
  START_KINDS,
  stopAtInReview,
} from "../../src/run-state";
import { BACKLOG_FIXTURE, type OfficeSetup, officeSetup, resultOf, send } from "../office/helpers";
import { addAgent, type RoundsWorld, storyRun } from "../run/rounds-helpers";

/** The fixtures' world on the office the manager will load, before it loads. */
function worldOf(s: OfficeSetup, office: OfficeHandle): RoundsWorld {
  return {
    dir: "",
    t: { state: s.state, clock: s.clock, ids: s.ids, fill: () => {} },
    office,
    close: () => {},
  };
}

/** A story run open at In Review, its developer's session ended. */
function inReview(w: RoundsWorld, story: string): RunId {
  const s = storyRun(w, { story });
  addAgent(w, s.run, "developer", false);
  w.office.immediate(() => stopAtInReview(w.office, s.run, w.t.clock.now()));
  return s.run;
}

/** A story run reopened for its fix round, waiting for the worker place since `since`. */
function waitingFix(w: RoundsWorld, story: string, since: number): RunId {
  const run = inReview(w, story);
  w.office.run(
    `update runs set ended_at = null, end_kind = null, waiting = $kind, waiting_since = $at
      where office_id = $office_id and run_id = $run`,
    { run, kind: START_KINDS.fix, at: since },
  );
  return run;
}

/** A load step of another feature, so the office loads through the manager's load steps. */
const otherStep: FeatureModule = {
  name: "fixture/other",
  register: (registry) => registry.registerLoadStep("fixture.other", () => ({ ok: true })),
};

describe("a restarted daemon starts what waited for a place (DIPO-607)", () => {
  it("starts a pending review and a waiting fix round once the office loaded and scheduling is on", () =>
    withTempRepo(
      async (repo) => {
        const s = await officeSetup(repo.root, { features: [otherStep] });
        const officeId = resultOf<{ office: OfficeId }>(
          await send(s, "office.open", { path: repo.dir }),
        ).office;
        expect(s.manager.get(officeId)).toBeUndefined();
        // What the stopped daemon left: a run waiting for its fix round and a pending review.
        const w = worldOf(s, s.state.office(officeId));
        const fix = waitingFix(w, "DIPO-1", 1);
        const review = inReview(w, "DIPO-2");
        const started: RunId[] = [];
        let scheduling = false;
        const places = new Places({
          clock: s.clock,
          offices: s.manager,
          scheduling: () => scheduling,
          // As the daemon wires it (`create/runs.ts`).
          loaded: (listener) => s.manager.onLoaded(listener),
          pending: (): PlaceStart[] =>
            started.includes(review) ? [] : [{ kind: START_KINDS.review, runId: review, since: 2 }],
          starters: {
            fix: async (_office, run) => {
              addAgent(w, run.runId, "developer", true);
              started.push(run.runId);
              return true;
            },
            review: async (_office, run) => {
              addAgent(w, run.runId, "reviewer", true);
              started.push(run.runId);
              return true;
            },
          },
        });
        try {
          const access = await s.manager.load(officeId);
          expect(access.ok).toBe(true);
          await places.idle();
          // Still recovering: nothing starts, and the tick is armed.
          expect(started).toEqual([]);
          scheduling = true;
          s.clock.advance(PLACE_TICK_MS);
          await places.idle();
          expect(started.toSorted()).toEqual([fix, review].toSorted());
        } finally {
          places.close();
        }
      },
      { fixture: BACKLOG_FIXTURE },
    ));
});
