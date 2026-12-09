// A conflict hand-off lost after its push (DIPO-607, 0002): the auto-merge merged the base into
// the branch with its markers, pushed and recorded the merge, but no fix round was queued for it
// (the daemon stopped or hung first). The run's verdict is on the head before the merge and the
// merge's checks are red, so neither the approved gate nor the CI path's round takes it. The next
// auto-merge round, or the daemon's recovery step, hands it off again, once per head. Real
// AutoMerge, StoryMerges and FixRounds on a migrated state database built from fixtures under
// DIPO_TMP; the code host and the story merge git are fakes. No test here runs git or `gh`.

import { afterEach, describe, expect, it } from "bun:test";

import type { OfficeId, RunId } from "@dipsaus-orchestrator/contract";

import { conflictFeedbackItem } from "../../src/box/collisions";
import { OFFICE_DEFAULTS } from "../../src/config";
import { AutoMerge, writeCloseOutSummary } from "../../src/merge";
import type { HostPr } from "../../src/platform/host";
import { recordReviewVerdict } from "../../src/review/store";
import { FIX_NOTICES, FixRounds, fixRoundQueued, type RunView } from "../../src/run";
import { feedbackIntents } from "../../src/run/feedback";
import { recordCatchUp } from "../../src/run/conflicts";
import type { RunStoryFacts } from "../../src/run/resume";
import { insertStoryPr } from "../../src/records/story-prs";
import { findRun } from "../../src/records";
import { endRun, reopenNotDone } from "../../src/records/run-records";
import { Places } from "../../src/run-state";
import { loggedEvents } from "../ingest/helpers";
import { heldFirstMessage } from "../run/held-session";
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

/** When on, the story reads Done on the base. */
const DONE = { on: false };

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
  /** The office's places start the fix rounds, each session recording the message it got. */
  readonly places?: boolean;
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
  const sessions: string[] = [];
  const paused = { on: true };
  let places: Places | null = null;
  const fix = new FixRounds({
    stories: backlogLayout,
    clock: rounds.t.clock,
    offices: { get: () => rounds.office, config: () => OFFICE_DEFAULTS },
    story: async () => (DONE.on ? { ...FACTS, view: { ...FACTS.view, status: "Done" } } : FACTS),
    sessions: {
      next: async (_office, run) => {
        sessions.push(heldFirstMessage(rounds.office, run.runId, rounds.t.clock.now()));
        addAgent(rounds, run.runId, "developer", true);
        return true;
      },
    },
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
    places: () => places ?? undefined,
    // As the daemon wires it (`create/compose.ts`): the item of a recorded merge at the branch head.
    recordedConflict: async (_office, run, merged) =>
      (await git.head(officeId, run.branch as string)) === merged.commit
        ? conflictFeedbackItem({
            base: merged.base,
            onto: merged.onto,
            conflicts: merged.conflicts,
            hunks: [],
          })
        : null,
  });
  if (options.places === true) {
    places = new Places({
      clock: rounds.t.clock,
      offices: { get: () => rounds.office },
      limit: () => 3,
      // Paused until the test lets the round start.
      startsPaused: () => (paused.on ? "paused" : null),
      starters: { fix: (office, run, start) => fix.start(office, run, start) },
    });
  }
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
          // The fix rounds refuse it (a session of the run still runs), and mark it handed off.
          const agent = addAgent(rounds, runId, "developer", true);
          const queued = await fix.conflict(office, runId, input);
          rounds.office.run(
            "update agents set ended_at = 1 where office_id = $office_id and agent_id = $agent",
            { agent },
          );
          return queued;
        }
        return await fix.conflict(office, runId, input);
      },
      // As the daemon wires it (`create/runs.ts`): the one hand-off marker.
      handedOff: (_office, runId, commit) => fix.handedOff(runId, commit),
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
    places,
    paused,
    sessions,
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
    expect(await x.fix.recover(x.officeId)).toBe(1);
    expect(x.queued()).toBe(1);
    expect(await x.fix.recover(x.officeId)).toBe(0);
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(1);
  });

  it("is handed off once per head, though its round was not queued", async () => {
    const x = await world({ refused: 1 });
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(0);
    expect(await x.fix.recover(x.officeId)).toBe(0);
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(0);
  });

  it("is left alone while a merge of the base at In Review hands it off, and after", async () => {
    const x = await world();
    const pushes = () => x.git.calls.filter((call) => call.startsWith("push")).length;
    // As `inReviewConflictOf` (`create/compose.ts`) runs it: recorded and pushed, then handed over.
    await x.fix.handingOff(x.run, async () => {
      await x.merge.tick(x.officeId);
      expect(await x.fix.recover(x.officeId)).toBe(0);
      expect(pushes()).toBe(0);
      const item = conflictFeedbackItem({
        base: "main",
        onto: "b".repeat(40),
        conflicts: CONFLICTS,
        hunks: [],
      });
      expect(await x.fix.conflict(x.officeId, x.run, { head: MERGED, item })).toBe(true);
    });
    await x.merge.tick(x.officeId);
    await settle();
    expect(pushes()).toBe(0);
    expect(x.queued()).toBe(1);
  });

  it("is left alone when a commit came after the recorded merge", async () => {
    const x = await world({ headMoved: true });
    expect(await x.fix.recover(x.officeId)).toBe(0);
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(0);
  });

  it("is handed off once reconcile reopened a run that ended done while not Done", async () => {
    const x = await world({ endedDone: true });
    expect(await x.fix.recover(x.officeId)).toBe(0);
    x.office.immediate(() => reopenNotDone(x.office, x.run));
    expect(await x.fix.recover(x.officeId)).toBe(1);
    await settle();
    expect(x.queued()).toBe(1);
  });
});

