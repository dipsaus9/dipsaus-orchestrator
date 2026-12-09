// A conflict hand-off lost after its push (DIPO-607, 0002): the auto-merge merged the base into
// the branch with its markers, pushed and recorded the merge, but no fix round was queued for it
// (the daemon stopped or hung first). The run's verdict is on the head before the merge and the
// merge's checks are red, so neither the approved gate nor the CI path's round takes it. The next
// auto-merge round, or the daemon's recovery step, hands it off again, once per head. Real
// AutoMerge, StoryMerges and FixRounds on a migrated state database built from fixtures under
// DIPO_TMP; the code host and the story merge git are fakes. No test here runs git or `gh`.

import { afterEach, describe, expect, it } from "bun:test";

import type { OfficeId, RunId } from "@dipsaus-orchestrator/contract";

import { OFFICE_DEFAULTS } from "../../src/config";
import { AutoMerge, writeCloseOutSummary } from "../../src/merge";
import type { HostPr } from "../../src/platform/host";
import { recordReviewVerdict } from "../../src/review/store";
import { FixRounds, fixRoundQueued, type RunView } from "../../src/run";
import { feedbackIntents } from "../../src/run/feedback";
import { recordCatchUp } from "../../src/run/conflicts";
import type { RunStoryFacts } from "../../src/run/resume";
import { insertStoryPr } from "../../src/records/story-prs";
import { findRun } from "../../src/records";
import { endRun, reopenNotDone } from "../../src/records/run-records";
import { REPO } from "../backlog/pr/helpers";
import { plainTask } from "../prompts/helpers";
import { reviewedAt } from "../run/in-review";
import { addAgent, type RoundsWorld, roundsWorld, storyRun, workOf } from "../run/rounds-helpers";
import { backlogLayout } from "../story-store/backlog";

import { MergeHost } from "./helpers";
import { APPROVED, FakeStoryGit } from "./story-helpers";

const FACTS: RunStoryFacts = {
  view: plainTask(),
  fields: {},
  taskFile: "backlog/tasks/dipo-7 - story.md",
  dependencies: [],
};

const OLD = "1".repeat(40);
const MERGED = "5".repeat(40);
const CONFLICTS = [{ path: "src/greet.ts", kind: "content" as const }];

let w: RoundsWorld | undefined;

afterEach(() => {
  w?.close();
  w = undefined;
});

/** Resolves once every pending microtask and timer of this turn ran. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Bun.sleep(0);
};

interface Options {
  /** The run ended done with its claim live while its story is not Done. */
  readonly endedDone?: boolean;
  /** The recorded merge is not the PR's head: a commit came after it. */
  readonly headMoved?: boolean;
  /** How many hand-offs the fix rounds refuse first. */
  readonly refused?: number;
}

