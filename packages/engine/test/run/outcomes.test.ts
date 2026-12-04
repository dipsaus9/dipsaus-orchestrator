// Worker outcomes (DIPO-51), fast and local: one test per 0017 scenario of the story, on the run
// control harness of control.test.ts (a migrated state database with one claimed story run, the
// real DIPO-45 ingestion of committed Claude recordings with run control as its hooks), with
// worker outcomes wired in and the run's next session stubbed. Every run that ends writes its
// `run_outcomes` row through `endRun`.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  KNOWN_PARK_REASONS,
  type OfficeId,
  RunId,
  StoryId,
  type WorkRef,
} from "@dipsaus-orchestrator/contract";
import {
  type FakeProcess,
  fakeSpawn,
  ManualClock,
  readRecording,
} from "@dipsaus-orchestrator/testkit";

import {
  BOX_PLACEHOLDER_API_KEY,
  CAP_REFUSAL,
  type ListenHttp,
  type ProxyHandler,
  startModelProxy,
} from "../../src/box/model-proxy";
import { proxiedUsageLedger } from "../../src/records/proxied-usage";
import { fakeContainer } from "../box/fake-container";
import { HOST_LAUNCH_DEADLINE_MS } from "../../src/run/hosts";
import { appendEntries } from "../../src/changelog/log";
import { OFFICE_DEFAULTS } from "../../src/config";
import { type IngestAdapter, Ingestor } from "../../src/ingest/ingestor";
import {
  type BranchPark,
  CAP_TICK_MS,
  INTENT_TAGS,
  intentTag,
  type LiftedPark,
  type NextSessionOutcome,
  type NextSessionRequest,
  PLAN_LIMIT_RESUME_AFTER_MS,
  type PlanLimitPause,
  planLimitEnding,
  planLimitPause,
  reportFeedbackText,
  type RunEnding,
  RunControl,
  RunOutcomes,
  StartsPaused,
} from "../../src/run";
import {
  endRun,
  findRun,
  insertRun,
  recordIntent,
  runIntents,
  runOutcome,
  runSteps,
} from "../../src/records";
import { sendFeedback } from "../../src/run/feedback";
import { intentPark, parkIntentDetail } from "../../src/run/outcome-types";
import { recordAgent } from "../../src/records/agents";
import { recordProxyRefusal } from "../../src/records/proxy-refusals";
import { recordWorkerHost } from "../../src/records/worker-hosts";
import { addStory } from "../../src/records/story-keys";
import { claudeCliAdapter } from "../../src/workers/claude-cli/adapter";
import { encode } from "../../src/workers/claude-cli/encode";
import {
  type ClaudeParseState,
  initialState,
  interpret,
} from "../../src/workers/claude-cli/interpret";
import { result as claudeResult } from "../../src/workers/claude-cli/result";
import { AdapterPauses, type LaunchCheckFailure } from "../../src/run/starts-paused";
import type { Caps, HostOp, ParseState, TurnProblem, WorkerEvent } from "../../src/workers/types";
import { insertClaim, releaseClaim } from "../../src/worktree/records";
import { countRows } from "../commands/helpers";
import {
  appendLines,
  hostLines,
  type IngestFixture,
  ingestFixture,
  loggedEvents,
  target,
} from "../ingest/helpers";
import { type HeldSession, heldFirstMessage, withHeld } from "./held-session";
import { context, withInitPlugins } from "../workers/launch-fixtures";
import { RECORDINGS_DIR } from "../workers/replay";
import { backlogLayout } from "../story-store/backlog";

const claude: IngestAdapter = {
  interpret: (line, state) =>
    interpret(line, state as unknown as ClaudeParseState) as unknown as {
      events: [];
      state: ParseState;
    },
};

const ROOMY: Caps = { budgetTokens: 1_000_000, maxTurns: 100, maxMinutes: 30 };
const CLOSE: HostOp[] = [{ closeStdin: true }, { signal: "SIGTERM", afterMs: 10_000 }];

interface World {
  readonly dir: string;
  readonly f: IngestFixture;
  readonly control: RunControl;
  readonly outcomes: RunOutcomes;
  readonly sent: HostOp[][];
  readonly next: HeldSession[];
  readonly holds: { adapter: string; failures: readonly LaunchCheckFailure[] }[];
  /** The office's starts paused for a plan limit (0020), as worker outcomes told it. */
  readonly paused: { office: string; pause: PlanLimitPause }[];
  /** The office's starts paused itself (0020), on a memory adapter hold store. */
  readonly starts: StartsPaused;
  readonly adapterHolds: AdapterPauses;
  /** The parks the starts paused resumed after a lift. */
  readonly lifted: LiftedPark[];
  readonly released: string[];
  readonly work: WorkRef;
  nextOutcome: NextSessionOutcome;
  /** Runs inside the stubbed next session, before it returns. */
  onNext: ((request: NextSessionRequest) => Promise<void> | void) | null;
  holdsWork: boolean;
  ingestor: Ingestor | null;
  /** True while no send to the worker host returns, as when the daemon stopped mid-send. */
  stalled: boolean;
}

let w: World;

