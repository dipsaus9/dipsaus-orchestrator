// Re-attach after a daemon restart (DIPO-57), fast and local: a migrated state database with one
// claimed story run whose worker host is recorded, the real DIPO-45 ingestion of committed Claude
// recordings with run control and worker outcomes as its hooks, and a fake host (liveness probe,
// socket handshake, `exit.json`). A "previous daemon" ingests the first lines of a recording; the
// rest is written while it is down; then a new run control, worker outcomes and re-attach start
// on the same database, as after a restart. The run's next session is stubbed, except in the
// restart-window test of `RunResumer`.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

import { type OfficeId, StoryId, type WorkRef } from "@dipsaus-orchestrator/contract";
import { cleanEnv, readRecording } from "@dipsaus-orchestrator/testkit";

import type { RunBoxes } from "../../src/box/lifetime";
import { BOX_RUN_FILE } from "../../src/box/workers";
import { BOX_CHANGES, BOX_VERIFY } from "../../src/prompts/handoff";
import { recordWorkerNotes } from "../../src/prompts/notes";
import { renderSystemFile } from "../../src/prompts/system";
import { DEVELOPER_SEED } from "../../src/prompts/templates";
import { openFeedbackOf } from "../../src/records/open-feedback";
import { parseFieldBlock } from "../../src/story-store/fields/block";
import { OFFICE_DEFAULTS, type OfficeConfig } from "../../src/config/schema";
import { currentPlatform } from "../../src/platform/paths";
import { systemProcessProbe } from "../../src/platform/process";
import { type ConnectHostResult, connectHost, type HostClient } from "../../src/host/client";
import { systemClock } from "../../src/platform/clock";
import {
  EXIT_FILE,
  HOST_PROTOCOL_VERSION,
  type HostExitFile,
  LAUNCH_FILE,
} from "../../src/host/protocol";
import { type IngestAdapter, Ingestor } from "../../src/ingest/ingestor";
import {
  type BranchPark,
  EVENT_FILE_CHANGED,
  EXIT_CHECK_MS,
  HOST_LOST_WHY,
  HOST_CONNECT_TIMEOUT_MS,
  HOST_LAUNCH_DEADLINE_MS,
  HOST_UNCLAIMED_WHY,
  hostLaunchDeadline,
  hostStoppedDetail,
  type NextSessionOutcome,
  type NextSessionRequest,
  OfficeIngest,
  REATTACH_NOTICES,
  RunControl,
  RunOutcomes,
  RunReattacher,
  RunResumer,
  noteText,
} from "../../src/run";
import { findRun, insertRun, recordGrant, runIntents, runTotals } from "../../src/records";
import { recordAgent } from "../../src/records/agents";
import { settlingHosts, systemHostStarter } from "../../src/run/hosts";
import type { HostStarter } from "../../src/run/launch";
import { activeSignals, markStuck, raiseSignal } from "../../src/records/signals";
import { workView } from "../../src/views/work";
import { promptPartsOf, promptTextsOf } from "../../src/prompts/parts";
import {
  type LaunchedHost,
  launchWorkerHost,
  PendingHostError,
  recordWorkerHost,
  workerHostsOf,
} from "../../src/records/worker-hosts";
import { lateHostScript } from "../host/fixtures/late-host-script";
import { addStory } from "../../src/records/story-keys";
import { encode } from "../../src/workers/claude-cli/encode";
import {
  type ClaudeParseState,
  initialState,
  interpret,
} from "../../src/workers/claude-cli/interpret";
import { result as claudeResult } from "../../src/workers/claude-cli/result";
import { REPORT_JSON_SCHEMAS } from "../../src/workers/claude-cli/report-schema";
import type { WorkerPort } from "../../src/workers/port";
import {
  type Caps,
  type HostOp,
  type ParseState,
  type WorkerAdapter,
} from "../../src/workers/types";
import { insertClaim } from "../../src/worktree/records";
import {
  appendLines,
  hostLines,
  type IngestFixture,
  ingestFixture,
  loggedEvents,
  target,
} from "../ingest/helpers";
import { type HeldSession, withHeld } from "./held-session";
import { sendFeedback } from "../../src/run/feedback";
import { BoxError } from "../../src/box/port";
import { COPY_WOULD_OVERWRITE } from "../../src/box/collisions";
import { RECORDINGS_DIR } from "../workers/replay";
import { memoryWorkspace } from "../context/helpers";
import { plainTask } from "../prompts/helpers";
import { backlogLayout } from "../story-store/backlog";

const claude: IngestAdapter = {
  interpret: (line, state) =>
    interpret(line, state as unknown as ClaudeParseState) as unknown as {
      events: [];
      state: ParseState;
    },
};

const ROOMY: Caps = { budgetTokens: 1_000_000, maxTurns: 100, maxMinutes: 30 };
const START = initialState({ plannedModel: "haiku" }) as unknown as ParseState;

/** One daemon's run control, worker outcomes, ingestion and re-attach on the shared database. */
interface Daemon {
  readonly control: RunControl;
  readonly outcomes: RunOutcomes;
  readonly ingest: OfficeIngest;
  readonly reattacher: RunReattacher;
}

interface World {
  readonly dir: string;
  readonly f: IngestFixture;
  readonly work: WorkRef;
  readonly sent: HostOp[][];
  readonly next: HeldSession[];
  nextOutcome: NextSessionOutcome;
  onNext: ((request: NextSessionRequest) => void) | null;
  /** The next session never returns, as when the daemon stops inside it. */
  hang: boolean;
  /** What the fake host is: alive or not, and whether its socket answers. */
  alive: boolean;
  answers: boolean;
  /** The fake host's start time as the probe reads it (DIPO-93). */
  startTimeMs: number;
  /** The command the probe reads for the fake host. */
  command: string | null;
  /** How a socket that does not answer fails: gone, or silent. */
  silence: "unreachable" | "timeout";
  /** Every signal re-attach sent, as [pid, signal]. */
  readonly signals: [number, string][];
  /** The host PID the fake socket's handshake names. */
  hostPid: number;
  /** The protocol version the fake host speaks; 3 and up takes a claim (DIPO-386). */
  hostVersion: number;
  /** Every op sent to the fake host, with whether its row was still pending then. */
  readonly ops: [string, boolean | null][];
  caps: Caps;
  readonly daemons: Daemon[];
}

let w: World;

const fakeClient = (): HostClient => ({
  version: w.hostVersion,
  hostPid: w.hostPid,
  request: async (request) => {
    w.ops.push([request.op, workerHostsOf(w.f.office, w.f.run).at(-1)?.pending ?? null]);
    return { ok: true };
  },
  status: async () => null,
  watch: async () => 0,
  closed: new Promise<void>(() => undefined),
  close: () => undefined,
});

/** A daemon (re)started on the shared database. */
function daemon(
  options: Partial<
    Pick<
      ConstructorParameters<typeof RunReattacher>[0],
      "exitCheckMs" | "adapter" | "signal" | "probe" | "connect" | "clock"
    >
  > = {},
): Daemon {
  const { f } = w;
  const offices = { get: () => f.office };
  const steering = {
    send: async (_office: unknown, _run: unknown, ops: readonly HostOp[]) => {
      w.sent.push([...ops]);
      return { ok: true as const };
    },
  };
  let outcomes: RunOutcomes | null = null;
  const control = new RunControl({
    stories: backlogLayout,
    clock: f.t.clock,
    offices,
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
    outcomes: () => outcomes ?? undefined,
  });
  outcomes = new RunOutcomes({
    stories: backlogLayout,
    clock: f.t.clock,
    offices,
    steering,
    encode,
    worker: {
      id: "claude-cli",
      result: (state, exit) => claudeResult(state as unknown as ClaudeParseState, exit),
    },
    ender: () => control,
    resumer: {
      next: async (request) => {
        w.next.push(withHeld(w.f.office, request, w.f.t.clock.now(), false));
        w.onNext?.(request);
        if (w.hang) return new Promise<NextSessionOutcome>(() => undefined);
        return w.nextOutcome;
      },
    },
    caps: () => w.caps,
  });
  const ingest = new OfficeIngest({ clock: f.t.clock, hooks: control.hooks });
  const reattacher = new RunReattacher({
    clock: f.t.clock,
    offices,
    probe:
      options.probe ??
      (async (pid) =>
        w.alive
          ? {
              pid,
              startTimeMs: w.startTimeMs,
              zombie: false,
              command: w.command ?? `/opt/dipo daemon worker-host ${w.f.run}`,
              argv: (w.command ?? `/opt/dipo daemon worker-host ${w.f.run}`).split(" "),
            }
          : null),
    // Never the real signal: the fake host's PID may be a real process.
    signal: (pid, signal) => {
      w.signals.push([pid, signal]);
      return true;
    },
    connect: async () =>
      w.answers ? { ok: true, client: fakeClient() } : { ok: false, reason: w.silence },
    ingest,
    control,
    outcomes,
    adapter: () => claude,
    initialState: () => START,
    caps: () => w.caps,
    ...options,
  });
  const made = { control, outcomes, ingest, reattacher };
  w.daemons.push(made);
  return made;
}

beforeEach(async () => {
  preparedSpecs.length = 0;
  const dir = mkdtempSync(join(process.env["DIPO_TMP"] || "/tmp", "reattach-"));
  const f = await ingestFixture(dir);
  const { office, run } = f;
  const { key } = office.immediate(() =>
    addStory(office, f.t.ids, { story: StoryId.parse("DIPO-1") }, f.t.clock.now()),
  );
  w = {
    dir,
    f,
    work: { ...f.work, key },
    sent: [],
    next: [],
    nextOutcome: { kind: "started", agent: "agt_next" as never },
    onNext: null,
    hang: false,
    alive: true,
    answers: true,
    startTimeMs: 0,
    command: null,
    silence: "unreachable",
    signals: [],
    hostPid: 4242,
    hostVersion: 1,
    ops: [],
    caps: ROOMY,
    daemons: [],
  };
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
  for (const d of w.daemons) {
    d.control.close();
    d.ingest.close();
    d.reattacher.close();
  }
  w.f.t.state.close();
  rmSync(w.dir, { recursive: true, force: true });
});

/**
 * The previous daemon ingested the first `before` lines of `name` (or none); the lines after it
 * up to `upTo` were written while it was down.
 */
function beforeRestart(name: string, before: number, upTo?: number): void {
  const lines = hostLines(readRecording(join(RECORDINGS_DIR, name)));
  appendLines(w.f.eventFile, lines.slice(0, before));
  const ingestor = new Ingestor({ office: w.f.office, clock: w.f.t.clock });
  ingestor.track(target(w.f, claude, START, { budgetLimit: ROOMY.budgetTokens }));
  ingestor.close();
  appendLines(w.f.eventFile, lines.slice(before, upTo ?? lines.length));
}

/** Sets the run's start budget: its caps count from the snapshot, not from the tier (DIPO-143). */
function startBudget(budgetTokens: number): void {
  w.f.office.run(
    "update runs set budget_limit = $budget where office_id = $office_id and run_id = $run",
    { budget: budgetTokens, run: w.f.run },
  );
}

function writeExitFile(exit: Partial<HostExitFile> = {}): void {
  const record: HostExitFile = {
    run: w.f.run,
    code: 0,
    signal: null,
    finalOffset: statSync(w.f.eventFile).size,
    at: w.f.t.clock.now(),
    ...exit,
  };
  writeFileSync(join(w.dir, EXIT_FILE), `${JSON.stringify(record)}\n`);
}

function parks(): [string, string][] {
  return w.f.office
    .all<{ reason: string; detail: string }>(
      "select reason, detail from parks where office_id = $office_id order by park_id",
    )
    .map((row) => [row.reason, row.detail]);
}

function agentRow(agent: string = w.f.agent) {
  return w.f.office.get<{ end_reason: string | null; ended_at: number | null }>(
    "select end_reason, ended_at from agents where office_id = $office_id and agent_id = $agent",
    { agent },
  );
}

