// A story Done on the base through another branch (DIPO-161; 0020), with real git and a
// bare remote and the scripted Backlog CLI of helpers.ts: the DIPO-105 replay, a branch that adds
// nothing, a live worker, an own-branch teardown a crash interrupted, and the Done poll.
//
// One case stays local: the kept branch that adds commits. The rest is in
// done-elsewhere.ci.test.ts (CI only, DIPO-225).

import { describe, expect, it } from "bun:test";

import type { OfficeGit } from "../../src/git/office";
import { insertStoryPr } from "../../src/records/story-prs";
import { backgroundItems, rememberStoryPr, tellBackground } from "../../src/views/background";
import { reconcileOffice, type ReconcileReport } from "../../src/reconcile";
import { DONE_ELSEWHERE_DESK, doneElsewhereDeskItems } from "../../src/worktree/done-elsewhere";
import { openReleasedBranches } from "../../src/worktree/records";
import { claim, type FakeTask, keyOf, type ReconcileOffice, withReconcileOffice } from "./helpers";
import { backlogLayout } from "../story-store/backlog";

const DONE: readonly FakeTask[] = [{ id: "TASK-1", status: "Done" }];

interface Closed {
  readonly repo: string;
  readonly number: number;
  readonly comment: string;
}

function hostOf(): {
  closePr: (repo: string, n: number, c: string) => Promise<void>;
  closed: Closed[];
} {
  const closed: Closed[] = [];
  return {
    closed,
    closePr: async (repo, number, comment) => {
      closed.push({ repo, number, comment });
    },
  };
}

function gitOf(o: ReconcileOffice): OfficeGit {
  const git = o.engineGit.forOffice(o.officeId);
  if (git === undefined) throw new Error("the office git is not attached");
  return git;
}

/** One reconcile at start with a fresh index pass. */
async function reconcile(
  o: ReconcileOffice,
  host = hostOf(),
  boxes = { n: 0 },
): Promise<{ report: ReconcileReport; host: ReturnType<typeof hostOf> }> {
  const pass = await o.index.indexStories(o.officeId);
  const report = await reconcileOffice(
    {
      stories: backlogLayout,
      officeId: o.officeId,
      office: o.office,
      git: gitOf(o),
      clock: o.s.clock,
      host,
      finishBoxes: async () => {
        boxes.n += 1;
      },
    },
    { trigger: "rescan", pass, reindex: () => o.index.indexStories(o.officeId) },
  );
  return { report, host };
}

async function tipOf(o: ReconcileOffice, ref: string): Promise<string | null> {
  const result = await o.repo.run(["git", "rev-parse", "--verify", "--quiet", ref], o.repo.dir);
  return result.exitCode === 0 ? result.stdout.trim() : null;
}

describe("a story Done on the base through another branch (DIPO-161)", () => {
  it("keeps the kept branch of such a teardown, with a leftovers item, when it adds commits", () =>
    withReconcileOffice({ base: DONE }, async (o) => {
      const key = keyOf(o.office, "TASK-1");
      const record = await claim(o, o.office, "TASK-1", key, { active: false });
      // The teardown started and a crash interrupted it before the release.
      o.office.immediate(() =>
        o.office.run(
          "update claims set teardown_started_at = 5 where office_id = $office_id and run_id = $run",
          { run: record.runId },
        ),
      );
      const tip = await tipOf(o, `refs/heads/${record.branch}`);

      await reconcile(o);

      expect(await tipOf(o, `refs/heads/${record.branch}`)).toBe(tip);
      expect(openReleasedBranches(o.office, key).map((r) => r.reason)).toEqual(["done-elsewhere"]);
      expect(doneElsewhereDeskItems(o.office).map((i) => i.kind)).toEqual([
        DONE_ELSEWHERE_DESK.leftovers,
      ]);
    }));

  it("takes the story PR it closes off the background list, in the write of its story.pr entry (DIPO-553)", () =>
    withReconcileOffice({ base: DONE }, async (o) => {
      const key = keyOf(o.office, "TASK-1");
      const record = await claim(o, o.office, "TASK-1", key, { active: false });
      const url = "https://github.com/o/r/pull/7";
      o.office.immediate(() => {
        insertStoryPr(o.office, {
          runId: record.runId,
          key,
          number: 7,
          url,
          branch: record.branch,
          base: "main",
          headSha: record.claimSha ?? "",
          state: "open",
          title: "feat(TASK-1): x",
          bodyHash: "h",
          openedAt: 1,
          closedAt: null,
        });
        rememberStoryPr(o.office, { key, number: 7, url, ci: "running", since: 1 });
        tellBackground(o.office, 1);
      });
      expect(backgroundItems(o.office, 2, null)).toHaveLength(1);
      const sent = o.office.get<{ seq: number }>(
        "select max(seq) as seq from change_log where office_id = $office_id",
      );

      const { host } = await reconcile(o);

      expect(host.closed.map((c) => c.number)).toEqual([7]);
      expect(backgroundItems(o.office, 2, null)).toEqual([]);
      const written = o.office.all<{ seq: number; type: string }>(
        "select seq, type from change_log where office_id = $office_id and seq > $sent and type in ('story.pr', 'background.changed') order by seq",
        { sent: sent?.seq ?? 0 },
      );
      expect(written.map((row) => row.type)).toEqual(["story.pr", "background.changed"]);
      expect(written[1]?.seq).toBe((written[0]?.seq ?? 0) + 1);
    }));
});
