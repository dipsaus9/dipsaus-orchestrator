// Review rounds (DIPO-219; 0002), fast and local: a story that reaches In
// Review gets a pending review that the review starter starts in the reviewer place, oldest In
// Review first; a code tree key with a verdict is never reviewed again, also after a restart;
// each round started grows the budget by the review allowance; and the review failure table.
// The places, run control and the review rounds are real on a migrated state database; git, the
// story read and the reviewer session start are fakes, and a "session" is an agent row that run
// control tracks, fed turns and exits as ingestion would.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { join } from "node:path";

import {
  AgentId,
  type OfficeId,
  RoleId,
  type RunId,
  type WorkRef,
} from "@dipsaus-orchestrator/contract";

import { mirrorUnpark } from "../../src/records/park-state";
import type { AsyncCommandContext } from "../../src/commands/registry";
import { OFFICE_DEFAULTS, type OfficeConfig } from "../../src/config";
import { reviewVerdictForTree, reviewVerdictsOf } from "../../src/review";
import {
  LAUNCH_NOTICES,
  openPark,
  pendingReviews,
  planRefusedText,
  REVIEW_NOTICES,
  resolvePark,
  reviewerSettings,
  Reviews,
  type ReviewSessionOutcome,
  type ReviewSessionRequest,
  RunControl,
  type RunFinisher,
  type RunOutcomesPort,
} from "../../src/run";
import {
  placeHolders,
  Places,
  reviewedInReview,
  START_KINDS,
  stopAtInReview,
  waitingStarts,
} from "../../src/run-state";
import {
  appendRunStep,
  findRun,
  recordConfigSnapshot,
  REVIEWER_ROLE,
  runCaps,
  runIntents,
  runSteps,
  unparkRun,
} from "../../src/records";
import { parkStory } from "../../src/run/park";
import { storeDoneReport } from "../../src/run/report-data";
import { appendEntries } from "../../src/changelog/log";
import type { RunStoryFacts } from "../../src/run/resume";
import { encode } from "../../src/workers/claude-cli/encode";
import {
  type HostOp,
  PlanError,
  type ReviewReport,
  type WorkerEvent,
} from "../../src/workers/types";
import { updateClaim } from "../../src/worktree/records";
import { loggedEvents } from "../ingest/helpers";
import { plainTask } from "../prompts/helpers";
import {
  addAgent,
  addUsage,
  MINUTE,
  type RoundsWorld,
  roundsWorld,
  type StoryRun,
  storyRun,
} from "./rounds-helpers";
import { backlogLayout } from "../story-store/backlog";
import { recordAgent } from "../../src/records/agents";
import { PendingHostError, workerHostsOf } from "../../src/records/worker-hosts";
import { hostLaunchDeadline, OfficeIngest } from "../../src/run/hosts";
import { failingHosts, quietReattacher } from "./failing-hosts";
import { HOST_UNCLAIMED_WHY, RunReattacher } from "../../src/run/reattach";

let w: RoundsWorld;

beforeEach(async () => {
  w = await roundsWorld("reviews-");
});

afterEach(() => w.close());

const now = (): number => w.t.clock.now();
const write = <T>(fn: () => T): T => w.office.immediate(fn);
const officeId = (): OfficeId => w.office.officeId as OfficeId;

const TASK_FILE = "backlog/tasks/shop-12 - Add-a-greeting.md";
const BUDGET = 1_000_000;
/** The reviewer's own token cap per session (0002). */
const REVIEW_TOKENS = 200_000;

/** The story's diff: line 2 of src/greet.ts is new. */
const DIFF = [
  "diff --git a/src/greet.ts b/src/greet.ts",
  "index 1111111..2222222 100644",
  "--- a/src/greet.ts",
  "+++ b/src/greet.ts",
  "@@ -1 +1,2 @@",
  "-export const greeting = (name: string) => `Hi ${name}`;",
  "+export const greeting = (name: string) => `Hello, ${name}!`;",
  "+export const total = (a: number, b: number) => a - b;",
  "",
].join("\n");

const FACTS: RunStoryFacts = {
  view: plainTask(),
  fields: {
    test_plan: {
      entries: [
        { kind: "automated", check: "(unit) greet returns the greeting for a name." },
        { kind: "manual", check: "Run shop greet Ada.", expect: "It prints Hello, Ada!" },
      ],
    },
  },
  taskFile: TASK_FILE,
  dependencies: [],
};

const APPROVED: ReviewReport = {
  criteria: [
    { n: 1, status: "met", evidence: "src/greet.ts:1 prints the greeting." },
    { n: 2, status: "met", evidence: "the CLI checks the name." },
  ],
  findings: [],
  summary: "The greeting is in place.",
};

const UNMET: ReviewReport = {
  criteria: [
    { n: 1, status: "met", evidence: "src/greet.ts:1 prints the greeting." },
    { n: 2, status: "unmet", evidence: "nothing checks an empty name." },
  ],
  findings: [],
  summary: "Criterion 2 is missing.",
};

/** A blocking correctness finding at `line` of src/greet.ts, quoting line 2. */
function correctness(line: number): ReviewReport {
  return {
    ...APPROVED,
    findings: [
      {
        severity: "blocking",
        kind: "correctness",
        file: "src/greet.ts",
        line,
        quote: "export const total = (a: number, b: number) => a - b;",
        text: "total subtracts instead of adding.",
      },
    ],
    summary: "total is wrong.",
  };
}

/** A story run that worked, whose HEAD is on the code tree `tree`, open at In Review now. */
function inReview(
  story: string,
  tree: string,
  options: { reviewRoundCap?: number; reviewCaps?: boolean } = {},
): StoryRun {
  const s = storyRun(w, {
    story,
    reviewRoundCap: options.reviewRoundCap ?? 3,
    // A run started before the reviewer's caps were kept has none in its snapshot.
    reviewMaxTurns: options.reviewCaps === false ? null : 60,
    reviewMaxMinutes: options.reviewCaps === false ? null : 30,
    reviewMaxTokens: REVIEW_TOKENS,
    budgetLimit: BUDGET,
  });
  addAgent(w, s.run, "developer", false);
  write(() => {
    stopAtInReview(w.office, s.run, now());
    // The In Review push reached the remote, at the run's end: the review may start (DIPO-315).
    updateClaim(w.office, s.run, { pushedAt: now() });
  });
  heads.set(s.run, tree);
  return s;
}

/** A fix round's In Review again (story I's part, written by hand here): a new tree, ended. */
function fixedTo(s: StoryRun, tree: string): void {
  write(() => appendRunStep(w.office, s.run, "phase", "review", now()));
  heads.set(s.run, tree);
}

/** The code tree key each run's branch head has now. */
const heads = new Map<string, string>();

/** The story facts the base read gives and the office configuration in force; reset per test. */
const setting: { facts: RunStoryFacts; config: OfficeConfig } = {
  facts: FACTS,
  config: OFFICE_DEFAULTS,
};

interface Session {
  readonly run: RunId;
  readonly agent: AgentId;
  readonly work: WorkRef;
  readonly message: string;
  /** The head the session was started on. */
  readonly head: string;
}