function observed(): string[] {
  return loggedEvents(w.f.office)
    .filter((event) => event.type === "work.observed")
    .map((event) => (event.data as { signal: string }).signal);
}

function signals(): string[] {
  return activeSignals(w.f.office, w.f.run).map((signal) => signal.signal);
}

/**
 * The host row with a real start time, as the daemon records one, and the probe reading it: a host
 * whose start time is not recorded is never signalled (0005).
 */
function recordedStart(): void {
  w.startTimeMs = 1_767_225_600_000;
  w.f.office.immediate(() =>
    w.f.office.run("update worker_hosts set start_time_ms = $start where office_id = $office_id", {
      start: w.startTimeMs,
    }),
  );
}

function hostRow() {
  const host = workerHostsOf(w.f.office, w.f.run).at(-1);
  if (host === undefined) throw new Error("no host row");
  return host;
}

describe("re-attach (0005)", () => {
  it("a living host that answers: catches up from the processed offset and follows with steering (AC #1)", async () => {
    beforeRestart("success-single", 6, 20);
    const offset = hostRow().processedOffset;
    expect(offset).toBeGreaterThan(0);
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "steer" },
    ]);
    // Caught up to the end of the file, the stored output continuing what was there.
    expect(hostRow().processedOffset).toBe(statSync(w.f.eventFile).size);
    expect(w.signals).toEqual([]);
    // The message written while the daemon was down is counted once.
    expect(
      w.f.office.all("select message_id from usage_messages where office_id = $office_id"),
    ).toEqual([{ message_id: "msg-1" }]);
    expect(d.control.isTracked(w.f.run)).toBe(true);
    expect(w.next).toEqual([]);
    // A second re-attach leaves the followed run alone.
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([]);
  });

  it("a living host whose socket is gone: one verified SIGTERM, then the story parks worker-failed once it exits (0005)", async () => {
    w.answers = false;
    recordedStart();
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "stopped" },
    ]);
    // Exactly one SIGTERM, to the verified host PID alone; nothing goes over the socket.
    expect(w.signals).toEqual([[4242, "SIGTERM"]]);
    expect(w.sent).toEqual([]);
    expect(d.control.isTracked(w.f.run)).toBe(false);
    const notice = loggedEvents(w.f.office).find(
      (event) =>
        event.type === "engine.notice" &&
        (event.data as { code?: string }).code === REATTACH_NOTICES.hostStopped,
    );
    expect((notice?.data as { text?: string } | undefined)?.text).toContain("SIGTERM");
    // Still alive at the first check: the story waits for it.
    w.f.t.clock.advance(EXIT_CHECK_MS);
    await Bun.sleep(1);
    expect(parks()).toEqual([]);
    // A second pass of this daemon signals nothing more.
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([]);
    expect(w.signals).toHaveLength(1);
    // The host exits: the story parks worker-failed, and the host is closed out.
    w.alive = false;
    w.f.t.clock.advance(EXIT_CHECK_MS);
    for (let i = 0; i < 50 && parks().length === 0; i += 1) await Bun.sleep(1);
    await d.control.idle();
    expect(parks()).toEqual([
      ["worker-failed", hostStoppedDetail(4242, "its socket is gone", null)],
    ]);
    expect(findRun(w.f.office, w.f.run)?.endedAt).not.toBeNull();
    for (let i = 0; i < 50 && hostRow().endedAt === null; i += 1) await Bun.sleep(1);
    expect(hostRow().endedAt).not.toBeNull();
    expect(w.signals).toHaveLength(1);
    expect(w.next).toEqual([]);
  });

  it("a living host whose socket is silent is stopped the same way (0005)", async () => {
    w.answers = false;
    w.silence = "timeout";
    recordedStart();
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "stopped" },
    ]);
    expect(w.signals).toEqual([[4242, "SIGTERM"]]);
  });

  it("never signals a living host it cannot verify: the story parks at once, with the reason (0005)", async () => {
    w.answers = false;
    w.command = "/usr/bin/vim notes.txt";
    recordedStart();
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "stopped" },
    ]);
    await d.control.idle();
    expect(w.signals).toEqual([]);
    const [park] = parks();
    expect(park?.[0]).toBe("worker-failed");
    expect(park?.[1]).toContain("dipo sent it no signal");
    expect(park?.[1]).toContain("does not run");
  });

  it("never signals a reused PID: another start time is no living host (0005)", async () => {
    w.answers = false;
    recordedStart();
    // The PID now belongs to a process that started a minute after the recorded host.
    w.startTimeMs += 60_000;
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "hostLost" },
    ]);
    await d.control.idle();
    expect(w.signals).toEqual([]);
  });

  it("a dead host with exit.json: the remaining events and the exit are processed (AC #3)", async () => {
    w.alive = false;
    beforeRestart("success-single", 6);
    writeExitFile();
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "exited" },
    ]);
    await d.control.idle();
    expect(agentRow()?.end_reason).toBe("exited");
    expect(hostRow().exitCode).toBe(0);
    expect(hostRow().endedAt).not.toBeNull();
    expect(d.control.isTracked(w.f.run)).toBe(false);
    expect(w.next).toEqual([]);
  });

  it("an exit.json of an earlier host of the run does not count as this host's", async () => {
    w.alive = false;
    beforeRestart("success-single", 6, 20);
    // The earlier host's file ends where this host's lines start.
    writeExitFile({ finalOffset: 0 });
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "hostLost" },
    ]);
  });

  it("a dead host without exit.json: host-lost, usage finalized, the story parks with no resume (AC #4, AC #9)", async () => {
    // A real process that has exited: its PID is the host's, and the real process probe finds nothing for it.
    const exited = Bun.spawn(["true"]);
    await exited.exited;
    w.alive = false;
    beforeRestart("success-single", 6, 20);
    w.f.office.immediate(() =>
      w.f.office.run("update worker_hosts set pid = $pid where office_id = $office_id", {
        pid: exited.pid,
      }),
    );
    const d = daemon({ probe: systemProcessProbe(currentPlatform()) });
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "hostLost" },
    ]);
    await d.control.idle();
    expect(agentRow()?.end_reason).toBe("host-lost");
    expect(w.next).toEqual([]);
    expect(parks()).toEqual([["worker-failed", HOST_LOST_WHY]]);
    expect(findRun(w.f.office, w.f.run)?.ending).toBe("parked");
    // The dead agent's usage is final once it ends.
    expect(
      w.f.office
        .all<{ final: number }>(
          "select final from usage_totals where office_id = $office_id and agent_id = $agent",
          { agent: w.f.agent },
        )
        .every((row) => row.final === 1),
    ).toBe(true);
    expect(countDaily()).toBeGreaterThan(0);
  });

  it("a reattached dead run parks and counts usage from its host events", async () => {
    w.alive = false;
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    await d.reattacher.reattach(w.f.office.officeId);
    await d.control.idle();
    expect(agentRow()?.end_reason).toBe("host-lost");
    expect(w.next).toEqual([]);
    const streamed = w.f.office.get<{ input: number; output: number }>(
      `select coalesce(sum(input), 0) as input, coalesce(sum(output), 0) as output
         from usage_messages where office_id = $office_id and agent_id = $agent`,
      { agent: w.f.agent },
    );
    expect(streamed?.input).toBeGreaterThan(0);
    // The totals hold the host's input; its output joins them at a turn end, which this host never sent.
    expect(
      w.f.office.get<{ input: number }>(
        `select sum(input) as input from usage_totals
           where office_id = $office_id and agent_id = $agent`,
        { agent: w.f.agent },
      )?.input,
    ).toBe(streamed?.input);
  });

  it("a dead host's leftover output is stored and sent as work.output, once (host-lost)", async () => {
    w.alive = false;
    beforeRestart("interrupt", 18, 28);
    const d = daemon();
    await d.reattacher.reattach(w.f.office.officeId);
    await d.control.idle();
    w.f.t.clock.advance(1_000);
    expectOutputSentOnce();
  });

  it("a steered host's output is sent as work.output contiguously, without duplicates", async () => {
    beforeRestart("interrupt", 18, 28);
    const d = daemon();
    await d.reattacher.reattach(w.f.office.officeId);
    w.f.t.clock.advance(1_000);
    await d.control.idle();
    expectOutputSentOnce();
  });

  it("a dead host after an earlier crash parks worker-failed without a resume (AC #4)", async () => {
    w.alive = false;
    w.f.office.immediate(() =>
      w.f.office.run(
        `insert into agents (office_id, agent_id, run_id, role, model, started_at, ended_at,
           end_reason)
         values ($office_id, 'agt_earlier', $run, 'developer', 'haiku', 0, 0, 'crashed')`,
        { run: w.f.run },
      ),
    );
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    await d.reattacher.reattach(w.f.office.officeId);
    await d.control.idle();
    expect(w.next).toEqual([]);
    expect(parks()).toEqual([["worker-failed", HOST_LOST_WHY]]);
  });

  it("a restart while a lost host is decided parks it again (AC #4)", async () => {
    w.alive = false;
    beforeRestart("success-single", 6, 20);
    // The previous daemon recorded the loss but stopped before the resume started.
    w.f.office.immediate(() =>
      w.f.office.run(
        `update agents set ended_at = 1, end_reason = 'host-lost'
          where office_id = $office_id and agent_id = $agent`,
        { agent: w.f.agent },
      ),
    );
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([]);
    expect(await d.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(w.next).toEqual([]);
    expect(parks()).toEqual([["worker-failed", HOST_LOST_WHY]]);
  });

  it("never starts a session next to a living host, and checks the caps after the catch-up (AC #5, AC #6)", async () => {
    w.caps = { ...ROOMY, budgetTokens: 10 };
    startBudget(10);
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    await d.reattacher.reattach(w.f.office.officeId);
    await d.control.idle();
    expect(w.next).toEqual([]);
    // Over its caps after the catch-up: the stop sequence went to the host and the story parked.
    expect(w.sent).toEqual([encode({ kind: "stop" })]);
    expect(parks()[0]?.[0]).toBe("budget-exceeded");
  });

  it("counts the caps of a run resumed after a long park from its work, not its park (DIPO-75)", async () => {
    w.caps = { ...ROOMY, maxMinutes: 30 };
    // The run stood parked a day before an answer reopened it, then worked 5 more minutes.
    w.f.office.immediate(() =>
      w.f.office.run(
        "update runs set parked_ms = $parked where office_id = $office_id and run_id = $run",
        { parked: 24 * 60 * 60_000, run: w.f.run },
      ),
    );
    w.f.t.clock.advance(24 * 60 * 60_000 + 5 * 60_000);
    beforeRestart("success-single", 6, 20);
    const d = daemon();
    await d.reattacher.reattach(w.f.office.officeId);
    await d.control.idle();
    expect(d.control.isTracked(w.f.run)).toBe(true);
    expect(w.sent).toEqual([]);
    expect(parks()).toEqual([]);
  });

  it("an event file that changed while the daemon was down parks the run worker-failed (AC #7)", async () => {
    beforeRestart("success-single", 10, 10);
    truncateSync(w.f.eventFile, 10);
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "fileChanged" },
    ]);
    await d.control.idle();
    expect(parks()).toEqual([["worker-failed", EVENT_FILE_CHANGED]]);
    expect(w.sent).toEqual([encode({ kind: "stop" })]);
  });

  it("an ingest.fileChanged report a previous daemon left parks the run worker-failed (AC #7)", async () => {
    beforeRestart("success-single", 10, 10);
    w.f.office.immediate(() =>
      w.f.office.run(
        `update ingest_cursors set changed_at = 1, changed_detail = 'event file replaced'
          where office_id = $office_id and run_id = $run`,
        { run: w.f.run },
      ),
    );
    const d = daemon();
    await d.reattacher.reattach(w.f.office.officeId);
    await d.control.idle();
    expect(parks()).toEqual([["worker-failed", EVENT_FILE_CHANGED]]);
  });
});