beforeEach(async () => {
  const dir = mkdtempSync(join(process.env["DIPO_TMP"] || "/tmp", "run-outcomes-"));
  const f = await ingestFixture(dir);
  const world = {
    dir,
    f,
    sent: [],
    next: [],
    holds: [],
    paused: [],
    lifted: [],
    released: [],
    nextOutcome: { kind: "started", agent: "agt_next" },
    holdsWork: false,
    ingestor: null,
    onNext: null,
    stalled: false,
  } as unknown as World;
  const steering = {
    send: async (_office: unknown, _run: unknown, ops: readonly HostOp[]) => {
      world.sent.push([...ops]);
      if (world.stalled) await new Promise<never>(() => undefined);
      return { ok: true as const };
    },
  };
  let outcomes: RunOutcomes | null = null;
  const adapterHolds = new AdapterPauses({ clock: f.t.clock, notify: () => undefined });
  const starts = new StartsPaused({
    clock: f.t.clock,
    offices: { get: () => f.office, config: () => OFFICE_DEFAULTS },
    holds: adapterHolds,
    adapter: "claude-cli",
    resume: async (_office, park) => {
      world.lifted.push(park);
      return { outcome: "resumed" };
    },
  });
  Object.assign(world, { starts, adapterHolds });
  const control = new RunControl({
    stories: backlogLayout,
    clock: f.t.clock,
    offices: { get: () => f.office },
    parkedToResume: (office) => starts.resumeLifted(office),
    writer: {
      write: async (): Promise<BranchPark> => ({
        commit: "c".repeat(40),
        lastGoodCommit: "a".repeat(40),
        from: "In Progress",
        pushed: true,
        pushError: null,
      }),
    },
    steering,
    encode,
    ids: f.t.ids,
    outcomes: () => outcomes ?? undefined,
  });
  outcomes = new RunOutcomes({
    stories: backlogLayout,
    clock: f.t.clock,
    offices: { get: () => f.office },
    steering,
    encode,
    worker: {
      id: "claude-cli",
      result: (state, exit) => claudeResult(state as unknown as ClaudeParseState, exit),
    },
    ender: () => control,
    resumer: {
      next: async (request) => {
        // What the session got, delivered once it started, as `RunResumer` does.
        world.next.push(withHeld(f.office, request, f.t.clock.now(), false));
        await world.onNext?.(request);
        if (world.nextOutcome.kind === "started") {
          heldFirstMessage(f.office, request.run.runId, f.t.clock.now());
        }
        return world.nextOutcome;
      },
    },
    holds: {
      pause: (adapter, failures) => {
        world.holds.push({ adapter, failures });
        return {
          adapter,
          check: failures[0]?.check ?? "",
          detail: failures[0]?.detail ?? "",
          failures,
          since: 0,
        };
      },
    },
    release: async (_office, claim, reason) => {
      world.released.push(reason);
      f.office.immediate(() =>
        releaseClaim(f.office, claim.runId, {
          at: f.t.clock.now(),
          reason,
          ending: "dropped",
          keepBranch: true,
        }),
      );
    },
    holdsWork: async () => world.holdsWork,
    caps: () => ROOMY,
    startsPaused: () => ({
      pausePlanLimit: (office, pause) => {
        world.paused.push({ office, pause });
        starts.pausePlanLimit(office, pause);
      },
      state: (office) => starts.state(office),
      resumeLifted: (office) => starts.resumeLifted(office),
    }),
  });
  Object.assign(world, { control, outcomes });
  w = world;
  const { office, run } = f;
  const { key } = office.immediate(() =>
    addStory(office, f.t.ids, { story: StoryId.parse("DIPO-1") }, f.t.clock.now()),
  );
  (world as { work: WorkRef }).work = { ...f.work, key };
  office.immediate(() => {
    insertRun(office, {
      runId: run,
      kind: "story",
      key,
      story: "DIPO-1",
      tier: "M",
      role: "developer",
      model: "haiku",
      startSha: "b".repeat(40),
      branch: "DIPO-1/add-a-greeting",
      budgetUnit: "tokens",
      budgetLimit: ROOMY.budgetTokens,
      loopCap: 3,
      reviewRoundCap: null,
      configHash: "h",
      overrideKeys: null,
      runProfileId: null,
      startedAt: f.t.clock.now(),
    });
    insertClaim(office, {
      runId: run,
      key,
      story: "DIPO-1",
      branch: "DIPO-1/add-a-greeting",
      base: "main",
      baseSha: "b".repeat(40),
      startSha: "b".repeat(40),
      claimSha: "d".repeat(40),
      reused: false,
      claimedAt: f.t.clock.now(),
    });
  });
});

afterEach(() => {
  w.ingestor?.close();
  w.control.close();
  w.f.t.state.close();
  rmSync(w.dir, { recursive: true, force: true });
});

function track(caps: Caps = ROOMY): void {
  w.control.track(w.f.office.officeId, {
    runId: w.f.run,
    work: w.work,
    caps,
    startedAt: w.f.t.clock.now(),
  });
}

/** Ingests a committed recording's event file, with run control as the hooks unless `quiet`. */
async function ingestRecording(
  name: string,
  quiet = false,
  edit: (lines: ReturnType<typeof hostLines>) => ReturnType<typeof hostLines> = (lines) => lines,
): Promise<void> {
  appendLines(w.f.eventFile, edit(hostLines(readRecording(join(RECORDINGS_DIR, name)))));
  const ingestor = new Ingestor({
    office: w.f.office,
    clock: w.f.t.clock,
    ...(quiet ? {} : { hooks: w.control.hooks }),
  });
  w.ingestor = ingestor;
  ingestor.track(
    target(w.f, claude, initialState({ plannedModel: "haiku" }) as unknown as ParseState, {
      budgetLimit: ROOMY.budgetTokens,
    }),
  );
  await w.control.idle();
}

/** An earlier agent of the run that ended for `reason`. */
function earlierAgent(reason: string): void {
  w.f.office.immediate(() =>
    w.f.office.run(
      `insert into agents (office_id, agent_id, run_id, role, model, started_at, ended_at,
         end_reason)
       values ($office_id, 'agt_earlier', $run, 'developer', 'haiku', 0, 0, $reason)`,
      { run: w.f.run, reason },
    ),
  );
}

/** Records why the fixture's agent ended, as a decision before a stop would have. */
function setEndReason(reason: string): void {
  w.f.office.immediate(() =>
    w.f.office.run(
      "update agents set end_reason = $reason where office_id = $office_id and agent_id = $agent",
      { reason, agent: w.f.agent },
    ),
  );
}

/** A next session that records its agent, as the real resumer does. */
function startedAgent(): void {
  w.f.office.immediate(() =>
    w.f.office.run(
      `insert into agents (office_id, agent_id, run_id, role, model, started_at)
       values ($office_id, $agent, $run, 'developer', 'haiku', $at)`,
      { agent: w.f.t.ids.next("agt"), run: w.f.run, at: w.f.t.clock.now() + 1 },
    ),
  );
}

function turnWith(problem: TurnProblem): WorkerEvent {
  return { t: "turn", report: null, totals: {}, numTurns: 1, terminal: "completed", problem };
}

function parks(): [string, string][] {
  return w.f.office
    .all<{ reason: string; detail: string }>(
      "select reason, detail from parks where office_id = $office_id order by park_id",
    )
    .map((row) => [row.reason, row.detail]);
}

/** The texts of the worker questions the run asked. */
function questionTexts(): string[] {
  return w.f.office
    .all<{ text: string }>(
      "select text from questions where office_id = $office_id order by question_id",
    )
    .map((row) => row.text);
}

function intents(): [string, string, string | null][] {
  return runIntents(w.f.office, w.f.run).map((intent) => [
    intent.kind,
    intentTag(intent.detail),
    intent.outcome,
  ]);
}

function notices(): { code: string; level: string; text: string }[] {
  return loggedEvents(w.f.office)
    .filter((event) => event.type === "engine.notice")
    .map((event) => event.data as { code: string; level: string; text: string });
}

function endReason(agent: string = w.f.agent): string | null {
  return (
    w.f.office.get<{ end_reason: string | null }>(
      "select end_reason from agents where office_id = $office_id and agent_id = $agent",
      { agent },
    )?.end_reason ?? null
  );
}

/** The run ended once as `ending` (0020), through `endRun`, with its outcome row. */
function expectEnded(ending: "parked" | "dropped"): void {
  const run = findRun(w.f.office, w.f.run);
  expect(run?.ending).toBe(ending);
  expect(run?.endedAt).not.toBeNull();
  expect(countRows(w.f.office, "run_outcomes")).toBe(1);
  expect(runOutcome(w.f.office, w.f.run)?.outcome).toBe(ending);
}

function expectActive(): void {
  expect(findRun(w.f.office, w.f.run)?.endedAt).toBeNull();
  expect(countRows(w.f.office, "run_outcomes")).toBe(0);
}

const EXITED = "the worker exited before it answered the report feedback";