interface World {
  readonly reviews: Reviews;
  readonly control: RunControl;
  readonly places: Places;
  readonly sessions: Session[];
  readonly sent: { run: string; ops: readonly HostOp[] }[];
  readonly warned: unknown[];
  /** The agents whose read-only copy the launcher was told to remove (DIPO-276). */
  readonly finished: string[];
  /** What `onReviewed` heard: `<run> <agent or ->`. */
  readonly reviewedRuns: string[];
  /** What the next session start answers; `started` by default. */
  next: (() => ReviewSessionOutcome | Promise<ReviewSessionOutcome>) | null;
  /** Takes the place of the fake session start when set, as a launcher of its own (DIPO-564). */
  launch: ((request: ReviewSessionRequest) => Promise<ReviewSessionOutcome>) | null;
  /** The story branch's head as the fake git reads it. */
  head: string;
  /** Run when the starter reads the head, before its round (DIPO-346). */
  onRead: (() => Promise<void>) | null;
  /** Run when the starter reads the diff, after its round began (DIPO-346). */
  onDiff: (() => Promise<void>) | null;
  /** The finisher's backstop parks the next turn when set. */
  backstop: string | null;
  close(): void;
}

let x: World;

function world(): World {
  const sessions: Session[] = [];
  const sent: World["sent"] = [];
  const warned: unknown[] = [];
  const finished: string[] = [];
  const reviewedRuns: string[] = [];
  const state: {
    next: World["next"];
    launch: World["launch"];
    backstop: string | null;
    head: string;
    onRead: World["onRead"];
    onDiff: World["onDiff"];
  } = {
    next: null,
    launch: null,
    backstop: null,
    head: "e".repeat(40),
    onRead: null,
    onDiff: null,
  };
  let reviews: Reviews | null = null;
  const base: RunOutcomesPort = {
    onTurnProblem: async () => undefined,
    onPlanLimit: () => undefined,
    onModelSwitched: () => undefined,
    answered: () => undefined,
    onExit: async () => undefined,
  };
  // The backstop after every turn (DIPO-49), as verify and commit runs it for a reviewer's turn.
  const finisher: RunFinisher = {
    afterTurn: async () =>
      state.backstop === null
        ? { kind: "continue" }
        : {
            kind: "park",
            reason: "scope-violation",
            detail: state.backstop,
          },
    summarize: async () => undefined,
  };
  const control = new RunControl({
    stories: backlogLayout,
    clock: w.t.clock,
    offices: { get: () => w.office },
    writer: {
      write: async () => ({
        commit: "c".repeat(40),
        lastGoodCommit: "a".repeat(40),
        from: "In Review",
        pushed: true,
        pushError: null,
      }),
    },
    steering: {
      send: async (_office, run, ops) => {
        sent.push({ run, ops });
        return { ok: true };
      },
    },
    encode,
    finisher,
    outcomes: () => reviews?.route(base),
  });
  const built = new Reviews({
    stories: backlogLayout,
    clock: w.t.clock,
    ids: w.t.ids,
    offices: { get: () => w.office, config: () => setting.config },
    git: {
      head: async (_office, branch) => {
        await state.onRead?.();
        // The run whose branch was read last at this head: its tree is the key of that commit.
        readBy.set(state.head, findRunByBranch(branch));
        return state.head;
      },
      codeTreeKey: async (_office, _taskFile, commit) =>
        heads.get(readBy.get(commit) ?? "") ?? "tree-?",
      diff: async () => {
        await state.onDiff?.();
        return { diff: DIFF, changes: [{ path: "src/greet.ts", added: 2, removed: 1 }] };
      },
      sizeClass: async () => "S",
    },
    story: async () => setting.facts,
    sessions: {
      start: async (request: ReviewSessionRequest) => {
        if (state.launch !== null) return state.launch(request);
        const outcome = (await state.next?.()) ?? null;
        if (outcome !== null && outcome.kind !== "started") return outcome;
        const agent = addAgent(w, request.run.runId, REVIEWER_ROLE, true, "opus");
        const work: WorkRef = {
          story: request.run.story,
          key: request.run.key,
          run: request.run.runId,
          agent,
          role: RoleId.parse(REVIEWER_ROLE),
          tier: "M",
          model: "opus",
        } as WorkRef;
        control.track(request.office, {
          runId: request.run.runId,
          work,
          caps: { budgetTokens: BUDGET, maxTurns: 60, maxMinutes: 30 },
          startedAt: now(),
        });
        sessions.push({
          run: request.run.runId,
          agent,
          work,
          message: request.taskMessage,
          head: request.head,
        });
        return { kind: "started", agent };
      },
      finish: async (_office, _run, agent) => {
        finished.push(agent);
      },
    },
    steering: {
      send: async (_office, run, ops) => {
        sent.push({ run, ops });
        return { ok: true };
      },
    },
    encode,
    ender: () => control,
    adapter: "claude-cli",
    holds: {
      pause: (adapter, failures) => ({
        adapter,
        check: failures[0]?.check ?? "",
        detail: failures[0]?.detail ?? "",
        failures,
        since: now(),
      }),
    },
    warn: (message, fields) => warned.push({ message, fields }),
    onReviewed: (_office, run, agent) => reviewedRuns.push(`${run} ${agent ?? "-"}`),
  });
  reviews = built;
  // As `composeRuns` wires them: pending reviews and the review starter in the reviewer place.
  const places = new Places({
    clock: w.t.clock,
    offices: { get: () => w.office },
    pending: (office) => built.pending(office),
    starters: { review: (office, run, start) => built.start(office, run, start) },
  });
  const result: World = {
    reviews: built,
    control,
    places,
    sessions,
    sent,
    warned,
    finished,
    reviewedRuns,
    get next() {
      return state.next;
    },
    set next(value) {
      state.next = value;
    },
    get launch() {
      return state.launch;
    },
    set launch(value) {
      state.launch = value;
    },
    get backstop() {
      return state.backstop;
    },
    get head() {
      return state.head;
    },
    set head(value) {
      state.head = value;
    },
    get onRead() {
      return state.onRead;
    },
    set onRead(value) {
      state.onRead = value;
    },
    get onDiff() {
      return state.onDiff;
    },
    set onDiff(value) {
      state.onDiff = value;
    },
    set backstop(value) {
      state.backstop = value;
    },
    close: () => {
      places.close();
      control.close();
    },
  };
  return result;
}

/** The run whose branch the fake git read last at each head. */
const readBy = new Map<string, string | null>();

function findRunByBranch(branch: string): string | null {
  return (
    w.office.get<{ run_id: string }>(
      `select run_id from runs where office_id = $office_id and branch = $branch
        order by started_at desc limit 1`,
      { branch },
    )?.run_id ?? null
  );
}

beforeEach(() => {
  heads.clear();
  setting.facts = FACTS;
  setting.config = OFFICE_DEFAULTS;
  x = world();
});

afterEach(() => x.close());