/** Every stored worker output chunk is covered by `work.output` entries exactly once, in order. */
function expectOutputSentOnce(): void {
  const chunks = w.f.office.all<{ from_offset: number; to_offset: number }>(
    `select from_offset, to_offset from output_chunks
      where office_id = $office_id and run_id = $run and source = 'worker' order by from_offset`,
    { run: w.f.run },
  );
  expect(chunks.length).toBeGreaterThan(0);
  const sent = loggedEvents(w.f.office)
    .filter((event) => event.type === "work.output")
    .map((event) => event.data as { from: number; to: number });
  expect(sent.length).toBeGreaterThan(0);
  expect(sent[0]?.from).toBe(chunks[0]?.from_offset);
  for (let i = 1; i < sent.length; i += 1) expect(sent[i]?.from).toBe(sent[i - 1]?.to);
  expect(sent.at(-1)?.to).toBe(chunks.at(-1)?.to_offset);
}

function countDaily(): number {
  return (
    w.f.office.get<{ n: number }>(
      "select count(*) as n from usage_daily where office_id = $office_id",
    )?.n ?? 0
  );
}

/** The specs the resumer's worker prepared, the last one being the session it started. */
const preparedSpecs: {
  readonly taskMessage: string;
  readonly systemFile: string;
  readonly caps: Caps;
  readonly model: string;
  readonly effort?: string;
}[] = [];

/** The real `RunResumer` on fakes: the given host starter and probe. */
function realResumer(
  hosts: ConstructorParameters<typeof RunResumer>[0]["hosts"],
  extra: Partial<
    Pick<
      ConstructorParameters<typeof RunResumer>[0],
      | "probe"
      | "hostExitWaitMs"
      | "ingest"
      | "story"
      | "handoff"
      | "workspace"
      | "git"
      | "boxes"
      | "boxSync"
      | "catchUp"
      | "control"
      | "warn"
    >
  > = {},
  config: OfficeConfig = OFFICE_DEFAULTS,
  /** The launch checks; by default a pass that records the spec. */
  prepare?: WorkerPort["prepare"],
): RunResumer {
  const worker: WorkerPort = {
    id: "claude-cli",
    reportSchema: REPORT_JSON_SCHEMAS,
    adapter: () =>
      ({
        id: "claude-cli",
        probe: async () => ({ version: "2.1.0" }),
        interpret: claude.interpret,
      }) as unknown as WorkerAdapter,
    prepare:
      prepare ??
      (async (spec) => {
        preparedSpecs.push(spec);
        return {
          ok: true,
          plan: { argv: ["/bin/true"], env: {}, cwd: "/", files: [], stdin: [] },
        };
      }),
    initialState: () => ({}),
    encode,
    result: (state, exit) => claudeResult(state as unknown as ClaudeParseState, exit),
    sessionFacts: () => ({ lastReport: null }),
  };
  return new RunResumer({
    stories: backlogLayout,
    clock: w.f.t.clock,
    ids: w.f.t.ids,
    offices: {
      get: () => w.f.office,
      config: () => config,
    },
    worker,
    // The branch tip a new session's workspace is read at; the workspace itself is a fake.
    git: () =>
      ({
        commonDir: join(w.dir, "git"),
        mainWorktree: w.dir,
        run: async <T>(fn: (session: unknown) => Promise<T>) =>
          fn({ repository: {}, ok: async () => `${"f".repeat(40)}\n` }),
      }) as unknown as ReturnType<NonNullable<ConstructorParameters<typeof RunResumer>[0]["git"]>>,
    // Every next session is a new one with a handoff (0008): a story and its workspace to build it.
    story: async () => storyOf(),
    workspace,
    runtimeDir: join(w.dir, "rt"),
    tmpRoot: join(w.dir, "tmp"),
    hosts,
    ingest: { start: () => undefined },
    control: { track: () => undefined },
    ...extra,
  });
}

/** The run's next session after a crash, as worker outcomes ask for it. */
function nextRequest(): NextSessionRequest {
  const run = findRun(w.f.office, w.f.run);
  if (run === null) throw new Error("no run");
  return {
    office: w.f.office.officeId as OfficeId,
    run,
    work: w.work,
    why: "a crash",
    caps: ROOMY,
    startedAt: 0,
  };
}

describe("restart windows of DIPO-51's review", () => {
  it("a stop while the next session's host starts: the new agent is recorded with its host, so the restart follows it (window 1)", async () => {
    w.alive = false;
    beforeRestart("terminated", 0);
    w.f.office.immediate(() =>
      w.f.office.run(
        `update agents set end_reason = 'crashed', session_id = 'session-1'
          where office_id = $office_id and agent_id = $agent`,
        { agent: w.f.agent },
      ),
    );
    // The resumer reads the run's event file in the run directory under the office's git dir.
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    copyFileSync(w.f.eventFile, join(runDir, "events.ndjson"));
    const sizeBefore = statSync(w.f.eventFile).size;
    let recorded: string | null = null;
    const resumer = realResumer({
      // The host started and is recorded, then the daemon stops inside the await.
      start: (office, options) => {
        recordWorkerHost(
          office,
          {
            pid: 4243,
            startTimeMs: 0,
            runId: options.runId,
            agentId: options.agentId,
            socketPath: join(w.dir, "host.sock"),
            protocolVersion: 1,
            runDir,
            eventFile: join(runDir, "events.ndjson"),
            launchDeadline: w.f.t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
          },
          w.f.t.clock,
          {
            ...(options.processedOffset === undefined
              ? {}
              : { processedOffset: options.processedOffset }),
            ...(options.record === undefined ? {} : { record: options.record }),
          },
        );
        recorded = options.agentId;
        return new Promise(() => undefined);
      },
    });
    void resumer.next(nextRequest());
    const wasRecorded = () => recorded !== null;
    for (let i = 0; i < 50 && !wasRecorded(); i += 1) await Bun.sleep(1);
    expect(recorded).not.toBeNull();
    // The new agent and its start offset were written with its host row.
    expect(agentRow(recorded as unknown as string)?.ended_at).toBeNull();
    expect(hostRow().agentId).toBe(recorded as unknown as string);
    expect(hostRow().processedOffset).toBe(sizeBefore);

    // The restart: redispatch starts no second session, and re-attach follows the new host.
    w.alive = true;
    const d = daemon();
    expect(await d.outcomes.redispatch(w.f.office.officeId)).toBe(0);
    expect(w.next).toEqual([]);
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: recorded as unknown as string, outcome: "steer" },
    ]);
  });

  it("the host signals end with the next session's agent, so one its first pass raises stays raised", async () => {
    beforeRestart("terminated", 0);
    w.f.office.immediate(() => {
      w.f.office.run(
        `update agents set ended_at = 1, end_reason = 'exited', session_id = 'session-1'
          where office_id = $office_id and agent_id = $agent`,
        { agent: w.f.agent },
      );
      // The restart's host signal.
      raiseSignal(w.f.office, w.f.run, "host-lost", 1);
    });
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    copyFileSync(w.f.eventFile, join(runDir, "events.ndjson"));
    const resumer = realResumer(
      {
        start: async (office, options) => {
          const host = {
            pid: 4243,
            startTimeMs: 0,
            runId: options.runId,
            agentId: options.agentId,
            socketPath: join(w.dir, "host.sock"),
            protocolVersion: 1,
            runDir,
            eventFile: join(runDir, "events.ndjson"),
            launchDeadline: w.f.t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
          };
          recordWorkerHost(office, host, w.f.t.clock, {
            ...(options.processedOffset === undefined
              ? {}
              : { processedOffset: options.processedOffset }),
            ...(options.record === undefined ? {} : { record: options.record }),
          });
          return host;
        },
      },
      {
        probe: async () => null,
        // The first pass, synchronous in `start`, raises a host signal again.
        ingest: {
          start: (office) => {
            office.immediate(() => raiseSignal(office, w.f.run, "host-lost", 2));
          },
        },
      },
    );
    const outcome = await resumer.next(nextRequest());
    expect(outcome.kind).toBe("started");
    expect(signals()).toEqual(["host-lost"]);
    const cleared = loggedEvents(w.f.office)
      .filter((event) => event.type === "work.observed")
      .map((event) => (event.data as { signal: string }).signal);
    expect(cleared).toEqual(["host-lost"]);
  });

  it("a new session clears the old session's no-output, so a resumed run is not stuck before its first line (DIPO-352)", async () => {
    beforeRestart("terminated", 0);
    w.f.office.immediate(() => {
      w.f.office.run(
        `update agents set ended_at = 1, end_reason = 'exited', session_id = 'session-1'
          where office_id = $office_id and agent_id = $agent`,
        { agent: w.f.agent },
      );
      // The old session went silent past the stall wait.
      markStuck(w.f.office, w.f.run, 1);
    });
    expect(signals()).toEqual(["no-output"]);
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    copyFileSync(w.f.eventFile, join(runDir, "events.ndjson"));
    const resumer = realResumer(
      {
        start: async (office, options) => {
          const host = {
            pid: 4243,
            startTimeMs: 0,
            runId: options.runId,
            agentId: options.agentId,
            socketPath: join(w.dir, "host.sock"),
            protocolVersion: 1,
            runDir,
            eventFile: join(runDir, "events.ndjson"),
            launchDeadline: w.f.t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
          };
          recordWorkerHost(office, host, w.f.t.clock, {
            ...(options.processedOffset === undefined
              ? {}
              : { processedOffset: options.processedOffset }),
            ...(options.record === undefined ? {} : { record: options.record }),
          });
          return host;
        },
      },
      { probe: async () => null, ingest: { start: () => {} } },
    );
    const outcome = await resumer.next(nextRequest());
    expect(outcome.kind).toBe("started");
    expect(signals()).toEqual([]);
    expect(observed()).toEqual(["no-output"]);
    expect(workView(w.f.office, w.f.run)?.health).not.toBe("stuck");
  });

  it("gives the CLI the developer's remaining turns and tokens, a reviewer's usage left out (0002)", async () => {
    beforeRestart("terminated", 0);
    const before = runTotals(w.f.office, w.f.run, 0, 0);
    w.f.office.immediate(() => {
      w.f.office.run(
        `update agents set ended_at = 1, end_reason = 'exited', session_id = 'session-1'
          where office_id = $office_id and agent_id = $agent`,
        { agent: w.f.agent },
      );
      // A reviewer of the same run spent 40 turns and 5,000 budget tokens: its own caps, not the story's.
      w.f.office.run(
        `insert into agents (office_id, agent_id, run_id, role, model, started_at, ended_at)
         values ($office_id, 'agt_reviewer', $run, 'reviewer', 'opus', 0, 0)`,
        { run: w.f.run },
      );
      w.f.office.run(
        `insert into usage_totals (office_id, run_id, agent_id, model, role, tier, input, turns,
           updated_at)
         values ($office_id, $run, 'agt_reviewer', 'opus', 'reviewer', 'M', 5000, 40, 0)`,
        { run: w.f.run },
      );
    });
    const used = runTotals(w.f.office, w.f.run, 0, 0);
    expect(used.turns).toBe(before.turns);
    expect(used.budgetTokens).toBe(before.budgetTokens);
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    copyFileSync(w.f.eventFile, join(runDir, "events.ndjson"));
    const resumer = realResumer(
      {
        start: async (office, options) => {
          const host = {
            pid: 4243,
            startTimeMs: 0,
            runId: options.runId,
            agentId: options.agentId,
            socketPath: join(w.dir, "host.sock"),
            protocolVersion: 1,
            runDir,
            eventFile: join(runDir, "events.ndjson"),
            launchDeadline: w.f.t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
          };
          recordWorkerHost(office, host, w.f.t.clock, {
            ...(options.processedOffset === undefined
              ? {}
              : { processedOffset: options.processedOffset }),
            ...(options.record === undefined ? {} : { record: options.record }),
          });
          return host;
        },
      },
      { probe: async () => null },
    );
    const outcome = await resumer.next(nextRequest());
    expect(outcome.kind).toBe("started");
    const caps = preparedSpecs.at(-1)?.caps;
    // The tier's turns and budget minus the developer's own; the reviewer's count against neither.
    expect(caps?.maxTurns).toBe(OFFICE_DEFAULTS.tiers.M.maxTurns - before.turns);
    expect(caps?.budgetTokens).toBe(ROOMY.budgetTokens - used.budgetTokens);
  });

  it("the next session waits for an earlier host of the run, then refuses with run.hostAlive (AC #5)", async () => {
    beforeRestart("terminated", 0);
    let starts = 0;
    const resumer = realResumer(
      {
        start: () => {
          starts += 1;
          return new Promise(() => undefined);
        },
      },
      {
        probe: async (pid) => ({ pid, startTimeMs: 0, zombie: false, command: "dipo" }),
        hostExitWaitMs: 0,
      },
    );
    w.f.office.immediate(() =>
      w.f.office.run(
        "update agents set session_id = 'session-1' where office_id = $office_id and agent_id = $agent",
        { agent: w.f.agent },
      ),
    );
    expect(await resumer.next(nextRequest())).toEqual({
      kind: "hostAlive",
      code: "run.hostAlive",
      pid: 4242,
    });
    expect(starts).toBe(0);
  });

  it("merges nothing, takes no part and copies nothing while an earlier host of the run still runs (DIPO-464)", async () => {
    beforeRestart("terminated", 0);
    const asked: string[] = [];
    const resumer = realResumer(
      { start: () => new Promise(() => undefined) },
      {
        probe: async (pid) => ({ pid, startTimeMs: 0, zombie: false, command: "dipo" }),
        hostExitWaitMs: 0,
        catchUp: async () => {
          asked.push("merge");
          return { kind: "none" };
        },
        boxSync: async () => {
          asked.push("copy");
        },
      },
    );
    expect(await resumer.next({ ...nextRequest(), catchUp: true })).toMatchObject({
      kind: "hostAlive",
      pid: 4242,
    });
    expect(asked).toEqual([]);
  });

  it("a stop between the new-session intent's resolution and the next session decides by the tag (window 2)", async () => {
    // crash-zeroed: an execution error while the worker waits is a `new-session` intent, tag `new-session:error`.
    // The first daemon's next session never returns: the daemon stops inside its await.
    w.hang = true;
    const first = daemon();
    first.control.track(w.f.office.officeId, {
      runId: w.f.run,
      work: w.work,
      caps: ROOMY,
      startedAt: w.f.t.clock.now(),
    });
    appendLines(w.f.eventFile, hostLines(readRecording(join(RECORDINGS_DIR, "crash-zeroed"))));
    first.ingest.attach(
      w.f.office,
      { runId: w.f.run, agentId: w.f.agent },
      target(w.f, claude, START, { budgetLimit: ROOMY.budgetTokens }),
      null,
    );
    for (let i = 0; i < 200 && w.next.length === 0; i += 1) await Bun.sleep(1);
    expect(w.next).toHaveLength(1);
    // At the window, the intent's resolution and the agent's end reason are both stored.
    expect(runIntents(w.f.office, w.f.run).map((intent) => [intent.kind, intent.outcome])).toEqual([
      ["new-session", "reassigned"],
    ]);
    expect(agentRow()?.end_reason).toBe("crashed");

    // The restart decides by the recorded decision: the next session, not the adapter's result.
    w.hang = false;
    const second = daemon();
    expect(await second.outcomes.redispatch(w.f.office.officeId)).toBe(1);
    expect(w.next).toHaveLength(2);
    expect(w.next[1]?.why).toBe("a crash decided before the daemon restarted");
    expect(parks()).toEqual([]);
  });
});

