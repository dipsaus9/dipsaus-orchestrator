// A box worker's stream through the worker host, ingestion and run control (DIPO-271):
// - criterion 3: budgets, the turn and minute caps and the live view work on a box worker's
//   recorded stream as on a Mac worker's: the host writes the same lines, ingestion stores the
//   same output, and run control parks at the same caps. A box worker's tokens are the model
//   proxy's count (DIPO-425): its stream adds none, so the token cap fires on that count;
// - criterion 6: a stop (the cap's, the budget's or the stop command's stop sequence, or SIGTERM
//   to the host) ends claude inside the box, not only the `container exec` client on the Mac,
//   whose kill leaves its process running in the box.
//
// The box stream is a committed Claude recording with the `system/init` a box worker shows: the
// code at /work, the placeholder key's source and all permissions. Every other line is as
// recorded, since Claude Code's stream-json does not depend on where it runs. The backend is the
// in-memory one; no `container` program and no claude runs.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { RunId, StoryId, type WorkRef } from "@dipsaus-orchestrator/contract";
import type { ChildProcess, Signal, Spawn } from "@dipsaus-orchestrator/contract";
import {
  FakeProcess,
  fakeSpawn,
  ManualClock,
  type Recording,
  recordedProcesses,
  stdoutText,
  withTempDir,
} from "@dipsaus-orchestrator/testkit";

import type { BoxSession } from "../../src/box/workers";
import { BOX_PLACEHOLDER_API_KEY } from "../../src/box/model-proxy";
import { connectHost, type HostClient } from "../../src/host/client";
import { WorkerHost } from "../../src/host/main";
import { EVENTS_FILE, hostSocketPath, LAUNCH_FILE, type HostLaunch } from "../../src/host/protocol";
import { type IngestAdapter, Ingestor } from "../../src/ingest/ingestor";
import { recordAgent } from "../../src/records/agents";
import { proxiedUsageLedger } from "../../src/records/proxied-usage";
import { finalizeRunAgents, readUsage } from "../../src/records/usage";
import { systemClock } from "../../src/platform/clock";
import { type BranchPark, CAP_TICK_MS, RunControl } from "../../src/run";
import { findRun, insertRun } from "../../src/records";
import { addStory } from "../../src/records/story-keys";
import { CLAUDE_LINE_SCRUB, claudeCliAdapter } from "../../src/workers/claude-cli/adapter";
import { planInBox } from "../../src/workers/claude-cli/box-plan";
import { encode, STOP_SIGTERM_AFTER_MS } from "../../src/workers/claude-cli/encode";
import { initialState } from "../../src/workers/claude-cli/interpret";
import type { Caps, HostLine, HostOp, ParseState } from "../../src/workers/types";
import { insertClaim } from "../../src/worktree/records";
import { FakeBoxes } from "../box/fake-boxes";
import {
  appendLines,
  hostLines,
  type IngestFixture,
  ingestFixture,
  loggedEvents,
  storedOutput,
  target,
} from "../ingest/helpers";
import { context, spec, withoutSkills } from "./launch-fixtures";
import { loadRecording } from "./replay";
import { backlogLayout } from "../story-store/backlog";

const RUN = "run_01JZ0000000000000000000271";
const BOX = `dipo-${RUN}`;

/** A committed recording as a box worker's stream (file comment). */
function boxRecording(name: string): Recording {
  const recording = withoutSkills(loadRecording(name));
  const lines = recording.lines.map((line) => {
    const data = line.data as Record<string, unknown>;
    if (line.ch !== "stdout" || data["type"] !== "system" || data["subtype"] !== "init") {
      return line;
    }
    return {
      ...line,
      data: {
        ...data,
        cwd: "/work",
        apiKeySource: "ANTHROPIC_API_KEY",
        permissionMode: "bypassPermissions",
      },
    };
  });
  return { ...recording, name: `${name} in a box`, lines };
}

/** The box adapter's interpret: the init checks of a box run (placeholder key accepted). */
const boxAdapter: IngestAdapter = claudeCliAdapter(
  context(),
  {
    spawn: () => {
      throw new Error("unused");
    },
    clock: new ManualClock(),
  },
  { boxWorker: true },
) as unknown as IngestAdapter;