/** The reviewer session's turn with `review` as its valid report, through run control. */
async function turn(session: Session, review: ReviewReport): Promise<void> {
  const event: WorkerEvent = {
    t: "turn",
    report: null,
    review,
    totals: {},
    numTurns: 1,
    terminal: "success",
  };
  x.control.onWorkerEvents(session.run, [event]);
  await x.control.idle();
}

/** A reviewer turn that ended with a problem, through run control. */
async function problem(session: Session, kind: "report" | "error", detail: string): Promise<void> {
  x.control.onWorkerEvents(session.run, [
    {
      t: "turn",
      report: null,
      totals: {},
      numTurns: 1,
      terminal: "success",
      problem: { kind, detail },
    },
  ]);
  await x.control.idle();
}

/** The reviewer session exits with `code`, as ingestion reports it. */
async function exits(session: Session, code = 0): Promise<void> {
  w.office.immediate(() =>
    w.office.run(
      `update agents set ended_at = $at, end_reason = coalesce(end_reason, 'exited')
        where office_id = $office_id and agent_id = $agent`,
      { at: now(), agent: session.agent },
    ),
  );
  x.control.onEnded(session.run, session.agent, {
    exit: { code, signal: null },
    state: {} as never,
  });
  await x.control.idle();
}

const parksOf = () =>
  w.office.all<{ story_id: string; reason: string; detail: string }>(
    "select story_id, reason, detail from parks where office_id = $office_id order by park_id",
  );

const stepsOf = (run: RunId, kind: string) =>
  runSteps(w.office, run).filter((step) => step.kind === kind);

/** The texts the steering sent to the run as user messages. */
function steered(run: RunId): string[] {
  return x.sent
    .filter((send) => send.run === run)
    .flatMap((send) => send.ops)
    .flatMap((op) =>
      "write" in op
        ? [(JSON.parse(op.write) as { message: { content: string } }).message.content]
        : [],
    );
}

/** The logged events of `type`. */
const events = (type: string) => loggedEvents(w.office).filter((event) => event.type === type);

/** Starts the review of the In Review story `s` through the places; its session. */
async function reviewStarts(s: StoryRun): Promise<Session> {
  await x.places.drain(officeId());
  const session = x.sessions.findLast((started) => started.run === s.run);
  if (session === undefined) throw new Error(`no review of ${s.story} started`);
  return session;
}

describe("a pending review (0002)", () => {
  it("starts in its story's own reviewer place while another story's review runs, oldest In Review first, and stores its verdict by code tree key", async () => {
    // Another story's review runs in that story's reviewer place.
    const busy = storyRun(w, { story: "DIPO-7", reviewRoundCap: 3 });
    write(() =>
      w.office.run(
        `insert into run_steps (office_id, run_id, step, kind, value, at)
         values ($office_id, $run, 1, 'phase', 'review', $at)`,
        { run: busy.run, at: now() },
      ),
    );
    addAgent(w, busy.run, REVIEWER_ROLE, true, "opus");
    const older = inReview("DIPO-1", "tree-1");
    heads.set(older.run, "tree-1");
    const olderAt = now();
    w.t.clock.advance(5 * MINUTE);
    const newer = inReview("DIPO-2", "tree-2");
    heads.set(newer.run, "tree-2");

    expect(pendingReviews(backlogLayout, w.office)).toEqual([
      { kind: START_KINDS.review, runId: older.run, since: olderAt },
      { kind: START_KINDS.review, runId: newer.run, since: now() },
    ]);
    // Each story waiting for its review holds its own slot: both reviews start, the older first,
    // next to DIPO-7's reviewer.
    w.t.clock.advance(5 * MINUTE);
    const reopenedAt = now();
    const session = await reviewStarts(older);
    expect(x.sessions.map((started) => started.run)).toEqual([older.run, newer.run]);
    expect(findRun(w.office, busy.run)).toMatchObject({ endedAt: null });
    // The reopen and its review phase step keep their own time; the wait was the In Review time.
    expect(findRun(w.office, older.run)).toMatchObject({ endedAt: null, waiting: null });
    expect(stepsOf(older.run, "phase").at(-1)).toMatchObject({ value: "review", at: reopenedAt });
    expect(session.message).toContain("<diff>");
    expect(session.message).toContain("src/greet.ts (+2 -1)");

    await turn(session, APPROVED);
    const verdict = reviewVerdictForTree(w.office, older.run, "tree-1");
    expect(verdict).toMatchObject({
      round: 1,
      verdict: "approved",
      commit: "e".repeat(40),
      codeTreeKey: "tree-1",
      agent: session.agent,
    });
    expect(reviewedInReview(w.office, findRun(w.office, older.run)!)).toBe(true);
    expect(events("gate.decided")).toHaveLength(1);
    // The verdict explains the exit: stdin closes with no intent.
    expect(x.sent.at(-1)).toEqual({ run: older.run, ops: [{ closeStdin: true }] });
    expect(runIntents(w.office, older.run)).toEqual([]);
    await exits(session);
    expect(parksOf()).toEqual([]);
    // The round's read-only copy goes with the session's exit (DIPO-276).
    expect(x.finished).toEqual([session.agent]);
  });

  it("waits again from its In Review time when its session does not start", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const inReviewAt = now();
    w.t.clock.advance(3 * MINUTE);
    x.next = () => ({ kind: "failed", reason: "the host did not start" });
    expect(await x.places.drain(officeId())).toBe(0);
    // Reopened for its review at the start time, it waits for the place from the In Review time.
    expect(findRun(w.office, s.run)).toMatchObject({
      endedAt: null,
      waiting: START_KINDS.review,
      waitingSince: inReviewAt,
    });
    expect(stepsOf(s.run, "phase").at(-1)).toMatchObject({ value: "review", at: now() });
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);

    // The next drain starts it, in the same round.
    x.next = null;
    w.t.clock.advance(MINUTE);
    await reviewStarts(s);
    expect(stepsOf(s.run, "review")).toHaveLength(1);
  });

  it("tells the maintainer once when the reviewer's copy does not match the head, and the review waits (DIPO-276)", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const why =
      "the read-only copy of the pushed commit could not be made: the copy of eee does not match the commit: 1 of its files missing, 0 files it does not hold";
    w.t.clock.advance(3 * MINUTE);
    x.next = () => ({ kind: "failed", reason: why, copyMismatch: true });
    expect(await x.places.drain(officeId())).toBe(0);
    // The story stays In Review and its review waits for the place again.
    expect(findRun(w.office, s.run)).toMatchObject({ endedAt: null, waiting: START_KINDS.review });
    w.t.clock.advance(MINUTE);
    expect(await x.places.drain(officeId())).toBe(0);
    const notices = events("engine.notice").filter((event) =>
      JSON.stringify(event).includes("review.copyMismatch"),
    );
    expect(notices).toHaveLength(1);
    const text = JSON.stringify(notices[0]);
    expect(text).toContain("DIPO-1: the review cannot start");
    expect(text).toContain("differ only in case");
    expect(text).toContain('"level":"warn"');
    // A plain failure raises no such notice.
    x.next = () => ({ kind: "failed", reason: "the host did not start" });
    w.t.clock.advance(MINUTE);
    await x.places.drain(officeId());
    expect(
      events("engine.notice").filter((event) =>
        JSON.stringify(event).includes("review.copyMismatch"),
      ),
    ).toHaveLength(1);
  });

  it("passes the previous round's findings to a re-review", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const first = await reviewStarts(s);
    expect(first.message).not.toContain("<previous_findings>");
    await turn(first, correctness(2));
    await exits(first);
    fixedTo(s, "tree-2");
    const second = await reviewStarts(s);
    expect(second.message).toContain("<previous_findings>");
    expect(second.message).toContain("total subtracts instead of adding.");
  });

  it("gives the reviewer the test-plan statuses and deviations of the worker's last done report (DIPO-254)", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    w.office.immediate(() => {
      storeDoneReport(w.office, s.run, {
        testPlan: [{ n: 1, status: "not-done", evidence: "an older report" }],
        at: now(),
      });
      storeDoneReport(w.office, s.run, {
        testPlan: [{ n: 1, status: "done", evidence: "test/greet.test.ts: greets" }],
        deviations: [{ where: "criterion #1", what: "prints Hi", why: "the style guide" }],
        at: now(),
      });
    });
    const session = await reviewStarts(s);
    expect(session.message).toContain(
      "<worker_report>\nWhat the worker reported with its last done",
    );
    expect(session.message).toContain("- #1 done: test/greet.test.ts: greets");
    expect(session.message).toContain("- criterion #1: prints Hi Why: the style guide");
    expect(session.message).not.toContain("an older report");
  });
});