describe("a conflict round queued, then its run ended done before its session (DIPO-607)", () => {
  it("starts the developer's session with the held conflict message after reconcile and recovery, once", async () => {
    const x = await world({ places: true });
    // The round was queued and the run reopened for it, waiting for the worker place.
    expect(await x.fix.recover(x.officeId)).toBe(1);
    await settle();
    expect(x.queued()).toBe(1);
    expect(findRun(x.office, x.run)?.waiting).toBe("fix");
    // An earlier reconcile ended it done before its session started; the message stayed held.
    x.office.immediate(() => endRun(x.office, x.run, 2, "done"));
    expect(x.sessions).toEqual([]);
    // Reconcile opens it at In Review; recovery finds the held round, not a new hand-off.
    x.office.immediate(() => reopenNotDone(x.office, x.run));
    await x.merge.tick(x.officeId);
    await settle();
    expect(x.queued()).toBe(1);
    x.paused.on = false;
    expect(await x.fix.recover(x.officeId)).toBe(1);
    await x.fix.idle();
    await x.places?.idle();
    // The maintainer sees why the session starts: one notice that dipo restarts its held round.
    const restarted = loggedEvents(x.office).filter(
      (event) =>
        event.type === "engine.notice" && JSON.stringify(event).includes(FIX_NOTICES.restarted),
    );
    expect(restarted).toHaveLength(1);
    expect(x.sessions).toHaveLength(1);
    expect(x.sessions[0]).toContain(MERGED.slice(0, 12));
    expect(x.queued()).toBe(1);
    // Delivered: a second recovery queues nothing.
    expect(await x.fix.recover(x.officeId)).toBe(0);
    x.places?.close();
  });

  it("does not start the held round of a story Done on the base", async () => {
    const x = await world();
    expect(await x.fix.recover(x.officeId)).toBe(1);
    x.office.immediate(() => {
      endRun(x.office, x.run, 2, "done");
      reopenNotDone(x.office, x.run);
    });
    DONE.on = true;
    try {
      expect(await x.fix.recover(x.officeId)).toBe(0);
      expect(findRun(x.office, x.run)?.waiting).toBeNull();
    } finally {
      DONE.on = false;
    }
  });
});
