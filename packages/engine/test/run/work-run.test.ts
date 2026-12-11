// `work.run` (DIPO-48 test plan), fast and local: the command runs through the one executor with
// a migrated state database and fakes for the base, the claim, the gate and the lane, so every rule
// is checked without git or the Backlog CLI. The full flow on real git and the pinned Backlog CLI
// is in work-run.ci.test.ts.

import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

import {
  type CommandReply,
  type OfficeId,
  RequestId,
  RunId,
  StoryId,
  type StoryKey,
  type StoryView,
} from "@dipsaus-orchestrator/contract";

import { insertPark } from "./park-fixture";
import type { JournalEntry, LaneOp } from "../../src/backlog/lane/journal";
import { insertEntry } from "../../src/backlog/lane/journal";
import { type OfficeLane, planningLane } from "../../src/backlog/lane";
import { backlogLayout } from "../story-store/backlog";
import type { PlainTask } from "../../src/story-store/story";
import { cursorAt } from "../../src/changelog/log";
import { replay } from "../../src/changelog/replay";
import { executeCommand, type ExecutorDeps } from "../../src/commands/execute";
import { stateOfficeDirectory } from "../../src/commands/offices";
import { buildRegistry, type Registry } from "../../src/commands/registry";
import { MemoryRequestTable } from "../../src/commands/requests";
import { OFFICE_DEFAULTS, type OfficeConfig } from "../../src/config";
import type { OfficeHandle } from "../../src/db/office";
import { storeGateDecision } from "../../src/gate-decisions/decisions";
import type { GateMode, GateResult } from "../../src/gate/types";
import { executeRead } from "../../src/reads/execute";
import { GitError } from "../../src/git/runner";
import { createLogger } from "../../src/log/logger";
import { OfficeManager } from "../../src/office/manager";
import { systemSpawn } from "../../src/platform/process";
import { runCriteriaMet } from "../../src/records/criteria";
import {
  createRunOutcomes,
  planLimitPause,
  type Resumption,
  type RunEnder,
  StartsPaused,
  type BaseRead,
  WorkRun,
  type WorkRunDeps,
} from "../../src/run";
import {
  placeHolders,
  Places,
  PLACE_NOTICES,
  START_KINDS,
  waitForPlace,
  waitingStarts,
} from "../../src/run-state";
import { endRun, findRun, hasActiveRun, insertRun, runSteps, type NewRun } from "../../src/records";
import type { StoredRun } from "../../src/records/run-records";
import { SoftwareStream } from "../../src/software-stream";
import { addStory } from "../../src/records/story-keys";
import { insertStoryPr } from "../../src/records/story-prs";
import { AdapterPauses } from "../../src/run/starts-paused";
import type { PlaceStart } from "../../src/run-state/places";
import { BASE_BEHIND, ONE_STORY } from "../../src/run/work-run";
import { encode } from "../../src/workers/claude-cli/encode";
import type { ClaimOutcome, ClaimRequest } from "../../src/worktree/claim";
import { insertClaim } from "../../src/worktree/records";
import { runBacklog } from "../../src/backlog/runner";
import { DaemonLifecycle } from "../../src/create/lifecycle";
import { activeStoryViews } from "../../src/views/story";
import { activeWorkViews } from "../../src/views/work";
import { CALL_DEADLINE_MS, KILL_GRACE_MS } from "../../src/platform/deadline";
import { hangingSpawn } from "../platform/hanging";
import { DEVELOPER_FILE, DEVELOPER_LABEL } from "./test-roles";
import { addOffice, countRows, openTestState, type TestState } from "../commands/helpers";

import { addAgent, storyRun } from "./rounds-helpers";

const BLOCK = (id: string) =>
  ["```dipo", `branch: "${id}/a-story"`, "unknowns: []", "```"].join("\n");

function task(id: string, status: string, overrides: Partial<PlainTask> = {}): PlainTask {
  return {
    file: `/base/backlog/tasks/${id.toLowerCase()} - Story.md`,
    id,
    title: `Story ${id}`,
    status,
    assignee: [],
    created: "2026-10-12 11:28",
    labels: ["tier:S", DEVELOPER_LABEL],
    subtasks: [],
    references: ["src/"],
    documentation: [],
    dependencies: [],
    description: `Story: As maintainer I want a story that passes the gate so that the run can pick it up.\n\n${BLOCK(id)}`,
    acceptanceCriteria: [
      { index: 1, checked: true, text: "It works as described." },
      { index: 2, checked: false, text: "It is tested." },
    ],
    definitionOfDone: [],
    modifiedFiles: [],
    comments: [],
    unknown: [],
    ...overrides,
  };
}

const passed = (mode: GateMode): GateResult => ({ mode, passed: true, failures: [] });
const failedR15 = (id: string): GateResult => ({
  mode: "pickup",
  passed: false,
  failures: [
    {
      rule: "R15",
      message: `ready ${id} failed R15: unknown "Which format?" is open; resolve it with an answer`,
    },
  ],
});

interface World {
  readonly t: TestState;
  workRun: WorkRun;
  readonly office: OfficeHandle;
  readonly officeId: OfficeId;
  registry: Registry;
  deps: ExecutorDeps;
  readonly tasks: PlainTask[];
  readonly keys: Map<string, StoryKey>;
  readonly claims: ClaimRequest[];
  readonly gates: { key: StoryKey; mode: GateMode; inQueue: boolean; inSession: boolean }[];
  readonly lane: { journaled: LaneOp[]; flushes: number };
  readonly holds: AdapterPauses;
  config: OfficeConfig;
  configErrors: { message: string }[];
  statuses: string | null;
  verify: string | null;
  fetchError: Error | null;
  /** Runs as the fetch moves the base when set. */
  fetched: (() => void) | null;
  gate: (key: StoryKey, mode: GateMode) => GateResult;
  /** The office's starts paused (0020): a plan limit, or the adapter holds above. */
  readonly startsPaused: StartsPaused;
  /** The office's places: the serialized steps of `work.run` and the drains (DIPO-208). */
  readonly places: Places;
  /** The stories the places started as a resume, in order. */
  readonly resumeStarts: string[];
  /** Holds the claim open when set: `entered` is called as it starts, `open` lets it go on (DIPO-208). */
  claimGate: { readonly entered: () => void; readonly open: Promise<void> } | null;
  /** What the fake branch check answers: the refusal text, null, or an error to throw. */
  branchCheck: string | Error | null;
  /** Starts a queued resume through the park resume when set (DIPO-229); else the place only records it. */
  queuedStart: ((office: OfficeId, run: StoredRun) => Promise<boolean>) | null;
  /**
   * Holds the claim's setup (the box, its install) open when set, after the claim row and its
   * `onClaimed` (DIPO-314): `entered` is called as it starts, `open` lets it go on.
   */
  setupGate: { readonly entered: () => void; readonly open: Promise<void> } | null;
  /** The claim's setup fails after its claim row when set, as a failed box preparation does. */
  setupFails: boolean;
  /** Runs as the index pass when set (DIPO-314); the pass does nothing otherwise. */
  indexStories: (() => Promise<unknown>) | null;
  /** The daemon's lifecycle, whose pending work a drain waits for (DIPO-456). */
  readonly lifecycle: DaemonLifecycle;
  /** How many fetches ran. */
  fetches: number;
  /** The commit the story index read of the base; null until a test moves it (DIPO-613). */
  baseSha: string | null;
  /** The index pass that follows a fetch that moved the base, while one is under way (DIPO-623). */
  followed: Promise<void> | null;
}

/** The git session the fake claim hands its recheck, so a test can see the gate got it (DIPO-201). */
const CLAIM_SESSION = { claimSession: true } as never;

let dir = "";
let world: World;