/**
 * The previous daemon stopped between writing the host row and recording the spawned host; the
 * row names host protocol `protocol`, this binary's by default, whose hosts carry a launch
 * deadline.
 */
function makePending(protocol: number = HOST_PROTOCOL_VERSION): void {
  w.f.office.immediate(() => {
    w.f.office.run(
      `update worker_hosts set pending = 1, pid = 0, start_time_ms = 0, protocol_version = $protocol
        where office_id = $office_id and run_id = $run`,
      { run: w.f.run, protocol },
    );
    // A pending row carries its session's agent (DIPO-564).
    recordAgent(w.f.office, {
      agentId: w.f.agent,
      runId: w.f.run,
      role: "developer",
      model: "haiku",
      startedAt: w.f.t.clock.now(),
    });
  });
}

function endRunByHand(): void {
  w.f.office.immediate(() =>
    w.f.office.run(
      "update runs set ended_at = $at, end_kind = 'parked' where office_id = $office_id",
      { at: w.f.t.clock.now() },
    ),
  );
}

/** Stops one daemon's timers and followers, as its process ending would. */
function stopDaemon(d: Daemon): void {
  d.control.close();
  d.ingest.close();
  d.reattacher.close();
}

/** Advances the clock in `stepMs` steps, letting real I/O run between them, until `done`. */
async function advanceUntil(done: () => boolean, stepMs = 25): Promise<void> {
  for (let i = 0; i < 2_000 && !done(); i += 1) {
    w.f.t.clock.advance(stepMs);
    await Bun.sleep(1);
  }
  expect(done()).toBe(true);
}

/** Advances the clock in connect-retry steps until `promise` settles. */
async function settled<T>(promise: Promise<T>): Promise<T> {
  const state = { done: false };
  void promise.finally(() => {
    state.done = true;
  });
  for (let i = 0; i < 1_000; i += 1) {
    if (state.done) break;
    await Bun.sleep(0);
    w.f.t.clock.advance(25);
  }
  return promise;
}

describe("re-attach of hosts left pending and of ended runs (0005)", () => {
  it("records the host a pending row stands for by the PID its socket names, and follows it; no second host starts", async () => {
    beforeRestart("success-single", 6, 20);
    makePending();
    w.hostPid = 4343;
    w.startTimeMs = w.f.t.clock.now();
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "steer" },
    ]);
    expect(hostRow()).toMatchObject({ pending: false, pid: 4343, startTimeMs: w.startTimeMs });
    expect(d.control.isTracked(w.f.run)).toBe(true);
    expect(w.next).toEqual([]);
    expect(parks()).toEqual([]);
  });

  it("asks a pending row whose socket did not answer again until it does: then re-attaches it, with no signal (DIPO-386)", async () => {
    beforeRestart("success-single", 6, 20);
    makePending();
    w.answers = false;
    w.hostPid = 4343;
    w.hostVersion = 3;
    w.startTimeMs = w.f.t.clock.now();
    const d = daemon();
    // The first ask times out: the row stays pending and the run waits, neither parked nor stopped.
    expect(await settled(d.reattacher.reattach(w.f.office.officeId))).toEqual([]);
    expect(hostRow()).toMatchObject({ pending: true, pid: 0 });
    expect(d.control.isTracked(w.f.run)).toBe(false);
    // The host binds its socket later, before its launch deadline; no second restart is needed.
    w.answers = true;
    await advanceUntil(() => d.control.isTracked(w.f.run));
    expect(w.f.t.clock.now()).toBeLessThan(hostLaunchDeadline(hostRow().startedAt));
    expect(hostRow()).toMatchObject({ pending: false, pid: 4343, startTimeMs: w.startTimeMs });
    // Claimed once, and only after its verified PID was recorded.
    expect(w.ops).toEqual([["claim", false]]);
    expect(w.signals).toEqual([]);
    expect(parks()).toEqual([]);
    expect(w.next).toEqual([]);
  });

  it("keeps a pending row no live host answers for until its launch deadline: then the row goes and its exit is decided as a crash, one fresh session (DIPO-386, DIPO-564)", async () => {
    makePending();
    w.answers = false;
    writeFileSync(join(w.dir, LAUNCH_FILE), JSON.stringify({ run: w.f.run, agent: w.f.agent }));
    const deadline = hostLaunchDeadline(hostRow().startedAt);
    const d = daemon();
    // The launch goes at once, so a host that has not read it starts nothing; the row stays.
    expect(await settled(d.reattacher.reattach(w.f.office.officeId))).toEqual([]);
    expect(existsSync(join(w.dir, LAUNCH_FILE))).toBe(false);
    expect(workerHostsOf(w.f.office, w.f.run)).toHaveLength(1);
    expect(w.next).toEqual([]);
    await advanceUntil(() => w.next.length > 0, 250);
    // Decided at the launch deadline the host itself stops at, not before.
    expect(w.f.t.clock.now()).toBeGreaterThanOrEqual(deadline);
    await d.control.idle();
    expect(workerHostsOf(w.f.office, w.f.run)).toEqual([]);
    // 0008's crash row: the agent ends crashed and one fresh session with a handoff starts.
    expect(agentRow()).toMatchObject({ end_reason: "crashed" });
    expect(w.next.map((next) => next.why)).toEqual([`a crash (${HOST_UNCLAIMED_WHY})`]);
    expect(parks()).toEqual([]);
    // Nothing to stop.
    expect(w.sent).toEqual([]);
    expect(w.signals).toEqual([]);
  });

  it("decides a pending row found after its launch deadline at once, without asking its socket (DIPO-386)", async () => {
    makePending();
    w.f.t.clock.advance(HOST_LAUNCH_DEADLINE_MS);
    let asked = 0;
    const d = daemon({
      connect: async () => {
        asked += 1;
        return { ok: true, client: fakeClient() };
      },
    });
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "unclaimed" },
    ]);
    await d.control.idle();
    expect(asked).toBe(0);
    expect(w.signals).toEqual([]);
    expect(w.next).toHaveLength(1);
  });

  it("never takes a process that is not this run's host for a pending row: it is decided at the deadline, with no signal", async () => {
    makePending();
    w.command = "/usr/bin/vim notes.txt";
    const d = daemon();
    expect(await settled(d.reattacher.reattach(w.f.office.officeId))).toEqual([]);
    await advanceUntil(() => w.next.length > 0, 250);
    expect(agentRow()).toMatchObject({ end_reason: "crashed" });
    expect(parks()).toEqual([]);
    expect(w.signals).toEqual([]);
  });
  it("stops asking a pending row once its run ended meanwhile: the row goes, nothing is claimed or signalled (DIPO-386)", async () => {
    makePending();
    w.answers = false;
    const d = daemon();
    expect(await settled(d.reattacher.reattach(w.f.office.officeId))).toEqual([]);
    endRunByHand();
    w.answers = true;
    await advanceUntil(() => workerHostsOf(w.f.office, w.f.run).length === 0);
    expect(d.control.isTracked(w.f.run)).toBe(false);
    expect(w.signals).toEqual([]);
  });

  it("closes out a dead host of an ended run with its exit.json after a second restart (AC #2)", async () => {
    beforeRestart("success-single", 6);
    endRunByHand();
    w.alive = false;
    writeExitFile({ code: 143, signal: "SIGTERM", signalInferred: true });
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "closedOut" },
    ]);
    expect(hostRow()).toMatchObject({ exitCode: 143, exitSignal: "SIGTERM" });
    expect(hostRow().endedAt).not.toBeNull();
    expect(agentRow()?.end_reason).toBe("exited");
    expect(w.next).toEqual([]);
    // Closed for good: the next restart has nothing to do.
    stopDaemon(d);
    expect(await daemon().reattacher.reattach(w.f.office.officeId)).toEqual([]);
  });

  it("closes out a dead host of an ended run without exit.json as lost (AC #2)", async () => {
    beforeRestart("success-single", 6, 20);
    endRunByHand();
    w.alive = false;
    const d = daemon();
    expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "closedOut" },
    ]);
    expect(hostRow().endedAt).not.toBeNull();
    expect(agentRow()?.end_reason).toBe("host-lost");
    expect(w.next).toEqual([]);
    expect(
      w.f.office.get<{ final: number }>(
        "select min(final) as final from usage_totals where office_id = $office_id and agent_id = $agent",
        { agent: w.f.agent },
      )?.final,
    ).toBe(1);
    // Closed for good: a later restart reads nothing again.
    stopDaemon(d);
    expect(await daemon().reattacher.reattach(w.f.office.officeId)).toEqual([]);
  });

  it("stops a living host of an ended run with one verified SIGTERM per restart, and closes it out once it exits", async () => {
    recordedStart();
    beforeRestart("success-single", 6, 20);
    endRunByHand();
    const first = daemon();
    expect(await first.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "stopEnded" },
    ]);
    expect(w.signals).toEqual([[4242, "SIGTERM"]]);
    stopDaemon(first);
    // A later restart still finds the open row and stops it again.
    const second = daemon();
    expect(await second.reattacher.reattach(w.f.office.officeId)).toEqual([
      { run: w.f.run, agent: w.f.agent, outcome: "stopEnded" },
    ]);
    expect(await second.reattacher.reattach(w.f.office.officeId)).toEqual([]);
    expect(w.signals).toHaveLength(2);
    expect(hostRow().endedAt).toBeNull();
    // The host ends: the rest of its lines with the exit, then exit.json.
    appendLines(
      w.f.eventFile,
      hostLines(readRecording(join(RECORDINGS_DIR, "success-single"))).slice(20),
    );
    writeExitFile();
    w.alive = false;
    w.f.t.clock.advance(EXIT_CHECK_MS);
    for (let i = 0; i < 50 && hostRow().endedAt === null; i += 1) await Bun.sleep(1);
    expect(hostRow().endedAt).not.toBeNull();
    expect(hostRow().exitCode).toBe(0);
    expect(agentRow()?.end_reason).toBe("exited");
    expect(w.next).toEqual([]);
  });
});