function boxSession(boxes: FakeBoxes): BoxSession {
  return {
    box: BOX,
    workdir: "/work",
    env: {
      ANTHROPIC_API_KEY: BOX_PLACEHOLDER_API_KEY,
      ANTHROPIC_BASE_URL: "http://192.0.2.10:4000",
      NO_PROXY: "192.0.2.10",
      HTTPS_PROXY: "http://192.0.2.10:3128",
      HTTP_PROXY: "http://192.0.2.10:3128",
      NODE_EXTRA_CA_CERTS: "/dipo/safe-chain-ca.pem",
    },
    systemFile: "/dipo/system.md",
    exec: (command, env) => boxes.execLiveCommand(BOX, command, { cwd: "/work", env }),
    stop: boxes.stopCommand(BOX),
  };
}

interface BoxHost {
  readonly host: WorkerHost;
  readonly runDir: string;
  readonly socket: string;
  readonly boxes: FakeBoxes;
  /** The `container exec` clients started, in order. */
  readonly clients: FakeProcess[];
  /** The argv of every program the host started. */
  readonly spawned: (readonly string[])[];
  readonly clock: ManualClock;
}

/**
 * A worker host in this process running the box plan of `recording`'s stream. `container exec`
 * starts a client replaying the stream and marks claude running in the box; killing the client
 * leaves it running there, as with the real `container`. `container stop` stops the fake box.
 */
function boxHost(
  dir: string,
  recording: Recording,
  options: { gate?: Promise<void> } = {},
): BoxHost {
  const runDir = join(dir, "repo", ".git", "dipo", "runs", RUN);
  mkdirSync(runDir, { recursive: true });
  const socket = hostSocketPath(join(dir, "rt"), RUN);
  const boxes = new FakeBoxes();
  void boxes.create({
    runId: RUN,
    image: "dipo-box:x",
    network: { name: "dipo-boxes", mode: "hostOnly", hostAddress: "192.0.2.10" },
  });
  void boxes.start(BOX);
  const plan = {
    ...planInBox(
      spec({ run: RUN, systemFile: join(runDir, "system.md") }),
      boxSession(boxes),
      runDir,
    ),
    lineScrub: CLAUDE_LINE_SCRUB,
  };
  const launch: HostLaunch = {
    version: 1,
    run: RUN,
    agent: "agt_01JZ0000000000000000000271",
    socket,
    deadline: systemClock.now() + 3_600_000,
    plan,
  };
  writeFileSync(join(runDir, LAUNCH_FILE), JSON.stringify(launch), { mode: 0o600 });
  const clock = new ManualClock();
  const replay = fakeSpawn(recording, clock);
  const clients: FakeProcess[] = [];
  const spawned: (readonly string[])[] = [];
  const spawn: Spawn = (spawnOptions) => {
    spawned.push(spawnOptions.cmd);
    const [, verb, name] = spawnOptions.cmd;
    if (verb === "stop") {
      void boxes.stop(name ?? "");
      return new FakeProcess({ lines: [], clock });
    }
    const child = replay.spawn(spawnOptions) as FakeProcess;
    clients.push(child);
    const box = boxes.boxes.get(BOX);
    if (box !== undefined) box.workerRunning = true;
    const gate = options.gate;
    if (gate === undefined) return child;
    const reader = child.stdout.getReader();
    return {
      get pid() {
        return child.pid;
      },
      stdin: child.stdin,
      stdout: new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            await gate;
            const { done, value } = await reader.read();
            if (done) controller.close();
            else controller.enqueue(value);
          },
        },
        { highWaterMark: 0 },
      ),
      stderr: child.stderr,
      exited: child.exited,
      kill: (signal?: Signal) => child.kill(signal),
    } satisfies ChildProcess;
  };
  const host = WorkerHost.start({
    runId: RUN,
    runDir,
    clock,
    spawn,
    killGroup: () => {},
    pid: 9271,
  });
  return { host, runDir, socket, boxes, clients, spawned, clock };
}

function eventLines(runDir: string): HostLine[] {
  return readFileSync(join(runDir, EVENTS_FILE), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as HostLine);
}

async function connect(socket: string): Promise<HostClient> {
  const connected = await connectHost(socket, { runId: RUN, clock: systemClock, timeoutMs: 2000 });
  if (!connected.ok) throw new Error(`cannot connect: ${connected.reason}`);
  return connected.client;
}

/** Sends host ops over the socket as run control's steering does. */
async function send(client: HostClient, ops: readonly HostOp[]): Promise<void> {
  for (const op of ops) {
    if ("write" in op) await client.request({ op: "write", data: op.write });
    else if ("closeStdin" in op) await client.request({ op: "closeStdin" });
    else if ("signal" in op) {
      await client.request({
        op: "signal",
        signal: op.signal,
        ...(op.afterMs === undefined ? {} : { afterMs: op.afterMs }),
      });
    }
  }
}

