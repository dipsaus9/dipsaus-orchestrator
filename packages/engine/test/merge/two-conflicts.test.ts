// The auto-merge queue and the places' serialized queue never wait on each other (DIPO-606, 0002).
// One auto-merge round that finds two stories In Review conflicting with the base hands both
// conflicts to their workers: the first hand-off queues its fix round and fires the places' drain,
// whose fix starter lifts the story In Progress through the auto-merge guard (a write that waits
// in the auto-merge queue behind the running round). The round must not await the second
// hand-off's place in the serialized queue behind that drain, or neither ever settles.
// Real AutoMerge, StoryMerges, FixRounds and Places on a migrated state database built from
// fixtures under DIPO_TMP; the code host, the story merge git, the lift and the developer's next
// session are fakes. No test here runs git, the Backlog CLI or `gh`.

import { afterEach, describe, expect, it } from "bun:test";

import type { OfficeId, RunId } from "@dipsaus-orchestrator/contract";

import { type CatchUpMerged, conflictFeedbackItem } from "../../src/box/collisions";
import { OFFICE_DEFAULTS } from "../../src/config";
import { AutoMerge, writeCloseOutSummary } from "../../src/merge";
import { guardedUnparkWriter } from "../../src/merge/guard";
import type { HostPr } from "../../src/platform/host";
import { recordReviewVerdict } from "../../src/review/store";
import { FixRounds, type RunView } from "../../src/run";
import { feedbackIntents } from "../../src/run/feedback";
import { unhandedConflict } from "../../src/run/fix-rounds";
import { recordCatchUp } from "../../src/run/conflicts";
import type { RunStoryFacts } from "../../src/run/resume";
import { Places, START_KINDS } from "../../src/run-state";
import { insertStoryPr, updateStoryPr } from "../../src/records/story-prs";
import { REPO } from "../backlog/pr/helpers";
import { plainTask } from "../prompts/helpers";
import { reviewedAt } from "../run/in-review";
import { heldFirstMessage } from "../run/held-session";
import { addAgent, type RoundsWorld, roundsWorld, storyRun, workOf } from "../run/rounds-helpers";
import { backlogLayout } from "../story-store/backlog";

import { GREEN, MergeHost } from "./helpers";
import { APPROVED, FakeStoryGit } from "./story-helpers";

const FACTS: RunStoryFacts = {
  view: plainTask(),
  fields: {},
  taskFile: "backlog/tasks/dipo-7 - story.md",
  dependencies: [],
};

/** How long a test waits in real time for what must settle at once; past it, it hangs. */
const SETTLES_MS = 2_000;

/** `promise`, or a rejection naming `what` once it has not settled within `SETTLES_MS`. */
async function settles<T>(what: string, promise: Promise<T>): Promise<T> {
  // Real time on purpose: a hang never moves the manual clock.
  const hung = Bun.sleep(SETTLES_MS).then((): never => {
    throw new Error(`${what} never settled`);
  });
  return await Promise.race([promise, hung]);
}

/** Resolves once `done` holds, checked after each turn of the event loop. */
async function until(done: () => boolean): Promise<void> {
  while (!done()) await Bun.sleep(0);
}

interface Story {
  readonly run: RunId;
  readonly story: string;
  readonly branch: string;
  readonly number: number;
  readonly head: string;
  readonly merged: string;
}

let w: RoundsWorld | undefined;

afterEach(() => {
  w?.close();
  w = undefined;
});

interface Options {
  /**
   * The developer's session start merges a moved base whose task file conflicts first, so it
   * writes the story's status back (the catch-up's status restore, `run/conflicts.ts`), a second
   * guarded write.
   */
  readonly catchUp?: boolean;
  /** The second story waits for its review instead (a pending review the places start). */
  readonly reviewSecond?: boolean;
  /**
   * Dipo's conflict merge is recorded and is the branch head already, its round never queued
   * (a hand-off a hang cut short, DIPO-608): GitHub reports the PRs mergeable.
   */
  readonly recorded?: boolean;
  /** The CI of the branch head is red (the recorded merge's, with `recorded`). */
  readonly red?: boolean;
}

