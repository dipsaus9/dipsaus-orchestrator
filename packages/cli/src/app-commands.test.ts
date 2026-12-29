// The Mac app's commands (0030, cli-json.md): `dipo offices`, `pulse`, `board`, `briefing`,
// `insights`, `plan` and `doctor` print one JSON object with `--json`, shaped as the contract says;
// a failure prints an object with an `error` key on stdout; `pulse` and `doctor` answer with the
// daemon stopped and never connect then; no read starts the daemon; and DIPO_NO_DAEMON_START=1
// makes a command that would start it connect only to a running one.

import { describe, expect, it } from "bun:test";

import type { DaemonObservation, DaemonStatusResult } from "@dipsaus-orchestrator/client/node";
import {
  AppError,
  DoctorOutput,
  officeBoard,
  officeBriefing,
  type OfficeId,
  OfficesOutput,
  type OfficeSummary,
  PulseOutput,
} from "@dipsaus-orchestrator/contract";
import { ManualClock } from "@dipsaus-orchestrator/testkit";

import { parseSince } from "./app-json";
import type { ConnectMode, DaemonControl, DaemonSession } from "./daemon-commands";
import { connectFor, type CliDeps, main, noDaemonStart } from "./index";
import { fakeWorkspace } from "../test/support/fake-workspace";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D" as OfficeId;
const OTHER = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C2E" as OfficeId;
const NOW = Date.parse("2026-12-29T10:00:00.000Z");

const STATUS: DaemonStatusResult = {
  state: "running",
  pid: 4242,
  version: "0.1.0",
  uptimeMs: 3_600_000,
  socket: "/tmp/dipo.sock",
  loadedOffices: [OFFICE],
  runningStories: 2,
  keepAwake: { held: true },
  upgradePending: false,
  tools: {},
  buildCommit: "cdbb19e",
  engineBehind: [{ office: OFFICE, name: "dipsaus-orchestrator", commits: 0 }],
};

const RUNNING: DaemonObservation = {
  kind: "running",
  record: { pid: 4242, version: "0.1.0" } as never,
  status: STATUS,
};
const STOPPED: DaemonObservation = { kind: "not running", cleaned: [] };

function summary(
  office: OfficeId,
  name: string,
  extra: Partial<OfficeSummary> = {},
): OfficeSummary {
  return {
    office,
    name,
    path: `/work/${name}`,
    running: 0,
    parked: 0,
    waitingOnMaintainer: 0,
    ...extra,
  };
}

const PULSE = {
  at: NOW,
  office: "dipsaus-orchestrator",
  forYou: 3,
  running: 2,
  held: null,
  paused: null,
  spendToday: 4.1,
  calm: "2 running, all on track · 1 slot free · nothing stopped in the last 24 hours",
  later: { count: 2, text: "2 when you have a moment · proposals 2" },
};

type Sent = { name: string; args: Record<string, unknown> };

function fake(
  reply: (sent: Sent) => unknown,
  options: { observed?: DaemonObservation; offices?: OfficeSummary[] } = {},
) {
  const out: string[] = [];
  const err: string[] = [];
  const sent: Sent[] = [];
  const modes: ConnectMode[] = [];
  const daemon: DaemonControl = {
    inspect: async () => options.observed ?? RUNNING,
    start: () => Promise.reject(new Error("start must not be called")),
    stop: () => Promise.reject(new Error("stop must not be called")),
    restart: () => Promise.reject(new Error("restart must not be called")),
  };
  const deps: CliDeps = {
    writeLine: (line) => out.push(line),
    writeError: (line) => err.push(line),
    runDaemon: async () => {
      throw new Error("runDaemon must not be called");
    },
    connectDaemon: async (mode) => {
      modes.push(mode);
      if ((options.observed ?? RUNNING).kind !== "running") {
        const { DaemonNotRunningError } = await import("@dipsaus-orchestrator/client/node");
        throw new DaemonNotRunningError("not running", "no dipo.pid");
      }
      const session: DaemonSession = {
        command: (async () => {
          throw new Error("command must not be called");
        }) as DaemonSession["command"],
        read: (async (definition: { name: string }, args: Record<string, unknown>) => {
          const message = { name: definition.name, args };
          sent.push(message);
          return reply(message);
        }) as DaemonSession["read"],
        subscribe: () => {
          throw new Error("subscribe must not be called");
        },
        close: () => undefined,
        hello: {
          engine: "0.1.0",
          daemon: "running",
          offices: options.offices ?? [summary(OFFICE, "dipsaus-orchestrator")],
          cursor: "c1",
        } as never,
      };
      return session;
    },
    daemon,
    clock: new ManualClock(NOW),
    clientChecks: [],
    stamp: undefined,
    runtime: { bun: "1.4.4", os: "darwin", arch: "arm64" },
    workspace: fakeWorkspace({
      cwd: "/work/dipsaus-orchestrator",
      repository: {
        mainWorktree: "/work/dipsaus-orchestrator",
        commonDir: "/work/dipsaus-orchestrator/.git",
        office: OFFICE,
        backlog: true,
      },
    }),
  };
  return { deps, out, err, sent, modes };
}