describe("a code tree key with a verdict (0002)", () => {
  it("is not reviewed again after a daemon restart", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    await turn(session, APPROVED);
    await exits(session);

    // A restart: new services over the same state; the In Review run ends again on the same
    // tree (a park and resume commit only the task file).
    x.close();
    x = world();
    write(() => appendRunStep(w.office, s.run, "phase", "review", now()));
    // It looks pending (dipo records no tree at In Review), and the drain takes its verdict: its
    // HEAD's code tree, read at the start, is the reviewed one.
    expect(pendingReviews(backlogLayout, w.office)).toHaveLength(1);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
    expect(stepsOf(s.run, "review")).toHaveLength(1);
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
  });

  it("is taken without a round by a head whose commits changed only the task file", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    await turn(session, APPROVED);
    await exits(session);

    // dipo records no tree for the new In Review head, so it looks pending; its HEAD's code tree,
    // read at the start, is the reviewed one.
    write(() => {
      appendRunStep(w.office, s.run, "phase", "review", now());
    });
    expect(pendingReviews(backlogLayout, w.office)).toHaveLength(1);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toHaveLength(1);
    expect(reviewedInReview(w.office, findRun(w.office, s.run)!)).toBe(true);
    expect(stepsOf(s.run, "review")).toHaveLength(1);
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
  });
});

describe("review rounds grow no cap (0002, 0020)", () => {
  it("leaves the story's budget as it started for every round and every retried session", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    expect(runCaps(w.office, findRun(w.office, s.run)!).budgetTokens).toBe(BUDGET);

    const first = await reviewStarts(s);
    const rounds = stepsOf(s.run, "review");
    expect(rounds).toHaveLength(1);
    expect(JSON.parse(rounds[0]?.value ?? "")).toEqual({ round: 1, since: expect.any(Number) });
    expect(runCaps(w.office, findRun(w.office, s.run)!).budgetTokens).toBe(BUDGET);

    // The session crashes: one fresh session for the same round, which adds nothing.
    await exits(first, 1);
    expect(x.sessions).toHaveLength(2);
    expect(stepsOf(s.run, "review")).toHaveLength(1);
    expect(runCaps(w.office, findRun(w.office, s.run)!).budgetTokens).toBe(BUDGET);

    // A blocked verdict, a fix and a second round: the budget still stands where it started.
    await turn(x.sessions[1]!, UNMET);
    await exits(x.sessions[1]!);
    fixedTo(s, "tree-2");
    await reviewStarts(s);
    expect(stepsOf(s.run, "review").map((step) => JSON.parse(step.value).round)).toEqual([1, 2]);
    expect(runCaps(w.office, findRun(w.office, s.run)!).budgetTokens).toBe(BUDGET);
  });
});