describe("a report that does not parse or match the schema (AC #1, DIPO-361)", () => {
  it("gets one correction turn; a worker that exits before it answers gets a new session with it held (report-invalid)", async () => {
    track();
    await ingestRecording("report-invalid");
    const text = reportFeedbackText("error_max_structured_output_retries");
    expect(w.sent).toEqual([encode({ kind: "steer", text })]);
    expect(text).toContain("report in the schema");
    // Sent to the live session through the one feedback path, then held again for the next session.
    expect(intents()).toEqual([
      ["steer", "feedback", "held-again"],
      ["steer", "feedback", "resumed"],
    ]);
    expect(runIntents(w.f.office, w.f.run).map((intent) => intent.detail)).toEqual([
      `feedback report ${w.f.agent} now ${text}`,
      `feedback report ${w.f.agent} next ${text}`,
    ]);
    expect(w.next.map((request) => [request.why, request.message])).toEqual([[EXITED, text]]);
    expect(parks()).toEqual([]);
    expectActive();
  });

  it("a second turn without a valid report parks worker-failed, never ambiguous-spec (report-invalid-missing)", async () => {
    track();
    w.control.onWorkerEvents(w.f.run, [
      turnWith({ kind: "report", detail: "no structured_output" }),
    ]);
    await w.control.idle();
    expect(w.sent).toEqual([
      encode({ kind: "steer", text: reportFeedbackText("no structured_output") }),
    ]);
    await ingestRecording("report-invalid-missing");
    expect(parks()).toEqual([["worker-failed", "no valid report: no structured_output"]]);
    expect(intents()).toEqual([
      ["steer", "feedback", "answered"],
      ["park", "park-reason:worker-failed", "blocked"],
    ]);
    expectEnded("parked");
    expect(runOutcome(w.f.office, w.f.run)?.parkReasons).toEqual(["worker-failed"]);
  });

  it("counts the feedback from facts, so a restart does not give a second one", async () => {
    sendFeedback(
      w.f.office,
      w.f.run,
      { source: "report", key: "agt_old", text: reportFeedbackText("no structured_output") },
      { at: 0 },
    );
    track();
    w.control.onWorkerEvents(w.f.run, [
      turnWith({ kind: "report", detail: "no structured_output" }),
    ]);
    await w.control.idle();
    expect(parks().map(([reason]) => reason)).toEqual(["worker-failed"]);
  });

  it("feedback of another source is not a report correction", async () => {
    sendFeedback(w.f.office, w.f.run, { source: "report-gate", text: "cover the plan" }, { at: 0 });
    track();
    w.control.onWorkerEvents(w.f.run, [
      turnWith({ kind: "report", detail: "no structured_output" }),
    ]);
    await w.control.idle();
    expect(parks()).toEqual([]);
    expect(w.sent).toHaveLength(1);
  });
});

describe("a full context (AC #2)", () => {
  it("prompt_too_long closes the worker and starts one new session with a handoff", async () => {
    track();
    await ingestRecording("prompt-too-long");
    expect(w.sent).toEqual([CLOSE]);
    expect(intents()).toEqual([["new-session", "new-session:context-full", "reassigned"]]);
    expect(endReason()).toBe("prompt-too-long");
    expect(w.next).toHaveLength(1);
    expect(parks()).toEqual([]);
    expectActive();
  });

  it("a second full context parks budget-exceeded", async () => {
    earlierAgent("prompt-too-long");
    track();
    await ingestRecording("prompt-too-long");
    expect(parks()).toEqual([
      [
        "budget-exceeded",
        "no part handed; prompt_too_long: the context is full again after a handoff",
      ],
    ]);
    expect(w.next).toEqual([]);
    expectEnded("parked");
  });
});

describe("a crash (AC #3)", () => {
  it("terminated: no intent, usage recovered, one new session with a handoff", async () => {
    track();
    await ingestRecording("terminated");
    const used = w.f.office.get<{ used: number }>(
      `select sum(input + output + cache_create) as used from usage_totals
        where office_id = $office_id and run_id = $run`,
      { run: w.f.run },
    );
    expect(used?.used ?? 0).toBeGreaterThan(0);
    expect(endReason()).toBe("crashed");
    expect(w.next).toHaveLength(1);
    expect(w.next[0]?.why).toContain("exit 143");
    expect(w.next[0]?.work.agent).toBe(w.f.agent);
    expect(intents()).toEqual([]);
    expectActive();
  });

  it("crash-truncated gets one new session too", async () => {
    track();
    await ingestRecording("crash-truncated");
    expect(w.next[0]?.why).toContain("partial line");
    expect(endReason()).toBe("crashed");
  });

  it("an execution error while the worker waits is a crash (crash-zeroed, decision Q4)", async () => {
    track();
    await ingestRecording("crash-zeroed");
    expect(w.sent).toEqual([CLOSE]);
    expect(intents()).toEqual([["new-session", "new-session:error", "reassigned"]]);
    expect(endReason()).toBe("crashed");
    expect(w.next).toHaveLength(1);
  });

  it("a second crash parks worker-failed with the last error", async () => {
    earlierAgent("crashed");
    track();
    await ingestRecording("terminated");
    const [park] = parks();
    expect(park?.[0]).toBe("worker-failed");
    expect(park?.[1]).toContain("exit 143");
    expect(park?.[1]).toContain("one resume after a crash was used");
    expect(w.next).toEqual([]);
    expectEnded("parked");
  });

  it("a second execution error parks at the turn", async () => {
    earlierAgent("crashed");
    track();
    await ingestRecording("crash-zeroed");
    expect(parks().map(([reason]) => reason)).toEqual(["worker-failed"]);
    expectEnded("parked");
  });

  it("a next session that crashes again at once parks worker-failed", async () => {
    // The next session's host replays `terminated` too; its exit is ingested while the first
    // exit's decision is still under way.
    w.onNext = (request) => {
      const agent = w.f.t.ids.next("agt");
      const offset = statSync(w.f.eventFile).size;
      recordWorkerHost(
        w.f.office,
        {
          pid: 4243,
          startTimeMs: 1,
          runId: w.f.run,
          agentId: agent,
          socketPath: join(w.dir, "host2.sock"),
          protocolVersion: 1,
          runDir: w.dir,
          eventFile: w.f.eventFile,
          launchDeadline: w.f.t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
        },
        w.f.t.clock,
      );
      w.f.office.immediate(() =>
        w.f.office.run(
          `update worker_hosts set processed_offset = $offset
            where office_id = $office_id and agent_id = $agent`,
          { offset, agent },
        ),
      );
      appendLines(w.f.eventFile, hostLines(readRecording(join(RECORDINGS_DIR, "terminated"))));
      const work = { ...request.work, agent } as WorkRef;
      w.control.track(w.f.office.officeId, {
        runId: w.f.run,
        work,
        caps: request.caps,
        startedAt: request.startedAt,
      });
      w.ingestor?.track({
        ...target(w.f, claude, initialState({ plannedModel: "haiku" }) as unknown as ParseState),
        agent,
        work,
      });
    };
    track();
    await ingestRecording("terminated");
    expect(w.next).toHaveLength(1);
    expect(parks().map(([reason]) => reason)).toEqual(["worker-failed"]);
    expect(parks()[0]?.[1]).toContain("one resume after a crash was used");
    expectEnded("parked");
  });

  it("a next session that does not start parks worker-failed", async () => {
    w.nextOutcome = { kind: "failed", reason: "the worker host did not start: spawn failed" };
    track();
    await ingestRecording("terminated");
    expect(parks()[0]?.[1]).toContain("the next session did not start: the worker host");
    expectEnded("parked");
  });

  it("a next session whose merge of a moved base parks it parks conflict with its detail (DIPO-464)", async () => {
    w.nextOutcome = {
      kind: "parked",
      reason: "conflict",
      detail: "git cannot merge main cleanly in paths the worker cannot write: .github/ci.yml",
    };
    track();
    await ingestRecording("terminated");
    expect(parks()).toEqual([
      [
        "conflict",
        "git cannot merge main cleanly in paths the worker cannot write: .github/ci.yml",
      ],
    ]);
    expectEnded("parked");
  });
});