beforeEach(async () => {
  dir = mkdtempSync(join(process.env["DIPO_TMP"] || "/tmp", "work-run-"));
  const t = await openTestState(dir);
  const office = addOffice(t);
  const officeId = office.officeId;
  const keys = new Map<string, StoryKey>();
  const tasks: PlainTask[] = [];
  const claims: ClaimRequest[] = [];
  const gates: World["gates"] = [];
  const lane = { journaled: [] as LaneOp[], flushes: 0 };
  const holds = new AdapterPauses({ clock: t.clock, notify: () => undefined });
  const resumeStarts: string[] = [];
  const places = new Places({
    clock: t.clock,
    offices: { get: () => office },
    limit: () => w.config.caps.parallelRuns,
    starters: {
      resume: async (target, started) => {
        resumeStarts.push(started.story ?? "");
        return w.queuedStart === null ? true : w.queuedStart(target, started);
      },
    },
  });
  const w: World = {
    t,
    office,
    officeId,
    workRun: undefined as unknown as WorkRun,
    registry: undefined as unknown as Registry,
    deps: undefined as unknown as ExecutorDeps,
    tasks,
    keys,
    claims,
    gates,
    lane,
    holds,
    config: OFFICE_DEFAULTS,
    configErrors: [],
    statuses: null,
    verify: null,
    fetchError: null,
    fetched: null,
    gate: (_key, mode) => passed(mode),
    startsPaused: new StartsPaused({
      clock: t.clock,
      offices: { get: () => office, config: () => w.config },
      holds,
      adapter: "claude-cli",
    }),
    places,
    resumeStarts,
    claimGate: null,
    branchCheck: null,
    queuedStart: null,
    setupGate: null,
    setupFails: false,
    indexStories: null,
    lifecycle: new DaemonLifecycle(),
    fetches: 0,
    baseSha: null,
    followed: null,
  };
  w.lifecycle.transition("recovering", "test");
  w.lifecycle.transition("running", "test");
  const read = (ids: readonly string[] | null): BaseRead => ({
    statuses: new Map(tasks.map((x) => [x.id, x.status])),
    views: tasks.filter((x) => (ids === null ? x.status === "Ready" : ids.includes(x.id))),
    unparsed: [],
    checkout: { path: "/base", base: "main" },
    roles: [DEVELOPER_FILE],
  });
  const runDeps: WorkRunDeps = {
    places,
    offices: {
      get: () => office,
      config: () => w.config,
      configHash: () => "hash-1",
      configBlocksRuns: () =>
        w.configErrors.map((error) => ({
          file: ".dipo/office.yaml",
          path: "tiers",
          expected: "object",
          message: error.message,
        })) as never,
    },
    base: {
      fetch: async () => {
        w.fetches += 1;
        if (w.fetchError !== null) throw w.fetchError;
        w.fetched?.();
      },
      read: async (_office, ids) => read(ids),
      planningHold: (handle, key) => backlogLayout.planningHold(handle, key),
    },
    stories: {
      indexStories: async () => w.indexStories?.(),
      baseSha: () => w.baseSha,
      followed: () => w.followed,
    },
    profiles: { ensureFreshProfile: async () => undefined, verifyResolved: () => w.verify },
    statuses: async () => w.statuses,
    startsPaused: (id) => w.startsPaused.state(id),
    claims: {
      checkBranch: async () => {
        if (w.branchCheck instanceof Error) throw w.branchCheck;
        return w.branchCheck;
      },
      claim: async (_office, request): Promise<ClaimOutcome> => {
        claims.push(request);
        if (w.claimGate !== null) {
          w.claimGate.entered();
          await w.claimGate.open;
        }
        const skip = await request.recheck?.(CLAIM_SESSION);
        if (skip !== null && skip !== undefined) return skip;
        const claim = {
          runId: request.runId,
          key: request.key,
          story: request.story,
          branch: request.branch,
          base: "main",
          baseSha: "b".repeat(40),
          startSha: "a".repeat(40),
          claimSha: "c".repeat(40),
          reused: false,
          claimedAt: t.clock.now(),
        };
        office.immediate(() => insertClaim(office, claim));
        // The claim row is committed: the setup runs after it, as `claimStory` runs it.
        request.onClaimed?.();
        if (w.setupGate !== null) {
          w.setupGate.entered();
          await w.setupGate.open;
        }
        if (w.setupFails) {
          return { ok: false, reason: "pickupCheckFailed", notice: null, code: null };
        }
        return {
          ok: true,
          claim: {
            ...claim,
            pushedAt: null,
            releasedAt: null,
            releaseReason: null,
            teardownStartedAt: null,
          },
          pushed: true,
          setup: null,
        };
      },
    },
    gates: {
      recordGateDecision: async (_office, key, mode, checkout, session) => {
        gates.push({
          key,
          mode,
          inQueue: checkout !== undefined,
          inSession: session === CLAIM_SESSION,
        });
        const result = w.gate(key, mode);
        office.immediate(() =>
          storeGateDecision(office, t.ids, {
            key,
            result,
            contentHash: "h",
            rosterHash: "r",
            at: t.clock.now(),
          }),
        );
        return { passed: result.passed, result };
      },
      checkGate: async (_office, id, mode) => w.gate(keys.get(id) as StoryKey, mode),
    },
    beginWork: () => w.lifecycle.beginWork(),
    lane: () =>
      planningLane({
        journal: async (op: LaneOp): Promise<JournalEntry> => {
          lane.journaled.push(op);
          return office.immediate(() => insertEntry(office, op, t.clock.now()));
        },
        flush: async () => {
          lane.flushes += 1;
        },
        office,
        clock: t.clock,
      } as unknown as OfficeLane),
  };
  w.workRun = new WorkRun(runDeps);
  w.registry = buildRegistry([w.workRun.feature]);
  w.deps = {
    registry: w.registry,
    offices: stateOfficeDirectory(t.state),
    clock: t.clock,
    ids: t.ids,
    softwareRequests: new MemoryRequestTable(t.clock),
  };
  world = w;
});