describe("the failure table (0002)", () => {
  it("parks review-blocked at the third failed round, a review-failed row per failed round", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    for (const [round, tree] of [
      [1, "tree-1"],
      [2, "tree-2"],
    ] as const) {
      if (round > 1) fixedTo(s, tree);
      const session = await reviewStarts(s);
      await turn(session, UNMET);
      await exits(session);
      expect(reviewedInReview(w.office, findRun(w.office, s.run)!)).toBe(true);
      expect(stepsOf(s.run, "review-failed")).toHaveLength(round);
      expect(parksOf()).toEqual([]);
    }
    fixedTo(s, "tree-3");
    const third = await reviewStarts(s);
    await turn(third, correctness(2));
    expect(stepsOf(s.run, "review-failed").map((step) => step.value)).toEqual(["1", "2", "3"]);
    const parks = parksOf();
    expect(parks).toHaveLength(1);
    expect(parks[0]).toMatchObject({ reason: "review-blocked" });
    expect(parks[0]?.detail).toContain("the 3 of 3 failed rounds");
    expect(parks[0]?.detail).toContain(
      "- blocking correctness at src/greet.ts:2: total subtracts instead of adding.",
    );
    expect(reviewVerdictsOf(w.office, s.key).map((verdict) => verdict.verdict)).toEqual([
      "blocked",
      "blocked",
      "blocked",
    ]);
  });

  it("gives an invalid report one correction turn, then ends the session as a crash; a second crash parks worker-failed", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const first = await reviewStarts(s);
    const missing: ReviewReport = { ...APPROVED, criteria: [APPROVED.criteria[0]!] };
    await turn(first, missing);
    expect(steered(s.run).join("\n")).toContain("without a valid review report");
    expect(steered(s.run).join("\n")).toContain("criteria has no entry for criterion #2");
    expect(reviewVerdictsOf(w.office, s.key)).toEqual([]);

    // Still invalid after the correction turn: as a crash, one fresh session for the same round.
    await turn(first, missing);
    expect(runIntents(w.office, s.run).at(-1)).toMatchObject({ kind: "stop" });
    await exits(first, 143);
    expect(x.sessions).toHaveLength(2);
    expect(stepsOf(s.run, "review")).toHaveLength(1);
    expect(JSON.stringify(events("engine.notice"))).toContain("review.failed");

    // The fresh session crashes too: worker-failed, with its last error.
    await exits(x.sessions[1]!, 1);
    expect(parksOf()).toEqual([
      {
        story_id: "DIPO-1",
        reason: "worker-failed",
        detail: "the reviewer failed twice in review round 1: the reviewer exited with code 1",
      },
    ]);
    expect(stepsOf(s.run, "review-failed")).toEqual([]);
  });

  it("gives a report whose blocking evidence fails one correction turn naming the findings, then keeps them advisory and unverified", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    await turn(session, correctness(7));
    const text = steered(s.run).join("\n");
    expect(text).toContain("did not check out");
    expect(text).toContain(
      "finding 1 (correctness): line 7 of src/greet.ts is not inside a hunk of the story's diff",
    );
    expect(reviewVerdictsOf(w.office, s.key)).toEqual([]);

    await turn(session, correctness(7));
    const [verdict] = reviewVerdictsOf(w.office, s.key);
    expect(verdict?.verdict).toBe("approved");
    expect(verdict?.findings).toEqual([
      expect.objectContaining({ severity: "advisory", kind: "correctness", unverified: true }),
    ]);
    expect(stepsOf(s.run, "review-failed")).toEqual([]);
  });

  it("parks worker-failed at the reviewer's own turn cap, naming the cap", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    // The developer's turn cap of 100 is not the reviewer's; 60 is.
    addUsage(w, s.run, session.agent, REVIEWER_ROLE, { turns: 60, tokens: 1_000 });
    expect(x.control.checkCaps(s.run)).toBe(true);
    await x.control.idle();
    expect(parksOf()).toEqual([
      {
        story_id: "DIPO-1",
        reason: "worker-failed",
        detail: "the reviewer's turn cap reached: 60 of 60 turns",
      },
    ]);
    await exits(session);
    expect(x.sessions).toHaveLength(1);
  });

  it("counts the review against the reviewer's own token cap, never the story's budget", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const developer = w.office.get<{ agent_id: string }>(
      `select agent_id from agents where office_id = $office_id and run_id = $run
        and role = 'developer'`,
      { run: s.run },
    )?.agent_id as AgentId;
    // The developer used all but one token of the story's budget before In Review.
    addUsage(w, s.run, developer, "developer", { turns: 3, tokens: BUDGET - 1 });
    const session = await reviewStarts(s);
    // The review alone takes the story past its budget, but stays under its own cap.
    addUsage(w, s.run, session.agent, REVIEWER_ROLE, { turns: 3, tokens: REVIEW_TOKENS - 1 });
    expect(x.control.checkCaps(s.run)).toBe(false);
    expect(parksOf()).toEqual([]);
  });

  it("parks worker-failed at the reviewer's own token cap, naming the cap", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    addUsage(w, s.run, session.agent, REVIEWER_ROLE, { turns: 3, tokens: REVIEW_TOKENS });
    expect(x.control.checkCaps(s.run)).toBe(true);
    await x.control.idle();
    expect(parksOf()).toEqual([
      {
        story_id: "DIPO-1",
        reason: "worker-failed",
        detail:
          "the reviewer's token budget reached: 200,000 of 200,000 budget tokens (input, output and cache creation)",
      },
    ]);
  });

  it("parks scope-violation when the review changed the worktree", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    x.backstop = "HEAD moved: e1 to f2";
    await turn(session, APPROVED);
    expect(parksOf()).toEqual([
      {
        story_id: "DIPO-1",
        reason: "scope-violation",
        detail: "HEAD moved: e1 to f2",
      },
    ]);
    expect(reviewVerdictsOf(w.office, s.key)).toEqual([]);
  });

  it("parks worker-failed at a plan limit, to resume by itself when the office's starts paused lifts (0020)", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    w.t.clock.advance(MINUTE);
    const session = await reviewStarts(s);
    const reset = new Date(now() + 3_600_000).toISOString();
    x.control.onWorkerEvents(s.run, [{ t: "limit", status: "rejected", resetsAt: reset }]);
    await x.control.idle();
    await exits(session, 0);
    expect(parksOf()).toEqual([
      { story_id: "DIPO-1", reason: "worker-failed", detail: `plan limit until ${reset}` },
    ]);
    expect(
      w.office.get<{ resume_on_lift: number }>(
        "select resume_on_lift from parks where office_id = $office_id",
      )?.resume_on_lift,
    ).toBe(1);
    expect(findRun(w.office, s.run)).toMatchObject({ ending: "parked", waiting: null });
    expect(findRun(w.office, s.run)?.endedAt).not.toBeNull();
    expect(x.sessions).toHaveLength(1);
  });

  it("keeps the story In Review with a notice when the reviewer's launch check is refused, and the review waits", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    w.t.clock.advance(MINUTE);
    x.next = () => ({
      kind: "startFailed",
      pause: {
        adapter: "claude-cli",
        check: "self-test",
        detail: "the control write was refused",
        failures: [{ check: "self-test", detail: "the control write was refused" }],
        since: now(),
      },
    });
    expect(await x.places.drain(officeId())).toBe(0);
    expect(parksOf()).toEqual([]);
    expect(findRun(w.office, s.run)).toMatchObject({ endedAt: null, waiting: START_KINDS.review });
    const notices = JSON.stringify(events("engine.notice"));
    expect(notices).toContain("run.startFailed");
    expect(notices).toContain("stays In Review and its review waits");
  });

  it("ends a session whose turn failed as a crash and starts one fresh session", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    await problem(session, "error", "API Error: 500");
    await exits(session, 1);
    expect(x.sessions).toHaveLength(2);
    // The crashed session's read-only copy goes; the fresh session has its own (DIPO-276).
    expect(x.finished).toEqual([session.agent]);
    expect(parksOf()).toEqual([]);
    expect(
      w.office.get<{ end_reason: string }>(
        "select end_reason from agents where office_id = $office_id and agent_id = $agent",
        { agent: session.agent },
      )?.end_reason,
    ).toBe("review-crashed");
  });
});

/** The story facts as the office base reads them, with `status`. */
const onBase = (status: string): RunStoryFacts => ({ ...FACTS, view: plainTask({ status }) });

/** The engine notices of `code`. */
const noticesOf = (code: string) =>
  events("engine.notice").filter((event) => JSON.stringify(event).includes(`"${code}"`));

/** True when the run's claim is still live. */
const claimLive = (run: RunId): boolean =>
  w.office.get(
    "select 1 as found from claims where office_id = $office_id and run_id = $run and released_at is null",
    { run },
  ) !== null;

/** `story.park` of the story as the planning lane hands it to run control. */
const parkIt = (s: StoryRun) =>
  x.control.parkByMaintainer(
    {
      office: w.office,
      stories: { get: () => ({ story: s.story, key: s.key }) },
      commit: (fn: () => unknown) => write(() => void fn()),
    } as unknown as AsyncCommandContext,
    { story: s.story, note: "After the release." },
  );

describe("a story parked while it waits In Review (DIPO-344)", () => {
  it("gets no review round or reviewer session until its park is resolved, then its review starts", async () => {
    const s = inReview("DIPO-1", "tree-1");
    const start = pendingReviews(backlogLayout, w.office)[0]!;
    await parkIt(s);
    expect(parksOf()).toEqual([
      { story_id: "DIPO-1", reason: "by-maintainer", detail: "After the release." },
    ]);

    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
    expect(await x.places.drain(officeId())).toBe(0);
    // A start queued before the park waits too.
    expect(await x.reviews.start(officeId(), findRun(w.office, s.run)!, start)).toBe(false);
    expect(x.sessions).toEqual([]);
    expect(stepsOf(s.run, "review")).toEqual([]);

    // The resume resolves the park and the run stands open at In Review again (`ParkResumes`);
    // the next drain starts the review.
    const parkId = openPark(backlogLayout, w.office, s.key)!.parkId;
    write(() => {
      resolvePark(w.office, parkId, "resume", now());
      // The lift's read-back: In Review with no park record in Backlog.md (DIPO-360).
      mirrorUnpark(w.office, s.key, "In Review");
      unparkRun(w.office, s.run);
    });
    const session = await reviewStarts(s);
    expect(session.run).toBe(s.run);
    expect(stepsOf(s.run, "review")).toHaveLength(1);
  });
});