const INIT_STOP_OPS: HostOp[] = [
  { closeStdin: true },
  { signal: "SIGTERM" },
  { signal: "SIGKILL", afterMs: 30_000 },
];

describe("a rejected init (AC #4)", () => {
  it("init-rejected: stops the worker and parks worker-failed with an engine.notice", async () => {
    track();
    await ingestRecording("init-rejected");
    expect(w.sent[0]).toEqual(INIT_STOP_OPS);
    expect(parks().map(([reason]) => reason)).toEqual(["worker-failed"]);
    expect(parks()[0]?.[1]).toContain("the worker failed its start checks");
    expect(intents()).toEqual([["stop", "init-rejected", "initRejected"]]);
    const notice = notices().find((n) => n.code === "run.initRejected");
    expect(notice?.level).toBe("error");
    expect(w.next).toEqual([]);
    expectEnded("parked");
  });

  it("init-rejected-model: the first mismatch stops the worker and retries the session once, without a park (DIPO-571)", async () => {
    track();
    await ingestRecording("init-rejected-model");
    expect(w.sent[0]).toEqual(INIT_STOP_OPS);
    // The stopped worker's exit is in the same recording: it starts the next session, on the planned model.
    expect(intents()).toEqual([["new-session", "new-session:init-model", "reassigned"]]);
    expect(w.next).toHaveLength(1);
    expect(w.next[0]?.why).toContain("retried once");
    expect(parks()).toEqual([]);
  });

  it("init-rejected-model: the evidence of the mismatch is a run step of kind init-rejected (DIPO-571)", async () => {
    track();
    await ingestRecording("init-rejected-model");
    const steps = runSteps(w.f.office, w.f.run).filter((step) => step.kind === "init-rejected");
    expect(steps).toHaveLength(1);
    const evidence = steps[0]?.value ?? "";
    expect(evidence).toContain('"model":"claude-sonnet-4-5"');
    expect(evidence).toContain("planned model (the argv --model): haiku");
    expect(evidence).toContain("last rate limit line: none");
    expect(evidence).toContain("accepted models: none");
  });

  it("a second model mismatch in the run parks worker-failed with its cause (DIPO-571)", async () => {
    track();
    await ingestRecording("init-rejected-model");
    expect(w.next).toHaveLength(1);
    // The retried session is a new tracked run; it starts on the same wrong model.
    track();
    w.control.hooks.onInitRejected?.(w.f.run, w.f.agent, {
      t: "initRejected",
      reason: "Claude Code 2.1.296 started model claude-sonnet-4-5, not the planned haiku",
      kind: "model",
      evidence: "init line: {}",
    });
    await w.control.idle();
    expect(parks().map(([reason]) => reason)).toEqual(["worker-failed"]);
    expect(parks()[0]?.[1]).toContain("Claude Code 2.1.296 started model claude-sonnet-4-5");
    expect(parks()[0]?.[1]).toContain("not the planned haiku");
    expect(parks()[0]?.[1]).toContain("dipo retried the session once");
    expectEnded("parked");
  });

  for (const kind of ["api-key", "tools"] as const) {
    it(`a ${kind} rejection parks worker-failed at once, without a retry (DIPO-571)`, async () => {
      track();
      w.control.hooks.onInitRejected?.(w.f.run, w.f.agent, {
        t: "initRejected",
        reason: `a ${kind} rejection`,
        kind,
        evidence: "init line: {}",
      });
      await w.control.idle();
      expect(w.sent[0]).toEqual(INIT_STOP_OPS);
      expect(parks().map(([reason]) => reason)).toEqual(["worker-failed"]);
      expect(parks()[0]?.[1]).not.toContain("retried");
      expect(intents().map(([kindOf, tag]) => [kindOf, tag])).toEqual([["stop", "init-rejected"]]);
      expect(w.next).toEqual([]);
    });
  }

  it("the ingestion hook alone stops it too", async () => {
    track();
    w.control.hooks.onInitRejected?.(w.f.run, w.f.agent, {
      t: "initRejected",
      reason: "apiKeySource is ANTHROPIC_API_KEY, not none",
      kind: "api-key",
      evidence: "init line: {}",
    });
    await w.control.idle();
    expect(parks()).toEqual([
      [
        "worker-failed",
        "the worker failed its start checks: apiKeySource is ANTHROPIC_API_KEY, not none",
      ],
    ]);
  });
});

describe("a classifier switch (AC #5)", () => {
  it("model-switch: recorded on the run with one notice, never a park", async () => {
    track();
    await ingestRecording("model-switch");
    const switched = notices().filter((n) => n.code === "run.modelSwitched");
    expect(switched).toHaveLength(1);
    expect(switched[0]?.text).toContain("claude-sonnet-4-5");
    expect(parks()).toEqual([]);
    const cursor = w.f.office.get<{ parse_state: string }>(
      "select parse_state from ingest_cursors where office_id = $office_id and agent_id = $agent",
      { agent: w.f.agent },
    );
    const state = JSON.parse(cursor?.parse_state ?? "{}") as ClaudeParseState;
    expect(state.acceptedModels).toEqual(["claude-sonnet-4-5"]);
  });
});

describe("a start failure (AC #6)", () => {
  for (const name of ["start-failed", "start-failed-auth"]) {
    it(`${name}: holds the adapter, releases the claim and keeps the story Ready`, async () => {
      track();
      await ingestRecording(name);
      expect(w.holds.map((hold) => [hold.adapter, hold.failures[0]?.check])).toEqual([
        ["claude-cli", "start-failed"],
      ]);
      expect(w.released).toEqual(["start-failed"]);
      expect(parks()).toEqual([]);
      const notice = notices().find((n) => n.code === "run.startFailed");
      expect(notice?.text).toContain("the story stays Ready");
      expect(intents().map(([kind, tag, outcome]) => [kind, tag, outcome])).toContainEqual([
        "stop",
        "start-failed",
        "startFailed",
      ]);
      expectEnded("dropped");
    });
  }

  it("on a worktree with work parks worker-failed and keeps worktree, branch and claim", async () => {
    w.holdsWork = true;
    track();
    await ingestRecording("start-failed");
    expect(w.released).toEqual([]);
    expect(parks().map(([reason]) => reason)).toEqual(["worker-failed"]);
    const claim = w.f.office.get<{ released_at: number | null }>(
      "select released_at from claims where office_id = $office_id",
    );
    expect(claim?.released_at).toBeNull();
    expectEnded("parked");
  });

  it("a launch check refused before a resume holds the adapter and parks when work exists", async () => {
    w.holdsWork = true;
    w.nextOutcome = {
      kind: "startFailed",
      pause: {
        adapter: "claude-cli",
        check: "probe",
        detail: "claude is not logged in",
        failures: [{ check: "probe", detail: "claude is not logged in" }],
        since: 0,
      },
    };
    track();
    await ingestRecording("terminated");
    expect(parks()[0]?.[0]).toBe("worker-failed");
    expect(parks()[0]?.[1]).toContain("claude is not logged in");
    expect(w.holds).toEqual([]);
    expectEnded("parked");
  });
});

