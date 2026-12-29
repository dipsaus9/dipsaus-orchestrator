// `dipo story`, `dipo why` and `dipo daemon logs --story` (0030): with `--json` each prints one
// object, the read's result as the engine built it, and a failure is one object with an `error` key
// on stdout; without it each prints a short page. Neither starts the daemon. The golden fixtures
// under test/fixtures/app, which the Mac app's tests decode, parse against the contract's schemas.

import { describe, expect, it } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { DaemonNotRunningError } from "@dipsaus-orchestrator/client/node";
import {
  Diagnosis,
  type OfficeId,
  StoryId,
  StoryLogLines,
  StoryPage,
} from "@dipsaus-orchestrator/contract";
import { ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import type { ConnectMode, DaemonControl, DaemonSession } from "./daemon-commands";
import { main, type CliDeps } from "./index";
import { formatDiagnosis, formatStoryPage } from "./story-page-command";
import { parseStoryLogsArgs, STORY_LOGS_USAGE } from "./story-logs-command";
import { fakeWorkspace } from "../test/support/fake-workspace";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D" as OfficeId;
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D";
const NOW = Date.parse("2026-12-29T09:00:00.000Z");
const FIXTURES = join(import.meta.dir, "..", "test", "fixtures", "app");

const golden = (name: string): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), "utf8")) as unknown;

const NO_LIFECYCLE: DaemonControl = {
  inspect: () => Promise.reject(new Error("inspect must not be called")),
  start: () => Promise.reject(new Error("start must not be called")),
  stop: () => Promise.reject(new Error("stop must not be called")),
  restart: () => Promise.reject(new Error("restart must not be called")),
};

type Sent = { name: string; args: unknown };

function fake(reply: ((sent: Sent) => unknown) | "stopped", logsDir = "/nowhere") {
  const out: string[] = [];
  const err: string[] = [];
  const sent: Sent[] = [];
  const modes: ConnectMode[] = [];
  const deps: CliDeps = {
    writeLine: (line) => out.push(line),
    writeError: (line) => err.push(line),
    runDaemon: async () => {
      throw new Error("runDaemon must not be called");
    },
    connectDaemon: async (mode) => {
      modes.push(mode);
      if (reply === "stopped")
        throw new DaemonNotRunningError("/state", "no runtime.json in /state");
      const session: DaemonSession = {
        command: (async () => {
          throw new Error("command must not be called");
        }) as DaemonSession["command"],
        read: (async (definition: { name: string }, args: unknown) => {
          const message = { name: definition.name, args };
          sent.push(message);
          return reply(message);
        }) as DaemonSession["read"],
        subscribe: () => {
          throw new Error("subscribe must not be called");
        },
        close: () => undefined,
      };
      return session;
    },
    daemon: NO_LIFECYCLE,
    clock: new ManualClock(NOW),
    clientChecks: [],
    stamp: undefined,
    runtime: { bun: "1.4.2", os: "linux", arch: "arm64" },
    workspace: fakeWorkspace({
      cwd: "/work/repo",
      repository: {
        mainWorktree: "/work/repo",
        commonDir: "/work/repo/.git",
        office: OFFICE,
        backlog: true,
      },
    }),
    logs: { dir: logsDir },
  };
  return { deps, out, err, sent, modes };
}

describe("the golden fixtures of the Mac app (cli-json.md)", () => {
  it("parse against the contract's schemas", () => {
    expect(StoryPage.parse(golden("story"))).toEqual(golden("story") as never);
    expect(Diagnosis.parse(golden("why"))).toEqual(golden("why") as never);
    expect(StoryLogLines.parse(golden("daemon-logs"))).toEqual(golden("daemon-logs") as never);
  });
});