/** The CI-cap park of the story's run, as the PR poll writes it (`StoryPrs`). */
const ciCapPark = (s: StoryRun) =>
  parkStory(
    {
      office: w.office,
      writer: {
        write: async () => ({
          commit: "c".repeat(40),
          lastGoodCommit: "a".repeat(40),
          from: "In Review",
          pushed: true,
          pushError: null,
        }),
      },
      now,
      write: (fn) => write(() => void appendEntries(w.office, fn(), { at: now() })),
      implemented: () => true,
    },
    {
      run: findRun(w.office, s.run)!,
      reason: "verify-failing",
      detail: "required checks were red on 1 pushed heads (the CI cap is 1).",
    },
  );

/** The resume's lift: the park resolved and the story In Review again in Backlog.md. */
function lift(s: StoryRun): void {
  const parkId = openPark(backlogLayout, w.office, s.key)!.parkId;
  write(() => {
    resolvePark(w.office, parkId, "resume", now());
    mirrorUnpark(w.office, s.key, "In Review");
    unparkRun(w.office, s.run);
  });
}

/** The launcher's refusal of a branch that moved from the fake head to `to`. */
const moved = (to: string): ReviewSessionOutcome => ({
  kind: "failed",
  reason: `the story branch moved from ${"e".repeat(40)} to ${to} since the review round read it`,
});

// DIPO-346: a park can land while a review round is being built (the PR poll's CI-cap park runs
// next to the reviewer place). It starts no reviewer; the review starts after the resume, on the
// branch as it is then.
describe("a park that lands while a review round is built (DIPO-346)", () => {
  it("before the round begins: no round, the run stays at In Review, and the resume's review reads the new head", async () => {
    const s = inReview("DIPO-1", "tree-1");
    const inReviewAt = findRun(w.office, s.run)!.endedAt;
    x.onRead = async () => {
      x.onRead = null;
      await ciCapPark(s);
    };
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
    expect(stepsOf(s.run, "review")).toEqual([]);
    // The park ends the run open at In Review parked, with the end of its last active period.
    expect(findRun(w.office, s.run)).toMatchObject({
      endedAt: inReviewAt,
      ending: "parked",
      waiting: null,
    });
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);

    lift(s);
    x.head = "f".repeat(40);
    const session = await reviewStarts(s);
    expect(session.head).toBe("f".repeat(40));
  });

  it("after the round began: no reviewer; the park ends the reopened run, and nothing waits for the place", async () => {
    const s = inReview("DIPO-1", "tree-1");
    w.t.clock.advance(3 * MINUTE);
    x.onDiff = async () => {
      x.onDiff = null;
      await ciCapPark(s);
    };
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
    expect(findRun(w.office, s.run)).toMatchObject({ ending: "parked", waiting: null });
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
  });

  it("refused by the launcher after the park moved the branch: no reviewer, the round's head dropped", async () => {
    const s = inReview("DIPO-1", "tree-1");
    w.t.clock.advance(MINUTE);
    // The park lands after the starter's last check, while the launcher reads the branch.
    x.next = async () => {
      x.next = null;
      await ciCapPark(s);
      return moved("c".repeat(40));
    };
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
    expect(findRun(w.office, s.run)).toMatchObject({ ending: "parked", waiting: null });
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
  });

  it("on an unparked story whose branch moved, reads the branch again as a fresh round and starts", async () => {
    const s = inReview("DIPO-1", "tree-1");
    w.t.clock.advance(MINUTE);
    x.next = () => {
      x.next = null;
      return moved("f".repeat(40));
    };
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
    // The run waits for the place again; nothing parked it.
    expect(findRun(w.office, s.run)).toMatchObject({ endedAt: null, waiting: START_KINDS.review });
    x.head = "f".repeat(40);
    const session = await reviewStarts(s);
    expect(session.head).toBe("f".repeat(40));
    expect(stepsOf(s.run, "review")).toHaveLength(1);
  });
});

describe("a story whose park could not be written to Backlog.md (DIPO-360)", () => {
  it("gets no review round or reviewer session while its park row is open, fail-closed", async () => {
    const s = inReview("DIPO-1", "tree-1");
    const start = pendingReviews(backlogLayout, w.office)[0]!;
    await parkStory(
      {
        office: w.office,
        writer: {
          write: async () => {
            throw new Error("the push was refused");
          },
        },
        now,
        write: (fn) => write(() => void appendEntries(w.office, fn(), { at: now() })),
        implemented: () => true,
      },
      {
        run: findRun(w.office, s.run)!,
        reason: "review-blocked",
        detail: "blocked",
      },
    );
    // Backlog.md does not hold the park, and the run stays open at In Review.
    expect(openPark(backlogLayout, w.office, s.key)).toBeNull();
    expect(findRun(w.office, s.run)?.ending).toBeNull();
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(await x.reviews.start(officeId(), findRun(w.office, s.run)!, start)).toBe(false);
    expect(x.sessions).toEqual([]);
  });
});

describe("a story Done on the office base (DIPO-239)", () => {
  it("gets no review round or session for a run open at In Review, which ends done once", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    setting.facts = onBase("Done");
    const run = findRun(w.office, s.run)!;
    const start = pendingReviews(backlogLayout, w.office)[0]!;
    expect(await x.reviews.start(officeId(), run, start)).toBe(false);
    expect(x.sessions).toEqual([]);
    expect(stepsOf(s.run, "review")).toEqual([]);
    expect(findRun(w.office, s.run)).toMatchObject({ ending: "done" });
    expect(pendingReviews(backlogLayout, w.office)).toEqual([]);
    const notices = noticesOf(REVIEW_NOTICES.doneOnBase);
    expect(notices).toHaveLength(1);
    expect(JSON.stringify(notices[0])).toContain('"level":"info"');
    expect(JSON.stringify(notices[0])).toContain(`DIPO-1 is Done on the office base`);
    expect(JSON.stringify(notices[0])).toContain(s.run);
    // A second start for the same run does nothing.
    expect(await x.reviews.start(officeId(), findRun(w.office, s.run)!, start)).toBe(false);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(noticesOf(REVIEW_NOTICES.doneOnBase)).toHaveLength(1);
    expect(x.sessions).toEqual([]);
    expect(claimLive(s.run)).toBe(true);
  });

  it("ends a run waiting for the reviewer place as done, its wait cleared and its place free", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    // The first start reopened the run, and it waits for the reviewer place again.
    w.t.clock.advance(MINUTE);
    x.next = () => ({ kind: "failed", reason: "the host did not start" });
    expect(await x.places.drain(officeId())).toBe(0);
    expect(findRun(w.office, s.run)).toMatchObject({ endedAt: null, waiting: START_KINDS.review });
    x.next = null;
    setting.facts = onBase("Done");
    w.t.clock.advance(MINUTE);
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toEqual([]);
    expect(findRun(w.office, s.run)).toMatchObject({
      ending: "done",
      waiting: null,
      waitingSince: null,
    });
    expect(findRun(w.office, s.run)?.endedAt).not.toBeNull();
    expect(placeHolders(w.office).reviewer).toEqual([]);
    expect(waitingStarts(w.office)).toEqual([]);
    expect(noticesOf(REVIEW_NOTICES.doneOnBase)).toHaveLength(1);
    expect(claimLive(s.run)).toBe(true);
    // The place is free for the next story's review.
    const next = inReview("DIPO-2", "tree-2");
    heads.set(next.run, "tree-2");
    setting.facts = FACTS;
    await reviewStarts(next);
  });

  it("keeps today's review for a story In Review on the base", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    setting.facts = onBase("In Review");
    await reviewStarts(s);
    expect(stepsOf(s.run, "review")).toHaveLength(1);
    expect(findRun(w.office, s.run)).toMatchObject({ endedAt: null });
    expect(noticesOf(REVIEW_NOTICES.doneOnBase)).toEqual([]);
    expect(claimLive(s.run)).toBe(true);
  });
});