/** `parks.resume_on_lift` of every park, oldest first. */
function resumeOnLift(): number[] {
  return w.f.office
    .all<{ resume_on_lift: number }>(
      "select resume_on_lift from parks where office_id = $office_id order by park_id",
    )
    .map((row) => row.resume_on_lift);
}

describe("a plan limit (0020)", () => {
  it("plan-limit-rejected: pauses the office's starts and parks worker-failed until the reset", async () => {
    track();
    const now = w.f.t.clock.now();
    await ingestRecording("plan-limit-rejected");
    const reset = new Date(1_791_827_400 * 1000).toISOString();
    expect(w.sent[0]).toEqual(CLOSE);
    expect(w.paused).toEqual([
      {
        office: w.f.office.officeId,
        pause: {
          detail: `plan limit until ${reset}`,
          since: now,
          until: Date.parse(reset) + PLAN_LIMIT_RESUME_AFTER_MS,
        },
      },
    ]);
    expect(parks()).toEqual([["worker-failed", `plan limit until ${reset}`]]);
    expect(resumeOnLift()).toEqual([1]);
    // No hold and no signal: the run ended, its story parked (0020).
    const observed = loggedEvents(w.f.office).filter((event) => event.type === "work.observed");
    expect(observed.map((event) => (event.data as { signal: string }).signal)).not.toContain(
      "plan-limit",
    );
    expect(w.next).toEqual([]);
    expectEnded("parked");
  });

  it("plan-limit-429: a 429 turn pauses for an hour and parks the same way, without a reset time", async () => {
    track();
    const now = w.f.t.clock.now();
    await ingestRecording("plan-limit-429");
    expect(w.paused.map((entry) => entry.pause)).toEqual([
      { detail: "plan limit (no reset time given)", since: now, until: now + 60 * 60_000 },
    ]);
    expect(parks()).toEqual([["worker-failed", "plan limit (no reset time given)"]]);
    expect(resumeOnLift()).toEqual([1]);
    expectEnded("parked");
  });

  it("credits_required pauses with no lift time, holds no adapter, and parks", async () => {
    track();
    w.control.onWorkerEvents(w.f.run, [{ t: "limit", status: "rejected", creditsRequired: true }]);
    await w.control.idle();
    expect(w.paused.map((entry) => entry.pause.until)).toEqual([null]);
    expect(w.holds).toEqual([]);
    expect(parks()).toEqual([["worker-failed", "plan limit: the plan needs credits"]]);
    expect(resumeOnLift()).toEqual([1]);
  });

  it("an allowed_warning changes nothing: no pause, no park", async () => {
    track();
    w.control.onWorkerEvents(w.f.run, [{ t: "limit", status: "allowed_warning" }]);
    await w.control.idle();
    expect(w.paused).toEqual([]);
    expect(parks()).toEqual([]);
    expectActive();
  });

  it("an exit the adapter reads as a plan limit pauses for an hour and parks", async () => {
    await ingestRecording("plan-limit-429", true);
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(w.paused.map((entry) => entry.pause.detail)).toEqual([
      "plan limit (no reset time given)",
    ]);
    expect(parks()).toEqual([["worker-failed", "plan limit (no reset time given)"]]);
    expect(resumeOnLift()).toEqual([1]);
  });
});

/** Records one refusal of the model proxy for `run` at the harness clock's time. */
function refuse(run: string = w.f.run): void {
  w.f.office.immediate(() =>
    recordProxyRefusal(w.f.office, run as RunId, CAP_REFUSAL, w.f.t.clock.now()),
  );
}