/** One story In Review whose recorded conflicted merge is its PR head, with no round queued. */
async function world(options: Options = {}) {
  const rounds = await roundsWorld("lost-hand-off-");
  w = rounds;
  const officeId = rounds.office.officeId as OfficeId;
  const host = new MergeHost();
  const git = new FakeStoryGit();
  const s = storyRun(rounds, { story: "DIPO-7", reviewRoundCap: 3 });
  addAgent(rounds, s.run, "developer", false);
  const branch = "DIPO-7/a-story";
  const head = options.headMoved === true ? "6".repeat(40) : MERGED;
  const now = rounds.t.clock.now();
  rounds.office.immediate(() => {
    reviewedAt(rounds.office, s.run, now);
    insertStoryPr(rounds.office, {
      runId: s.run,
      key: s.key,
      number: 7,
      url: `https://github.com/${REPO}/pull/7`,
      branch,
      base: "main",
      headSha: head,
      state: "open",
      title: "feat(DIPO-7): a story",
      bodyHash: "hash",
      openedAt: now,
      closedAt: null,
    });
    // Approved on the head before the merge, whose code tree differs from the merge's.
    recordReviewVerdict(rounds.office, rounds.t.ids, {
      runId: s.run,
      key: s.key,
      round: 1,
      agent: null,
      model: "opus",
      commit: OLD,
      codeTreeKey: "tree-old",
      judged: APPROVED,
      at: now,
    });
    recordCatchUp(
      rounds.office,
      s.run,
      {
        kind: "merged",
        base: "main",
        onto: "b".repeat(40),
        tip: OLD,
        commit: MERGED,
        conflicts: CONFLICTS,
      },
      now,
    );
    if (options.endedDone === true) endRun(rounds.office, s.run, now, "done");
  });
  host.prs.set(7, {
    number: 7,
    url: `https://github.com/${REPO}/pull/7`,
    state: "open",
    head: branch,
    headSha: head,
    base: "main",
    title: "feat(DIPO-7): a story",
    mergeCommit: null,
    mergeable: "conflicting",
    autoMerge: false,
  } satisfies HostPr);
  git.heads.set(branch, head);
  git.trees.set(OLD, "tree-old");
  git.trees.set(head, "tree-merged");
  const fix = new FixRounds({
    stories: backlogLayout,
    clock: rounds.t.clock,
    offices: { get: () => rounds.office, config: () => OFFICE_DEFAULTS },
    story: async () => FACTS,
    sessions: { next: async () => true },
    view: (_office, _handle, run): RunView => ({
      office: officeId,
      runId: run.runId,
      work: workOf(
        { run: run.runId, key: run.key as never, story: run.story ?? "" },
        "agt-developer" as never,
        "developer",
      ),
      caps: { budgetTokens: 1_000_000, maxTurns: 100, maxMinutes: 60 },
      startedAt: 0,
    }),
    places: () => undefined,
  });
  let refused = options.refused ?? 0;
  const merge = new AutoMerge({
    host,
    offices: { get: (id) => (id === officeId ? rounds.office : undefined) },
    clock: rounds.t.clock,
    stories: {
      stories: backlogLayout,
      git,
      ids: rounds.t.ids,
      labels: host,
      // The merge's checks are red; the verdict's head never reports again.
      ci: () => ({
        kind: "red",
        head,
        items: [],
      }),
      prSync: async () => undefined,
      summary: writeCloseOutSummary,
      recordMerge: async () => undefined,
      // As the daemon wires it (`create/runs.ts`): the conflict goes to the fix rounds.
      conflict: async (office, runId, input) => {
        if (refused > 0) {
          refused -= 1;
          return false;
        }
        return await fix.conflict(office, runId, input);
      },
    },
  });
  /** The conflict rounds queued for the merge. */
  const conflictRounds = (): number =>
    feedbackIntents(rounds.office, s.run).filter(
      (intent) => intent.source === "conflict" && intent.key === MERGED,
    ).length;
  return {
    merge,
    fix,
    git,
    officeId,
    run: s.run as RunId,
    office: rounds.office,
    queued: conflictRounds,
  };
}

describe("a conflict hand-off lost after its push (DIPO-607)", () => {
  it("gets its conflict round from the next auto-merge round, once", async () => {
    const x = await world();
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(1);
    expect(fixRoundQueued(x.office, x.run, MERGED)).toBe(true);
    expect(findRun(x.office, x.run)?.waiting).toBe("fix");
    // No second merge of the base: the recorded one is handed off.
    expect(x.git.calls.filter((call) => call.startsWith("conflictMerge"))).toEqual([]);
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(1);
  });

  it("gets its conflict round from the recovery step, once", async () => {
    const x = await world();
    expect(await x.merge.recoverHandOffs(x.officeId)).toBe(1);
    await settle();
    expect(x.queued()).toBe(1);
    expect(await x.merge.recoverHandOffs(x.officeId)).toBe(0);
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(1);
  });

  it("is handed off once per head, though its round was not queued", async () => {
    const x = await world({ refused: 1 });
    expect(await x.merge.recoverHandOffs(x.officeId)).toBe(1);
    await settle();
    expect(x.queued()).toBe(0);
    expect(await x.merge.recoverHandOffs(x.officeId)).toBe(0);
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(0);
  });

  it("is left alone when a commit came after the recorded merge", async () => {
    const x = await world({ headMoved: true });
    expect(await x.merge.recoverHandOffs(x.officeId)).toBe(0);
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(0);
  });

  it("is handed off once reconcile reopened a run that ended done while not Done", async () => {
    const x = await world({ endedDone: true });
    expect(await x.merge.recoverHandOffs(x.officeId)).toBe(0);
    x.office.immediate(() => reopenNotDone(x.office, x.run));
    expect(await x.merge.recoverHandOffs(x.officeId)).toBe(1);
    await settle();
    expect(x.queued()).toBe(1);
  });
});