/** The office config with the review caps `maxTurns` and `maxMinutes`. */
const withReviewCaps = (maxTurns: number, maxMinutes: number): OfficeConfig => ({
  ...OFFICE_DEFAULTS,
  review: { ...OFFICE_DEFAULTS.review, maxTurns, maxMinutes },
});

describe("the reviewer's caps from the run's snapshot (DIPO-247)", () => {
  it("keeps the snapshot's caps after the office config's review caps change", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    setting.config = withReviewCaps(10, 5);
    await reviewStarts(s);
    const run = findRun(w.office, s.run)!;
    expect(run).toMatchObject({ reviewMaxTurns: 60, reviewMaxMinutes: 30 });
    expect(reviewerSettings(w.office, run, setting.config)).toMatchObject({
      maxTurns: 60,
      maxMinutes: 30,
    });
  });

  it("writes the office's current caps into a snapshot that has none at the first review start, and keeps them", async () => {
    const s = inReview("DIPO-1", "tree-1", { reviewCaps: false });
    heads.set(s.run, "tree-1");
    expect(findRun(w.office, s.run)).toMatchObject({
      reviewMaxTurns: null,
      reviewMaxMinutes: null,
    });
    setting.config = withReviewCaps(45, 20);
    const session = await reviewStarts(s);
    expect(findRun(w.office, s.run)).toMatchObject({ reviewMaxTurns: 45, reviewMaxMinutes: 20 });
    // A later change of the office's caps reaches new runs only.
    setting.config = withReviewCaps(10, 5);
    expect(reviewerSettings(w.office, findRun(w.office, s.run)!, setting.config)).toMatchObject({
      maxTurns: 45,
      maxMinutes: 20,
    });
    // The next round of the run keeps them too.
    await turn(session, UNMET);
    await exits(session);
    fixedTo(s, "tree-2");
    await reviewStarts(s);
    expect(findRun(w.office, s.run)).toMatchObject({ reviewMaxTurns: 45, reviewMaxMinutes: 20 });
  });

  it("writes caps for a launcher asked directly for a run without them", () => {
    const s = inReview("DIPO-1", "tree-1", { reviewCaps: false });
    const settings = reviewerSettings(w.office, findRun(w.office, s.run)!, withReviewCaps(33, 11));
    expect(settings).toMatchObject({ maxTurns: 33, maxMinutes: 11 });
    expect(findRun(w.office, s.run)).toMatchObject({ reviewMaxTurns: 33, reviewMaxMinutes: 11 });
  });
});

describe("a refused reviewer launch plan (DIPO-247)", () => {
  it("raises one run.planRefused notice with planRefusedText, and the review waits", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const error = new PlanError("refused", { path: "/work/a(b)", character: "(" });
    w.t.clock.advance(MINUTE);
    x.next = () => ({
      kind: "failed",
      reason: `the launch plan refused it: ${error.message}`,
      planRefused: error,
    });
    expect(await x.places.drain(officeId())).toBe(0);
    w.t.clock.advance(MINUTE);
    expect(await x.places.drain(officeId())).toBe(0);
    const notices = noticesOf(LAUNCH_NOTICES.planRefused);
    expect(notices).toHaveLength(1);
    expect(JSON.stringify(notices[0])).toContain(
      JSON.stringify(planRefusedText("DIPO-1", error)).slice(1, -1),
    );
    expect(JSON.stringify(notices[0])).toContain('"level":"error"');
    expect(parksOf()).toEqual([]);
    expect(findRun(w.office, s.run)).toMatchObject({ endedAt: null, waiting: START_KINDS.review });
  });
});

describe("a reviewer that ends without a verdict (0002)", () => {
  it("parks worker-failed past the reviewer's minute cap, with no review-failed step", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    // The developer's minute cap of 60 is not the reviewer's; 30 is. Run control's tick sees it.
    w.t.clock.advance(29 * MINUTE);
    await x.control.idle();
    expect(parksOf()).toEqual([]);
    w.t.clock.advance(MINUTE);
    await x.control.idle();
    const parks = parksOf();
    expect(parks).toEqual([
      expect.objectContaining({ story_id: "DIPO-1", reason: "worker-failed" }),
    ]);
    expect(parks[0]?.detail).toBe(
      "the reviewer's time cap reached: 30 of 30 minutes since the worker started",
    );
    await exits(session);
    expect(x.sessions).toHaveLength(1);
    expect(stepsOf(s.run, "review-failed")).toEqual([]);
    expect(events("story.state").at(-1)).toMatchObject({
      data: { story: "DIPO-1", from: "In Review", to: "Parked" },
    });
  });
});

describe("a run past its review hands its head to the fix rounds (DIPO-148)", () => {
  it("after the reviewer's exit, and when a new head takes its tree's blocked verdict without a round", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    const session = await reviewStarts(s);
    await turn(session, UNMET);
    expect(x.reviewedRuns).toEqual([]);
    await exits(session);
    expect(x.reviewedRuns).toEqual([`${s.run} ${session.agent}`]);

    // A head that changed only the task file: In Review again on the blocked tree.
    write(() => {
      appendRunStep(w.office, s.run, "phase", "review", now());
    });
    expect(await x.places.drain(officeId())).toBe(0);
    expect(x.sessions).toHaveLength(1);
    expect(reviewedInReview(w.office, findRun(w.office, s.run)!)).toBe(true);
    expect(x.reviewedRuns).toEqual([`${s.run} ${session.agent}`, `${s.run} -`]);
  });
});