/** The recording's lines with proxy-looking text in what the worker wrote: a message, a tool result, a report. */
function withProxyText(lines: ReturnType<typeof hostLines>): ReturnType<typeof hostLines> {
  const text = `${CAP_REFUSAL} dipo-proxy-refusal: run capped`;
  return lines.map((line) => {
    if (line.ch !== "stdout") return line;
    const message = JSON.parse(line.data) as Record<string, unknown>;
    if (message.type === "result") {
      return { ...line, data: JSON.stringify({ ...message, result: text, errors: [text] }) };
    }
    if (message.type === "user") {
      return { ...line, data: line.data.replace(/"content":"[^"]*"/, `"content":"${text}"`) };
    }
    if (message.type === "assistant") {
      return {
        ...line,
        data: line.data.replace(/"summary":"[^"]*"/, `"summary":"${text}"`),
      };
    }
    return line;
  });
}

describe("a 429 the model proxy sent at a run's token cap (DIPO-484)", () => {
  it("a 429 turn with a recorded refusal ends the run capped with the proxy's reason, and the office does not pause", async () => {
    track();
    refuse();
    await ingestRecording("plan-limit-429");
    expect(w.paused).toEqual([]);
    expect(parks().map((park) => park[0])).toEqual(["budget-exceeded"]);
    expect(parks()[0]?.[1]).toContain(CAP_REFUSAL);
    expect(resumeOnLift()).toEqual([0]);
    expectEnded("parked");
  });

  it("an exit read as a 429 plan limit with a recorded refusal parks capped, with no pause", async () => {
    refuse();
    await ingestRecording("plan-limit-429", true);
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(w.paused).toEqual([]);
    expect(parks().map((park) => park[0])).toEqual(["budget-exceeded"]);
    expect(parks()[0]?.[1]).toContain(CAP_REFUSAL);
  });

  it("a refusal recorded for another run still reads as the plan's limit", async () => {
    track();
    const other = RunId.parse("run_01KDVDNA000123456789ABCDFF");
    w.f.office.immediate(() => {
      const { key } = addStory(
        w.f.office,
        w.f.t.ids,
        { story: StoryId.parse("DIPO-9") },
        w.f.t.clock.now(),
      );
      insertRun(w.f.office, {
        runId: other,
        kind: "story",
        key,
        story: "DIPO-9",
        tier: "S",
        role: "developer",
        model: "haiku",
        startSha: "b".repeat(40),
        branch: "DIPO-9/other",
        budgetUnit: "tokens",
        budgetLimit: 1_000,
        loopCap: 3,
        reviewRoundCap: null,
        configHash: "h",
        overrideKeys: null,
        runProfileId: null,
        startedAt: w.f.t.clock.now(),
      });
    });
    refuse(other);
    await ingestRecording("plan-limit-429");
    expect(w.paused.map((entry) => entry.pause.detail)).toEqual([
      "plan limit (no reset time given)",
    ]);
    expect(parks().map((park) => park[0])).toEqual(["worker-failed"]);
  });

  it("a refusal recorded before the session started still reads as the plan's limit", async () => {
    track();
    w.f.office.immediate(() =>
      recordProxyRefusal(w.f.office, w.f.run, CAP_REFUSAL, w.f.t.clock.now() - 10 * 60_000),
    );
    w.f.office.immediate(() =>
      w.f.office.run(
        "update agents set started_at = $at where office_id = $office_id and agent_id = $agent",
        { at: w.f.t.clock.now() - 60_000, agent: w.f.agent },
      ),
    );
    await ingestRecording("plan-limit-429");
    expect(w.paused).toHaveLength(1);
    expect(parks().map((park) => park[0])).toEqual(["worker-failed"]);
  });

  it("a refusal recorded after the turn ended does not change the ending already made", async () => {
    track();
    await ingestRecording("plan-limit-429");
    refuse();
    expect(w.paused).toHaveLength(1);
    expect(parks().map((park) => park[0])).toEqual(["worker-failed"]);
  });

  it("the proxy's refusal text or a marker in a message, a tool result or the report decides nothing", async () => {
    track();
    await ingestRecording("plan-limit-429", false, withProxyText);
    expect(w.paused).toHaveLength(1);
    expect(parks().map((park) => park[0])).toEqual(["worker-failed"]);
    expect(parks()[0]?.[1]).not.toContain(CAP_REFUSAL);
  });
});

describe("a 429 the model proxy did not send (fail closed, DIPO-484)", () => {
  it("the real proxy passes an upstream 429 and records no refusal, so the real interpreter's 429 turn pauses the office", async () => {
    track();
    const BOX = "192.0.2.20";
    w.f.office.immediate(() =>
      recordAgent(w.f.office, {
        agentId: w.f.agent,
        runId: w.f.run,
        role: "developer",
        model: "haiku",
        startedAt: w.f.t.clock.now(),
      }),
    );
    let handler: ProxyHandler | null = null;
    const listen: ListenHttp = (options) => {
      handler = options.fetch;
      return { port: 4000, stop: async () => {} };
    };
    const security = fakeContainer((args) =>
      args[0] === "find-generic-password"
        ? { stdout: "fake-box-login-for-tests-0123456789\n" }
        : undefined,
    );
    await startModelProxy({
      network: { hostAddress: "192.0.2.1" },
      ledger: proxiedUsageLedger({
        owner: (address) =>
          address === BOX
            ? {
                office: w.f.office.officeId,
                run: w.f.run,
                agent: w.f.agent,
                kind: "implement" as const,
              }
            : null,
        office: (office) => (office === w.f.office.officeId ? w.f.office : undefined),
        clock: w.f.t.clock,
      }),
      keychain: { spawn: security.spawn, clock: new ManualClock(), env: { PATH: "/usr/bin:/bin" } },
      listen,
      upstream: "https://model.example",
      fetch: async () => new Response("rate limited", { status: 429 }),
    });
    if (handler === null) throw new Error("the proxy did not listen");
    const handle: ProxyHandler = handler;
    const response = await handle(
      new Request("http://192.0.2.1:4000/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": BOX_PLACEHOLDER_API_KEY },
        body: JSON.stringify({ model: "claude-haiku-5-5" }),
      }),
      BOX,
    );
    expect(response.status).toBe(429);
    expect(w.f.office.all("select * from proxy_refusals where office_id = $office_id")).toEqual([]);
    // The worker's turn ends by that 429: nothing the proxy recorded says otherwise.
    await ingestRecording("plan-limit-429");
    expect(w.paused.map((entry) => entry.pause.detail)).toEqual([
      "plan limit (no reset time given)",
    ]);
    expect(parks().map((park) => park[0])).toEqual(["worker-failed"]);
  });
});

/** Pauses the office's starts for a plan limit, as another session's limit would. */
function pauseForLimit(): string {
  const pause = planLimitPause({ credits: false }, w.f.t.clock.now());
  w.starts.pausePlanLimit(w.f.office.officeId as OfficeId, pause);
  return pause.detail;
}

/** The park of the run, with its flag, once the next session was refused. */
function expectParkedToResume(detail: string): void {
  expect(w.next).toEqual([]);
  expect(parks()).toEqual([["worker-failed", detail]]);
  expect(resumeOnLift()).toEqual([1]);
  expectEnded("parked");
}

describe("no next session while the office's starts are paused (0020)", () => {
  it("a crash retry parks worker-failed with the pause's detail, to resume on lift", async () => {
    track();
    const detail = pauseForLimit();
    await ingestRecording("terminated");
    expectParkedToResume(detail);
  });

  it("the report feedback's resume parks the same way", async () => {
    track();
    const detail = pauseForLimit();
    await ingestRecording("report-invalid");
    expectParkedToResume(detail);
  });

  it("the handoff after a full context parks the same way", async () => {
    track();
    const detail = pauseForLimit();
    await ingestRecording("prompt-too-long");
    expectParkedToResume(detail);
  });

  it("the session after a restart parks the same way", async () => {
    await ingestRecording("terminated", true);
    setEndReason("crashed");
    const detail = pauseForLimit();
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expectParkedToResume(detail);
  });

  it("a failed adapter check takes the start failure's way: no session, no park to resume", async () => {
    track();
    w.adapterHolds.pause("claude-cli", [{ check: "probe", detail: "claude is not logged in" }]);
    await ingestRecording("terminated");
    expect(w.next).toEqual([]);
    // The worktree holds no work here: the claim is released and the story stays Ready.
    expect(w.released).toHaveLength(1);
    expect(resumeOnLift()).toEqual([]);
  });
});

describe("a blocked report decided at exit (DIPO-430)", () => {
  it("parks ambiguous-spec with the report's question", async () => {
    await ingestRecording("worker-park-ambiguous", true);
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    const [park] = parks();
    expect(park?.[0]).toBe("ambiguous-spec");
    expect(park?.[1].length ?? 0).toBeGreaterThan(0);
    expect(questionTexts()).toEqual([park?.[1] ?? ""]);
  });
});

/**
 * A park run control decided while the worker ran, with the daemon stopped after its intent was
 * stored and before the park was written: the stop it sent never returns, and nothing is tracked.
 */
async function stopAfterParkIntent(ending: Omit<RunEnding, "intent" | "ops">): Promise<void> {
  // The worker exited while the daemon was down; its exit is ingested, not decided.
  await ingestRecording("terminated", true);
  track();
  w.stalled = true;
  expect(w.control.begin(w.f.run, { ...ending, intent: "park", ops: CLOSE })).toBe(true);
  w.control.close();
  w.stalled = false;
}