describe("dipo story and dipo why", () => {
  it("print the read's result as one object with --json, and never start the daemon", async () => {
    const page = golden("story");
    const ctx = fake(() => ({ ok: true, result: page }));
    expect(await main(["story", "dipo-643", "--json"], ctx.deps)).toBe(0);
    expect(ctx.modes).toEqual(["running"]);
    expect(ctx.sent).toEqual([{ name: "story.page", args: { office: OFFICE, story: "DIPO-643" } }]);
    expect(ctx.out).toHaveLength(1);
    expect(JSON.parse(ctx.out[0] ?? "")).toEqual(page);

    const why = golden("why");
    const w = fake(() => ({ ok: true, result: why }));
    expect(await main(["why", "--office", OFFICE, "DIPO-535", "--json"], w.deps)).toBe(0);
    expect(w.sent).toEqual([{ name: "story.why", args: { office: OFFICE, story: "DIPO-535" } }]);
    expect(JSON.parse(w.out[0] ?? "")).toEqual(why);
  });

  it("print a short page without --json", async () => {
    const page = StoryPage.parse(golden("story"));
    const ctx = fake(() => ({ ok: true, result: page }));
    expect(await main(["story", "DIPO-643"], ctx.deps)).toBe(0);
    expect(ctx.out).toEqual(formatStoryPage(page));
    expect(ctx.out[0]).toBe(
      "DIPO-643  Show the story page  tier M · m-7 · role developer · In Progress",
    );
    expect(ctx.out).toContain(
      "rounds   loops 2 of 8 · review 0 of 3 (0 failed) · fix rounds 1 (verify 1) · CI 0 of 3 (runs after review)",
    );
    expect(ctx.out.at(-1)).toBe(
      `do       M  Steer: dipo steer DIPO-643 --office ${OFFICE} "<text>"`,
    );

    const why = Diagnosis.parse(golden("why"));
    const w = fake(() => ({ ok: true, result: why }));
    expect(await main(["why", "DIPO-535"], w.deps)).toBe(0);
    expect(w.out).toEqual(formatDiagnosis(why));
    expect(w.out[0]).toBe(
      "STOPPED  DIPO-535 · It used its token budget: 1,000,000 of 1,000,000 tokens.",
    );
    expect(w.out).toContain(
      `do       T  Top up and resume: dipo resume DIPO-535 --yes --office ${OFFICE} --budget <+25%|+50%> --note "<text>"`,
    );
  });

  it("print an error object on stdout when the daemon is not running, the engine refuses or the usage is wrong", async () => {
    const stopped = fake("stopped");
    expect(await main(["story", "DIPO-643", "--json"], stopped.deps)).toBe(1);
    expect(JSON.parse(stopped.out[0] ?? "")).toEqual({
      error: { code: "daemon.stopped", message: expect.stringContaining("no daemon is running") },
    });
    expect(stopped.err.join("\n")).toContain("no daemon is running");

    const refused = fake(() => ({
      ok: false,
      error: { code: "story.unknown", message: "No story DIPO-9.", retryable: false },
    }));
    expect(await main(["why", "DIPO-9", "--json"], refused.deps)).toBe(1);
    expect(JSON.parse(refused.out[0] ?? "")).toEqual({
      error: { code: "story.unknown", message: "No story DIPO-9." },
    });

    const wrong = fake(() => ({ ok: true, result: {} }));
    expect(await main(["story", "--json"], wrong.deps)).toBe(2);
    expect(JSON.parse(wrong.out[0] ?? "")).toEqual({
      error: { code: "cli.usage", message: "story needs one story id, such as DIPO-12" },
    });
    expect(wrong.sent).toEqual([]);

    // Without --json the failure stays on stderr only.
    const plain = fake("stopped");
    expect(await main(["why", "DIPO-1"], plain.deps)).toBe(1);
    expect(plain.out).toEqual([]);
  });
});

const logLine = (ts: string, msg: string, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ ts, level: "info", msg, component: "runs", ...extra });