/** Two stories In Review, approved, each with an open PR GitHub reports as conflicting. */
async function world(options: Options = {}): Promise<{
  readonly merge: AutoMerge;
  readonly fix: FixRounds;
  readonly places: Places;
  readonly stories: readonly Story[];
  readonly started: RunId[];
  readonly reviews: RunId[];
  readonly lifts: string[];
  readonly warned: string[];
  readonly officeId: OfficeId;
}> {
  const rounds = await roundsWorld("two-conflicts-");
  w = rounds;
  const officeId = rounds.office.officeId as OfficeId;
  const host = new MergeHost();
  host.checks = GREEN;
  const git = new FakeStoryGit();
  const stories: Story[] = [];
  for (const [i, id] of ["DIPO-7", "DIPO-8"].entries()) {
    const s = storyRun(rounds, { story: id, reviewRoundCap: 3 });
    addAgent(rounds, s.run, "developer", false);
    const branch = `${id}/a-story`;
    const head = String(i + 1).repeat(40);
    const merged = String(i + 5).repeat(40);
    const number = 7 + i;
    const tipNow = options.recorded === true ? merged : head;
    const now = rounds.t.clock.now();
    rounds.office.immediate(() => {
      reviewedAt(rounds.office, s.run, now);
      insertStoryPr(rounds.office, {
        runId: s.run,
        key: s.key,
        number,
        url: `https://github.com/${REPO}/pull/${number}`,
        branch,
        base: "main",
        headSha: tipNow,
        state: "open",
        title: `feat(${id}): a story`,
        bodyHash: "hash",
        openedAt: now,
        closedAt: null,
      });
      recordReviewVerdict(rounds.office, rounds.t.ids, {
        runId: s.run,
        key: s.key,
        round: 1,
        agent: null,
        model: "opus",
        commit: head,
        codeTreeKey: `tree-${i}`,
        judged: APPROVED,
        at: now,
      });
      if (options.recorded === true) {
        recordCatchUp(
          rounds.office,
          s.run,
          {
            kind: "merged",
            base: "main",
            onto: "b".repeat(40),
            tip: head,
            commit: merged,
            conflicts: [{ path: "src/greet.ts", kind: "content" }],
          },
          now,
        );
      }
    });
    const pr: HostPr = {
      number,
      url: `https://github.com/${REPO}/pull/${number}`,
      state: "open",
      head: branch,
      headSha: tipNow,
      base: "main",
      title: `feat(${id}): a story`,
      mergeCommit: null,
      mergeable: options.recorded === true ? "mergeable" : "conflicting",
      autoMerge: false,
    };
    host.prs.set(number, pr);
    git.heads.set(branch, tipNow);
    git.trees.set(head, `tree-${i}`);
    const conflicts = [{ path: "src/greet.ts", kind: "content" as const }];
    if (options.recorded !== true)
      git.merges.push({
        kind: "planned",
        merged: {
          base: "main",
          onto: "b".repeat(40),
          tip: head,
          commit: merged,
          conflicts,
          taskFile: null,
          outsideBox: true,
        },
        item: conflictFeedbackItem({ base: "main", onto: "b".repeat(40), conflicts, hunks: [] }),
      });
    stories.push({ run: s.run, story: id, branch, number, head, merged });
  }
  const started: RunId[] = [];
  const reviews: RunId[] = [];
  const lifts: string[] = [];
  const warned: string[] = [];
  const warn = (message: string) => warned.push(message);
  let merge: AutoMerge | null = null;
  let places: Places | null = null;
  const fix = new FixRounds({
    stories: backlogLayout,
    clock: rounds.t.clock,
    offices: { get: () => rounds.office, config: () => OFFICE_DEFAULTS },
    story: async () => FACTS,
    ...(options.red === true
      ? {
          ci: (_office: OfficeId, runId: RunId) => {
            const story = stories.find((candidate) => candidate.run === runId);
            return story === undefined
              ? null
              : { kind: "red" as const, head: story.merged, items: [] };
          },
        }
      : {}),
    // As the daemon composes it (`create/compose.ts`): the item again, while the merge is the head.
    recordedConflict: async (_office, run, merged) => {
      const story = stories.find((candidate) => candidate.run === run.runId);
      if (story === undefined || git.heads.get(story.branch) !== merged.commit) return null;
      return conflictFeedbackItem({
        base: merged.base,
        onto: merged.onto,
        conflicts: merged.conflicts,
        hunks: [],
      });
    },
    sessions: {
      next: async (_office, run) => {
        if (options.catchUp === true) {
          // As `restoreStatusOf` (`create/compose.ts`) wires it: the park lift, guarded.
          await (merge as AutoMerge).guarded(officeId, run.branch as string, async () => {
            lifts.push(`${run.branch} restore`);
          });
        }
        heldFirstMessage(rounds.office, run.runId, rounds.t.clock.now());
        addAgent(rounds, run.runId, "developer", true);
        started.push(run.runId);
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
    // As the daemon composes it: the lift waits in the auto-merge queue (0002).
    unpark: guardedUnparkWriter(
      {
        lift: async (_office, request) => {
          lifts.push(request.branch);
          return { commit: "f".repeat(40), pushed: true, pushError: null };
        },
      },
      (office, branch, write) => (merge as AutoMerge).guarded(office, branch, write),
    ),
    places: () => places ?? undefined,
    warn,
  });
  places = new Places({
    clock: rounds.t.clock,
    offices: { get: () => rounds.office },
    limit: () => 3,
    pending: () => {
      const second = stories[1];
      if (options.reviewSecond !== true || second === undefined) return [];
      if (reviews.includes(second.run)) return [];
      // Queued behind the fix round in the start order: it began waiting later.
      return [{ kind: START_KINDS.review, runId: second.run, since: Number.MAX_SAFE_INTEGER }];
    },
    starters: {
      fix: (office, run, start) => fix.start(office, run, start),
      review: async (_office, run) => {
        reviews.push(run.runId);
        return true;
      },
    },
    warn,
  });
  merge = new AutoMerge({
    host,
    offices: { get: (id) => (id === officeId ? rounds.office : undefined) },
    clock: rounds.t.clock,
    stories: {
      stories: backlogLayout,
      git,
      ids: rounds.t.ids,
      labels: host,
      ci: (_office, runId) => {
        const story = stories.find((s) => s.run === runId);
        return story === undefined ? null : { kind: "green", head: story.head };
      },
      prSync: async (_office, runId) => {
        const story = stories.find((s) => s.run === runId);
        if (story === undefined) return;
        const head = git.heads.get(story.branch) ?? story.head;
        rounds.office.immediate(() =>
          updateStoryPr(rounds.office, runId, { headSha: head, title: "t", bodyHash: "hash" }),
        );
      },
      summary: writeCloseOutSummary,
      recordMerge: async (_office, stored, merged: CatchUpMerged) => {
        rounds.office.immediate(() => {
          recordCatchUp(
            rounds.office,
            stored.runId,
            { kind: "merged", ...merged, commit: merged.commit },
            rounds.t.clock.now(),
          );
        });
      },
      // As the daemon wires it (`create/runs.ts`): the conflict goes to the fix rounds.
      conflict: (office, runId, input) => fix.conflict(office, runId, input),
    },
  });
  return { merge, fix, places, stories, started, reviews, lifts, warned, officeId };
}

describe("one auto-merge round that hands off two conflicts (DIPO-606)", () => {
  it("starts both fix rounds, and the round, the drain and the fix starter all settle", async () => {
    const x = await world();
    await settles("the auto-merge round", x.merge.tick(x.officeId));
    await settles("the fix rounds' drains", x.fix.idle());
    await settles("the places' drains", x.places.idle());
    await settles("the auto-merge queue", x.merge.whenIdle(x.officeId));
    expect(x.lifts.toSorted()).toEqual(x.stories.map((s) => s.branch).toSorted());
    expect(x.started.toSorted()).toEqual(x.stories.map((s) => s.run).toSorted());
    expect(x.warned).toEqual([]);
  });
});

describe("a fix round whose session start restores the story's status (DIPO-606)", () => {
  it("starts while an auto-merge round runs, and a pending review queued behind it starts too", async () => {
    const x = await world({ catchUp: true, reviewSecond: true });
    const [first] = x.stories;
    if (first === undefined) throw new Error("no story");
    // An auto-merge round that runs: the auto-merge queue is busy until the test lets it end.
    const round = Promise.withResolvers<void>();
    const running = x.merge.guarded(x.officeId, "DIPO-9/another", () => round.promise);
    const item = conflictFeedbackItem({
      base: "main",
      onto: "b".repeat(40),
      conflicts: [{ path: "backlog/tasks/dipo-7 - story.md", kind: "content" }],
      hunks: [],
    });
    expect(
      await settles(
        "the hand-off",
        x.fix.conflict(x.officeId, first.run, { head: first.merged, item }),
      ),
    ).toBe(true);
    // The fix start waits for the round with its claim; the review behind it starts meanwhile.
    await settles(
      "the review's start",
      until(() => x.reviews.length > 0),
    );
    expect(x.reviews).toEqual(x.stories.slice(1).map((s) => s.run));
    expect(x.started).toEqual([]);
    round.resolve();
    await settles("the round", running);
    await settles("the fix rounds' drains", x.fix.idle());
    await settles("the places' drains", x.places.idle());
    expect(x.lifts).toEqual([first.branch, `${first.branch} restore`]);
    expect(x.started).toEqual([first.run]);
    expect(x.warned).toEqual([]);
  });
});

/** The conflict rounds queued for `head` of the run, from its held messages. */
function conflictRounds(x: { readonly officeId: OfficeId }, run: RunId, head: string): number {
  const office = (w as RoundsWorld).office;
  return feedbackIntents(office, run).filter((m) => m.source === "conflict" && m.key === head)
    .length;
}

describe("a recorded conflict merge whose round a hang cut short (DIPO-608)", () => {
  it("is handed over at the recovery step and its developer session starts", async () => {
    const x = await world({ recorded: true });
    expect(await settles("the recovery", x.fix.recover(x.officeId))).toBe(2);
    await settles("the fix rounds' drains", x.fix.idle());
    await settles("the places' drains", x.places.idle());
    expect(x.started.toSorted()).toEqual(x.stories.map((s) => s.run).toSorted());
    for (const story of x.stories) expect(conflictRounds(x, story.run, story.merged)).toBe(1);
    expect(x.warned).toEqual([]);
  });

  it("is handed over by the auto-merge round for a PR GitHub reports mergeable, once", async () => {
    const x = await world({ recorded: true });
    await settles("the auto-merge round", x.merge.tick(x.officeId));
    await settles("the fix rounds' drains", x.fix.idle());
    await settles("the places' drains", x.places.idle());
    expect(x.started.toSorted()).toEqual(x.stories.map((s) => s.run).toSorted());
    await settles("the second round", x.merge.tick(x.officeId));
    await settles("the fix rounds' drains", x.fix.idle());
    expect(x.started).toHaveLength(2);
    for (const story of x.stories) expect(conflictRounds(x, story.run, story.merged)).toBe(1);
    expect(x.warned).toEqual([]);
  });

  it("is never queued again for a head whose round was queued", async () => {
    const x = await world({ recorded: true });
    const [first] = x.stories;
    if (first === undefined) throw new Error("no story");
    const item = conflictFeedbackItem({
      base: "main",
      onto: "b".repeat(40),
      conflicts: [{ path: "src/greet.ts", kind: "content" }],
      hunks: [],
    });
    expect(await x.fix.conflict(x.officeId, first.run, { head: first.merged, item })).toBe(true);
    const office = (w as RoundsWorld).office;
    expect(unhandedConflict(office, first.run)).toBeNull();
    await settles("the fix rounds' drains", x.fix.idle());
    await settles("the places' drains", x.places.idle());
    expect(await x.fix.recover(x.officeId)).toBe(1);
    await settles("the auto-merge round", x.merge.tick(x.officeId));
    await settles("the fix rounds' drains", x.fix.idle());
    await settles("the places' drains", x.places.idle());
    expect(conflictRounds(x, first.run, first.merged)).toBe(1);
    expect(x.started).toHaveLength(2);
  });

  it("takes red CI on the merge's head as the conflict round, not waiting for the reviewed commit", async () => {
    const x = await world({ recorded: true, red: true });
    const [first] = x.stories;
    if (first === undefined) throw new Error("no story");
    expect(await settles("consider", x.fix.consider(x.officeId, first.run))).toBe(true);
    await settles("the fix rounds' drains", x.fix.idle());
    await settles("the places' drains", x.places.idle());
    expect(x.started).toEqual([first.run]);
    expect(conflictRounds(x, first.run, first.merged)).toBe(1);
  });
});