describe("a park intent keeps its park across a restart (DIPO-433)", () => {
  for (const reason of KNOWN_PARK_REASONS) {
    it(`parks ${reason} with the detail its intent kept`, async () => {
      const detail = `dipo parked it: ${reason} (a "quoted" detail)`;
      await stopAfterParkIntent({ reason, detail });
      expect(parks()).toEqual([]);
      const [stored] = runIntents(w.f.office, w.f.run);
      expect(stored?.kind).toBe("park");
      expect(stored?.detail).toBe(parkIntentDetail({ reason, detail }));
      expect(intentPark(stored?.detail ?? "")).toEqual({ reason, detail });
      expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
      // A budget-exceeded park of a run that handed no part says so first (DIPO-466).
      const shown = reason === "budget-exceeded" ? `no part handed; ${detail}` : detail;
      expect(parks()).toEqual([[reason, shown]]);
      expectEnded("parked");
      expect(runIntents(w.f.office, w.f.run).every((intent) => intent.resolvedAt !== null)).toBe(
        true,
      );
      expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(0);
      expect(parks()).toHaveLength(1);
    });
  }

  it("keeps a budget-exceeded park's cap step", async () => {
    const capStep = "maxTurns: turn cap: 100 turns reached";
    await stopAfterParkIntent({ reason: "budget-exceeded", detail: "verify passed late", capStep });
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(parks()).toEqual([["budget-exceeded", "no part handed; verify passed late"]]);
    expect(
      runSteps(w.f.office, w.f.run)
        .filter((step) => step.kind === "cap")
        .map((step) => step.value),
    ).toEqual([capStep]);
  });

  it("keeps a plan-limit park's resume on lift", async () => {
    const pause = planLimitPause({ credits: false }, w.f.t.clock.now());
    const { intent: _intent, ops: _ops, ...ending } = planLimitEnding(pause, []);
    await stopAfterParkIntent(ending);
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(parks()).toEqual([["worker-failed", pause.detail]]);
    expect(
      w.f.office.get<{ resume_on_lift: number }>(
        "select resume_on_lift from parks where office_id = $office_id",
      )?.resume_on_lift,
    ).toBe(1);
    // The office's starts are not paused here, so dipo resumes it at once (0020).
    await w.starts.idle();
    expect(w.lifted.map((park) => park.story)).toEqual(["DIPO-1"]);
  });

  it("keeps the question of a blocked report decided at the exit", async () => {
    await stopAfterParkIntent({
      reason: "ambiguous-spec",
      detail: "the worker is blocked",
      question: "Which greeting?",
    });
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(parks()).toEqual([["ambiguous-spec", "the worker is blocked"]]);
    expect(questionTexts()).toEqual(["Which greeting?"]);
  });

  const MALFORMED = [
    `${INTENT_TAGS.parkReason}worker-failed`,
    `${INTENT_TAGS.parkReason}worker-failed not json`,
    `${INTENT_TAGS.parkReason}worker-failed {"detail":5}`,
    `${INTENT_TAGS.parkReason}worker-failed {"detail":"x","resumeOnLift":false}`,
    `${INTENT_TAGS.parkReason}worker-failed {"detail":"x","other":1}`,
    `${INTENT_TAGS.parkReason}no-such-reason {"detail":"x"}`,
    `${INTENT_TAGS.parkReason} {"detail":"x"}`,
  ];
  for (const detail of MALFORMED) {
    it(`decides a park intent ${JSON.stringify(detail)} whose facts do not parse: resolved, no park`, async () => {
      await ingestRecording("terminated", true);
      w.f.office.immediate(() => recordIntent(w.f.office, w.f.run, "park", detail, 0));
      expect(intentPark(detail)).toBeNull();
      expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
      expect(parks()).toEqual([]);
      expect(intents()).toEqual([["park", intentTag(detail), "blocked"]]);
      expectActive();
    });
  }
});