const json = (out: readonly string[]): unknown => JSON.parse(out[0] ?? "");

describe("dipo pulse", () => {
  it("prints the office's pulse with the daemon's state, and never starts the daemon", async () => {
    const ctx = fake(() => ({ ok: true, result: PULSE }));
    expect(await main(["pulse", "--json", "--office", OFFICE], ctx.deps)).toBe(0);
    expect(ctx.sent).toEqual([{ name: "office.pulse", args: { office: OFFICE } }]);
    expect(ctx.modes).toEqual(["running"]);
    expect(ctx.out).toHaveLength(1);
    const pulse = PulseOutput.parse(json(ctx.out));
    expect(pulse).toEqual({ ...PULSE, daemon: "running" });
  });

  it("answers with nothing counted while the daemon is stopped, without connecting", async () => {
    const ctx = fake(() => ({ ok: true, result: PULSE }), { observed: STOPPED });
    expect(await main(["pulse", "--json", "--office", OFFICE], ctx.deps)).toBe(0);
    expect(ctx.modes).toEqual([]);
    expect(PulseOutput.parse(json(ctx.out))).toMatchObject({
      office: OFFICE,
      daemon: "stopped",
      forYou: null,
      running: null,
      spendToday: null,
    });
  });

  it("prints the error object on stdout when the engine refuses the read", async () => {
    const ctx = fake(() => ({
      ok: false,
      error: { code: "office.loading", message: "the office is loading" },
    }));
    expect(await main(["pulse", "--json", "--office", OFFICE], ctx.deps)).toBe(1);
    expect(AppError.parse(json(ctx.out))).toEqual({
      error: { code: "office.loading", message: "the office is loading" },
    });
  });

  it("prints one plain line without --json", async () => {
    const ctx = fake(() => ({ ok: true, result: PULSE }));
    expect(await main(["pulse"], ctx.deps)).toBe(0);
    expect(ctx.out).toEqual([
      "dipsaus-orchestrator · 3 for you · 2 running · $4.10 today · 2 running, all on track · 1 slot free · nothing stopped in the last 24 hours · 2 when you have a moment · proposals 2",
    ]);
  });
});

describe("dipo offices", () => {
  it("lists every office with its pulse, nulls where its pulse fails, and the engine's total", async () => {
    const ctx = fake(
      (sent) =>
        sent.name === "usage.today"
          ? {
              ok: true,
              result: {
                at: NOW,
                spendToday: 5.3,
                offices: [
                  { office: OFFICE, spendToday: 4.1 },
                  { office: OTHER, spendToday: 1.2 },
                ],
              },
            }
          : sent.args["office"] === OFFICE
            ? { ok: true, result: PULSE }
            : { ok: false, error: { code: "office.loading", message: "loading" } },
      {
        offices: [
          summary(OFFICE, "dipsaus-orchestrator"),
          summary(OTHER, "presentations", {
            running: 1,
            dayUsage: { tokens: 10, alert: false, estimatedCost: 1.2 },
          }),
        ],
      },
    );
    expect(await main(["offices", "--json"], ctx.deps)).toBe(0);
    expect(ctx.sent.map((sent) => sent.name)).toEqual([
      "usage.today",
      "office.pulse",
      "office.pulse",
    ]);
    const offices = OfficesOutput.parse(json(ctx.out));
    // The total is the engine's, never summed by the CLI.
    expect(offices.spendTodayAll).toBe(5.3);
    expect(offices.offices).toEqual([
      {
        id: OFFICE,
        name: "dipsaus-orchestrator",
        path: "/work/dipsaus-orchestrator",
        forYou: 3,
        running: 2,
        spendToday: 4.1,
      },
      {
        id: OTHER,
        name: "presentations",
        path: "/work/presentations",
        forYou: null,
        running: null,
        spendToday: null,
      },
    ]);
  });

  it("prints daemon.stopped when no daemon runs", async () => {
    const ctx = fake(() => ({ ok: true, result: PULSE }), { observed: STOPPED });
    expect(await main(["offices", "--json"], ctx.deps)).toBe(1);
    expect(AppError.parse(json(ctx.out))).toEqual({
      error: { code: "daemon.stopped", message: "no daemon is running (no dipo.pid)" },
    });
  });
});

