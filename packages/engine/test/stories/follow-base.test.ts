// The story index follows the base every time a fetch moves it (DIPO-623): a fetch outside the
// poll is followed by one index pass, two fetches in a burst share one queued pass, and a pass that
// fails logs one warning.

import { describe, expect, it } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { type BaseFollower, OfficeGit } from "../../src/git/office";
import type { Logger } from "../../src/log/logger";
import { type FakeTask, type ReconcileOffice, withReconcileOffice } from "../reconcile/helpers";
import { storyRows } from "./helpers";

/** Moves `origin/main` on the remote without touching the office's remote-tracking ref. */
async function moveRemote(o: ReconcileOffice, name: string): Promise<string> {
  writeFileSync(join(o.repo.dir, `${name}.txt`), name);
  await o.repo.commitAll(name);
  const tip = (await o.repo.git("rev-parse", "HEAD")).trim();
  // Fetched into the bare remote, so no remote-tracking ref of the office's repository moves.
  await o.repo.git("-C", o.repo.remote, "fetch", "--quiet", o.repo.dir, "+HEAD:refs/heads/main");
  const tracked = (await o.repo.git("rev-parse", "refs/remotes/origin/main")).trim();
  if (tracked === tip) throw new Error("the office's remote-tracking ref moved with the remote");
  return tip;
}

function gitOf(o: ReconcileOffice) {
  const git = o.engineGit.forOffice(o.officeId);
  if (git === undefined) throw new Error("the office git is not attached");
  return git;
}

/** Waits until the office's load work ended, so only the test's own fetches move the base. */
async function settled(o: ReconcileOffice): Promise<void> {
  await o.index.whenIdle(o.officeId);
  await gitOf(o).followed();
  await o.index.whenIdle(o.officeId);
}

/** The index passes so far: each lists the stories of `_base` once. */
function passes(o: ReconcileOffice): number {
  return o.cliCalls.filter(
    (call) =>
      (call.cwd ?? "").endsWith("/_base") &&
      call.cmd.includes("list") &&
      !call.cmd.includes("draft") &&
      !call.cmd.includes("--count"),
  ).length;
}

const FAILED = "following the office's base failed";

const TWO: readonly FakeTask[] = [
  { id: "TASK-1", status: "Ready" },
  { id: "TASK-2", status: "Ready" },
];

describe("the story index follows the base (DIPO-623)", () => {
  it("runs one pass after a fetch outside the poll moved the base", () =>
    withReconcileOffice({}, async (o) => {
      await settled(o);
      expect(storyRows(o.office).map((row) => row.story_id)).toEqual(["TASK-1"]);
      const before = passes(o);
      o.setBase(TWO);
      const tip = await moveRemote(o, "one");
      const outcome = await gitOf(o).fetch();
      expect(outcome.ok ? outcome.moved : outcome.error.message).toBe(true);
      await gitOf(o).followed();
      expect(passes(o)).toBe(before + 1);
      expect(o.index.lastPass(o.officeId)?.sha).toBe(tip);
      expect(storyRows(o.office).map((row) => row.story_id)).toEqual(["TASK-1", "TASK-2"]);
      // A fetch that moves nothing runs no pass.
      await gitOf(o).fetch();
      await gitOf(o).followed();
      expect(passes(o)).toBe(before + 1);
    }));

  it("runs no second pass after the poll's own", () =>
    withReconcileOffice({}, async (o) => {
      await settled(o);
      const before = passes(o);
      o.setBase(TWO);
      await moveRemote(o, "one");
      await o.index.refresh(o.officeId);
      await gitOf(o).followed();
      await o.index.whenIdle(o.officeId);
      expect(passes(o)).toBe(before + 1);
    }));

  it("shares one queued pass between fetches that move the base in a burst", async () => {
    // The office git's follower, taken as the index gives it, to call it as the fetches do.
    let follower: BaseFollower | null = null;
    const original = OfficeGit.prototype.followBase;
    OfficeGit.prototype.followBase = function (given) {
      if (given !== null) follower = given;
      original.call(this, given);
    };
    try {
      await withReconcileOffice({}, async (o) => {
        const git = gitOf(o);
        await settled(o);
        const before = passes(o);
        const tip = await moveRemote(o, "one");
        git.followBase(null);
        await git.fetch();
        expect(passes(o)).toBe(before);
        const call = follower as BaseFollower | null;
        if (call === null) throw new Error("the index gave no follower");
        const first = call();
        expect(call()).toBe(first);
        expect(call()).toBe(first);
        await first;
        expect(passes(o)).toBe(before + 1);
        expect(o.index.lastPass(o.officeId)?.sha).toBe(tip);
        // Once the pass started, a later fetch queues the next one.
        await moveRemote(o, "two");
        await git.fetch();
        await call();
        expect(passes(o)).toBe(before + 2);
      });
    } finally {
      OfficeGit.prototype.followBase = original;
    }
  });

  it("logs one warning per failing pass and leaves the poll as it is", async () => {
    const warnings: string[] = [];
    const logger = {
      warn: (message: string) => warnings.push(message),
      debug: () => {},
    } as unknown as Logger;
    await withReconcileOffice({ logger }, async (o) => {
      await settled(o);
      const ours = () => warnings.filter((message) => message === FAILED);
      o.tables.delete("base");
      await moveRemote(o, "one");
      await gitOf(o).fetch();
      await gitOf(o).followed();
      expect(ours()).toEqual([FAILED]);
      // The office is still polled: a later fetch is followed once the base reads again.
      o.setBase(TWO);
      await moveRemote(o, "two");
      await gitOf(o).fetch();
      await gitOf(o).followed();
      expect(storyRows(o.office).map((row) => row.story_id)).toEqual(["TASK-1", "TASK-2"]);
      expect(ours()).toHaveLength(1);
    });
  });
});
