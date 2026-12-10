// Reconcile opens at In Review again a run ended done whose claim is live on its branch and whose
// story PR is open, whatever the base says (DIPO-611): the branch says Done after a close-out, the
// base stays Ready until the merge. The host answers; without it, or when it cannot be asked,
// nothing happens, and a story Done on the base through another branch is released as before.
// One claim on real git with the scripted Backlog CLI (see helpers.ts).

import { describe, expect, it } from "bun:test";

import { endRun, findRun } from "../../src/records/run-records";
import { insertStoryPr } from "../../src/records/story-prs";
import { CodeHostError, type HostPr, type PrStateHost } from "../../src/platform/host";
import { reconcileOffice, RECONCILE_NOTICES } from "../../src/reconcile";
import { liveClaimOf } from "../../src/worktree/records";
import { lastSeq } from "../stories/helpers";
import {
  claim,
  type FakeTask,
  keyOf,
  noticesAfter,
  type ReconcileOffice,
  setBranch,
  withReconcileOffice,
} from "./helpers";
import { backlogLayout } from "../story-store/backlog";

type Host = "none" | "no merged PR" | "unreachable";

function hostOf(answer: Host): PrStateHost | null {
  if (answer === "none") return null;
  return {
    findMergedPr: async (): Promise<HostPr | null> => {
      if (answer === "unreachable") throw new CodeHostError("unauthenticated", "not logged in");
      return null;
    },
  };
}

async function reconcile(o: ReconcileOffice, host: Host, reopened: string[]): Promise<void> {
  const real = o.engineGit.forOffice(o.officeId);
  if (real === undefined) throw new Error("the office git is not attached");
  const pass = await o.index.indexStories(o.officeId);
  await reconcileOffice(
    {
      stories: backlogLayout,
      officeId: o.officeId,
      office: o.office,
      git: real,
      clock: o.s.clock,
      prs: hostOf(host),
      reopened: (_office, run) => reopened.push(run),
    },
    { trigger: "start", pass, reindex: () => o.index.indexStories(o.officeId) },
  );
}

/** A GitHub URL for the remote, so reconcile reads the repository `o/r` and asks the host. */
async function githubRemote(o: ReconcileOffice): Promise<void> {
  const bare = (await o.repo.git("config", "--get", "remote.origin.url")).trim();
  await o.repo.git("config", `url.${bare}.insteadOf`, "https://github.com/o/r.git");
  await o.repo.git("remote", "set-url", "origin", "https://github.com/o/r.git");
}

/** A run ended done at its story's branch, which says `branch`, with its PR open. */
async function endedDone(o: ReconcileOffice, branch: FakeTask["status"]) {
  const key = keyOf(o.office, "TASK-1");
  const claimed = await claim(o, o.office, "TASK-1", key);
  const head = await setBranch(o, claimed, { id: "TASK-1", status: branch });
  o.office.immediate(() => {
    insertStoryPr(o.office, {
      runId: claimed.runId,
      key,
      number: 9,
      url: "https://github.com/o/r/pull/9",
      branch: claimed.branch,
      base: "main",
      headSha: head,
      state: "open",
      title: "feat(TASK-1): x",
      bodyHash: "hash",
      openedAt: 0,
      closedAt: null,
    });
    endRun(o.office, claimed.runId, 1, "done");
  });
  return claimed;
}

describe("a run ended done with its story PR open (DIPO-611)", () => {
  it("is opened at In Review again once, the base Ready and the branch Done", () =>
    withReconcileOffice({ base: [{ id: "TASK-1", status: "Ready" }] }, async (o) => {
      await githubRemote(o);
      const claimed = await endedDone(o, "Done");
      const reopened: string[] = [];
      const seq = lastSeq(o.office);
      await reconcile(o, "no merged PR", reopened);
      expect(noticesAfter(o.office, seq).map((n) => n.code)).toContain(
        RECONCILE_NOTICES.runReopened,
      );
      expect(findRun(o.office, claimed.runId)?.ending).toBeNull();
      expect(liveClaimOf(o.office, claimed.key)?.runId).toBe(claimed.runId);
      expect(reopened).toEqual([claimed.runId]);
      const again = lastSeq(o.office);
      await reconcile(o, "no merged PR", reopened);
      expect(noticesAfter(o.office, again).map((n) => n.code)).not.toContain(
        RECONCILE_NOTICES.runReopened,
      );
      expect(reopened).toEqual([claimed.runId]);
    }));

  for (const host of ["none", "unreachable"] as const) {
    it(`is left ended with ${host === "none" ? "no host" : "a host that cannot be asked"}`, () =>
      withReconcileOffice({ base: [{ id: "TASK-1", status: "Ready" }] }, async (o) => {
        await githubRemote(o);
        const claimed = await endedDone(o, "Done");
        const reopened: string[] = [];
        await reconcile(o, host, reopened);
        expect(findRun(o.office, claimed.runId)?.ending).toBe("done");
        expect(reopened).toEqual([]);
      }));
  }

  it("still releases a story Done on the base through another branch, the host down", () =>
    withReconcileOffice({ base: [{ id: "TASK-1", status: "Done" }] }, async (o) => {
      await githubRemote(o);
      const key = keyOf(o.office, "TASK-1");
      const claimed = await claim(o, o.office, "TASK-1", key, { active: false });
      const reopened: string[] = [];
      await reconcile(o, "unreachable", reopened);
      expect(liveClaimOf(o.office, claimed.key)).toBeNull();
      expect(reopened).toEqual([]);
    }));
});