afterEach(() => {
  world.t.state.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Adds a story to the base and to the office's index. */
function story(id: string, status: string, overrides: Partial<PlainTask> = {}): StoryKey {
  const w = world;
  w.tasks.push(task(id, status, overrides));
  const identity = w.office.immediate(() =>
    addStory(w.office, w.t.ids, { story: StoryId.parse(id) }, w.t.clock.now()),
  );
  w.keys.set(id, identity.key);
  return identity.key;
}

let requests = 0;
/**
 * Sends `work.run` with the base read first, as the background pass keeps it, and waits for the
 * starts it decided to end (DIPO-456).
 */
async function run(
  args: Record<string, unknown> = {},
  retry?: { readonly id: string },
): Promise<CommandReply> {
  await world.workRun.refreshBase(world.officeId);
  const reply = await send(args, retry);
  await world.workRun.settled();
  return reply;
}

/** Sends `work.run` with the base read first, and returns its answer without waiting for its starts. */
async function decide(args: Record<string, unknown> = {}): Promise<CommandReply> {
  await world.workRun.refreshBase(world.officeId);
  return send(args);
}

/** The texts of the office's `run.startAborted` notices (DIPO-456). */
function aborted(): string[] {
  return world.office
    .all<{ text: string }>(
      `select json_extract(delta, '$.text') as text from change_log
        where office_id = $office_id and type = 'engine.notice'
          and json_extract(delta, '$.code') = 'run.startAborted' order by seq`,
    )
    .map((row) => row.text);
}

/** Sends `work.run` and returns its answer, without waiting for the starts after it. */
function send(
  args: Record<string, unknown> = {},
  retry?: { readonly id: string },
): Promise<CommandReply> {
  requests += 1;
  return executeCommand(world.deps, {
    requestId: RequestId.parse(
      retry?.id ?? `01J9ZK5Q8W3V4X6Y7Z${requests.toString().padStart(8, "0")}`,
    ),
    name: "work.run",
    args,
    origin: "cli",
    confirmed: false,
    office: world.officeId,
  });
}

interface RunResult {
  started: { story: string; key: string; run: string }[];
  skipped: { story: string; key: string; reason: string; detail?: string[] }[];
}

function resultOf(reply: CommandReply): RunResult {
  if (!reply.ok) throw new Error(`${reply.error.code}: ${reply.error.message}`);
  return reply.result as RunResult;
}

function entries(): { type: string; delta: unknown; view?: unknown }[] {
  const result = replay(world.office, cursorAt(world.officeId, 0));
  if (!result.ok) throw new Error(result.error.message);
  return result.entries.map(({ type, delta, view }) => ({ type, delta, view }));
}

/** The office runs at most `n` stories at once (`caps.parallelRuns`). */
function limitTo(n: number): void {
  world.config = { ...world.config, caps: { ...world.config.caps, parallelRuns: n } };
}

/** The capacity detail of a full office with the limit `n` and these stories running. */
function fullText(n: number, running: string): string {
  return `the office runs at most ${n} ${n === 1 ? "story" : "stories"} at once (caps.parallelRuns in .dipo/office.yaml); running: ${running}`;
}

describe("work.run picks and claims one Ready story", () => {
  it("claims the first eligible Ready story, records the run and emits work.assigned and work.phase setup", async () => {
    // TASK-2 comes first by priority but waits on TASK-9; TASK-3 is next by ordinal.
    story("TASK-1", "Ready", { priority: "low" });
    story("TASK-2", "Ready", {
      priority: "high",
      ordinal: 1000,
      dependencies: [{ id: "TASK-9", state: "resolved", status: "In Progress" }],
    });
    const key3 = story("TASK-3", "Ready", {
      priority: "high",
      ordinal: 2000,
      dependencies: [{ id: "TASK-8", state: "resolved", status: "Done" }],
    });
    story("TASK-4", "Refined");

    const reply = await run();
    const result = resultOf(reply);
    expect(result.started.map((s) => s.story)).toEqual(["TASK-3"]);
    // A run without named stories starts one story.
    expect(result.skipped).toEqual([
      { story: "TASK-2", key: world.keys.get("TASK-2") as string, reason: "dependency" },
      {
        story: "TASK-1",
        key: world.keys.get("TASK-1") as string,
        reason: "capacity",
        detail: [ONE_STORY],
      },
    ]);
    // The decision shows the start in setup and the story out of Ready (DIPO-456): its reply's
    // cursor is that story.state. The start after it wrote work.assigned, the setup marker's
    // work.output (DIPO-83) and work.phase setup of the run row.
    expect(reply.ok && reply.changed).toBe(true);
    expect(reply.ok && reply.cursor?.seq).toBe(2);
    expect(entries().map((entry) => entry.type)).toEqual([
      "work.phase",
      "story.state",
      "work.assigned",
      "work.output",
      "work.phase",
    ]);

    // The claim got the frozen branch and ran the pickup re-check inside its queue item.
    expect(world.claims.map((c) => [c.story, c.branch])).toEqual([["TASK-3", "TASK-3/a-story"]]);
    expect(world.gates).toEqual([{ key: key3, mode: "pickup", inQueue: true, inSession: true }]);
    expect(countRows(world.office, "gate_decisions")).toBe(1);

    const runId = RunId.parse(result.started[0]?.run);
    expect(findRun(world.office, runId)).toMatchObject({
      kind: "story",
      key: key3,
      story: "TASK-3",
      tier: "S",
      role: "developer",
      model: OFFICE_DEFAULTS.tiers.S.model,
      startSha: "a".repeat(40),
      branch: "TASK-3/a-story",
      budgetUnit: "tokens",
      budgetLimit: OFFICE_DEFAULTS.tiers.S.budgetTokens,
      loopCap: OFFICE_DEFAULTS.tiers.S.loops,
      configHash: "hash-1",
      runProfileId: null,
      endedAt: null,
    });
    expect(runSteps(world.office, runId).map((s) => [s.kind, s.value])).toEqual([
      ["phase", "setup"],
    ]);
    expect(countRows(world.office, "config_snapshots")).toBe(1);
    expect(countRows(world.office, "agents")).toBe(1);
    // The story's criteria the worker reports are counted against (DIPO-85).
    expect(runCriteriaMet(world.office, runId, null)).toEqual({ met: 1, ci: 0, known: 2 });

    // After the decision's work.phase and story.state (DIPO-456), the run row's entries.
    const log = entries().slice(2);
    expect(log.map((e) => e.type)).toEqual(["work.assigned", "work.output", "work.phase"]);
    const work = (log[0]?.delta as { work: Record<string, unknown> } | undefined)?.work;
    expect(work).toMatchObject({
      story: "TASK-3",
      key: key3,
      run: runId,
      role: "developer",
      tier: "S",
      model: OFFICE_DEFAULTS.tiers.S.model,
    });
    // The setup marker opens the worker output at byte 0 (DIPO-83).
    const marker = log[1]?.delta as { from: number; text: string } | undefined;
    expect(marker?.from).toBe(0);
    expect(marker?.text).toMatch(/^\[dipo\] \S+ phase setup\n$/);
    expect(log[2]?.delta).toEqual({
      work,
      phase: "setup",
      progress: {
        criteriaMet: 1,
        criteriaTotal: 2,
        loop: 0,
        loopCap: OFFICE_DEFAULTS.tiers.S.loops,
        reviewRound: 0,
      },
    });

    // At the office's limit the next run starts nothing; the claimed story is notRunnable.
    expect(hasActiveRun(world.office)).toBe(true);
    limitTo(1);
    const again = resultOf(await run());
    expect(again.started).toEqual([]);
    expect(again.skipped.map((s) => [s.story, s.reason, s.detail])).toEqual([
      ["TASK-2", "capacity", [fullText(1, "TASK-3")]],
      ["TASK-3", "notRunnable", undefined],
      ["TASK-1", "capacity", [fullText(1, "TASK-3")]],
    ]);
    expect(world.claims).toHaveLength(1);
  });

  it("snapshots the review loop caps from the review and merge slot settings at run start (DIPO-146)", async () => {
    world.config = {
      ...OFFICE_DEFAULTS,
      review: {
        ...OFFICE_DEFAULTS.review,
        maxRounds: 4,
        maxTurns: 70,
        maxMinutes: 25,
        budgetTokens: 150_000,
      },
      caps: { parallelRuns: 3, ciAttempts: 5, conflictAttempts: 3 },
    };
    story("TASK-1", "Ready");
    const runId = RunId.parse(resultOf(await run()).started[0]?.run);
    const expected = {
      reviewRoundCap: 4,
      ciCap: 5,
      conflictCap: 3,
      reviewMaxTurns: 70,
      reviewMaxMinutes: 25,
      reviewMaxTokens: 150_000,
    };
    expect(findRun(world.office, runId)).toMatchObject(expected);
    expect(
      world.office.get<Record<string, unknown>>(
        `select review_round_cap, ci_cap, conflict_cap, review_max_turns, review_max_minutes,
           review_max_tokens from runs where office_id = $office_id and run_id = $run`,
        { run: runId },
      ),
    ).toEqual({
      review_round_cap: 4,
      ci_cap: 5,
      conflict_cap: 3,
      review_max_turns: 70,
      review_max_minutes: 25,
      review_max_tokens: 150_000,
    });

    // A config edit after the start never changes the running story's limits.
    world.config = OFFICE_DEFAULTS;
    expect(findRun(world.office, runId)).toMatchObject(expected);
  });

  it("counts only the worker place: an open session run takes none (DIPO-142)", async () => {
    story("TASK-1", "Ready");
    world.office.immediate(() =>
      insertRun(world.office, {
        runId: RunId.parse(world.t.ids.next("run")),
        kind: "session",
        key: null,
        story: null,
        tier: null,
        role: "developer",
        model: "haiku",
        startSha: null,
        branch: null,
        budgetUnit: "tokens",
        budgetLimit: 1,
        loopCap: 1,
        reviewRoundCap: null,
        configHash: "h",
        overrideKeys: null,
        runProfileId: null,
        startedAt: world.t.clock.now(),
      }),
    );
    // `office.forget` still sees the session run.
    expect(hasActiveRun(world.office)).toBe(true);
    expect(resultOf(await run()).started.map((s) => s.story)).toEqual(["TASK-1"]);
  });

  it("answers a retry with the same request id with the stored answer and claims once (DIPO-168, DIPO-456)", async () => {
    story("TASK-1", "Ready");
    const id = "01J9ZK5Q8W3V4X6Y7Z90000003";
    const first = resultOf(await run({}, { id }));
    expect(first.started.map((s) => s.story)).toEqual(["TASK-1"]);
    // The decision and its requests row are one transaction: the retry gets the same answer.
    const retried = resultOf(await run({}, { id }));
    expect(retried).toEqual(first);
    expect(world.claims).toHaveLength(1);
    expect(entries().filter((entry) => entry.type === "work.assigned")).toHaveLength(1);
  });

  it("runs only the named stories and skips each by its state", async () => {
    story("TASK-1", "Refined");
    story("TASK-2", "Parked");
    story("TASK-3", "Done");
    const lane = story("TASK-4", "Ready");
    const blocked = story("TASK-5", "Ready");
    story("TASK-6", "Ready");
    world.office.immediate(() => {
      insertEntry(
        world.office,
        { kind: "edit", key: lane, subject: "TASK-4", target: { status: "Refined" } },
        0,
      );
      world.office.run(
        `insert into backlog_pr_blocks (office_id, key, pr_number, failures, blocked_at)
         values ($office_id, $key, 7, '[]', 0)`,
        { key: blocked },
      );
    });
    const result = resultOf(
      await run({ stories: ["TASK-1", "TASK-2", "TASK-3", "TASK-4", "TASK-5"] }),
    );
    expect(result.started).toEqual([]);
    expect(result.skipped.map((s) => [s.story, s.reason])).toEqual([
      ["TASK-1", "notReady"],
      ["TASK-2", "parked"],
      ["TASK-3", "notRunnable"],
      ["TASK-4", "notRunnable"],
      ["TASK-5", "notRunnable"],
    ]);
    expect(world.claims).toEqual([]);
    // An unknown story fails the whole command.
    const unknown = await run({ stories: ["TASK-99"] });
    expect(!unknown.ok && unknown.error.code).toBe("story.unknown");
  });

  it("refuses a confirm of a story whose PR merged as notRunnable and starts no run: the fetch first brings its Done", async () => {
    const key = story("TASK-1", "Ready");
    const runId = RunId.parse(world.t.ids.next("run"));
    world.office.immediate(() =>
      insertStoryPr(world.office, {
        runId,
        key,
        number: 40,
        url: "https://github.com/o/r/pull/40",
        branch: "TASK-1/a-story",
        base: "main",
        headSha: "d".repeat(40),
        state: "merged",
        title: "feat(TASK-1): x",
        bodyHash: "h",
        openedAt: 1,
        closedAt: 2,
      }),
    );
    // The office's base still said Ready; the merge set the story Done on the remote.
    world.fetched = () => {
      const at = world.tasks.findIndex((x) => x.id === "TASK-1");
      world.tasks.splice(at, 1, task("TASK-1", "Done"));
    };
    const result = resultOf(await run({ stories: ["TASK-1"] }));
    expect(result.started).toEqual([]);
    expect(result.skipped.map((s) => [s.story, s.reason])).toEqual([["TASK-1", "notRunnable"]]);
    expect(world.claims).toEqual([]);
    expect(countRows(world.office, "runs")).toBe(0);
  });

  it("returns a story whose pickup re-check fails to Refined through the lane with the gate messages", async () => {
    const key = story("TASK-1", "Ready");
    world.gate = () => failedR15("TASK-1");
    const result = resultOf(await run());
    expect(result).toEqual({
      started: [],
      skipped: [{ story: "TASK-1", key, reason: "pickupCheckFailed" }],
    });
    expect(world.lane.journaled).toEqual([
      { kind: "edit", key, subject: "TASK-1", target: { from: ["Ready"], status: "Refined" } },
    ]);
    expect(world.lane.flushes).toBe(1);
    expect(countRows(world.office, "gate_decisions")).toBe(1);
    expect(countRows(world.office, "runs")).toBe(0);
    const log = entries();
    expect(log.map((e) => e.type)).toEqual(["story.state"]);
    expect(log[0]?.delta).toEqual({
      story: "TASK-1",
      key,
      from: "Ready",
      to: "Refined",
      detail: [
        'ready TASK-1 failed R15: unknown "Which format?" is open; resolve it with an answer',
      ],
    });
    expect(log[0]?.view).toMatchObject({ lifecycle: "Refined", column: "refined" });
    // The view carries the rule id as data next to the message (DIPO-97).
    expect((log[0]?.view as StoryView | undefined)?.gateFailures).toEqual([
      {
        rule: "R15",
        message:
          'ready TASK-1 failed R15: unknown "Which format?" is open; resolve it with an answer',
        text: 'unknown "Which format?" is open; resolve it with an answer',
      },
    ]);
  });

  it("returns a story over prompt.contractMax to Refined with the assembly error, before any claim", async () => {
    const key = story("TASK-1", "Ready");
    world.config = { ...OFFICE_DEFAULTS, prompt: { ...OFFICE_DEFAULTS.prompt, contractMax: 10 } };
    const result = resultOf(await run());
    expect(result.skipped).toEqual([{ story: "TASK-1", key, reason: "pickupCheckFailed" }]);
    expect(world.claims).toEqual([]);
    expect(world.lane.journaled).toHaveLength(1);
    const detail = (entries()[0]?.delta as { detail: string[] } | undefined)?.detail ?? [];
    expect(detail).toHaveLength(1);
    expect(detail[0]).toStartWith(
      "TASK-1 cannot start: prompt.contractTooLarge: story contract is ",
    );
    expect(detail[0]).toEndWith("characters; the limit is 10");
    // No rule gave it, so the view has the message but no rule entry (DIPO-97).
    const view = entries()[0]?.view as StoryView | undefined;
    expect(view?.gateMessages).toEqual(detail);
    expect(view).not.toHaveProperty("gateFailures");
  });

  it("returns a Ready story whose References name a protected path to Refined at pickup, before any claim (DIPO-409)", async () => {
    const key = story("TASK-1", "Ready");
    const message =
      'ready TASK-1 failed R31: reference ".dipo/office.yaml" names dipo\'s configuration (.dipo/), which only dipo or the maintainer writes; a builder or the maintainer takes such a story';
    world.gate = () => ({ mode: "pickup", passed: false, failures: [{ rule: "R31", message }] });
    const result = resultOf(await run());
    expect(result).toEqual({
      started: [],
      skipped: [{ story: "TASK-1", key, reason: "pickupCheckFailed" }],
    });
    // Like every pickup gate failure, the story moves to Refined through the lane; no run row, box or worker.
    expect(world.lane.journaled).toEqual([
      { kind: "edit", key, subject: "TASK-1", target: { from: ["Ready"], status: "Refined" } },
    ]);
    expect(countRows(world.office, "runs")).toBe(0);
    expect(entries().map((e) => e.delta)).toEqual([
      { story: "TASK-1", key, from: "Ready", to: "Refined", detail: [message] },
    ]);
  });

  it("sends a story with no frozen branch through the pickup gate on its own", async () => {
    const key = story("TASK-1", "Ready", {
      description:
        "Story: As maintainer I want a story that passes the gate so that the run can pick it up.",
    });
    world.gate = () => ({
      mode: "pickup",
      passed: false,
      failures: [{ rule: "R18", message: "ready TASK-1 failed R18: branch is missing" }],
    });
    const result = resultOf(await run());
    expect(result.skipped).toEqual([{ story: "TASK-1", key, reason: "pickupCheckFailed" }]);
    expect(world.gates).toEqual([{ key, mode: "pickup", inQueue: false, inSession: false }]);
    expect(world.claims).toEqual([]);
  });
});

async function codeOf(args: Record<string, unknown> = {}) {
  const reply = await run(args);
  if (reply.ok) throw new Error("expected a refusal");
  return reply.error;
}

describe("work.run refusals", () => {
  it("refuses with each predicate's message and starts nothing", async () => {
    story("TASK-1", "Ready");

    world.configErrors = [{ message: "tiers.S.loops must be an integer" }];
    expect(await codeOf()).toMatchObject({
      code: "config.invalid",
      retryable: false,
      message:
        "New runs are refused until `dipo office reload-config` reads a valid configuration: tiers.S.loops must be an integer",
    });
    world.configErrors = [];

    world.holds.pause("claude-cli", [{ check: "probe", detail: "claude is not logged in" }]);
    const held = await codeOf();
    expect(held).toMatchObject({ code: "run.refused", details: { check: "adapter" } });
    expect(held.message).toStartWith(
      "New runs are refused: the office's starts are paused (claude-cli: probe: claude is not logged in.).",
    );
    world.holds.lift("claude-cli");

    world.statuses =
      "The office's base branch has no Backlog.md status `Parked`, so dipo runs no story yet: run `dipo office init` and let its backlog PR merge.";
    expect(await codeOf()).toMatchObject({
      code: "run.refused",
      details: { check: "statuses" },
      message: world.statuses,
    });
    world.statuses = null;

    world.verify =
      "Verify is unresolved: the office has no run profile yet. Run `dipo office rescan`.";
    expect(await codeOf()).toMatchObject({
      code: "run.refused",
      details: { check: "verify" },
      message: world.verify,
    });
    world.verify = null;

    expect(world.claims).toEqual([]);
    expect(resultOf(await run()).started).toHaveLength(1);
  });

  it("refuses every run, named or not, while a plan limit pauses the office's starts, until it lifts (0020)", async () => {
    story("TASK-1", "Ready");
    const now = world.t.clock.now();
    world.startsPaused.pausePlanLimit(
      world.officeId,
      planLimitPause({ credits: false, resetsAt: new Date(now + 3_600_000).toISOString() }, now),
    );
    // Named stories too: a plan limit is not lifted by the launch checks.
    for (const args of [{}, { stories: ["TASK-1"] }]) {
      const refused = await codeOf(args);
      expect(refused).toMatchObject({ code: "run.refused", details: { check: "plan-limit" } });
      expect(refused.message).toStartWith(
        `New runs are refused: the office's starts are paused (plan limit until ${new Date(now + 3_600_000).toISOString()}).`,
      );
    }
    expect(world.claims).toEqual([]);
    world.startsPaused.lift(world.officeId, "a test");
    expect(resultOf(await run()).started).toHaveLength(1);
  });

  it("answers engine.recovering for from while the state database is not open", async () => {
    const t = world.t;
    const manager = new OfficeManager({
      stories: backlogLayout,
      database: () => null,
      registry: () => world.registry,
      software: new SoftwareStream({ clock: t.clock }),
      clock: t.clock,
      ids: t.ids,
      git: { spawn: systemSpawn },
      logger: createLogger({ clock: t.clock, sinks: [], component: "office", level: "error" }),
    });
    expect(manager.registeredPath(world.officeId)).toMatchObject({
      ok: false,
      error: { code: "engine.recovering", retryable: true },
    });
    world.deps = { ...world.deps, offices: manager };
    const reply = await run({ from: "/repos/demo" });
    expect(!reply.ok && reply.error).toMatchObject({ code: "engine.recovering", retryable: true });
  });

  it("refuses office.unknown when from is an unopened copy of the office", async () => {
    story("TASK-1", "Ready");
    const reply = await run({ from: "/repos/demo-copy" });
    expect(!reply.ok && reply.error).toMatchObject({
      code: "office.unknown",
      message: `/repos/demo-copy is not office ${world.officeId}, which is registered at /repos/demo.`,
      details: { office: world.officeId, from: "/repos/demo-copy", reason: "path" },
    });
    expect(world.claims).toEqual([]);
    expect(resultOf(await run({ from: "/repos/demo" })).started).toHaveLength(1);
  });

  it("registers the active-run check office.forget asks", () => {
    const check = world.registry.activeWorkChecks().find((entry) => entry.name === "runs");
    expect(check?.check(world.office)).toBe(false);
  });
});

describe("the runs table", () => {
  const base: NewRun = {
    runId: RunId.parse("run_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D"),
    kind: "session",
    key: null,
    story: null,
    tier: null,
    role: "developer",
    model: "sonnet",
    startSha: null,
    branch: null,
    budgetUnit: "tokens",
    budgetLimit: 1000,
    loopCap: 0,
    reviewRoundCap: null,
    configHash: "hash-1",
    overrideKeys: null,
    runProfileId: null,
    startedAt: 0,
  };

  it("takes a session run with no key or branch, and keeps its usage under the office", () => {
    const { office } = world;
    office.immediate(() => {
      insertRun(office, base);
      office.run(
        `insert into agents (office_id, agent_id, run_id, role, model, started_at)
         values ($office_id, 'agt_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D', $run, 'developer', 'sonnet', 0)`,
        { run: base.runId },
      );
      office.run(
        `insert into usage_totals (office_id, run_id, agent_id, model, role, tier, input, updated_at)
         values ($office_id, $run, 'agt_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D', 'sonnet', 'developer', '-', 42, 0)`,
        { run: base.runId },
      );
    });
    expect(findRun(office, base.runId)).toMatchObject({ kind: "session", key: null });
    expect(
      office.get<{ n: number }>(
        "select sum(input) as n from usage_totals where office_id = $office_id",
      )?.n,
    ).toBe(42);
    // A session run is active until it ends, without a claim.
    expect(hasActiveRun(office)).toBe(true);
    // A story run needs its key, branch and start SHA.
    expect(() =>
      office.immediate(() =>
        insertRun(office, {
          ...base,
          runId: RunId.parse("run_01J9ZK5Q8W3V4X6Y7Z8A9B0C2E"),
          kind: "story",
        }),
      ),
    ).toThrow();
  });
});

function previewRun(): Promise<Awaited<ReturnType<typeof executeRead>>> {
  return executeRead(
    { registry: world.registry, offices: world.deps.offices, clock: world.t.clock },
    {
      requestId: RequestId.parse("01J9ZK5Q8W3V4X6Y7Z00009999"),
      name: "work.preview",
      args: { office: world.officeId },
    },
  );
}

async function previewed(): Promise<{ story: unknown; problem: string | null }> {
  const result = await previewRun();
  if (!result.ok) throw new Error(result.error.message);
  return result.result as { story: unknown; problem: string | null };
}

describe("work.preview and the claim's branch check (DIPO-609)", () => {
  it("shows the story it would start with the claim's refusal text as its problem", async () => {
    story("TASK-1", "Ready");
    world.branchCheck = "TASK-1 was not claimed: the branch TASK-1/x already exists locally.";
    const shown = await previewed();
    expect(shown.story).toMatchObject({ story: "TASK-1" });
    expect(shown.problem).toBe(world.branchCheck as string);
    expect(world.claims).toEqual([]);
  });

  it("shows no collision problem when the branch check passes", async () => {
    story("TASK-1", "Ready");
    expect((await previewed()).problem).not.toContain("was not claimed");
  });

  it("still answers, with a problem that says the branch could not be checked, when ls-remote fails", async () => {
    story("TASK-1", "Ready");
    world.branchCheck = new Error("git ls-remote failed");
    const shown = await previewed();
    expect(shown.story).toMatchObject({ story: "TASK-1" });
    expect(shown.problem).toContain("could not be checked on the remote");
    expect(shown.problem).toContain("git ls-remote failed");
  });
});

describe("a queued resume and a pickup never take the worker place together (DIPO-208)", () => {
  // One slot, so a pickup and a resume compete for it.
  beforeEach(() => limitTo(1));

  it("drains a resume queued inside the pickup's claim only after the pickup's run is recorded", async () => {
    story("TASK-1", "Ready");
    // Hold work.run's claim open: the pickup has passed its worker place check and not recorded its run.
    const entered = Promise.withResolvers<void>();
    const opened = Promise.withResolvers<void>();
    world.claimGate = { entered: () => entered.resolve(), open: opened.promise };
    const pickup = run();
    await entered.promise;

    // A maintainer resume queued and drained inside that window.
    const resume = storyRun(
      { dir, t: world.t, office: world.office, close: () => undefined },
      { story: "DIPO-7" },
    );
    world.office.immediate(() => waitForPlace(world.office, resume.run, START_KINDS.resume, 0));
    const drained = world.places.drain(world.officeId);
    opened.resolve();

    const result = resultOf(await pickup);
    await drained;
    world.places.close();

    expect(world.resumeStarts).toEqual([]);
    expect(result.started.map((s) => s.story)).toEqual(["TASK-1"]);
    expect(placeHolders(world.office).worker.map((r) => r.story)).toEqual(["TASK-1"]);
    expect(waitingStarts(world.office).map((s) => s.runId)).toEqual([resume.run]);
  });
});

/** Starts `work.run` and holds it in its setup, after its claim row. */
async function pickupInSetup(args: Record<string, unknown> = {}) {
  const entered = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();
  world.setupGate = { entered: () => entered.resolve(), open: opened.promise };
  const pickup = run(args);
  await entered.promise;
  return { pickup, open: () => opened.resolve() };
}

describe("a decided start holds its slot until its run row (DIPO-314, DIPO-456)", () => {
  // One slot, so a pickup and a resume compete for it.
  beforeEach(() => limitTo(1));

  it("lets the office's serialized steps run while the box is prepared", async () => {
    story("TASK-1", "Ready");
    const { pickup, open } = await pickupInSetup();
    // No step waits for the start, box and install included.
    expect(await world.places.serialized(world.officeId, async () => "ran")).toBe("ran");
    open();
    expect(resultOf(await pickup).started.map((s) => s.story)).toEqual(["TASK-1"]);
    world.places.close();
  });

  it("holds the worker place from the claim row: a resume queued meanwhile waits", async () => {
    story("TASK-1", "Ready");
    const { pickup, open } = await pickupInSetup();
    // A maintainer resume queued while the pickup prepares its box.
    const resume = storyRun(
      { dir, t: world.t, office: world.office, close: () => undefined },
      { story: "DIPO-7" },
    );
    world.office.immediate(() => waitForPlace(world.office, resume.run, START_KINDS.resume, 0));
    expect(world.places.pickupsStarting(world.officeId)).toEqual(["TASK-1"]);
    expect(
      world.places.blocked(world.officeId, {
        kind: START_KINDS.resume,
        runId: resume.run,
        since: 0,
      }),
    ).toBe(fullText(1, "TASK-1"));
    // A drain inside the window starts nothing.
    expect(await world.places.drain(world.officeId)).toBe(0);
    expect(world.resumeStarts).toEqual([]);

    open();
    const result = resultOf(await pickup);
    expect(result.started.map((s) => s.story)).toEqual(["TASK-1"]);
    expect(world.places.pickupsStarting(world.officeId)).toEqual([]);
    // The pickup's run holds the place now; the resume still waits.
    expect(placeHolders(world.office).worker.map((r) => r.story)).toEqual(["TASK-1"]);
    await world.places.idle();
    expect(world.resumeStarts).toEqual([]);
    world.places.close();
  });

  it("frees the worker place when the start fails after its claim row, so a queued resume starts", async () => {
    story("TASK-1", "Ready");
    const { pickup, open } = await pickupInSetup();
    const resume = storyRun(
      { dir, t: world.t, office: world.office, close: () => undefined },
      { story: "DIPO-7" },
    );
    world.office.immediate(() => waitForPlace(world.office, resume.run, START_KINDS.resume, 0));
    expect(await world.places.drain(world.officeId)).toBe(0);
    world.setupFails = true;
    open();
    // The answer said it starts; the failure after it is a notice (DIPO-456).
    expect(resultOf(await pickup).started.map((s) => s.story)).toEqual(["TASK-1"]);
    expect(aborted()).toEqual([
      "TASK-1 did not start after all: it failed its pickup check on the base and goes back to Refined. It stays as it is on the base; `dipo run TASK-1` tries again.",
    ]);
    expect(world.places.pickupsStarting(world.officeId)).toEqual([]);
    // The release drained the office: the resume took the place.
    await world.places.idle();
    expect(world.resumeStarts).toEqual(["DIPO-7"]);
    world.places.close();
  });

  it("never lets a second pickup take the same story or the place while the first one starts", async () => {
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    const { pickup, open } = await pickupInSetup({ stories: ["TASK-1"] });
    world.setupGate = null;
    // A second work.run of the office goes on beside the first, whose claim row and slot hold:
    // the same story's live claim stops it, and another story finds the one slot taken.
    const result = resultOf(await decide({ stories: ["TASK-1", "TASK-2"] }));
    expect(result.started).toEqual([]);
    expect(result.skipped.map((s) => [s.story, s.reason, s.detail])).toEqual([
      ["TASK-1", "notRunnable", undefined],
      ["TASK-2", "capacity", [fullText(1, "TASK-1")]],
    ]);
    open();
    expect(resultOf(await pickup).started.map((s) => s.story)).toEqual(["TASK-1"]);
    expect(world.claims.map((c) => c.story)).toEqual(["TASK-1"]);
    world.places.close();
  });

  it("ends a start whose index pass's CLI call never ends with a notice and frees its slot", async () => {
    story("TASK-1", "Ready");
    const hang = hangingSpawn();
    world.indexStories = () =>
      runBacklog({ spawn: hang.spawn, clock: world.t.clock, env: {} }, "/nowhere", ["--version"]);
    const reply = run();
    await waitUntil(() => hang.children.length > 0);
    world.t.clock.advance(CALL_DEADLINE_MS + KILL_GRACE_MS);
    expect(resultOf(await reply).started.map((s) => s.story)).toEqual(["TASK-1"]);
    const notices = aborted();
    expect(notices).toHaveLength(1);
    expect(notices[0]).toStartWith(
      "TASK-1 did not start after all: dipo could not index the office's stories:",
    );
    expect(notices[0]).toContain("did not finish within its deadline of 60 s");
    expect(hang.children[0]?.groupSignals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(world.claims).toEqual([]);
    expect(world.places.pickupsStarting(world.officeId)).toEqual([]);
    world.places.close();
  });

  it("makes work.preview see the worker place a starting pickup holds", async () => {
    story("TASK-1", "Ready");
    const release = world.places.reservePickup(world.officeId, "run_x" as RunId, "TASK-9");
    const held = await previewRun();
    if (!held.ok) throw new Error(held.error.message);
    const result = held.result as { story: unknown; skipped: { story: string; reason: string }[] };
    expect(result.story).toBeNull();
    expect(result.skipped).toEqual([
      expect.objectContaining({ story: "TASK-1", reason: "capacity" }),
    ]);
    release();
    await world.places.idle();
    world.places.close();
  });

  it("holds the place for a pickup of another path into the places, then frees it when that start fails", async () => {
    const release = world.places.reservePickup(world.officeId, "run_x" as RunId, "TASK-9");
    story("TASK-1", "Ready");
    // A pickup that starts meanwhile sees the place taken.
    const held = resultOf(await run());
    expect(held.skipped.map((s) => s.reason)).toEqual(["capacity"]);
    release();
    release();
    expect(world.places.pickupsStarting(world.officeId)).toEqual([]);
    const freed = resultOf(await run());
    expect(freed.started.map((s) => s.story)).toEqual(["TASK-1"]);
    await world.places.idle();
    world.places.close();
  });
});

describe("several stories at once, up to caps.parallelRuns (0002)", () => {
  it("starts a second story while one runs, and skips a third at the limit naming the limit", async () => {
    limitTo(2);
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    story("TASK-3", "Ready");
    expect(resultOf(await run({ stories: ["TASK-1"] })).started.map((s) => s.story)).toEqual([
      "TASK-1",
    ]);
    expect(resultOf(await run({ stories: ["TASK-2"] })).started.map((s) => s.story)).toEqual([
      "TASK-2",
    ]);
    expect(placeHolders(world.office).worker.map((r) => r.story)).toEqual(["TASK-1", "TASK-2"]);
    const full = resultOf(await run({ stories: ["TASK-3"] }));
    expect(full.started).toEqual([]);
    expect(full.skipped).toEqual([
      {
        story: "TASK-3",
        key: world.keys.get("TASK-3") as string,
        reason: "capacity",
        detail: [fullText(2, "TASK-1, TASK-2")],
      },
    ]);
    expect(world.claims.map((c) => c.story)).toEqual(["TASK-1", "TASK-2"]);
    world.places.close();
  });

  it("starts a story while another one still prepares its box", async () => {
    limitTo(2);
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    const { pickup, open } = await pickupInSetup({ stories: ["TASK-1"] });
    world.setupGate = null;
    const second = resultOf(await decide({ stories: ["TASK-2"] }));
    expect(second.started.map((s) => s.story)).toEqual(["TASK-2"]);
    open();
    expect(resultOf(await pickup).started.map((s) => s.story)).toEqual(["TASK-1"]);
    world.places.close();
  });

  it("starts each named story while a slot is free", async () => {
    for (const id of ["TASK-1", "TASK-2", "TASK-3", "TASK-4"]) story(id, "Ready");
    const result = resultOf(await run({ stories: ["TASK-1", "TASK-2", "TASK-3", "TASK-4"] }));
    expect(result.started.map((s) => s.story)).toEqual(["TASK-1", "TASK-2", "TASK-3"]);
    expect(result.skipped.map((s) => [s.story, s.reason, s.detail])).toEqual([
      ["TASK-4", "capacity", [fullText(3, "TASK-1, TASK-2, TASK-3")]],
    ]);
    world.places.close();
  });

  it("counts a waiting fix round against the limit, ahead of a new story", async () => {
    limitTo(2);
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    expect(resultOf(await run({ stories: ["TASK-1"] })).started).toHaveLength(1);
    const fix = storyRun(
      { dir, t: world.t, office: world.office, close: () => undefined },
      { story: "DIPO-7" },
    );
    world.office.immediate(() => waitForPlace(world.office, fix.run, START_KINDS.fix, 0));
    const held = resultOf(await run({ stories: ["TASK-2"] }));
    expect(held.skipped.map((s) => [s.reason, s.detail])).toEqual([
      [
        "capacity",
        [
          "the office runs at most 2 stories at once (caps.parallelRuns in .dipo/office.yaml); running: TASK-1; waiting first: DIPO-7",
        ],
      ],
    ]);
    world.places.close();
  });
});

/** A story run parked `worker-failed`, ended (DIPO-229). */
function parkedRun(id: string): { run: RunId; key: StoryKey; story: string } {
  const started = storyRun(
    { dir, t: world.t, office: world.office, close: () => undefined },
    { story: id },
  );
  const { office, t } = world;
  addAgent({ dir, t, office, close: () => undefined }, started.run, "developer", false);
  const at = t.clock.now();
  office.immediate(() => {
    insertPark(office, {
      key: started.key,
      story: id,
      runId: started.run,
      reason: "worker-failed",
      detail: "x",
      at,
    });
    endRun(office, started.run, at, "parked");
  });
  return { run: started.run, key: started.key, story: id };
}

/** The park resumption; a resume's session start counts into `sessions` (DIPO-229). */
function resumption(sessions: { count: number }): Resumption {
  const ender = { isTracked: () => false } as unknown as RunEnder;
  return createRunOutcomes(
    {
      stories: backlogLayout,
      clock: world.t.clock,
      offices: { get: () => world.office },
      steering: { send: async () => ({ ok: true }) },
      encode,
      worker: { id: "claude-cli", result: () => ({ outcome: "done" }) as never },
      ender: () => ender,
      resumer: {
        next: async () => {
          sessions.count += 1;
          return { kind: "started", agent: "agt_x" as never };
        },
      },
      caps: () => ({ budgetTokens: 1_000_000, maxTurns: 100, maxMinutes: 60 }),
      // The lift takes a macrotask, as a real commit and push do: no wait may count ticks past it.
      unpark: {
        lift: async () => {
          await Bun.sleep(1);
          return { commit: null, pushed: true, pushError: null };
        },
      },
    },
    { places: () => world.places },
  ).resumption;
}

/** `work.resume` of the parked story; `started`, and `queued` when it waits for its place. */
async function answer(
  of: Resumption,
  parked: { run: RunId; key: StoryKey; story: string },
): Promise<{ kind: "started"; queued?: true }> {
  const reply = await of.resumeCommand(
    {
      office: world.office,
      clock: world.t.clock,
      ids: world.t.ids,
      requestId: "req_resume",
      origin: "cli",
      confirmed: false,
      now: world.t.clock.now(),
      stories: { get: () => ({ story: parked.story, key: parked.key }) },
      commit: () => {},
    } as never,
    { story: StoryId.parse(parked.story) },
  );
  return reply.result.queued === true ? { kind: "started", queued: true } : { kind: "started" };
}

function noticeCodes(): string[] {
  return entries()
    .filter((e) => e.type === "engine.notice")
    .map((e) => (e.delta as { code?: string }).code ?? "");
}

/** Polls a condition, a millisecond apart, so every pending step can run first (2 s at most). */
async function waitUntil(condition: () => boolean): Promise<void> {
  for (let poll = 0; poll < 2_000 && !condition(); poll += 1) await Bun.sleep(1);
  if (!condition()) throw new Error("the awaited condition was never reached");
}

/**
 * Holds work.run's claim open until the answer has reached its worker place step, then lets the
 * pickup go on. The answer reaches that step after its intent row and the park lift, however many
 * steps those take: it asks the places for a serialized step (DIPO-229), or, without one, checks
 * the place at once. Either call ends the wait, so the claim opens only once the answer's place
 * check is queued behind the pickup or already done.
 */
async function pickupWithAnswerInClaim(
  of: Resumption,
  parked: { run: RunId; key: StoryKey; story: string },
) {
  const entered = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();
  world.claimGate = { entered: () => entered.resolve(), open: opened.promise };
  const pickup = run();
  await entered.promise;
  // The pickup's own serialized step is already running, so every call from here is the answer's.
  const serialized = spyOn(world.places, "serialized");
  const blocked = spyOn(world.places, "blocked");
  const reply = answer(of, parked);
  try {
    await waitUntil(() => serialized.mock.calls.length > 0 || blocked.mock.calls.length > 0);
  } finally {
    serialized.mockRestore();
    blocked.mockRestore();
  }
  opened.resolve();
  return { pickup, reply };
}

describe("a park resume and a pickup never take the worker place together (DIPO-229)", () => {
  // One slot, so a pickup and a resume compete for it.
  beforeEach(() => limitTo(1));

  it("holds a park answer inside work.run's claim window: the pickup takes the worker place and the resume waits", async () => {
    story("TASK-1", "Ready");
    const parked = parkedRun("DIPO-7");
    const sessions = { count: 0 };
    const { pickup, reply } = await pickupWithAnswerInClaim(resumption(sessions), parked);

    const result = resultOf(await pickup);
    expect(await reply).toEqual({ kind: "started", queued: true });
    await world.places.drain(world.officeId);
    world.places.close();

    expect(sessions.count).toBe(0);
    expect(world.resumeStarts).toEqual([]);
    expect(result.started.map((s) => s.story)).toEqual(["TASK-1"]);
    expect(placeHolders(world.office).worker.map((r) => r.story)).toEqual(["TASK-1"]);
    expect(waitingStarts(world.office).map((s) => s.runId)).toEqual([parked.run]);
    expect(noticeCodes()).toContain(PLACE_NOTICES.queued);
  });

  it("skips a pickup for the worker place when the park resume went first", async () => {
    story("TASK-1", "Ready");
    const parked = parkedRun("DIPO-7");
    const sessions = { count: 0 };
    const resuming = resumption(sessions);
    expect(await answer(resuming, parked)).toEqual({ kind: "started" });
    await resuming.idle();

    const result = resultOf(await run());
    world.places.close();

    expect(sessions.count).toBe(1);
    expect(result.started).toEqual([]);
    expect(result.skipped.map((s) => [s.story, s.reason])).toEqual([["TASK-1", "capacity"]]);
  });

  it("starts a queued park resume from a drain without waiting on the office's serialized steps", async () => {
    story("TASK-1", "Ready");
    const parked = parkedRun("DIPO-7");
    const sessions = { count: 0 };
    const resuming = resumption(sessions);
    const { pickup, reply } = await pickupWithAnswerInClaim(resuming, parked);
    const result = resultOf(await pickup);
    expect(await reply).toEqual({ kind: "started", queued: true });

    // The pickup ends, so the worker place frees; the drain starts the queued resume through startQueued.
    world.queuedStart = (officeId, started) => resuming.startQueued(officeId, started);
    expect(result.started).toHaveLength(1);
    endRun(world.office, RunId.parse(result.started[0]?.run ?? ""), world.t.clock.now(), "done");
    await world.places.drain(world.officeId);
    await resuming.idle();
    world.places.close();

    expect(sessions.count).toBe(1);
    expect(waitingStarts(world.office)).toEqual([]);
  });
});

describe("work.run answers at its decision (DIPO-456)", () => {
  it("answers with started and skipped stories and their reasons while the claim, push and box are still under way, and the run then shows phase setup", async () => {
    limitTo(2);
    story("TASK-1", "Ready");
    story("TASK-2", "Ready", {
      dependencies: [{ id: "TASK-9", state: "resolved", status: "In Progress" }],
    });
    story("TASK-3", "Refined");
    const entered = Promise.withResolvers<void>();
    const opened = Promise.withResolvers<void>();
    world.claimGate = { entered: () => entered.resolve(), open: opened.promise };
    const reply = await decide({ stories: ["TASK-1", "TASK-2", "TASK-3"] });
    const result = resultOf(reply);
    expect(result.started.map((s) => s.story)).toEqual(["TASK-1"]);
    expect(result.skipped.map((s) => [s.story, s.reason])).toEqual([
      ["TASK-2", "dependency"],
      ["TASK-3", "notReady"],
    ]);
    // The started story holds its slot from the answer; its claim runs after it.
    expect(world.places.pickupsStarting(world.officeId)).toEqual(["TASK-1"]);
    await entered.promise;
    expect(countRows(world.office, "runs")).toBe(0);
    // Shown in setup from the decision, before any run row.
    expect(
      entries()
        .filter((entry) => entry.type === "work.phase")
        .map((entry) => (entry.delta as { phase: string }).phase),
    ).toEqual(["setup"]);
    opened.resolve();
    await world.workRun.settled();
    const runId = RunId.parse(result.started[0]?.run);
    expect(findRun(world.office, runId)).toMatchObject({ story: "TASK-1", endedAt: null });
    expect(
      entries()
        .filter((entry) => entry.type === "work.phase")
        .map((entry) => (entry.delta as { phase: string }).phase),
    ).toEqual(["setup", "setup"]);
    expect(world.places.pickupsStarting(world.officeId)).toEqual([]);
    world.places.close();
  });

  it("does not claim a story the fresh base no longer lets start, and names it and why in a notice", async () => {
    limitTo(2);
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    // The base as last read says both are Ready; the fetch before the claim brings TASK-1 Done
    // (merged elsewhere) and a dependency of TASK-2 that is not Done.
    world.fetched = () => {
      world.tasks.splice(
        0,
        2,
        task("TASK-1", "Done"),
        task("TASK-2", "Ready", {
          dependencies: [{ id: "TASK-9", state: "resolved", status: "In Progress" }],
        }),
      );
    };
    const result = resultOf(await run({ stories: ["TASK-1", "TASK-2"] }));
    expect(result.started.map((s) => s.story)).toEqual(["TASK-1", "TASK-2"]);
    expect(world.claims).toEqual([]);
    expect(countRows(world.office, "runs")).toBe(0);
    expect(aborted().toSorted()).toEqual([
      "TASK-1 did not start after all: it can no longer start (not on the base, Done or merged, claimed, or a backlog change for it is pending). It stays as it is on the base; `dipo run TASK-1` tries again.",
      "TASK-2 did not start after all: a dependency is no longer Done on the base. It stays as it is on the base; `dipo run TASK-2` tries again.",
    ]);
    // Their slots are free again.
    expect(world.places.pickupsStarting(world.officeId)).toEqual([]);
    world.places.close();
  });

  it("does not claim a started story when the fetch before its claim fails, and says so", async () => {
    story("TASK-1", "Ready");
    world.fetchError = new GitError("git.fetchFailed", "Fetching origin failed (offline).", true);
    const result = resultOf(await run());
    expect(result.started.map((s) => s.story)).toEqual(["TASK-1"]);
    expect(world.claims).toEqual([]);
    expect(aborted()).toEqual([
      "TASK-1 did not start after all: the fetch of the base failed: Fetching origin failed (offline). It stays as it is on the base; `dipo run TASK-1` tries again.",
    ]);
  });

  it("answers a full office's capacity skip without a fetch, named or not", async () => {
    limitTo(1);
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    let fetches = 0;
    world.fetched = () => {
      fetches += 1;
    };
    expect(resultOf(await run({ stories: ["TASK-1"] })).started).toHaveLength(1);
    // The start fetched once, before its claim.
    expect(fetches).toBe(1);
    const named = resultOf(await run({ stories: ["TASK-2"] }));
    expect(named.skipped).toEqual([
      {
        story: "TASK-2",
        key: world.keys.get("TASK-2") as string,
        reason: "capacity",
        detail: [fullText(1, "TASK-1")],
      },
    ]);
    const next = resultOf(await run());
    expect(next.skipped.map((s) => [s.story, s.reason])).toEqual([
      ["TASK-1", "notRunnable"],
      ["TASK-2", "capacity"],
    ]);
    expect(fetches).toBe(1);
    world.places.close();
  });

  it("refuses while the base it decides from has not been read yet, and reads it", async () => {
    story("TASK-1", "Ready");
    const refusal = await send();
    expect(!refusal.ok && refusal.error).toMatchObject({
      code: "run.refused",
      details: { check: "base" },
    });
    await world.workRun.settled();
    expect(resultOf(await send()).started.map((s) => s.story)).toEqual(["TASK-1"]);
    await world.workRun.settled();
  });

  it("a confirm of a story the base it decided from lacks answers with why, and reads the base again (DIPO-613)", async () => {
    // The offer came from the index's newer read; the decision's snapshot was read before it.
    world.baseSha = "a".repeat(40);
    await world.workRun.refreshBase(world.officeId);
    world.baseSha = "b".repeat(40);
    story("TASK-1", "Ready");
    const stale = resultOf(await send({ stories: ["TASK-1"] }));
    expect(stale.started).toEqual([]);
    expect(stale.skipped).toMatchObject([
      {
        story: "TASK-1",
        reason: "notRunnable",
        detail: [expect.stringContaining("not on the base"), BASE_BEHIND],
      },
    ]);
    // The base read again after it: the same confirm starts the story.
    await world.workRun.settled();
    const again = resultOf(await send({ stories: ["TASK-1"] }));
    expect(again.started.map((s) => s.story)).toEqual(["TASK-1"]);
    await world.workRun.settled();
  });

  it("a confirm waits for the pass that follows a fetch, then decides from the moved base (DIPO-623)", async () => {
    world.baseSha = "a".repeat(40);
    await world.workRun.refreshBase(world.officeId);
    // A fetch moved the base and its pass is under way; the story is Ready on the new base, which
    // the snapshot the confirm would decide from does not know yet.
    world.baseSha = "b".repeat(40);
    story("TASK-1", "Ready");
    const pass = Promise.withResolvers<void>();
    world.followed = pass.promise;
    let answered = false;
    const confirm = send({ stories: ["TASK-1"] }).then((reply) => {
      answered = true;
      return reply;
    });
    await Bun.sleep(20);
    expect(answered).toBe(false);
    pass.resolve();
    const confirmed = resultOf(await confirm);
    // Without the wait this confirm skips: the story is not on the base it decided from.
    expect(confirmed.skipped).toEqual([]);
    expect(confirmed.started.map((s) => s.story)).toEqual(["TASK-1"]);
    await world.workRun.settled();
    // With no pass under way nothing waits and nothing is read.
    world.followed = null;
    await world.workRun.followedBase(world.officeId);
  });

  it("is registered as a command that answers at once, not a waiting one", () => {
    expect(world.registry.command("work.run")).toMatchObject({ level: "office", waits: false });
  });
});

/** The story index's mirror of the base as the world holds it, so story views read a lifecycle. */
function mirror(): void {
  const w = world;
  w.office.immediate(() => {
    w.office.run("delete from backlog_mirror where office_id = $office_id");
    for (const x of w.tasks) {
      w.office.run(
        `insert into backlog_mirror (office_id, key, content_hash, kind, status, title, labels,
           read_at, source)
         values ($office_id, $key, 'h', 'task', $status, $title, '[]', $at, 'base')`,
        {
          key: w.keys.get(x.id) as string,
          status: x.status,
          title: x.title,
          at: w.t.clock.now(),
        },
      );
    }
  });
}

/** The notices of the office with `code`, in order. */
function noticesOf(code: string): string[] {
  return world.office
    .all<{ text: string }>(
      `select json_extract(delta, '$.text') as text from change_log
        where office_id = $office_id and type = 'engine.notice'
          and json_extract(delta, '$.code') = $code order by seq`,
      { code },
    )
    .map((row) => row.text);
}

/** Holds the claim open: `entered` resolves as it starts, `open` lets it go on. */
function holdClaim(): { entered: Promise<void>; open: () => void } {
  const entered = Promise.withResolvers<void>();
  const opened = Promise.withResolvers<void>();
  world.claimGate = { entered: () => entered.resolve(), open: opened.promise };
  return { entered: entered.promise, open: () => opened.resolve() };
}

describe("a decided start shows from its decision (DIPO-456)", () => {
  it("shows the story in setup in the overview and out of Ready in the queue until its run row replaces it", async () => {
    story("TASK-1", "Ready");
    mirror();
    const held = holdClaim();
    const result = resultOf(await decide({ stories: ["TASK-1"] }));
    const runId = result.started[0]?.run as string;
    await held.entered;
    expect(countRows(world.office, "runs")).toBe(0);
    // The overview's work: the start in setup, under its run id.
    expect(activeWorkViews(world.office).map((view) => [view.work.run, view.phase])).toEqual([
      [runId, "setup"],
    ]);
    // The queue: no longer Ready, but running, naming who will work on it.
    const view = activeStoryViews(world.office).find((one) => one.story === "TASK-1");
    expect(view).toMatchObject({ lifecycle: "Ready", column: "running", work: { run: runId } });
    // The stream said so at the decision: the reply's cursor covers both entries.
    const decided = entries().slice(0, 2);
    expect(decided.map((entry) => entry.type)).toEqual(["work.phase", "story.state"]);
    expect(decided[1]?.view).toMatchObject({ column: "running", work: { run: runId } });
    held.open();
    await world.workRun.settled();
    // The run row replaced the start: one work view, the run's own.
    expect(countRows(world.office, "run_starts")).toBe(0);
    expect(activeWorkViews(world.office).map((one) => String(one.work.run))).toEqual([runId]);
    world.places.close();
  });

  it("answers a second run of a story that is starting with starting, not a bare notRunnable", async () => {
    limitTo(2);
    story("TASK-1", "Ready");
    const held = holdClaim();
    expect(resultOf(await decide({ stories: ["TASK-1"] })).started).toHaveLength(1);
    await held.entered;
    const again = resultOf(await decide({ stories: ["TASK-1"] }));
    expect(again.started).toEqual([]);
    expect(again.skipped.map((one) => [one.story, one.reason])).toEqual([["TASK-1", "starting"]]);
    held.open();
    await world.workRun.settled();
    world.places.close();
  });

  it("clears the start with its notice when it does not start: Ready again in the queue, nothing in setup", async () => {
    story("TASK-1", "Ready");
    mirror();
    world.fetchError = new GitError("git.fetchFailed", "Fetching origin failed (offline).", true);
    const result = resultOf(await run({ stories: ["TASK-1"] }));
    expect(result.started).toHaveLength(1);
    expect(countRows(world.office, "run_starts")).toBe(0);
    expect(activeWorkViews(world.office)).toEqual([]);
    expect(activeStoryViews(world.office).find((one) => one.story === "TASK-1")).toMatchObject({
      column: "ready",
    });
    // The stream: a story.state with the view that names no run, then the notice.
    const log = entries();
    expect(log.slice(-2).map((entry) => entry.type)).toEqual(["story.state", "engine.notice"]);
    expect(log.at(-2)?.view).not.toHaveProperty("work");
    expect(aborted()).toHaveLength(1);
  });

  it("clears every start a daemon restart cut short when the office loads", async () => {
    story("TASK-1", "Ready");
    const held = holdClaim();
    await decide({ stories: ["TASK-1"] });
    await held.entered;
    expect(countRows(world.office, "run_starts")).toBe(1);
    const step = world.registry.loadSteps().find((one) => one.name === "run/base");
    await step?.run({ officeId: world.officeId, office: world.office } as never);
    expect(countRows(world.office, "run_starts")).toBe(0);
    held.open();
    await world.workRun.settled();
    world.places.close();
  });
});

describe("a pickup check failed on the base as read is checked again on the fresh base (DIPO-456)", () => {
  it("moves the story to Refined only after the fetch, when it still fails there", async () => {
    const key = story("TASK-1", "Ready");
    world.gate = () => failedR15("TASK-1");
    let fetchesAtMove = -1;
    world.lane.journaled.push = (...ops) => {
      fetchesAtMove = world.fetches;
      return Array.prototype.push.apply(world.lane.journaled, ops);
    };
    const result = resultOf(await run());
    expect(result.skipped).toEqual([{ story: "TASK-1", key, reason: "pickupCheckFailed" }]);
    // The move to Refined came after the fetch of the fresh base.
    expect(fetchesAtMove).toBe(1);
    expect(world.lane.journaled).toHaveLength(1);
  });

  it("keeps the story Ready with a notice when it passes on the fresh base", async () => {
    const key = story("TASK-1", "Ready");
    world.gate = () => failedR15("TASK-1");
    world.fetched = () => {
      world.gate = (_key, mode) => passed(mode);
    };
    const result = resultOf(await run());
    expect(result.skipped).toEqual([{ story: "TASK-1", key, reason: "pickupCheckFailed" }]);
    expect(world.lane.journaled).toEqual([]);
    expect(noticesOf("run.checkedAgain")).toEqual([
      "TASK-1 was not started: it failed its pickup check on the base as last read, but passes it on the fresh base, so it stays Ready; `dipo run TASK-1` starts it.",
    ]);
  });

  it("moves nothing and says why when the fetch fails", async () => {
    story("TASK-1", "Ready");
    world.gate = () => failedR15("TASK-1");
    world.fetchError = new GitError("git.fetchFailed", "Fetching origin failed (offline).", true);
    resultOf(await run());
    expect(world.lane.journaled).toEqual([]);
    expect(noticesOf("run.checkedAgain")).toEqual([
      "TASK-1 was not started: it failed its pickup check on the base as last read, and the fetch of the base failed: Fetching origin failed (offline), so it was not checked again and stays Ready.",
    ]);
  });

  it("checks a contract over prompt.contractMax again on the fresh base before it moves the story", async () => {
    story("TASK-1", "Ready");
    world.config = { ...OFFICE_DEFAULTS, prompt: { ...OFFICE_DEFAULTS.prompt, contractMax: 10 } };
    // The fresh base holds a story that fits once the limit is the default again.
    world.fetched = () => {
      world.config = OFFICE_DEFAULTS;
    };
    resultOf(await run());
    expect(world.fetches).toBe(1);
    expect(world.lane.journaled).toEqual([]);
    expect(noticesOf("run.checkedAgain")).toHaveLength(1);
  });
});

describe("a start after the answer and the daemon's drain (DIPO-456)", () => {
  it("counts a start in flight as pending work, so a drain waits for it", async () => {
    story("TASK-1", "Ready");
    const held = holdClaim();
    await decide({ stories: ["TASK-1"] });
    await held.entered;
    expect(world.lifecycle.inFlight).toBe(1);
    let idle = false;
    void world.lifecycle.idle().then(() => {
      idle = true;
    });
    await Promise.resolve();
    expect(idle).toBe(false);
    held.open();
    await world.workRun.settled();
    await Promise.resolve();
    expect(idle).toBe(true);
    expect(world.lifecycle.inFlight).toBe(0);
    world.places.close();
  });

  it("starts nothing while the daemon drains: the slot and the start go, with a notice", async () => {
    story("TASK-1", "Ready");
    await world.workRun.refreshBase(world.officeId);
    world.lifecycle.transition("draining", "test");
    const result = resultOf(await send({ stories: ["TASK-1"] }));
    await world.workRun.settled();
    expect(result.started).toHaveLength(1);
    expect(world.claims).toEqual([]);
    expect(world.fetches).toBe(0);
    expect(countRows(world.office, "run_starts")).toBe(0);
    expect(world.places.pickupsStarting(world.officeId)).toEqual([]);
    expect(aborted()).toEqual([
      "TASK-1 did not start after all: the daemon is draining, so it starts nothing new. It stays as it is on the base; `dipo run TASK-1` tries again.",
    ]);
    world.places.close();
  });
});

describe("the base a run decides from (DIPO-456)", () => {
  it("does not read the base again at every change while a gate could not be evaluated", async () => {
    story("TASK-1", "Ready");
    world.configErrors = [{ message: "tiers.S.loops must be an integer" }];
    let reads = 0;
    await world.workRun.refreshBase(world.officeId);
    const counting = world.gate;
    world.gate = (key, mode) => {
      reads += 1;
      return counting(key, mode);
    };
    // The snapshot holds no gate while the configuration blocks runs; a change reads nothing.
    world.workRun.baseChanged(world.officeId);
    world.workRun.baseChanged(world.officeId);
    await world.workRun.settled();
    expect(reads).toBe(0);
    world.configErrors = [];
  });
});

/** The precheck of the named story, from the base as read first. */
async function precheck(id: string): Promise<string | null> {
  await world.workRun.refreshBase(world.officeId);
  const key = world.keys.get(id) as StoryKey;
  return world.workRun.precheck(world.office, { story: StoryId.parse(id), key });
}

describe("the precheck a run card and work.run share (DIPO-595, 0026)", () => {
  it("says null for a story the run would start, and the skip it would answer with otherwise", async () => {
    story("TASK-1", "Ready");
    story("TASK-2", "Refined");
    story("TASK-3", "Parked");
    story("TASK-4", "Done");
    story("TASK-5", "Ready", {
      dependencies: [{ id: "TASK-2", state: "resolved", status: "Refined" }],
    });
    expect(await precheck("TASK-1")).toBeNull();
    const asked = await Promise.all(["TASK-2", "TASK-3", "TASK-4", "TASK-5"].map(precheck));
    expect(asked.map((text) => /\((\w+)\)/.exec(text ?? "")?.[1])).toEqual([
      "notReady",
      "parked",
      "notRunnable",
      "dependency",
    ]);
    expect(asked[0]).toContain("it would be skipped");
    expect(asked[0]).toContain("not Ready on the base");
    // The run skips each for the same reason, and starts nothing for them.
    const result = resultOf(await run({ stories: ["TASK-2", "TASK-3", "TASK-4", "TASK-5"] }));
    expect(result.skipped.map((s) => s.reason)).toEqual([
      "notReady",
      "parked",
      "notRunnable",
      "dependency",
    ]);
    expect(world.claims).toEqual([]);
  });

  it("says the office is full when no slot is free, as the run's capacity skip does", async () => {
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    limitTo(1);
    expect(resultOf(await run({ stories: ["TASK-1"] })).started).toHaveLength(1);
    const asked = await precheck("TASK-2");
    expect(asked).toContain("(capacity)");
    expect(asked).toContain(fullText(1, "TASK-1"));
    const result = resultOf(await run({ stories: ["TASK-2"] }));
    expect(result.skipped.map((s) => [s.reason, s.detail])).toEqual([
      ["capacity", [fullText(1, "TASK-1")]],
    ]);
  });

  it("gives the refusal text the command gives while the office refuses every run", async () => {
    story("TASK-1", "Ready");
    world.verify =
      "Verify is unresolved: the office has no run profile yet. Run `dipo office rescan`.";
    expect(await precheck("TASK-1")).toBe(world.verify);
    expect(await codeOf({ stories: ["TASK-1"] })).toMatchObject({ message: world.verify });
    world.verify = null;
    world.configErrors = [{ message: "tiers.S.loops must be an integer" }];
    const asked = await precheck("TASK-1");
    expect(asked).toContain("tiers.S.loops must be an integer");
    expect(await codeOf({ stories: ["TASK-1"] })).toMatchObject({ message: asked });
    world.configErrors = [];
    expect(world.claims).toEqual([]);
    expect(await precheck("TASK-1")).toBeNull();
  });
});

/** `WorkRun.startFix` of the named story, in a request of dipo's own with origin chat (0026). */
async function startFix(id: string, as?: PlaceStart) {
  await world.workRun.refreshBase(world.officeId);
  const key = world.keys.get(id) as StoryKey;
  const candidate = { story: StoryId.parse(id), key };
  const result = world.office.immediate(() =>
    world.workRun.startFix(
      {
        office: world.office,
        clock: world.t.clock,
        ids: world.t.ids,
        requestId: RequestId.parse("01J9ZK5Q8W3V4X6Y7Z00000099"),
        origin: "chat",
        now: world.t.clock.now(),
        stories: new Map([[key, candidate]]),
        emit: () => {},
      },
      candidate,
      as ?? { kind: START_KINDS.chatFix, runId: null, since: 0, story: id },
    ),
  );
  await world.workRun.settled();
  return result;
}

describe("the start of a chat's confirmed fix (DIPO-598, 0026)", () => {
  it("starts a Ready story as dipo run would, even when its own wait is the only one ahead", async () => {
    story("TASK-1", "Ready");
    limitTo(1);
    expect(await startFix("TASK-1")).toEqual({ started: true });
    expect(world.claims).toHaveLength(1);
    expect(world.claims[0]?.story).toBe("TASK-1");
  });

  it("refuses by the pickup check without moving the story to Refined: it stays Ready", async () => {
    story("TASK-1", "Refined");
    const refusal = await startFix("TASK-1");
    expect(refusal).toMatchObject({ refused: expect.stringContaining("notReady") });
    expect(world.claims).toEqual([]);
    expect(world.lane.journaled).toEqual([]);
  });

  it("waits, and refuses nothing, when every slot is taken", async () => {
    story("TASK-1", "Ready");
    story("TASK-2", "Ready");
    limitTo(1);
    expect(resultOf(await run({ stories: ["TASK-1"] })).started).toHaveLength(1);
    expect(await startFix("TASK-2")).toMatchObject({ later: expect.stringContaining("at most 1") });
    expect(world.claims).toHaveLength(1);
  });
});