describe("after a restart (decision Q6)", () => {
  it("parks ambiguous-spec with the question its park intent kept, when the restart came before the park (DIPO-430)", async () => {
    // The daemon stopped after the park intent was stored, before the park was written.
    await ingestRecording("terminated", true);
    w.f.office.immediate(() =>
      recordIntent(w.f.office, w.f.run, "park", `${INTENT_TAGS.question} Which greeting?`, 0),
    );
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(parks()).toEqual([["ambiguous-spec", "Which greeting?"]]);
    expect(questionTexts()).toEqual(["Which greeting?"]);
    expect(runIntents(w.f.office, w.f.run).every((intent) => intent.resolvedAt !== null)).toBe(
      true,
    );
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(0);
    expect(parks()).toHaveLength(1);
  });

  it("decides an exit that was ingested but not decided", async () => {
    w.onNext = startedAgent;
    await ingestRecording("terminated", true);
    expect(w.next).toEqual([]);
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(w.next).toHaveLength(1);
    expect(endReason()).toBe("crashed");
    // Decided once: the next session is the newest agent now.
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(0);
  });

  it("starts the next session of a crash decided before the stop", async () => {
    // The daemon stopped after the agent was ended `crashed`, before the next session started.
    await ingestRecording("terminated", true);
    setEndReason("crashed");
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(w.next).toHaveLength(1);
    expect(w.next[0]?.why).toContain("before the daemon restarted");
    expect(parks()).toEqual([]);
    expectActive();
  });

  it("starts the handoff of a full context decided before the stop", async () => {
    await ingestRecording("prompt-too-long", true);
    setEndReason("prompt-too-long");
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(w.next).toHaveLength(1);
    expect(parks()).toEqual([]);
    expectActive();
  });

  it("starts the next session with an unanswered report feedback after a stop before it started", async () => {
    // The feedback was sent, the worker exited, and the daemon stopped before the next session.
    await ingestRecording("report-invalid", true);
    // Sent to the live session (`now`); the host call went out before the stop.
    const sent = sendFeedback(
      w.f.office,
      w.f.run,
      {
        source: "report",
        key: w.f.agent,
        text: reportFeedbackText("error_max_structured_output_retries"),
      },
      {
        sender: {
          clock: w.f.t.clock,
          encode,
          steering: { send: async () => ({ ok: true as const }) },
        },
      },
    );
    expect(await sent.done).toBeNull();
    let openWhileStarting: (string | null)[] = [];
    w.onNext = () => {
      openWhileStarting = runIntents(w.f.office, w.f.run).map((intent) => intent.outcome);
    };
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    const text = reportFeedbackText("error_max_structured_output_retries");
    expect(w.next.map((request) => [request.why, request.message])).toEqual([[EXITED, text]]);
    // Held again before the start, delivered only once the next session started.
    expect(openWhileStarting).toEqual(["held-again", null]);
    expect(intents()).toEqual([
      ["steer", "feedback", "held-again"],
      ["steer", "feedback", "resumed"],
    ]);
    expect(parks()).toEqual([]);
    expectActive();
  });

  it("keeps a report feedback recorded at the exit open until the next session started", async () => {
    // No feedback was sent before the exit: it is recorded at the exit, then the session starts.
    let openWhileStarting: (string | null)[] = [];
    w.onNext = () => {
      openWhileStarting = runIntents(w.f.office, w.f.run).map((intent) => intent.outcome);
    };
    await ingestRecording("report-invalid-missing", true);
    expect(await w.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(openWhileStarting).toEqual([null]);
    expect(intents()).toEqual([["steer", "feedback", "resumed"]]);
    expect(w.next.map((request) => request.message)).toEqual([
      reportFeedbackText("no structured_output"),
    ]);
    expect(parks()).toEqual([]);
  });
});

describe("endRun finalizes usage (AC #10)", () => {
  it("a run that ends before its exit is ingested reaches usage_daily, and later usage only adds its change", async () => {
    const lines = hostLines(readRecording(join(RECORDINGS_DIR, "success-single")));
    const result = lines.findIndex(
      (line) => line.ch === "stdout" && line.data.includes('"type":"result"'),
    );
    appendLines(w.f.eventFile, lines.slice(0, result));
    const ingestor = new Ingestor({ office: w.f.office, clock: w.f.t.clock });
    w.ingestor = ingestor;
    ingestor.track(
      target(w.f, claude, initialState({ plannedModel: "haiku" }) as unknown as ParseState),
    );
    const daily = () =>
      w.f.office.get<{ input: number; output: number; cache_create: number; runs: number }>(
        `select sum(input) as input, sum(output) as output, sum(cache_create) as cache_create,
           sum(runs) as runs from usage_daily where office_id = $office_id`,
      );
    const finals = () =>
      w.f.office.get<{ input: number; output: number; cache_create: number }>(
        `select sum(input) as input, sum(output) as output, sum(cache_create) as cache_create
          from usage_totals where office_id = $office_id and final = 1`,
      );
    expect(daily()?.input ?? null).toBeNull();
    // The run ends (a park, a stop) with no exit line ingested.
    w.f.office.immediate(() => {
      endRun(w.f.office, w.f.run, w.f.t.clock.now(), "parked");
      appendEntries(w.f.office, [], { at: w.f.t.clock.now() });
    });
    expect(daily()).toEqual({ ...finals(), runs: 1 } as never);
    expect(daily()?.input).toBeGreaterThan(0);
    // The turn that answers the stop arrives later: only its change is added.
    appendLines(w.f.eventFile, lines.slice(result));
    ingestor.pass(w.f.run, w.f.agent);
    expect(daily()).toEqual({ ...finals(), runs: 1 } as never);
    expect(finals()?.output).toBe(155);
  });
});

describe("a start the adapter refuses at system/init (DIPO-108)", () => {
  it("stops the worker before its first tool call, without a park, and the story stays Ready", async () => {
    track();
    // safety-main-git runs Bash right after its system/init; here that init lists a plugin the
    // office does not allow. The worker is the fake process, read chunk by chunk as the host does,
    // and the ops run control sends reach it before the next chunk.
    const recording = withInitPlugins(readRecording(join(RECORDINGS_DIR, "safety-main-git")), [
      "warp@claude-code-warp",
    ]);
    const adapter = claudeCliAdapter(
      context({ plugins: { installed: ["warp@claude-code-warp"], allowed: [] } }),
      {
        spawn: () => {
          throw new Error("no process is spawned through the adapter");
        },
        clock: w.f.t.clock,
      },
    );
    const ingestor = new Ingestor({
      office: w.f.office,
      clock: w.f.t.clock,
      hooks: w.control.hooks,
    });
    w.ingestor = ingestor;
    ingestor.track(
      target(
        w.f,
        adapter as unknown as IngestAdapter,
        initialState({ plannedModel: "haiku" }) as unknown as ParseState,
        {
          budgetLimit: ROOMY.budgetTokens,
        },
      ),
    );
    const child = fakeSpawn(recording, new ManualClock()).spawn({
      cmd: ["claude", "-p"],
      stdin: "pipe",
    }) as FakeProcess;
    const reader = child.stdout.getReader();
    const decoder = new TextDecoder();
    const read: string[] = [];
    const sent: HostOp[][] = [];
    let t = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value);
      read.push(text);
      appendLines(w.f.eventFile, [{ t: (t += 1), ch: "stdout", data: text }]);
      ingestor.pass(w.f.run, w.f.agent);
      await w.control.idle();
      for (const ops of w.sent.splice(0)) {
        sent.push(ops);
        for (const op of ops) {
          if ("closeStdin" in op) child.stdin?.end();
          if ("signal" in op && op.afterMs === undefined) child.kill(op.signal);
        }
      }
    }
    const exit = await child.exited;
    appendLines(w.f.eventFile, [{ t: t + 1, ch: "exit", data: JSON.stringify(exit) }]);
    ingestor.pass(w.f.run, w.f.agent);
    await w.control.idle();

    // Stopped at once, at its system/init: the tool call after it was never reached.
    expect(sent).toEqual([
      [{ closeStdin: true }, { signal: "SIGTERM" }, { signal: "SIGKILL", afterMs: 30_000 }],
    ]);
    expect(child.signals).toEqual(["SIGTERM"]);
    expect(exit).toEqual({ code: 143, signal: null });
    expect(read.some((text) => text.includes('"subtype":"init"'))).toBe(true);
    expect(read.some((text) => text.includes('"tool_use"'))).toBe(false);
    // Ended through startFailed: adapter held, claim released, no park, the story stays Ready.
    expect(parks()).toEqual([]);
    expect(w.released).toEqual(["start-failed"]);
    expect(w.holds.map((hold) => [hold.adapter, hold.failures[0]?.check])).toEqual([
      ["claude-cli", "start-failed"],
    ]);
    expect(w.holds[0]?.failures[0]?.detail).toContain("plugin warp@claude-code-warp");
    // The stop sent at init and the release at the exit, both start-failed; no init-rejected one.
    expect(intents()[0]).toEqual(["stop", "start-failed", "startFailed"]);
    expect(intents().every(([, tag]) => tag === "start-failed")).toBe(true);
    const notice = notices().find((n) => n.code === "run.startFailed");
    expect(notice?.text).toContain("the story stays Ready");
    expect(notices().some((n) => n.code === "run.initRejected")).toBe(false);
    expect(w.next).toEqual([]);
    expectEnded("dropped");
  });
});

describe("a turn problem whose intent cannot be stored (DIPO-123)", () => {
  const PROBLEMS: [TurnProblem, string, string][] = [
    [
      { kind: "error", detail: "error_during_execution (an API error)" },
      "new-session",
      "new-session:error",
    ],
    [
      { kind: "contextFull", detail: "prompt_too_long: the context is full" },
      "new-session",
      "new-session:context-full",
    ],
    [{ kind: "startFailed", detail: "startup_failure_reason sandbox" }, "stop", "start-failed"],
  ];
  for (const [problem, kind, tag] of PROBLEMS) {
    it(`${problem.kind}: the next cap tick stores and sends its intent once`, async () => {
      track();
      w.f.t.state.connection.exec(
        `create trigger intent_fails before insert on run_intents
         begin select raise(abort, 'disk I/O error'); end`,
      );
      w.control.onWorkerEvents(w.f.run, [turnWith(problem)]);
      await w.control.idle();
      expect(w.sent).toEqual([]);
      expect(runIntents(w.f.office, w.f.run)).toEqual([]);
      expect(w.control.live(w.f.run)).toBe(true);
      w.f.t.state.connection.exec("drop trigger intent_fails");
      w.f.t.clock.advance(CAP_TICK_MS);
      await w.control.idle();
      expect(w.sent).toEqual([CLOSE]);
      expect(
        runIntents(w.f.office, w.f.run).map((i) => [i.kind, intentTag(i.detail), i.state]),
      ).toEqual([[kind, tag, "sent"]]);
      expect(w.control.live(w.f.run)).toBe(false);
      // Later ticks send nothing more.
      w.f.t.clock.advance(CAP_TICK_MS * 3);
      await w.control.idle();
      expect(w.sent).toHaveLength(1);
      expect(runIntents(w.f.office, w.f.run)).toHaveLength(1);
    });
  }
});