describe("the review task message of a running run (DIPO-150, the DIPO-303 review)", () => {
  it("is built with the prompt budgets the run started with, not the ones in force", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    w.office.immediate(() => recordConfigSnapshot(w.office, "h", OFFICE_DEFAULTS, 0));
    // A base change reloaded a contract limit no story contract fits in: the run keeps its own.
    setting.config = {
      ...OFFICE_DEFAULTS,
      prompt: { ...OFFICE_DEFAULTS.prompt, contractMax: 10 },
    };
    const session = await reviewStarts(s);
    expect(session.message).toContain("src/greet.ts");
  });

  it("flags a story whose code tree equals the base's, and no other (DIPO-570)", async () => {
    // The fake tree key of a commit nobody read as a head, the base here, is "tree-?".
    const same = inReview("DIPO-1", "tree-?");
    heads.set(same.run, "tree-?");
    expect((await reviewStarts(same)).message).toContain("<no_code_change>");
  });

  it("does not flag a story whose code tree differs from the base's (DIPO-570)", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    expect((await reviewStarts(s)).message).not.toContain("no_code_change");
  });

  it("refuses a contract over the limit the run started with", async () => {
    const s = inReview("DIPO-1", "tree-1");
    heads.set(s.run, "tree-1");
    w.office.immediate(() =>
      recordConfigSnapshot(
        w.office,
        "h",
        { ...OFFICE_DEFAULTS, prompt: { ...OFFICE_DEFAULTS.prompt, contractMax: 10 } },
        0,
      ),
    );
    await x.places.drain(officeId());
    expect(x.sessions.filter((started) => started.run === s.run)).toEqual([]);
  });
});

/** One reviewer start through the failing host starter: its agent and what its start threw. */
interface FailedStart {
  readonly agent: AgentId;
  readonly error: unknown;
}

/**
 * Re-attach on the world's run control, with nothing alive and no socket that answers, and a
 * reviewer launcher whose host starter is the daemon's with the settlement, whose spawn starts
 * nothing and whose start probe finds no process (DIPO-564). The launcher records the reviewer's
 * agent with the host row and, as `ReviewLauncher` does for a start that failed after the row,
 * answers that the session started.
 */
function failingReviewers(): {
  readonly starts: FailedStart[];
  readonly reattacher: RunReattacher;
} {
  const reattacher = quietReattacher(w.t.clock, w.office, {
    ingest: new OfficeIngest({ clock: w.t.clock, hooks: x.control.hooks }),
    control: x.control,
  });
  const hosts = failingHosts(w.t.clock, join(w.dir, "rt"), () => reattacher);
  const starts: FailedStart[] = [];
  x.launch = async (request) => {
    const agent = AgentId.parse(w.t.ids.next("agt"));
    const error = await hosts
      .start(w.office, {
        runId: request.run.runId,
        agentId: agent,
        officeDir: join(w.dir, "office"),
        plan: { argv: ["/bin/true"], env: {}, cwd: "/", files: [], stdin: [] },
        record: () =>
          recordAgent(w.office, {
            agentId: agent,
            runId: request.run.runId,
            role: REVIEWER_ROLE,
            model: "opus",
            startedAt: now(),
          }),
      })
      .then(
        () => null,
        (caught: unknown) => caught,
      );
    starts.push({ agent, error });
    return { kind: "started", agent };
  };
  return { starts, reattacher };
}

/** Advances the clock in `stepMs` steps, letting the settlement run between them, until `done`. */
async function advanceUntil(done: () => boolean, stepMs = 250): Promise<void> {
  for (let i = 0; i < 2_000 && !done(); i += 1) {
    w.t.clock.advance(stepMs);
    await Bun.sleep(1);
  }
  expect(done()).toBe(true);
}

const pendingRow = (agent: AgentId) =>
  workerHostsOf(w.office, findRun(w.office, findRunOf(agent))?.runId ?? "").find(
    (host) => host.agentId === agent,
  );

function findRunOf(agent: AgentId): RunId {
  const row = w.office.get<{ run_id: string }>(
    "select run_id from agents where office_id = $office_id and agent_id = $agent",
    { agent },
  );
  return (row?.run_id ?? "") as RunId;
}

const agentOf = (agent: AgentId) =>
  w.office.get<{ role: string; end_reason: string | null; ended_at: number | null }>(
    "select role, end_reason, ended_at from agents where office_id = $office_id and agent_id = $agent",
    { agent },
  );

describe("a reviewer host whose start probe failed (DIPO-564)", () => {
  it("keeps its pending row and agent, and at its launch deadline one fresh review session starts", async () => {
    const s = inReview("DIPO-1", "tree-1");
    const { starts, reattacher } = failingReviewers();
    try {
      await x.places.drain(officeId());
      expect(starts).toHaveLength(1);
      const first = starts[0] as FailedStart;
      expect(first.error).toBeInstanceOf(PendingHostError);
      expect(pendingRow(first.agent)).toMatchObject({ pending: true, pid: 0 });
      expect(agentOf(first.agent)).toEqual({
        role: REVIEWER_ROLE,
        end_reason: null,
        ended_at: null,
      });
      const deadline = hostLaunchDeadline(pendingRow(first.agent)?.startedAt ?? 0);
      // The review holds its place while the row waits: nothing is decided before the deadline.
      expect(findRun(w.office, s.run)).toMatchObject({ endedAt: null, waiting: null });

      await advanceUntil(() => starts.length > 1);
      await x.control.idle();
      expect(now()).toBeGreaterThanOrEqual(deadline);
      // The row went and the agent ended as a crash of the round: one fresh session for it.
      expect(pendingRow(first.agent)).toBeUndefined();
      expect(agentOf(first.agent)?.end_reason).toBe("review-crashed");
      expect(starts).toHaveLength(2);
      expect(stepsOf(s.run, "review")).toHaveLength(1);
      const failed = noticesOf(REVIEW_NOTICES.failed);
      expect(failed).toHaveLength(1);
      expect(JSON.stringify(failed[0])).toContain(HOST_UNCLAIMED_WHY);
      expect(parksOf()).toEqual([]);
      // The failed session's box goes with its exit (DIPO-276).
      expect(x.finished).toEqual([first.agent]);
    } finally {
      reattacher.close();
    }
  });

  it("a second reviewer that fails the same way in the same round parks worker-failed naming the launch deadline", async () => {
    const s = inReview("DIPO-1", "tree-1");
    const { starts, reattacher } = failingReviewers();
    try {
      await x.places.drain(officeId());
      await advanceUntil(() => starts.length > 1);
      const second = starts[1] as FailedStart;
      expect(second.error).toBeInstanceOf(PendingHostError);
      expect(pendingRow(second.agent)).toMatchObject({ pending: true });

      await advanceUntil(() => parksOf().length > 0);
      await x.control.idle();
      expect(parksOf()).toEqual([
        {
          story_id: s.story,
          reason: "worker-failed",
          detail: `the reviewer failed twice in review round 1: ${HOST_UNCLAIMED_WHY}`,
        },
      ]);
      expect(HOST_UNCLAIMED_WHY).toContain("launch deadline");
      expect(agentOf(second.agent)?.end_reason).toBe("review-crashed");
      expect(starts).toHaveLength(2);
      expect(workerHostsOf(w.office, s.run)).toEqual([]);
    } finally {
      reattacher.close();
    }
  });
});