describe("a box worker's stream through the worker host (criteria 1 and 3)", () => {
  it("is written to events.ndjson as a Mac worker's is, and ingested into the live view", () =>
    withTempDir(async (dir) => {
      const recording = boxRecording("success-tools-subagent");
      const box = boxHost(dir, recording);
      const exit = await box.host.done;
      expect(exit).toMatchObject({ code: 0, signal: null });
      // The host started the box client with the plan's argv and the client environment only.
      expect(box.spawned[0]?.slice(0, 3)).toEqual([
        "/usr/local/bin/container",
        "exec",
        "--interactive",
      ]);
      expect(box.clients[0]?.stdinWrites[0]).toContain('"type":"user"');
      // The same stdout lines as the stream.
      const recorded = (recordedProcesses(recording.lines)[0] ?? [])
        .filter((line) => line.ch === "stdout")
        .map((line) => stdoutText(line.data));
      const lines = eventLines(box.runDir);
      expect(lines.filter((line) => line.ch === "stdout").length).toBe(recorded.length);
      // After the exit the host stopped the box once: nothing the worker started lingers there.
      expect(box.spawned.filter((cmd) => cmd[1] === "stop")).toEqual([
        ["/usr/local/bin/container", "stop", BOX],
      ]);
      expect(box.boxes.boxes.get(BOX)?.state).toBe("stopped");

      // The live view: ingestion stores the output and the usage, with no rejected start.
      const f = await ingestFixture(join(dir, "ingest"));
      try {
        appendLines(f.eventFile, lines);
        const ingestor = new Ingestor({ office: f.office, clock: f.t.clock });
        ingestor.track(
          target(f, boxAdapter, initialState({ plannedModel: "haiku" }) as unknown as ParseState),
        );
        ingestor.close();
        const types = loggedEvents(f.office).map((event) => event.type);
        expect(types).toContain("work.output");
        expect(types).toContain("usage.updated");
        expect(storedOutput(f.office, f.run).length).toBeGreaterThan(0);
        expect(types).not.toContain("story.parked");
      } finally {
        f.t.state.close();
      }
    }));
});