const LOG = [
  logLine("2026-12-29T08:00:00.000Z", "run started", { run: RUN }),
  logLine("2026-12-29T08:10:00.000Z", "other run", { run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0C9Z" }),
  logLine("2026-12-29T08:38:00.000Z", "verify failed", { run: RUN }),
  logLine("2026-12-29T08:40:00.000Z", "run parked", { run: RUN, reason: "verify-failing" }),
  logLine("2026-12-29T08:41:00.000Z", "lane wrote DIPO-535", { story: "DIPO-535" }),
].join("\n");

const DETAIL = {
  view: {
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D",
    story: "DIPO-535",
    provisional: false,
    title: "A story",
    lifecycle: "Parked",
    column: "desk",
    parked: {
      reason: "verify-failing",
      detail: "two tests",
      from: "In Progress",
      since: "2026-12-29T08:40:00.000Z",
    },
  },
  runs: [
    {
      run: RUN,
      agents: [],
      role: "developer",
      tier: "S",
      model: "haiku",
      startedAt: "2026-12-29T08:00:00.000Z",
      endedAt: "2026-12-29T08:40:00.000Z",
      outcome: "parked",
      usage: {
        inputTokens: 0,
        outputTokens: 0,
        cacheCreateTokens: 0,
        cacheReadTokens: 0,
        turns: 0,
        elapsedMs: 0,
      },
    },
  ],
  verdicts: [],
};

describe("dipo daemon logs --story", () => {
  it("parses its options and refuses others", () => {
    expect(
      parseStoryLogsArgs(["--story", "dipo-5", "--around-stop", "--lines", "20", "--json"]),
    ).toEqual({
      story: StoryId.parse("DIPO-5"),
      aroundStop: true,
      lines: 20,
      json: true,
      rest: [],
    });
    for (const args of [
      ["--story"],
      ["--story", "x y"],
      ["--story", "A-1", "--lines", "0"],
      ["--story", "A-1", "-f"],
    ]) {
      expect(parseStoryLogsArgs(args)).toBe(STORY_LOGS_USAGE);
    }
  });

  it("prints the lines of the story's runs as one object, around the last stop", () =>
    withTempDir(async (dir) => {
      writeFileSync(join(dir, "daemon.log"), `${LOG}\n`);
      const ctx = fake(() => ({ ok: true, result: DETAIL }), dir);
      expect(await main(["daemon", "logs", "--story", "DIPO-535", "--json"], ctx.deps)).toBe(0);
      expect(ctx.modes).toEqual(["running"]);
      const all = StoryLogLines.parse(JSON.parse(ctx.out[0] ?? ""));
      expect(all.runs).toEqual([RUN]);
      expect(all.at).toBe(NOW);
      expect(all.lines.map((line) => line.text.split("] ")[1])).toEqual([
        "run started",
        "verify failed",
        "run parked reason=verify-failing",
        "lane wrote DIPO-535 story=DIPO-535",
      ]);

      const around = fake(() => ({ ok: true, result: DETAIL }), dir);
      expect(
        await main(
          ["daemon", "logs", "--story", "DIPO-535", "--around-stop", "--lines", "2", "--json"],
          around.deps,
        ),
      ).toBe(0);
      const near = StoryLogLines.parse(JSON.parse(around.out[0] ?? ""));
      expect(near.lines.map((line) => line.at)).toEqual([
        Date.parse("2026-12-29T08:40:00.000Z"),
        Date.parse("2026-12-29T08:41:00.000Z"),
      ]);
    }));

  it("says when --around-stop has no stop to keep lines around", () =>
    withTempDir(async (dir) => {
      writeFileSync(join(dir, "daemon.log"), `${LOG}\n`);
      const running = {
        ...DETAIL,
        view: { ...DETAIL.view, lifecycle: "Ready", column: "ready", parked: undefined },
        runs: [{ ...DETAIL.runs[0], outcome: "done" }],
      };
      const ctx = fake(() => ({ ok: true, result: running }), dir);
      expect(
        await main(["daemon", "logs", "--story", "DIPO-535", "--around-stop", "--json"], ctx.deps),
      ).toBe(0);
      expect(StoryLogLines.parse(JSON.parse(ctx.out[0] ?? "")).lines).toHaveLength(4);
      expect(ctx.err.join("\n")).toContain("--around-stop is ignored");
    }));

  it("matches the story id as a whole word without a daemon, and refuses a key there", () =>
    withTempDir(async (dir) => {
      const lines = [
        logLine("2026-12-29T08:41:00.000Z", "lane wrote DIPO-535"),
        logLine("2026-12-29T08:42:00.000Z", "lane wrote DIPO-5350"),
        logLine("2026-12-29T08:43:00.000Z", "lane wrote DIPO-535.1"),
        logLine("2026-12-29T08:44:00.000Z", "x", { subject: "TDIPO-535" }),
      ];
      writeFileSync(join(dir, "daemon.log"), `${lines.join("\n")}\n`);
      const ctx = fake("stopped", dir);
      expect(await main(["daemon", "logs", "--story", "DIPO-535", "--json"], ctx.deps)).toBe(0);
      const result = StoryLogLines.parse(JSON.parse(ctx.out[0] ?? ""));
      expect(result.lines.map((line) => line.at)).toEqual([Date.parse("2026-12-29T08:41:00.000Z")]);
      const key = fake("stopped", dir);
      expect(
        await main(
          ["daemon", "logs", "--story", "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D", "--json"],
          key.deps,
        ),
      ).toBe(1);
      expect(JSON.parse(key.out[0] ?? "")).toMatchObject({ error: { code: "daemon.stopped" } });
    }));

  it("keeps the lines that name the story when no daemon runs, and works without one", () =>
    withTempDir(async (dir) => {
      writeFileSync(join(dir, "daemon.log"), `${LOG}\n`);
      const ctx = fake("stopped", dir);
      expect(await main(["daemon", "logs", "--story", "DIPO-535", "--json"], ctx.deps)).toBe(0);
      const result = StoryLogLines.parse(JSON.parse(ctx.out[0] ?? ""));
      expect(result.runs).toBeNull();
      expect(result.lines.map((line) => line.text.split("] ")[1])).toEqual([
        "lane wrote DIPO-535 story=DIPO-535",
      ]);
      expect(ctx.err.join("\n")).toContain("no daemon is running");

      const plain = fake("stopped", dir);
      expect(await main(["daemon", "logs", "--story", "DIPO-535"], plain.deps)).toBe(0);
      expect(plain.out).toHaveLength(1);
    }));
});
