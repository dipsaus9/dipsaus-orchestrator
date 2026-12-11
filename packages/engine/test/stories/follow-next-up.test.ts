// Next up and the story index agree after a fetch outside the poll (DIPO-623): a story whose
// dependency just became Done on the base is offered, and its confirm decides after the pass that
// followed the fetch, from the base the index read (the commit `work.run`'s snapshot follows).

import { describe, expect, it } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { type OfficeId, RunId, type Spawn, type StoryKey } from "@dipsaus-orchestrator/contract";

import { systemClock } from "../../src/platform/clock";
import { NextUp } from "../../src/run/next-up";
import { storyRunBase } from "../../src/run/work-run";
import { backlogStoryStore } from "../../src/backlog/store";
import { resultOf, send } from "../office/helpers";
import { type FakeTask, type ReconcileOffice, withReconcileOffice } from "../reconcile/helpers";

const BLOCKED: readonly FakeTask[] = [
  { id: "TASK-1", status: "In Progress" },
  { id: "TASK-2", status: "Ready", dependsOn: ["TASK-1"] },
];
const UNBLOCKED: readonly FakeTask[] = [
  { id: "TASK-1", status: "Done" },
  { id: "TASK-2", status: "Ready", dependsOn: ["TASK-1"] },
];

/** Moves `origin/main` on the remote, as a merge of a story PR does. */
async function moveRemote(o: ReconcileOffice, name: string): Promise<void> {
  writeFileSync(join(o.repo.dir, `${name}.txt`), name);
  await o.repo.commitAll(name);
  const url = (await o.repo.git("remote", "get-url", "origin")).trim();
  const before = (await o.repo.git("rev-parse", "refs/remotes/origin/main")).trim();
  await o.repo.git("push", "--quiet", url, "HEAD:main");
  // Some git versions update the tracking ref of a remote pushed to by its URL: the fetch must
  // be what moves it.
  await o.repo.git("update-ref", "refs/remotes/origin/main", before);
}

interface World {
  nextUp?: NextUp;
  /** The index's last pass at each start. */
  readonly starts: { indexed: string | undefined; waiting: string | null }[];
}

async function withNextUp(
  world: World,
  fn: (o: ReconcileOffice, nextUp: NextUp) => Promise<void>,
): Promise<void> {
  let spawn: Spawn | undefined;
  await withReconcileOffice(
    {
      base: BLOCKED,
      wrapSpawn: (given) => {
        spawn = given;
        return given;
      },
      features: ({ engineGit, index, setup }) => {
        const nextUp = new NextUp({
          clock: systemClock,
          offices: {
            get: (office) => setup().manager.get(office),
            configBlocksRuns: () => [],
          },
          base: {
            read: (office, ids) =>
              storyRunBase({
                git: (given) => engineGit.forOffice(given),
                stories: backlogStoryStore({ spawn: spawn as Spawn }),
              }).read(office, ids),
            planningHold: () => null,
          },
          freeSlots: () => 1,
          start: (ctx, key: StoryKey) => {
            const story = ctx.stories.get(key)?.story ?? key;
            world.starts.push({
              indexed: index.lastPass(ctx.office.officeId)?.sha,
              waiting:
                ctx.office.get<{ waiting_on: string | null }>(
                  "select waiting_on from backlog_mirror where office_id = $office_id and key = $key",
                  { key },
                )?.waiting_on ?? null,
            });
            return {
              result: {
                started: [{ story, key, run: RunId.parse(setup().ids.next("run")) }],
                skipped: [],
              },
            };
          },
        });
        world.nextUp = nextUp;
        return [
          nextUp.feature,
          {
            name: "test-settle",
            register: (registry) => {
              registry.registerBaseSettle("test", ["nextUp.confirm"], async (office: OfficeId) => {
                await engineGit.forOffice(office)?.followed();
              });
            },
          },
        ];
      },
    },
    async (o) => fn(o, world.nextUp as NextUp),
  );
}

describe("next up follows the base through the index (DIPO-623)", () => {
  it("offers a story whose dependency a fetch outside the poll made Done, and starts it on its first confirm", async () => {
    const world: World = { starts: [] };
    await withNextUp(world, async (o, nextUp) => {
      await nextUp.refresh(o.officeId);
      expect(nextUp.offers(o.officeId)).toEqual([]);
      // The merger, the lane or a base merge fetched: not the poll.
      o.setBase(UNBLOCKED);
      await moveRemote(o, "merged");
      const git = o.engineGit.forOffice(o.officeId);
      expect(await git?.fetch()).toMatchObject({ ok: true, moved: true });
      await git?.followed();
      await nextUp.refresh(o.officeId);
      expect(nextUp.offers(o.officeId).map((offer) => offer.story as string)).toEqual(["TASK-2"]);
      // The confirm waits for the pass under way, then decides from the base the index read.
      const result = resultOf<{ started: { story: string }[] }>(
        await send(o.s, "nextUp.confirm", { story: "TASK-2" }, o.officeId),
      );
      expect(result.started.map((s) => s.story)).toEqual(["TASK-2"]);
      const sha = (await o.repo.git("rev-parse", "HEAD")).trim();
      expect(world.starts).toEqual([{ indexed: sha, waiting: null }]);
    });
  });

  it("never offers a story the index still lists as waiting on a dependency, after any fetch", async () => {
    const world: World = { starts: [] };
    await withNextUp(world, async (o, nextUp) => {
      const waiting = (): string[] =>
        o.office
          .all<{ story_id: string }>(
            `select s.story_id from stories s join backlog_mirror m on m.key = s.key
              where s.office_id = $office_id and m.waiting_on is not null and m.status = 'Ready'`,
          )
          .map((row) => row.story_id);
      await nextUp.refresh(o.officeId);
      expect(waiting()).toEqual(["TASK-2"]);
      for (const [name, tasks] of [
        ["one", BLOCKED],
        ["two", UNBLOCKED],
      ] as const) {
        o.setBase(tasks);
        await moveRemote(o, name);
        await o.engineGit.forOffice(o.officeId)?.fetch();
        await o.engineGit.forOffice(o.officeId)?.followed();
        await nextUp.refresh(o.officeId);
        const offered = nextUp.offers(o.officeId).map((offer) => offer.story);
        // What next up offers, the index no longer lists as waiting.
        for (const story of offered) expect(waiting()).not.toContain(story);
      }
      expect(nextUp.offers(o.officeId).map((offer) => offer.story as string)).toEqual(["TASK-2"]);
      expect(waiting()).toEqual([]);
    });
  });
});