describe("dipo board, briefing, insights and plan", () => {
  const BOARD = {
    at: NOW,
    slots: { used: 1, total: 3, free: 2 },
    held: null,
    paused: null,
    inFlight: [],
    ready: [],
    notReady: [],
  };

  it("prints the board read's result", async () => {
    const ctx = fake(() => ({ ok: true, result: BOARD }));
    expect(await main(["board", "--json", "--office", OFFICE], ctx.deps)).toBe(0);
    expect(ctx.sent).toEqual([{ name: "office.board", args: { office: OFFICE } }]);
    expect(officeBoard.result.parse(json(ctx.out))).toEqual(BOARD);
  });

  it("sends the briefing's --since as epoch milliseconds, and requires it", async () => {
    const briefing = {
      at: NOW,
      since: NOW - 9 * 3_600_000,
      merged: [],
      stopped: [],
      byRule: [],
      spent: null,
      groups: [],
      order: [],
      orderReason: "nothing waits on you",
    };
    const ctx = fake(() => ({ ok: true, result: briefing }));
    expect(await main(["briefing", "--since", "9h", "--json"], ctx.deps)).toBe(0);
    expect(ctx.sent).toEqual([
      { name: "office.briefing", args: { office: OFFICE, since: NOW - 9 * 3_600_000 } },
    ]);
    expect(officeBriefing.result.parse(json(ctx.out))).toEqual(briefing);

    const missing = fake(() => ({ ok: true, result: briefing }));
    expect(await main(["briefing", "--json"], missing.deps)).toBe(2);
    expect(AppError.parse(json(missing.out)).error.code).toBe("cli.usage");
    expect(missing.sent).toEqual([]);
  });

  it("sends --days to insights and refuses a value that is no whole number", async () => {
    const insights = { at: NOW, days: 7, stages: [], rounds: [], patterns: [], findings: [] };
    const ctx = fake(() => ({ ok: true, result: insights }));
    expect(await main(["insights", "--days", "7", "--json"], ctx.deps)).toBe(0);
    expect(ctx.sent[0]?.args).toEqual({ office: OFFICE, days: 7 });
    const bad = fake(() => ({ ok: true, result: insights }));
    expect(await main(["insights", "--days", "soon", "--json"], bad.deps)).toBe(2);
    expect(AppError.parse(json(bad.out)).error.code).toBe("cli.usage");
  });

  it("reads the plan", async () => {
    const plan = { at: NOW, milestones: [], roles: [], rules: [{ text: "Batch hand tests." }] };
    const ctx = fake(() => ({ ok: true, result: plan }));
    expect(await main(["plan", "--json"], ctx.deps)).toBe(0);
    expect(ctx.sent).toEqual([{ name: "office.plan", args: { office: OFFICE } }]);
    expect(json(ctx.out)).toEqual(plan);
  });
});

/** The machine's load as the doctor tests read it. */
const machine = () => ({
  load: 3.2,
  cores: 10,
  freeBytes: 12 * 1024 ** 3,
  totalBytes: 32 * 1024 ** 3,
});

