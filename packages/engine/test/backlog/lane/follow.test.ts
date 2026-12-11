// The planning lane and the story index's pass after a fetch (DIPO-623, DIPO-401): the fetch of a
// flush that finds an operation merged is followed by the one pass of the office's base follower
// (which reads the stories the merged operations filed or changed), the flush waits for it, and
// the lane itself re-reads only the stories of operations it closed as failed.

import { describe, expect, it } from "bun:test";

import { withBareRemote } from "@dipsaus-orchestrator/testkit";

import { OfficeLane } from "../../../src/backlog/lane";
import {
  BACKLOG_FIXTURE,
  laneSetup,
  type LaneSetup,
  publish,
  squashMergeOnRemote,
  storyKey,
} from "./helpers";

const FIXTURE = { fixture: BACKLOG_FIXTURE };

function laneOf(s: LaneSetup, refreshed: string[]): OfficeLane {
  return new OfficeLane({
    officeId: s.office.officeId,
    office: s.office,
    git: s.git,
    cli: s.cli,
    clock: s.t.clock,
    kinds: s.kinds,
    refreshStory: async (_office, key) => {
      refreshed.push(key);
    },
  });
}

describe("the planning lane follows the base through the fetch (DIPO-623)", () => {
  it("leaves a merged operation's story to the pass after the fetch, and waits for it", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await laneSetup(repo);
      const refreshed: string[] = [];
      const followed: string[] = [];
      let passEnded = false;
      s.git.followBase(async () => {
        followed.push("pass");
        await Bun.sleep(20);
        passEnded = true;
      });
      const lane = laneOf(s, refreshed);
      const entry = await lane.journal({
        kind: "edit",
        key: storyKey(s),
        subject: "TASK-1",
        target: { status: "Refined" },
      });
      const report = await lane.flush();
      await squashMergeOnRemote(repo, report.branch as string);
      followed.length = 0;
      passEnded = false;
      expect(await lane.flush()).toMatchObject({ merged: [entry.opId] });
      // One pass for the fetch that moved the base, finished before the flush returned.
      expect(followed).toEqual(["pass"]);
      expect(passEnded).toBe(true);
      expect(refreshed).toEqual([]);
    }, FIXTURE);
  });

  it("still reads the story of a failed operation again on the base (DIPO-401)", async () => {
    await withBareRemote(async (repo) => {
      await publish(repo);
      const s = await laneSetup(repo);
      const refreshed: string[] = [];
      const lane = laneOf(s, refreshed);
      const key = storyKey(s);
      const broken = await lane.journal({
        kind: "edit",
        key,
        subject: "TASK-1",
        target: { status: "No Such Status" },
      });
      const report = await lane.flush();
      expect(report.failed).toEqual([broken.opId]);
      expect(refreshed).toEqual([key]);
    }, FIXTURE);
  });
});