/** The run's first session with its pack, ready for its next session. */
function firstSession(): void {
  beforeRestart("terminated", 0);
  w.f.office.immediate(() => {
    w.f.office.run(
      `update agents set ended_at = 1, end_reason = 'crashed', session_id = 'session-1'
        where office_id = $office_id and agent_id = $agent`,
      { agent: w.f.agent },
    );
  });
}

const hosts: Parameters<typeof realResumer>[0] = {
  start: async (office, options) => {
    const runDir = join(w.dir, "git", "dipo", "runs", options.runId);
    const host = {
      pid: 4243,
      startTimeMs: 0,
      runId: options.runId,
      agentId: options.agentId,
      socketPath: join(w.dir, "host.sock"),
      protocolVersion: 1,
      runDir,
      eventFile: join(runDir, "events.ndjson"),
      launchDeadline: w.f.t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
    };
    recordWorkerHost(office, host, w.f.t.clock, {
      ...(options.processedOffset === undefined
        ? {}
        : { processedOffset: options.processedOffset }),
      ...(options.record === undefined ? {} : { record: options.record }),
    });
    return host;
  },
};

const CLI_MAIN = resolve(import.meta.dir, "../../../cli/src/main.ts");
const realProbe = systemProcessProbe(currentPlatform());
/** Time a real host gets to start Bun and read its launch file before its deadline. */
const REAL_HOST_DEADLINE_MS = 4_500;
/** Grace after the launch deadline for the daemon to park the story. */
const REAL_HOST_PARK_GRACE_MS = 5_000;
/** Grace after the park for the real host process to exit. */
const REAL_HOST_EXIT_GRACE_MS = 5_000;
/** Room on top of the waits for a loaded machine, so the test timeout never cuts a wait short. */
const REAL_HOST_MARGIN_MS = 5_000;
/**
 * The timeout of a test that waits for a real host: the launch deadline, the park grace, the exit
 * grace and the margin, added together, so it outlasts every wait the test makes.
 */
const REAL_HOST_TEST_MS =
  REAL_HOST_DEADLINE_MS + REAL_HOST_PARK_GRACE_MS + REAL_HOST_EXIT_GRACE_MS + REAL_HOST_MARGIN_MS;

/**
 * Polls `holds` on the system clock until it holds, or until `untilMs` passes. Returns the time it
 * held. When the wait runs out, fails naming `what` and the milliseconds it waited.
 */
async function waitUntil(
  what: string,
  untilMs: number,
  holds: () => boolean | Promise<boolean>,
): Promise<number> {
  const startedAt = systemClock.now();
  while (!(await holds())) {
    if (systemClock.now() >= untilMs) {
      throw new Error(`${what} ran out after ${systemClock.now() - startedAt} ms`);
    }
    await Bun.sleep(10);
  }
  return systemClock.now();
}

/** Whether a real process runs: a zombie or a PID that is gone does not. */
async function running(pid: number): Promise<boolean> {
  const info = await realProbe(pid);
  return info !== null && !info.zombie;
}

/** A daemon on the shared database that asks real sockets on the manual clock. */
function realSocketDaemon(wrap: (asked: ConnectHostResult) => void = () => {}): Daemon {
  return daemon({
    probe: realProbe,
    connect: async (path, runId) => {
      const asked = await connectHost(path, {
        runId,
        clock: w.f.t.clock,
        timeoutMs: HOST_CONNECT_TIMEOUT_MS,
      });
      wrap(asked);
      return asked;
    },
  });
}

/** The late-host stand-in for the pending row: bound once `gate` exists; ops logged to `ops`. */
function lateHost(): { pid: number; gate: string; ops: () => string[]; kill(): void } {
  const socket = hostRow().socketPath;
  mkdirSync(dirname(socket), { recursive: true });
  const gate = join(w.dir, "bind-now");
  const opsFile = join(w.dir, "late-host-ops");
  const child = Bun.spawn(
    [process.execPath, lateHostScript(join(w.dir, "src")), "daemon", "worker-host", w.f.run],
    {
      env: {
        ...process.env,
        LATE_HOST_SOCKET: socket,
        LATE_HOST_GATE: gate,
        LATE_HOST_OPS: opsFile,
      },
      stdio: ["ignore", "ignore", "ignore"],
    },
  );
  return {
    pid: child.pid,
    gate,
    ops: () =>
      existsSync(opsFile) ? readFileSync(opsFile, "utf8").split("\n").filter(Boolean) : [],
    kill: () => child.kill("SIGKILL"),
  };
}

/**
 * A real `dipo daemon worker-host` for the pending row, run as `dipoCommand`, its launch deadline
 * the row's, `REAL_HOST_DEADLINE_MS` away. Resolves once it has read its launch and bound its
 * socket.
 */
async function realPendingHost(
  dipoCommand: [string, ...string[]],
): Promise<{ host: LaunchedHost; deadline: number }> {
  const startedAt = systemClock.now() - HOST_LAUNCH_DEADLINE_MS + REAL_HOST_DEADLINE_MS;
  w.f.office.immediate(() =>
    w.f.office.run("update worker_hosts set started_at = $at where office_id = $office_id", {
      at: startedAt,
    }),
  );
  const deadline = hostLaunchDeadline(startedAt);
  const real = join(w.dir, "real");
  const env = cleanEnv();
  delete env["BUN_OPTIONS"];
  delete env["BUN_FEATURE_FLAG_NO_ORPHANS"];
  const host = await launchWorkerHost({
    runId: w.f.run,
    agentId: w.f.agent,
    officeDir: join(real, "office"),
    runtimeDir: join(real, "rt"),
    plan: {
      argv: ["/bin/sleep", "600"],
      env: { PATH: "/usr/bin:/bin" },
      cwd: real,
      files: [],
      stdin: [],
    },
    dipoCommand,
    startedAt,
    launchDeadline: deadline,
    env: { ...env, DIPO_HOME: join(real, "state"), DIPO_TMP: real },
    probe: realProbe,
  });
  await waitUntil("the host's socket wait", deadline, () => existsSync(host.socketPath));
  return { host, deadline };
}

/**
 * After the deadline: the row is gone, the session decided as a crash (one fresh session), and the
 * host stopped itself.
 */
async function stoppedItself(host: LaunchedHost, deadline: number, d: Daemon): Promise<void> {
  const parkedAt = await waitUntil(
    "the crash wait after the launch deadline",
    deadline + REAL_HOST_PARK_GRACE_MS,
    () => w.next.length > 0,
  );
  expect(systemClock.now()).toBeGreaterThanOrEqual(deadline);
  await d.control.idle();
  expect(workerHostsOf(w.f.office, w.f.run)).toEqual([]);
  expect(agentRow()).toMatchObject({ end_reason: "crashed" });
  expect(parks()).toEqual([]);
  await waitUntil(
    "the host exit wait after the crash",
    parkedAt + REAL_HOST_EXIT_GRACE_MS,
    async () => !(await running(host.pid)),
  );
  expect(await running(host.pid)).toBe(false);
  expect(JSON.parse(readFileSync(join(host.runDir, EXIT_FILE), "utf8"))).toMatchObject({
    signal: "SIGTERM",
  });
  expect(readFileSync(join(host.runDir, "host.log"), "utf8")).toContain(
    "no daemon claimed the worker host by its launch deadline",
  );
  expect(w.signals).toEqual([]);
  expect(w.sent).toEqual([]);
}

describe("waiting for a real host by time (DIPO-513)", () => {
  it("fails once its time has passed, naming the wait and the milliseconds it waited", async () => {
    const error = await waitUntil("the test wait", systemClock.now() + 100, () => false).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(Error);
    const waited = Number(
      /^the test wait ran out after (\d+) ms$/.exec((error as Error).message)?.[1],
    );
    expect(waited).toBeGreaterThanOrEqual(100);
  });
});