describe("dipo doctor", () => {
  it("works with the daemon stopped: the daemon part says so with the fix daemon start", async () => {
    const ctx = fake(() => ({ ok: true, result: PULSE }), { observed: STOPPED });
    expect(await main(["doctor", "--json"], { ...ctx.deps, machine } as CliDeps)).toBe(1);
    expect(ctx.modes).toEqual([]);
    const doctor = DoctorOutput.parse(json(ctx.out));
    expect(doctor.worst).toBe("down");
    expect(doctor.parts.map((part) => [part.name, part.state, part.word])).toEqual([
      ["daemon", "down", "stopped"],
      ["offices", "warn", "unknown"],
      ["boxes", "warn", "unknown"],
      ["machine", "ok", "ok"],
      ["outside", "warn", "unknown"],
    ]);
    expect(doctor.parts[0]?.fix?.argv).toEqual(["daemon", "start"]);
  });

  it("builds its parts on the daemon's status, its offices and their paused starts", async () => {
    const ctx = fake(
      () => ({ ok: true, result: { ...PULSE, paused: { reason: "plan limit", until: null } } }),
      {
        offices: [
          summary(OFFICE, "dipsaus-orchestrator", { startsPaused: true }),
          summary(OTHER, "presentations"),
        ],
      },
    );
    expect(await main(["doctor", "--json"], { ...ctx.deps, machine } as CliDeps)).toBe(0);
    expect(ctx.modes).toEqual(["running"]);
    const doctor = DoctorOutput.parse(json(ctx.out));
    expect(doctor.worst).toBe("warn");
    expect(doctor.parts.map((part) => [part.name, part.state, part.word])).toEqual([
      ["daemon", "ok", "ok"],
      ["offices", "warn", "not loaded"],
      ["boxes", "ok", "ok"],
      ["machine", "ok", "ok"],
      ["outside", "warn", "paused"],
    ]);
    expect(doctor.parts[4]?.text).toBe("Starts paused in dipsaus-orchestrator: plan limit");
    expect(doctor.parts[3]?.text).toBe("Load 3.2 on 10 cores · 12.0 GB of 32.0 GB free");
  });

  it("offers the update with --office and --yes when the build is behind the base", async () => {
    const behind: DaemonObservation = {
      ...RUNNING,
      status: {
        ...STATUS,
        engineBehind: [{ office: OFFICE, name: "dipsaus-orchestrator", commits: 4 }],
      },
    } as DaemonObservation;
    const ctx = fake(() => ({ ok: true, result: PULSE }), { observed: behind });
    expect(await main(["doctor", "--json"], { ...ctx.deps, machine } as CliDeps)).toBe(0);
    const daemon = DoctorOutput.parse(json(ctx.out)).parts[0];
    expect(daemon).toMatchObject({ state: "warn", word: "update" });
    expect(daemon?.fix).toEqual({
      key: "U",
      label: "Update when no box runs",
      primary: true,
      argv: ["update", "--yes", "--office", OFFICE],
      text: null,
      confirm: true,
    });
  });
});

/** The local offset of UTC+1, in getTimezoneOffset's sign. */
const utcPlusOne = () => -60;

describe("parseSince", () => {
  it("reads an epoch in seconds or milliseconds, HH:MM today and a duration", () => {
    expect(parseSince("1767002400", NOW)).toBe(1_767_002_400_000);
    expect(parseSince("1767002400000", NOW)).toBe(1_767_002_400_000);
    expect(parseSince("30m", NOW)).toBe(NOW - 30 * 60_000);
    expect(parseSince("2d", NOW)).toBe(NOW - 2 * 86_400_000);
    // 10:00 UTC is 11:00 at UTC+1 (offset -60): 00:05 there is 23:05 UTC the day before.
    expect(parseSince("00:05", NOW, utcPlusOne)).toBe(Date.parse("2026-12-28T23:05:00.000Z"));
    // 12:00 there is still to come at 11:00, so it is yesterday's.
    expect(parseSince("12:00", NOW, utcPlusOne)).toBe(Date.parse("2026-12-28T11:00:00.000Z"));
    expect(parseSince("09:30", NOW, () => 0)).toBe(Date.parse("2026-12-29T09:30:00.000Z"));
    expect(parseSince("25:00", NOW)).toBeNull();
    expect(parseSince("soon", NOW)).toBeNull();
  });
});

describe("DIPO_NO_DAEMON_START", () => {
  it("is read from the environment as 1 only", () => {
    expect(noDaemonStart({ DIPO_NO_DAEMON_START: "1" })).toBe(true);
    expect(noDaemonStart({ DIPO_NO_DAEMON_START: "0" })).toBe(false);
    expect(noDaemonStart({})).toBe(false);
  });

  it("connects only to a running daemon, as if autostart were off", async () => {
    const calls: string[] = [];
    const ways = {
      running: async () => {
        calls.push("running");
        return "session";
      },
      orStart: async () => {
        calls.push("orStart");
        return { session: "session", started: null };
      },
    };
    await connectFor("start", ways, () => undefined, true);
    await connectFor("start", ways, () => undefined, false);
    expect(calls).toEqual(["running", "orStart"]);
  });
});