describe("the caps on a box worker's stream (criterion 3)", () => {
  const ROOMY: Caps = { budgetTokens: 1_000_000, maxTurns: 100, maxMinutes: 30 };
  let dir: string;
  let f: IngestFixture;
  let control: RunControl;
  let sent: HostOp[][];
  let work: WorkRef;
  let ingestor: Ingestor | null;

  beforeEach(async () => {
    dir = mkdtempSync(join(process.env["DIPO_TMP"] || "/tmp", "box-caps-"));
    f = await ingestFixture(dir);
    sent = [];
    ingestor = null;
    control = new RunControl({
      stories: backlogLayout,
      clock: f.t.clock,
      offices: { get: () => f.office },
      writer: {
        write: async (): Promise<BranchPark> => {
          return {
            commit: "c".repeat(40),
            lastGoodCommit: "a".repeat(40),
            from: "In Progress",
            pushed: true,
            pushError: null,
          };
        },
      },
      steering: {
        send: async (_office, _run, ops) => {
          sent.push([...ops]);
          return { ok: true };
        },
      },
      encode,
    });
    const { office, run } = f;
    const { key } = office.immediate(() =>
      addStory(office, f.t.ids, { story: StoryId.parse("DIPO-1") }, f.t.clock.now()),
    );
    work = { ...f.work, key };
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
    ingestor?.close();
    control.close();
    f.t.state.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** The parks run control recorded. */
  function parks(): { reason: string; detail: string }[] {
    return f.office.all(`select reason, detail from parks where office_id = $office_id`);
  }

  function track(caps: Caps): void {
    f.office.run(
      "update runs set budget_limit = $budget where office_id = $office_id and run_id = $run",
      { budget: caps.budgetTokens, run: f.run },
    );
    control.track(f.office.officeId, { runId: f.run, work, caps, startedAt: f.t.clock.now() });
  }

  async function ingest(recording: Recording): Promise<void> {
    appendLines(f.eventFile, hostLines(recording));
    ingestor = new Ingestor({
      office: f.office,
      clock: f.t.clock,
      hooks: control.hooks,
    });
    ingestor.track(
      target(f, boxAdapter, initialState({ plannedModel: "haiku" }) as unknown as ParseState),
    );
    await control.idle();
  }

  /** What the box's model requests used, as dipo's model proxy adds it to the run (DIPO-425). */
  function proxyCounted(input: number, output: number): void {
    f.office.immediate(() =>
      recordAgent(f.office, {
        agentId: f.agent,
        runId: f.run,
        role: "developer",
        model: "haiku",
        startedAt: f.t.clock.now(),
      }),
    );
    const ledger = proxiedUsageLedger({
      owner: () => null,
      office: () => f.office,
      clock: f.t.clock,
    });
    const account = ledger.open(
      { office: f.office.officeId, run: f.run, agent: f.agent, kind: "implement" },
      "claude-haiku-5-5",
    );
    account({
      model: "claude-haiku-5-5",
      input,
      output,
      cacheCreate: 0,
      cacheCreate5m: 0,
      cacheCreate1h: 0,
      cacheRead: 0,
    });
  }

  it("adds no tokens from the stream: the recording alone stays under its token budget", async () => {
    const recording = boxRecording("budget-engine-cap");
    const budget = recording.meta.testConfig?.["budgetTokens"] as number;
    track({ ...ROOMY, budgetTokens: budget });
    await ingest(recording);
    expect(parks().map((park) => park.reason)).not.toContain("budget-exceeded");
    const used = f.office.get<{ budget: number }>(
      `select coalesce(sum(budget_used), 0) as budget from usage_totals where office_id = $office_id`,
    );
    expect(used?.budget).toBe(0);
  });

  it("parks budget-exceeded at the token budget the proxy counted and sends the stop sequence", async () => {
    const recording = boxRecording("budget-engine-cap");
    const budget = recording.meta.testConfig?.["budgetTokens"] as number;
    track({ ...ROOMY, budgetTokens: budget });
    proxyCounted(budget - 10, 10);
    await ingest(recording);
    expect(parks().map((park) => park.reason)).toEqual(["budget-exceeded"]);
    expect(parks()[0]?.detail).toContain("token budget reached");
    expect(sent).toEqual([encode({ kind: "stop" })]);
    expect(findRun(f.office, RunId.parse(f.run))?.ending).toBe("parked");
  });

  it("parks at the CLI's turn cap", async () => {
    track(ROOMY);
    await ingest(boxRecording("max-turns"));
    expect(parks().map((park) => [park.reason, park.detail])).toEqual([
      ["budget-exceeded", "no part handed; turn cap (--max-turns) after 2 turns"],
    ]);
  });

  it("parks at the engine's summed turn cap", async () => {
    track({ ...ROOMY, maxTurns: 2 });
    await ingest(boxRecording("success-single"));
    expect(parks()[0]?.detail).toMatch(/^no part handed; turn cap reached: \d+ of 2 turns$/);
  });

  it("parks at the minute cap on the next tick", async () => {
    track({ ...ROOMY, maxMinutes: 30 });
    // The box worker is still in its first turn: the stream up to its first result.
    const recording = boxRecording("success-tools-subagent");
    const first = recording.lines.findIndex(
      (line) => line.ch === "stdout" && (line.data as { type?: string }).type === "result",
    );
    await ingest({ ...recording, lines: recording.lines.slice(0, first) });
    f.t.clock.advance(31 * CAP_TICK_MS);
    await control.idle();
    expect(parks().map((park) => park.detail)).toContain(
      "no part handed; time cap reached: 30 of 30 minutes since the worker started",
    );
    expect(sent.at(-1)).toEqual(encode({ kind: "stop" }));
  });
});

/** Lets the host's pending promise callbacks run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

describe("stopping a box worker (criterion 6)", () => {
  it("ends claude in the box at the stop sequence's SIGTERM, not only the exec client", () =>
    withTempDir(async (dir) => {
      let open!: () => void;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const box = boxHost(dir, boxRecording("success-single"), { gate });
      const state = box.boxes.boxes.get(BOX)!;
      expect(state.workerRunning).toBe(true);
      const client = await connect(box.socket);

      // The stop sequence run control sends for a cap, a budget or the stop command.
      await send(client, encode({ kind: "stop" }));
      expect(box.spawned.some((cmd) => cmd[1] === "stop")).toBe(false);
      box.clock.advance(STOP_SIGTERM_AFTER_MS);
      await settle();
      // The SIGTERM went to the exec client, and the host stopped the box with it.
      expect(box.clients[0]?.signals).toEqual(["SIGTERM"]);
      expect(box.spawned.filter((cmd) => cmd[1] === "stop")).toEqual([
        ["/usr/local/bin/container", "stop", BOX],
      ]);
      expect(state.workerRunning).toBe(false);
      open();
      await box.host.done;
      // Once only: the exit that followed did not stop the box again.
      expect(box.spawned.filter((cmd) => cmd[1] === "stop")).toHaveLength(1);
      expect(state.state).toBe("stopped");
      expect(readFileSync(join(box.runDir, "host.log"), "utf8")).toContain(
        "running the stop command",
      );
    }));

  it("ends claude in the box when only the exec client died", () =>
    withTempDir(async (dir) => {
      let open!: () => void;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const box = boxHost(dir, boxRecording("success-single"), { gate });
      const state = box.boxes.boxes.get(BOX)!;
      // A killed exec client leaves its process running in the box ...
      box.clients[0]?.kill("SIGKILL");
      expect(state.workerRunning).toBe(true);
      open();
      // ... until the host, seeing its worker gone, stops the box.
      box.clock.advance(10_000);
      await box.host.done;
      expect(state.workerRunning).toBe(false);
      expect(box.spawned.filter((cmd) => cmd[1] === "stop")).toHaveLength(1);
    }));

  it("ends claude in the box when the host itself gets SIGTERM (a follow-only host's stop)", () =>
    withTempDir(async (dir) => {
      let open!: () => void;
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const box = boxHost(dir, boxRecording("success-single"), { gate });
      const state = box.boxes.boxes.get(BOX)!;
      expect(box.host.terminate()).toBe(true);
      await settle();
      // The stop command runs at the SIGTERM, before the worker has even exited.
      expect(box.spawned.filter((cmd) => cmd[1] === "stop")).toHaveLength(1);
      expect(state.workerRunning).toBe(false);
      open();
      await box.host.done;
      expect(box.spawned.filter((cmd) => cmd[1] === "stop")).toHaveLength(1);
    }));
});

/** The Mac worker's adapter: the same parser, with a Mac session's init checks. */
const macAdapter: IngestAdapter = claudeCliAdapter(context(), {
  spawn: () => {
    throw new Error("unused");
  },
  clock: new ManualClock(),
}) as unknown as IngestAdapter;

interface LiveStep {
  readonly result: boolean;
  readonly turns: number;
  readonly output: number;
}

/**
 * Ingests `lines` one at a time, as a worker writes them while it runs, and reads the run's usage
 * as the live view shows it (`readUsage`, the numbers of `usage.updated`) after each.
 */
async function liveSteps(
  dir: string,
  adapter: IngestAdapter,
  lines: readonly HostLine[],
): Promise<LiveStep[]> {
  const f = await ingestFixture(dir);
  try {
    const ingestor = new Ingestor({ office: f.office, clock: f.t.clock });
    const tracked = target(
      f,
      adapter,
      initialState({ plannedModel: "haiku" }) as unknown as ParseState,
    );
    ingestor.track(tracked);
    const steps: LiveStep[] = [];
    for (const line of lines) {
      appendLines(f.eventFile, [line]);
      ingestor.pass(f.run, f.agent);
      const usage = readUsage(f.office, tracked).run;
      const result = line.ch === "stdout" && line.data.includes('"type":"result"');
      steps.push({ result, turns: usage.turns, output: usage.outputTokens });
    }
    expect(loggedEvents(f.office).map((event) => event.type)).not.toContain("story.parked");
    ingestor.close();
    return steps;
  } finally {
    f.t.state.close();
  }
}

/**
 * The live usage of one session (DIPO-296): during it, turns and output grow before its one
 * result, the last numbers before it are the result's own (`num_turns` and the output of
 * `modelUsage`), and they never go down.
 */
function expectLiveCounting(steps: readonly LiveStep[], turns: number, output: number): void {
  const end = steps.findIndex((step) => step.result);
  expect(end).toBeGreaterThan(0);
  const during = steps.slice(0, end);
  expect(during.some((step) => step.turns > 1 && step.turns < turns)).toBe(true);
  expect(during.some((step) => step.output > 0 && step.output < output)).toBe(true);
  expect(during.at(-1)).toEqual({ result: false, turns, output });
  expect(steps[end]).toEqual({ result: true, turns, output });
  for (let i = 1; i < steps.length; i++) {
    expect(steps[i]!.turns).toBeGreaterThanOrEqual(steps[i - 1]!.turns);
    expect(steps[i]!.output).toBeGreaterThanOrEqual(steps[i - 1]!.output);
  }
}

describe("the live usage of a session (DIPO-296)", () => {
  // One session, one result at its end: 10 turns and 2,057 output tokens in its `result`.
  const NAME = "safety-main-git";
  const TURNS = 10;
  const OUTPUT = 2_057;

  it("counts a box worker's turns while it runs, through the worker host; its output is the proxy's", () =>
    withTempDir(async (dir) => {
      const box = boxHost(dir, boxRecording(NAME));
      await box.host.done;
      const steps = await liveSteps(join(dir, "ingest"), boxAdapter, eventLines(box.runDir));
      const end = steps.findIndex((step) => step.result);
      expect(end).toBeGreaterThan(0);
      expect(steps.slice(0, end).some((step) => step.turns > 1 && step.turns < TURNS)).toBe(true);
      expect(steps[end]).toEqual({ result: true, turns: TURNS, output: 0 });
      // The model proxy counts each answer's output as it ends (DIPO-425); the stream adds none.
      expect(steps.every((step) => step.output === 0)).toBe(true);
    }));

  it("counts a Mac worker's turns and output while it runs, from the same parser", () =>
    withTempDir(async (dir) => {
      const steps = await liveSteps(dir, macAdapter, hostLines(withoutSkills(loadRecording(NAME))));
      expectLiveCounting(steps, TURNS, OUTPUT);
    }));

  it("starts the next turn's live numbers from the turn totals", () =>
    withTempDir(async (dir) => {
      // Two turns: 4 turns and 1,004 output, then 2 more and 281 more output.
      const steps = await liveSteps(
        dir,
        macAdapter,
        hostLines(withoutSkills(loadRecording("success-tools-subagent"))),
      );
      const results = steps.filter((step) => step.result);
      expect(results).toEqual([
        { result: true, turns: 4, output: 1_004 },
        { result: true, turns: 6, output: 1_285 },
      ]);
      const second = steps.slice(steps.indexOf(results[0]!) + 1, steps.indexOf(results[1]!));
      // The second turn counts on from the first turn's totals, up to its own result's.
      expect(second.some((step) => step.turns === 5 && step.output === 1_004)).toBe(true);
      expect(second.at(-1)).toEqual({ result: false, turns: 6, output: 1_285 });
    }));

  it("keeps no live numbers once the run ended while its worker was mid-turn", () =>
    withTempDir(async (dir) => {
      const lines = hostLines(withoutSkills(loadRecording(NAME)));
      const f = await ingestFixture(dir);
      try {
        const ingestor = new Ingestor({ office: f.office, clock: f.t.clock });
        const tracked = target(
          f,
          macAdapter,
          initialState({ plannedModel: "haiku" }) as unknown as ParseState,
        );
        ingestor.track(tracked);
        const usage = () => readUsage(f.office, tracked).run;
        const ingest = (line: HostLine) => {
          appendLines(f.eventFile, [line]);
          ingestor.pass(f.run, f.agent);
        };
        let at = 0;
        while (usage().turns < 3) ingest(lines[at++]!);
        // The run ends (`endRun`) while the worker is mid-turn: its totals become final.
        f.office.immediate(() => finalizeRunAgents(f.office, f.run, f.t.clock.now()));
        expect(usage()).toMatchObject({ turns: 0, outputTokens: 0 });
        // The worker still sends one more tool result, then it is killed without a result.
        const toolResult = lines.findIndex(
          (line, index) => index >= at && line.data.includes('"type":"user"'),
        );
        ingest(lines[toolResult]!);
        expect(usage()).toMatchObject({ turns: 0, outputTokens: 0 });
        ingest({
          t: lines[toolResult]!.t + 1,
          ch: "exit",
          data: JSON.stringify({ code: null, signal: "SIGKILL" }),
        });
        expect(usage()).toMatchObject({ turns: 0, outputTokens: 0 });
        expect(
          f.office.all(
            "select live_turns, live_output from usage_totals where office_id = $office_id and run_id = $run",
            { run: f.run },
          ),
        ).toEqual([{ live_turns: 0, live_output: 0 }]);
        ingestor.close();
      } finally {
        f.t.state.close();
      }
    }));

  it("drops the live numbers of a turn that never ended once the worker exits", () =>
    withTempDir(async (dir) => {
      // Killed in its first turn: no result, so the totals hold no turn and no output.
      const steps = await liveSteps(
        dir,
        macAdapter,
        hostLines(withoutSkills(loadRecording("terminated"))),
      );
      expect(steps.some((step) => step.turns > 0)).toBe(true);
      expect(steps.at(-1)).toEqual({ result: false, turns: 0, output: 0 });
    }));
});