describe("re-attach of real worker host processes left pending (DIPO-386)", () => {
  it("re-attaches a real host that binds its socket after the first ask timed out, at a later ask, and claims it once it is recorded; no signal", async () => {
    beforeRestart("success-single", 6, 20);
    makePending();
    const host = lateHost();
    try {
      const d = realSocketDaemon();
      // The first ask finds no socket for the whole connect timeout: the row stays pending.
      expect(await settled(d.reattacher.reattach(w.f.office.officeId))).toEqual([]);
      expect(hostRow()).toMatchObject({ pending: true, pid: 0 });
      // The host binds now, before its launch deadline, and a later ask of the same daemon finds it.
      writeFileSync(host.gate, "");
      await advanceUntil(() => d.control.isTracked(w.f.run));
      expect(w.f.t.clock.now()).toBeLessThan(hostLaunchDeadline(hostRow().startedAt));
      expect(hostRow()).toMatchObject({ pending: false, pid: host.pid });
      await advanceUntil(() => host.ops().includes("watch"));
      expect(host.ops()).toEqual(["claim", "watch"]);
      expect(await running(host.pid)).toBe(true);
      expect(w.signals).toEqual([]);
      expect(parks()).toEqual([]);
      stopDaemon(d);
    } finally {
      host.kill();
    }
  });

  it("claims nothing when the run ends while its pending host is asked: the row goes, with no signal", async () => {
    makePending();
    const host = lateHost();
    writeFileSync(host.gate, "");
    try {
      const d = realSocketDaemon((asked) => {
        if (asked.ok) endRunByHand();
      });
      await settled(d.reattacher.reattach(w.f.office.officeId));
      await advanceUntil(() => workerHostsOf(w.f.office, w.f.run).length === 0);
      expect(host.ops()).toEqual([]);
      expect(d.control.isTracked(w.f.run)).toBe(false);
      expect(w.signals).toEqual([]);
    } finally {
      host.kill();
    }
  });

  it("claims nothing when the daemon stops between the handshake and the record: the row stays pending for the next daemon", async () => {
    makePending();
    const host = lateHost();
    writeFileSync(host.gate, "");
    try {
      let d: Daemon | null = null;
      d = realSocketDaemon((asked) => {
        if (asked.ok) d?.reattacher.close();
      });
      expect(await settled(d.reattacher.reattach(w.f.office.officeId))).toEqual([]);
      await Bun.sleep(50);
      expect(hostRow()).toMatchObject({ pending: true, pid: 0 });
      expect(host.ops()).toEqual([]);
      expect(w.signals).toEqual([]);
      expect(parks()).toEqual([]);
    } finally {
      host.kill();
    }
  });

  it(
    "a real host that never binds where its row says exits by itself at its launch deadline; its session is decided as a crash, with no signal",
    async () => {
      makePending();
      const { host, deadline } = await realPendingHost([process.execPath, CLI_MAIN]);
      try {
        expect(host.socketPath).not.toBe(hostRow().socketPath);
        const d = daemon({
          clock: systemClock,
          probe: realProbe,
          connect: (path, runId) =>
            connectHost(path, { runId, clock: systemClock, timeoutMs: HOST_CONNECT_TIMEOUT_MS }),
        });
        // The daemon asks the row's socket until the deadline: the recovery step parks the story, or
        // returns while the row still waits and the later ask parks it, by how the timers fall.
        const first = await d.reattacher.reattach(w.f.office.officeId);
        expect(first.filter((done) => done.outcome !== "unclaimed")).toEqual([]);
        await stoppedItself(host, deadline, d);
      } finally {
        if (await running(host.pid)) process.kill(host.pid, "SIGKILL");
      }
    },
    REAL_HOST_TEST_MS,
  );

  it(
    "a real host that answers but fails the identity check is asked once, never claimed, and stops itself at its deadline; no signal",
    async () => {
      makePending();
      // Bun under a name the identity check does not know, as an odd install would show.
      const runtime = join(w.dir, "runtime");
      symlinkSync(process.execPath, runtime);
      const { host, deadline } = await realPendingHost([runtime, CLI_MAIN]);
      try {
        w.f.office.immediate(() =>
          w.f.office.run(
            "update worker_hosts set socket_path = $socket where office_id = $office_id",
            {
              socket: host.socketPath,
            },
          ),
        );
        let answered = 0;
        const d = daemon({
          clock: systemClock,
          probe: realProbe,
          connect: async (path, runId) => {
            const asked = await connectHost(path, {
              runId,
              clock: systemClock,
              timeoutMs: HOST_CONNECT_TIMEOUT_MS,
            });
            if (asked.ok) answered += 1;
            return asked;
          },
        });
        expect(await d.reattacher.reattach(w.f.office.officeId)).toEqual([]);
        expect(hostRow()).toMatchObject({ pending: true, pid: 0 });
        await stoppedItself(host, deadline, d);
        expect(answered).toBe(1);
      } finally {
        if (await running(host.pid)) process.kill(host.pid, "SIGKILL");
      }
    },
    REAL_HOST_TEST_MS,
  );
});

/**
 * The daemon's host starter with the settlement, whose spawn starts nothing and whose start probe
 * finds no process: every start fails after its pending row was written (DIPO-564).
 */
function failingHosts(d: Daemon): HostStarter {
  return settlingHosts(
    systemHostStarter({
      clock: w.f.t.clock,
      runtimeDir: join(w.dir, "rt"),
      dipoCommand: ["/opt/dipo"],
      env: {},
      probe: async () => null,
      spawnDetached: () => ({ pid: 999_999 }),
    }),
    () => d.reattacher,
  );
}

/** Starts a session of the run through `hosts` as a caller does; the error it gets, if any. */
async function startSession(starter: HostStarter, agent: string): Promise<unknown> {
  return starter
    .start(w.f.office, {
      runId: w.f.run,
      agentId: agent,
      officeDir: join(w.dir, "git", "dipo"),
      plan: { argv: ["/bin/true"], env: {}, cwd: "/", files: [], stdin: [] },
      record: () =>
        recordAgent(w.f.office, {
          agentId: agent,
          runId: w.f.run,
          role: "developer",
          model: "haiku",
          startedAt: w.f.t.clock.now(),
        }),
    })
    .then(
      () => null,
      (error: unknown) => error,
    );
}

const claimReleased = (): boolean =>
  w.f.office.get<{ released_at: number | null }>(
    "select released_at from claims where office_id = $office_id and run_id = $run",
    { run: w.f.run },
  )?.released_at != null;

describe("a host whose start probe failed in a running daemon (DIPO-564)", () => {
  beforeEach(() => {
    // The run's first session has not started yet: no host row, its agent recorded with the claim.
    w.f.office.immediate(() => {
      w.f.office.run("delete from worker_hosts where office_id = $office_id");
      recordAgent(w.f.office, {
        agentId: w.f.agent,
        runId: w.f.run,
        role: "developer",
        model: "haiku",
        startedAt: w.f.t.clock.now(),
      });
    });
    w.answers = false;
  });

  it("a developer gets one fresh session at the launch deadline, then parks worker-failed; its claim is not released", async () => {
    const d = daemon();
    const starter = failingHosts(d);
    const first = await startSession(starter, w.f.agent);
    expect(first).toBeInstanceOf(PendingHostError);
    // The pending row stays, with its agent, and nothing is decided before the deadline.
    expect(hostRow()).toMatchObject({ agentId: w.f.agent, pending: true, pid: 0 });
    expect(agentRow()).toEqual({ end_reason: null, ended_at: null });
    const deadline = hostLaunchDeadline(hostRow().startedAt);
    w.f.t.clock.advance(HOST_LAUNCH_DEADLINE_MS - 1_000);
    await Bun.sleep(5);
    expect(w.next).toEqual([]);
    expect(parks()).toEqual([]);

    // The next session's host fails the same way.
    const second = "agt_01JZ0000000000000000000002";
    const secondStart: { error: unknown } = { error: null };
    w.onNext = () => {
      void startSession(starter, second).then((error) => {
        secondStart.error = error;
      });
    };
    await advanceUntil(() => w.next.length > 0);
    expect(w.f.t.clock.now()).toBeGreaterThanOrEqual(deadline);
    await d.control.idle();
    // 0008's crash row: the agent ends crashed and one fresh session with a handoff starts.
    expect(agentRow()).toMatchObject({ end_reason: "crashed" });
    expect(w.next.map((next) => next.why)).toEqual([`a crash (${HOST_UNCLAIMED_WHY})`]);
    expect(parks()).toEqual([]);
    for (let i = 0; i < 50 && secondStart.error === null; i += 1) await Bun.sleep(1);
    expect(secondStart.error).toBeInstanceOf(PendingHostError);
    expect(hostRow()).toMatchObject({ agentId: second, pending: true });

    // At the second row's deadline the run's one resume after a crash is used: worker-failed.
    await advanceUntil(() => parks().length > 0);
    await d.control.idle();
    expect(parks()).toEqual([
      ["worker-failed", `${HOST_UNCLAIMED_WHY}; the run's one resume after a crash was used`],
    ]);
    expect(w.next).toHaveLength(1);
    expect(workerHostsOf(w.f.office, w.f.run)).toEqual([]);
    expect(claimReleased()).toBe(false);
    expect(w.signals).toEqual([]);
    expect(w.sent).toEqual([]);
  });

  it("re-attaches a host that answers for its row after all, and claims it once recorded: nothing is decided", async () => {
    const d = daemon();
    w.hostVersion = 3;
    w.hostPid = 4343;
    w.startTimeMs = w.f.t.clock.now();
    const failed = startSession(failingHosts(d), w.f.agent);
    // The host was slow, not gone: it binds its socket a moment later.
    w.f.t.clock.advance(100);
    w.answers = true;
    expect(await settled(failed)).toBeInstanceOf(PendingHostError);
    await advanceUntil(() => d.control.isTracked(w.f.run));
    expect(hostRow()).toMatchObject({ pending: false, pid: 4343 });
    expect(w.ops).toEqual([["claim", false]]);
    expect(w.next).toEqual([]);
    expect(parks()).toEqual([]);
  });

  it("a session run's row goes at the deadline and its agent ends exited; nothing is re-attached or decided as a crash", async () => {
    w.f.office.immediate(() =>
      w.f.office.run(
        "update runs set kind = 'session', key = null, story_id = null, branch = null where office_id = $office_id",
      ),
    );
    const d = daemon();
    const error = await startSession(failingHosts(d), w.f.agent);
    expect(error).toBeInstanceOf(PendingHostError);
    const deadline = hostLaunchDeadline(hostRow().startedAt);
    let done = false;
    void (error as PendingHostError).settled.then(() => {
      done = true;
    });
    w.answers = true;
    await advanceUntil(() => done, 1_000);
    expect(w.f.t.clock.now()).toBeGreaterThanOrEqual(deadline);
    expect(workerHostsOf(w.f.office, w.f.run)).toEqual([]);
    expect(agentRow()).toMatchObject({ end_reason: "exited" });
    expect(w.ops).toEqual([]);
    expect(w.next).toEqual([]);
    expect(d.control.isTracked(w.f.run)).toBe(false);
  });
});

describe("a next session whose host fails after its pending row (DIPO-564)", () => {
  it("is started for its caller: nothing tracks or ingests it, its row and agent stay, and the warning names the story", async () => {
    firstSession();
    w.f.office.immediate(() =>
      w.f.office.run("delete from worker_hosts where office_id = $office_id"),
    );
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    copyFileSync(w.f.eventFile, join(runDir, "events.ndjson"));
    const warned: Readonly<Record<string, unknown>>[] = [];
    const tracked: string[] = [];
    let ingested = 0;
    const resumer = realResumer(failingHosts(daemon()), {
      warn: (_message, fields) => warned.push(fields),
      control: { track: (_office, run) => tracked.push(run.runId) },
      ingest: { start: () => (ingested += 1) },
    });
    const outcome = await resumer.next(nextRequest());
    expect(outcome.kind).toBe("started");
    const agent = outcome.kind === "started" ? outcome.agent : "";
    expect(hostRow()).toMatchObject({ agentId: agent, pending: true });
    expect(agentRow(agent)).toEqual({ end_reason: null, ended_at: null });
    expect(tracked).toEqual([]);
    expect(ingested).toBe(0);
    expect(warned).toEqual([
      expect.objectContaining({ run: w.f.run, story: "DIPO-1", reason: expect.any(String) }),
    ]);
  });
});

describe("the next session's caps (DIPO-143)", () => {
  it("counts a budget grant in what remains of the run's tokens, turns and minutes", async () => {
    firstSession();
    const { office, run } = w.f;
    const now = w.f.t.clock.now();
    office.immediate(() => {
      office.run(
        `update runs set budget_limit = 1000, max_turns = 50, max_minutes = 30
          where office_id = $office_id and run_id = $run`,
        { run },
      );
      recordGrant(office, run, {
        kind: "budget",
        amount: { tokens: 500, turns: 25, minutes: 15 },
        grantId: "grt_1",
        note: "more room",
        origin: "maintainer",
        client: null,
        at: now,
      });
    });
    const used = runTotals(office, run, now, now);
    const outcome = await realResumer(hosts, { probe: async () => null }).next({
      ...nextRequest(),
      startedAt: now,
    });
    expect(outcome).toMatchObject({ kind: "started" });
    // The start snapshot plus the grant, less what the run used; never the tier's caps.
    expect(preparedSpecs.at(-1)?.caps).toEqual({
      budgetTokens: 1500 - used.budgetTokens,
      maxTurns: 75 - used.turns,
      maxMinutes: 45,
    });
  });
});

/** The task message the session it started was sent. */
const sentText = (): string => preparedSpecs.at(-1)?.taskMessage ?? "";
const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const storyOf = () => {
  const view = plainTask({ id: "DIPO-1", dependencies: [], references: ["src/new.ts"] });
  return {
    view,
    fields: parseFieldBlock(view.description).fields,
    taskFile: "backlog/tasks/dipo-1 - Story.md",
    dependencies: [],
  };
};
const handoff = async () => ({
  commits: "",
  criteria: null,
  verify: null,
  feedback: [],
  notes: null,
});
const workspace = () => memoryWorkspace({ "src/new.ts": "export const fresh = 1;\n" });

describe("the prompt parts of the next session (DIPO-177)", () => {
  it("a handoff records its system file and its task message, under the new agent", async () => {
    firstSession();
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    const agent = (outcome as { agent: string }).agent;
    const system = readFileSync(preparedSpecs.at(-1)?.systemFile ?? "", "utf8");
    const text = sentText();
    expect(promptPartsOf(w.f.office, w.f.run, agent)).toMatchObject([
      { name: "system", sha256: sha(system), bytes: Buffer.byteLength(system) },
      { name: "task", sha256: sha(text), bytes: Buffer.byteLength(text) },
    ]);
  });
});

/** The state and outcome of the run's intents `ids`. */
function intentStates(ids: readonly number[]): (string | null)[][] {
  return runIntents(w.f.office, w.f.run)
    .filter((intent) => ids.includes(intent.intentId))
    .map((intent) => [intent.state, intent.outcome]);
}

describe("the held messages in the next session (0002, 0020)", () => {
  const PARKED = "dipo parked this story as by-maintainer, and the maintainer resumed it.";
  const STEER = "The maintainer says: mind the edge case.";
  const NOTE = noteText("/compact the tests first");

  /** A steer held while parked, then a resume's reason part and its note, in that order. */
  function holdResume(): number[] {
    const { office, run, t } = w.f;
    return office.immediate(() => [
      sendFeedback(
        office,
        run,
        { source: "steer", key: "req_s", text: STEER },
        { at: t.clock.now() },
      ).intentId,
      sendFeedback(
        office,
        run,
        { source: "park", key: "resume-1", text: PARKED },
        { at: t.clock.now() },
      ).intentId,
      sendFeedback(office, run, { source: "resume", text: NOTE }, { at: t.clock.now() }).intentId,
    ]);
  }

  it("a handoff sends the task message, then the held messages once, never starting with the note", async () => {
    firstSession();
    const ids = holdResume();
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    const text = sentText();
    expect(text.split("Note from the maintainer: /compact the tests first")).toHaveLength(2);
    expect(text.startsWith("/")).toBe(false);
    expect(text.indexOf(PARKED)).toBeLessThan(text.indexOf(STEER));
    expect(text.indexOf(STEER)).toBeLessThan(text.indexOf(NOTE));
    expect(intentStates(ids).every(([state]) => state === "resolved")).toBe(true);
  });

  it("keeps the held messages when the session does not start", async () => {
    firstSession();
    const ids = holdResume();
    // The launch checks fail, so no host starts and no session is recorded.
    const failure = { check: "probe", detail: "claude is not logged in" };
    const outcome = await realResumer(
      hosts,
      { probe: async () => null, story: async () => storyOf(), handoff, workspace },
      undefined,
      async () => ({
        ok: false,
        outcome: "startFailed",
        pause: { adapter: "claude-cli", ...failure, failures: [failure], since: 0 },
      }),
    ).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "startFailed", pause: { check: "probe" } });
    expect(intentStates(ids)).toEqual([
      ["pending", null],
      ["pending", null],
      ["pending", null],
    ]);
  });
});

/** The role, model and effort of the run's newest agent. */
function newestAgent(): { role: string; model: string; effort: string } | null {
  return w.f.office.get<{ role: string; model: string; effort: string }>(
    `select role, model, effort from agents where office_id = $office_id and run_id = $run
      order by started_at desc, rowid desc limit 1`,
    { run: w.f.run },
  );
}

/**
 * The story as the base holds it after its role file changed (DIPO-477): it names the writer role,
 * and the session reads only what the run row kept.
 */
function writerStoryOnBase(): ReturnType<typeof storyOf> {
  const facts = storyOf();
  return { ...facts, view: { ...facts.view, labels: ["tier:M", "role:writer"] } };
}

describe("the role of a run's next session (DIPO-477)", () => {
  const WRITER_V1 = "# Role: writer\n\nYou write the user guide for one story.";

  /**
   * The fixture's run as a run started for a story labelled role:writer: its row keeps the role
   * file it started with, and its first agent the role's effort.
   */
  function writerRun(): void {
    w.f.office.immediate(() => {
      w.f.office.run(
        `update runs set role = 'writer', model = 'opus-writer', role_instructions = $text,
           role_model = 'opus-writer', role_effort = 'max'
          where office_id = $office_id and run_id = $run`,
        { text: WRITER_V1, run: w.f.run },
      );
      w.f.office.run(
        `update agents set role = 'writer', model = 'opus-writer', effort = 'max'
          where office_id = $office_id and run_id = $run`,
        { run: w.f.run },
      );
    });
    Object.assign(w, { work: { ...w.work, role: "writer", model: "opus-writer" } });
  }

  it("a resumed session uses the instructions, model and effort the run started with, not the role file on the base now", async () => {
    firstSession();
    writerRun();
    // The role file changed on the base since the start: the story there names it, with a new
    // text, model and effort, and the session reads only what the run row kept.
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => writerStoryOnBase(),
      handoff,
      workspace,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    const spec = preparedSpecs.at(-1);
    expect(readFileSync(spec?.systemFile ?? "", "utf8")).toBe(
      renderSystemFile("implement-box", WRITER_V1),
    );
    expect(spec).toMatchObject({ model: "opus-writer", effort: "max" });
    expect(newestAgent()).toEqual({ role: "writer", model: "opus-writer", effort: "max" });
  });

  it("a run from before runs kept their role resumes with the bundled developer instructions and the tier's model and effort", async () => {
    firstSession();
    const run = findRun(w.f.office, w.f.run);
    expect(run?.roleFile).toBeNull();
    const first = w.f.office.get<{ effort: string | null }>(
      `select effort from agents where office_id = $office_id and agent_id = $agent`,
      { agent: w.f.agent },
    );
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    const spec = preparedSpecs.at(-1);
    expect(readFileSync(spec?.systemFile ?? "", "utf8")).toBe(
      renderSystemFile("implement-box", DEVELOPER_SEED),
    );
    // The model the run row started with and the effort of its first agent, else the tier's.
    expect(spec).toMatchObject({
      model: run?.model,
      effort: first?.effort ?? OFFICE_DEFAULTS.tiers.M.effort,
    });
    expect(newestAgent()?.role).toBe("developer");
  });
});

describe("the prompts of a box worker's next session (DIPO-272)", () => {
  it("a run directory with the box record gets the box contract and the box scope section", async () => {
    firstSession();
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    writeFileSync(join(runDir, BOX_RUN_FILE), JSON.stringify({ runId: w.f.run, box: "dipo-x" }));
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    const system = readFileSync(preparedSpecs.at(-1)?.systemFile ?? "", "utf8");
    expect(system).toBe(renderSystemFile("implement-box", DEVELOPER_SEED));
    const text = sentText();
    expect(text).toContain(
      "The paths the planner expects this story to change (a forecast, not a fence):",
    );
    expect(text).not.toContain("You may write only these paths");
  });

  it("starts the next session in the run's box when the box is there, and every session is a box session with box workers (DIPO-278)", async () => {
    firstSession();
    const asked: string[] = [];
    const boxes = {
      has: async (runId: string) => {
        asked.push(`has ${runId}`);
        return "ready" as const;
      },
    } as unknown as RunBoxes;
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
      boxes,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    expect(asked).toEqual([`has ${w.f.run}`]);
    // No box record in the run directory, yet the box contract: every developer is a box worker.
    const system = readFileSync(preparedSpecs.at(-1)?.systemFile ?? "", "utf8");
    expect(system).toBe(renderSystemFile("implement-box", DEVELOPER_SEED));
  });

  it("starts nothing when a lost box cannot be rebuilt, and says why (DIPO-278)", async () => {
    firstSession();
    const boxes = { has: async () => "gone" as const } as unknown as RunBoxes;
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
      boxes,
    }).next(nextRequest());
    expect(outcome.kind).toBe("failed");
    expect(outcome.kind === "failed" ? outcome.reason : "").toContain(
      "the run's box could not be made ready: the delivered parts of",
    );
  });
});

describe("the merges dipo made outside the box reach it before the worker (DIPO-324)", () => {
  it("copies them into the box after the box is ready and before the launch checks and the host", async () => {
    firstSession();
    const order: string[] = [];
    const before = preparedSpecs.length;
    const boxes = {
      has: async () => {
        order.push("box ready");
        return "ready" as const;
      },
    } as unknown as RunBoxes;
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
      boxes,
      boxSync: async (_office, run) => {
        order.push(`copy ${run.runId} after ${preparedSpecs.length - before} launch checks`);
      },
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    expect(order).toEqual(["box ready", `copy ${w.f.run} after 0 launch checks`]);
    expect(preparedSpecs.length).toBe(before + 1);
  });

  it("starts no worker when the copy fails, and says why, so the caller parks the story", async () => {
    firstSession();
    const before = preparedSpecs.length;
    const boxes = { has: async () => "ready" as const } as unknown as RunBoxes;
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      handoff,
      workspace,
      boxes,
      boxSync: async () => {
        throw new Error("the box is gone");
      },
    }).next(nextRequest());
    expect(outcome).toEqual({
      kind: "failed",
      reason: "dipo's merge on the story branch could not be copied into the box: the box is gone",
    });
    expect(preparedSpecs.length).toBe(before);
  });
});

describe("the merge of a moved base before a resumed or fix round session (DIPO-464)", () => {
  const facts = { probe: async () => null, story: async () => storyOf(), handoff, workspace };

  it("merges before the box copy and the worker, and the worker's first message carries what it held", async () => {
    firstSession();
    const order: string[] = [];
    const boxes = { has: async () => "ready" as const } as unknown as RunBoxes;
    const before = preparedSpecs.length;
    const outcome = await realResumer(hosts, {
      ...facts,
      boxes,
      catchUp: async (_office, run) => {
        order.push("merge");
        // As `BaseCatchUps.beforeSession`: the worker's message held on the one feedback path.
        sendFeedback(
          w.f.office,
          run.runId,
          { source: "conflict", key: "catch-up:c", text: "dipo: main is already merged." },
          { at: w.f.t.clock.now() },
        );
        return { kind: "merged", commit: "c".repeat(40) };
      },
      boxSync: async () => {
        order.push("copy into the box");
      },
    }).next({ ...nextRequest(), catchUp: true });
    expect(outcome).toMatchObject({ kind: "started" });
    expect(order).toEqual(["merge", "copy into the box"]);
    expect(preparedSpecs.at(-1)?.taskMessage).toContain("dipo: main is already merged.");
    expect(preparedSpecs.length).toBe(before + 1);
  });

  it("merges nothing for a session that does not ask, such as a restart's", async () => {
    firstSession();
    const asked: string[] = [];
    const outcome = await realResumer(hosts, {
      ...facts,
      catchUp: async (_office, run) => {
        asked.push(run.runId);
        return { kind: "none" };
      },
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    expect(asked).toEqual([]);
  });

  it("parks conflict, starting no worker, when the copy would overwrite box files no part delivered", async () => {
    firstSession();
    const before = preparedSpecs.length;
    const boxes = { has: async () => "ready" as const } as unknown as RunBoxes;
    const outcome = await realResumer(hosts, {
      ...facts,
      boxes,
      boxSync: async () => {
        throw new BoxError(
          COPY_WOULD_OVERWRITE,
          "the box holds changes no part delivered in src/a.ts",
        );
      },
    }).next({ ...nextRequest(), catchUp: true });
    expect(outcome).toEqual({
      kind: "parked",
      reason: "conflict",
      detail: "the box holds changes no part delivered in src/a.ts",
    });
    expect(preparedSpecs.length).toBe(before);
  });

  it("starts no worker when the merge parks the story conflict, or when it fails", async () => {
    firstSession();
    const before = preparedSpecs.length;
    const parked = await realResumer(hosts, {
      ...facts,
      catchUp: async () => ({
        kind: "park" as const,
        reason: "conflict" as const,
        detail: "git cannot merge main cleanly in paths the worker cannot write: .github/ci.yml",
      }),
    }).next({ ...nextRequest(), catchUp: true });
    expect(parked).toEqual({
      kind: "parked",
      reason: "conflict",
      detail: "git cannot merge main cleanly in paths the worker cannot write: .github/ci.yml",
    });
    const failed = await realResumer(hosts, {
      ...facts,
      catchUp: async () => {
        throw new Error("git merge-tree failed");
      },
    }).next({ ...nextRequest(), catchUp: true });
    expect(failed).toEqual({
      kind: "failed",
      reason: "dipo could not merge the moved base into the story branch: git merge-tree failed",
    });
    expect(preparedSpecs.length).toBe(before);
  });
});

describe("the prompt texts of the next session (DIPO-137)", () => {
  const noPrompts: OfficeConfig = {
    ...OFFICE_DEFAULTS,
    privacy: { ...OFFICE_DEFAULTS.privacy, storePrompts: false },
  };
  const facts = { probe: async () => null, story: async () => storyOf(), handoff, workspace };

  it("a handoff stores its system file and its handoff message, under the new agent", async () => {
    firstSession();
    const outcome = await realResumer(hosts, facts).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    const agent = (outcome as { agent: string }).agent;
    expect(promptTextsOf(w.f.office, w.f.run, agent)).toEqual([
      { part: "system", text: readFileSync(preparedSpecs.at(-1)?.systemFile ?? "", "utf8") },
      { part: "message", text: sentText() },
    ]);
  });

  it("stores nothing with storePrompts off", async () => {
    firstSession();
    const started = await realResumer(hosts, facts, noPrompts).next(nextRequest());
    expect(started).toMatchObject({ kind: "started" });
    expect(w.f.office.all("select * from prompt_texts where office_id = $office_id")).toEqual([]);
    // The measurement is not the text: the parts are still recorded.
    expect(promptPartsOf(w.f.office, w.f.run, (started as { agent: string }).agent)).not.toEqual(
      [],
    );
  });
});

describe("a later session keeps the model and effort its run started with (DIPO-207)", () => {
  /** The office's tier M edited after the run started: another model, effort high. */
  const EDITED: OfficeConfig = {
    ...OFFICE_DEFAULTS,
    tiers: {
      ...OFFICE_DEFAULTS.tiers,
      M: { ...OFFICE_DEFAULTS.tiers.M, model: "opus", effort: "high" },
    },
  };

  /** The run's first developer agent crashed with `effort` recorded; the next session resumes. */
  async function resumeWith(effort: string | null) {
    beforeRestart("terminated", 0);
    w.f.office.immediate(() =>
      w.f.office.run(
        `update agents set end_reason = 'crashed', session_id = 'session-1', role = 'developer',
           effort = $effort where office_id = $office_id and agent_id = $agent`,
        { agent: w.f.agent, effort },
      ),
    );
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    copyFileSync(w.f.eventFile, join(runDir, "events.ndjson"));
    const resumer = realResumer(
      {
        start: async (office, options) => {
          const host = {
            pid: 4243,
            startTimeMs: 0,
            runId: options.runId,
            agentId: options.agentId,
            socketPath: join(w.dir, "host.sock"),
            protocolVersion: 1,
            runDir,
            eventFile: join(runDir, "events.ndjson"),
            launchDeadline: w.f.t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
          };
          recordWorkerHost(office, host, w.f.t.clock, {
            ...(options.processedOffset === undefined
              ? {}
              : { processedOffset: options.processedOffset }),
            ...(options.record === undefined ? {} : { record: options.record }),
          });
          return host;
        },
      },
      { probe: async () => null },
      EDITED,
    );
    const outcome = await resumer.next(nextRequest());
    expect(outcome.kind).toBe("started");
    const agent = w.f.office.get<{ model: string; effort: string | null }>(
      `select model, effort from agents where office_id = $office_id and agent_id != $first
        and run_id = $run`,
      { first: w.f.agent, run: w.f.run },
    );
    return { spec: preparedSpecs.at(-1), agent };
  }

  it("resumes with the start model and effort after the tier was edited (AC #1, AC #4)", async () => {
    const { spec, agent } = await resumeWith("medium");
    expect(spec?.model).toBe("haiku");
    expect(spec?.effort).toBe("medium");
    expect(agent).toEqual({ model: "haiku", effort: "medium" });
  });

  it("uses the run's tier in force when the first developer agent has no effort (AC #3)", async () => {
    const { spec, agent } = await resumeWith(null);
    expect(spec?.model).toBe("haiku");
    expect(spec?.effort).toBe("high");
    expect(agent).toEqual({ model: "haiku", effort: "high" });
  });
});

/** A worktree git for the default handoff gather: no commits, no changes. */
const quietGit = () =>
  ({
    commonDir: join(w.dir, "git"),
    mainWorktree: w.dir,
    worktreeLocation: (path: string) => ({ kind: "worktree", workTree: path }),
    run: async <T>(fn: (session: { ok: () => Promise<string> }) => Promise<T>) =>
      fn({ ok: async () => "" }),
  }) as unknown as ReturnType<NonNullable<ConstructorParameters<typeof RunResumer>[0]["git"]>>;
const branchOf = () => findRun(w.f.office, w.f.run)?.branch ?? "";

/** 0002's `feedback_items` as DIPO-148's migration 43 makes it, when this database lacks it. */
function feedbackTable(): void {
  w.f.t.state.connection.exec(
    `create table if not exists feedback_items (
       office_id text not null, run_id text not null, item_id integer not null,
       source text not null, signature text not null, head_sha text not null,
       round integer not null, repeat integer not null, intent_id integer not null,
       sent_at integer, text text not null, created_at integer not null,
       primary key (office_id, run_id, item_id)) strict`,
  );
}

describe("the handoff of a new session: notes, open feedback and the context pack (DIPO-154)", () => {
  it("lists the run's open feedback items with their text, and adds the resume note and the stored notes", async () => {
    firstSession();
    feedbackTable();
    const { office, run } = w.f;
    const item = (id: number, source: string, text: string, at: number) =>
      office.run(
        `insert into feedback_items (office_id, run_id, item_id, source, signature, head_sha,
           round, repeat, intent_id, sent_at, text, created_at)
         values ($office_id, $run, $id, $source, $sig, $head, 1, 0, 1, $at, $text, $at)`,
        { run, id, source, sig: `sig-${id}`, head: "e".repeat(40), text, at },
      );
    office.immediate(() => {
      item(2, "ci", "Required check ci-ok failed on the pushed head.\njob log tail", 300);
      item(3, "review", "Blocking finding: greet.ts drops the name.", 400);
    });
    recordWorkerNotes(
      office,
      {
        branch: branchOf(),
        run,
        agent: w.f.agent,
        role: "developer",
        notes: "Next: the CI fix.",
      },
      w.f.t.clock,
    );
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      workspace,
      git: quietGit,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    expect(sentText()).toContain(
      [
        "Open feedback:",
        "- Required check ci-ok failed on the pushed head.",
        "- Blocking finding: greet.ts drops the name.",
        "Notes from the previous session:",
        "Next: the CI fix.",
        "Budget: 0 turns used, no turns limit; 0 minutes used, no minutes limit; 0 tokens used, 1,000,000 left.",
        "</handoff>",
      ].join("\n"),
    );
  });

  it("answers findings and rejects by an approval or override, and leaves failures listed (DIPO-342)", async () => {
    firstSession();
    feedbackTable();
    const { office, run } = w.f;
    const item = (id: number, source: string, text: string, at: number) =>
      office.run(
        `insert into feedback_items (office_id, run_id, item_id, source, signature, head_sha,
           round, repeat, intent_id, sent_at, text, created_at)
         values ($office_id, $run, $id, $source, $sig, $head, 1, 0, 1, $at, $text, $at)`,
        { run, id, source, sig: `sig-${id}`, head: "e".repeat(40), text, at },
      );
    const texts = () => openFeedbackOf(office, run).map((open) => open.text);
    office.immediate(() => {
      item(1, "ci", "Red CI on the head.", 10);
      item(2, "review", "Blocking finding: no test for the empty name.", 10);
      item(3, "reject", "The maintainer: keep the old flag.", 10);
      item(4, "conflict", "Conflict in src/greet.ts.", 10);
    });
    // dipo stores no verify result of its own, so nothing answers a failure yet.
    expect(texts()).toEqual([
      "Red CI on the head.",
      "Blocking finding: no test for the empty name.",
      "The maintainer: keep the old flag.",
      "Conflict in src/greet.ts.",
    ]);
    // An approval answers the findings and the reject, never a red CI item stored after it.
    office.immediate(() => {
      item(5, "ci", "Red CI on the next head.", 30);
      office.run(
        `insert into review_verdicts (office_id, gate_id, run_id, key, round, agent_id, model,
           commit_sha, code_tree_key, verdict, criteria, findings, summary, validation_notes,
           decided_at)
         values ($office_id, 'gat_1', $run, $key, 1, null, 'opus', $head, 't', 'approved', '[]',
           '[]', 'ok', '[]', 20)`,
        { run, key: w.work.key, head: "f".repeat(40) },
      );
    });
    expect(texts()).toEqual([
      "Red CI on the head.",
      "Conflict in src/greet.ts.",
      "Red CI on the next head.",
    ]);
    // A maintainer override past a blocked verdict answers a later finding too.
    office.immediate(() => {
      item(6, "review", "Blocking finding: the docs are stale.", 40);
      office.run(
        `insert into review_verdicts (office_id, gate_id, run_id, key, round, agent_id, model,
           commit_sha, code_tree_key, verdict, criteria, findings, summary, validation_notes,
           override_note, override_at, decided_at)
         values ($office_id, 'gat_2', $run, $key, 2, null, 'opus', $head, 't2', 'blocked', '[]',
           '[]', 'no', '[]', 'ship it', 50, 45)`,
        { run, key: w.work.key, head: "f".repeat(40) },
      );
    });
    expect(texts()).toEqual([
      "Red CI on the head.",
      "Conflict in src/greet.ts.",
      "Red CI on the next head.",
    ]);
  });

  it("a box run's handoff says its changes are in the box and reads no worktree diff", async () => {
    firstSession();
    const runDir = join(w.dir, "git", "dipo", "runs", w.f.run);
    mkdirSync(runDir, { recursive: true });
    writeFileSync(join(runDir, BOX_RUN_FILE), JSON.stringify({ runId: w.f.run, box: "dipo-x" }));
    const asked: string[][] = [];
    const git = () =>
      ({
        ...quietGit(),
        run: async <T>(
          fn: (session: { ok: (l: unknown, a: string[]) => Promise<string> }) => Promise<T>,
        ) =>
          fn({
            ok: async (_location, args) => {
              asked.push(args);
              return args[0] === "log" ? "abc1234 the first part" : " M reversed.ts";
            },
          }),
      }) as unknown as ReturnType<typeof quietGit>;
    const outcome = await realResumer(hosts, {
      probe: async () => null,
      story: async () => storyOf(),
      workspace,
      git,
    }).next(nextRequest());
    expect(outcome).toMatchObject({ kind: "started" });
    // The branch's commits, then its tip for the context pack: nothing of a worktree (DIPO-349).
    expect(asked.map((args) => args[0])).toEqual(["log", "rev-parse"]);
    expect(sentText()).toContain("Commits on this branch:\nabc1234 the first part\n");
    expect(sentText()).toContain(`Changes not delivered yet:\n${BOX_CHANGES}\n`);
    expect(sentText()).toContain(`Last verify result:\n${BOX_VERIFY}\n`);
  });
});
