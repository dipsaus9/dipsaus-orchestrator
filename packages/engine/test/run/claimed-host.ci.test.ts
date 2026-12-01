// CI only (0017): a claimed real host is never settled by its launch deadline (DIPO-564). A real
// `dipo daemon worker-host` process starts through the daemon's host starter with the settlement,
// on a short launch deadline, with a worker that runs until it is stopped. Ingestion connects and
// claims it, as for any started host. Past the deadline the host still runs its worker, its row is
// recorded and followed, and neither the settlement nor a re-attach decides anything for it. It
// waits for a real process and its deadline, more than the local per-test budget.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

import { type OfficeId, StoryId, type WorkRef } from "@dipsaus-orchestrator/contract";
import { cleanEnv } from "@dipsaus-orchestrator/testkit";

import type { IngestAdapter } from "../../src/ingest/ingestor";
import { currentPlatform } from "../../src/platform/paths";
import { systemClock } from "../../src/platform/clock";
import { systemProcessProbe } from "../../src/platform/process";
import { insertRun } from "../../src/records";
import { recordAgent } from "../../src/records/agents";
import { addStory } from "../../src/records/story-keys";
import { type LaunchedHost, startWorkerHost, workerHostsOf } from "../../src/records/worker-hosts";
import {
  type BranchPark,
  OfficeIngest,
  RunControl,
  RunOutcomes,
  RunReattacher,
} from "../../src/run";
import { settlingHosts } from "../../src/run/hosts";
import { encode } from "../../src/workers/claude-cli/encode";
import {
  type ClaudeParseState,
  initialState,
  interpret,
} from "../../src/workers/claude-cli/interpret";
import { result as claudeResult } from "../../src/workers/claude-cli/result";
import type { ParseState } from "../../src/workers/types";
import { insertClaim } from "../../src/worktree/records";
import { type IngestFixture, ingestFixture } from "../ingest/helpers";
import { backlogLayout } from "../story-store/backlog";

const claude: IngestAdapter = {
  interpret: (line, state) =>
    interpret(line, state as unknown as ClaudeParseState) as unknown as {
      events: [];
      state: ParseState;
    },
};
const START = initialState({ plannedModel: "haiku" }) as unknown as ParseState;
const CAPS = { budgetTokens: 1_000_000, maxTurns: 100, maxMinutes: 30 };
const CLI_MAIN = resolve(import.meta.dir, "../../../cli/src/main.ts");
const probe = systemProcessProbe(currentPlatform());

/** The host's launch deadline from its start: time for Bun to start and read its launch file. */
const DEADLINE_MS = 4_500;
/** How long past the deadline the test watches the host. */
const PAST_DEADLINE_MS = 2_000;
/** How long the host gets to stop its worker and exit at the end. */
const EXIT_GRACE_MS = 25_000;

let dir = "";
let f: IngestFixture;
let work: WorkRef;
const closers: (() => void)[] = [];

beforeEach(async () => {
  dir = mkdtempSync(join(process.env["DIPO_TMP"] || "/tmp", "claimed-"));
  f = await ingestFixture(dir);
  const { office, run } = f;
  const { key } = office.immediate(() =>
    addStory(office, f.t.ids, { story: StoryId.parse("DIPO-1") }, f.t.clock.now()),
  );
  work = { ...f.work, key };
  office.immediate(() => {
    // The fixture's host row is not this test's: the run's only host is the real one.
    office.run("delete from worker_hosts where office_id = $office_id");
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
      budgetLimit: CAPS.budgetTokens,
      loopCap: 3,
      reviewRoundCap: null,
      configHash: "h",
      overrideKeys: null,
      runProfileId: null,
      startedAt: systemClock.now(),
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
      claimedAt: systemClock.now(),
    });
  });
});

afterEach(() => {
  for (const close of closers.splice(0)) close();
  f.t.state.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Run control, worker outcomes, ingestion and re-attach on the system clock. */
function engine() {
  const offices = { get: () => f.office };
  const steering = { send: async () => ({ ok: true as const }) };
  const nexts: string[] = [];
  let outcomes: RunOutcomes | null = null;
  const control = new RunControl({
    stories: backlogLayout,
    clock: systemClock,
    offices,
    writer: {
      write: async (): Promise<BranchPark> => {
        throw new Error("no park in this test");
      },
    },
    steering,
    encode,
    outcomes: () => outcomes ?? undefined,
  });
  outcomes = new RunOutcomes({
    stories: backlogLayout,
    clock: systemClock,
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
        nexts.push(request.why);
        return { kind: "started", agent: "agt_next" as never };
      },
    },
    caps: () => CAPS,
  });
  const ingest = new OfficeIngest({ clock: systemClock, hooks: control.hooks });
  const reattacher = new RunReattacher({
    clock: systemClock,
    offices,
    probe,
    signal: () => {
      throw new Error("no signal in this test");
    },
    ingest,
    control,
    outcomes,
    adapter: () => claude,
    initialState: () => START,
    caps: () => CAPS,
  });
  closers.push(() => {
    reattacher.close();
    ingest.close();
    control.close();
  });
  return { control, ingest, reattacher, nexts };
}

async function running(pid: number): Promise<boolean> {
  const info = await probe(pid);
  return info !== null && !info.zombie;
}

if (process.env["DIPO_TEST_CI"] === "1") {
  describe("a claimed real worker host (DIPO-564)", () => {
    it(
      "is never settled by its launch deadline: it keeps its worker, and nothing is decided",
      async () => {
        const { control, ingest, reattacher, nexts } = engine();
        const env = cleanEnv();
        delete env["BUN_OPTIONS"];
        delete env["BUN_FEATURE_FLAG_NO_ORPHANS"];
        const real = join(dir, "real");
        // The daemon's starter with the settlement, on a short launch deadline.
        const hosts = settlingHosts(
          {
            start: (office, options) => {
              const startedAt = systemClock.now();
              return startWorkerHost(
                office,
                systemClock,
                {
                  runId: options.runId,
                  agentId: options.agentId,
                  officeDir: options.officeDir,
                  runtimeDir: join(real, "rt"),
                  plan: options.plan,
                  dipoCommand: [process.execPath, CLI_MAIN],
                  startedAt,
                  launchDeadline: startedAt + DEADLINE_MS,
                  env: { ...env, DIPO_HOME: join(real, "state"), DIPO_TMP: real },
                  probe,
                },
                options.record === undefined ? {} : { record: options.record },
              );
            },
          },
          () => reattacher,
        );
        let host: LaunchedHost | null = null;
        try {
          host = await hosts.start(f.office, {
            runId: f.run,
            agentId: f.agent,
            officeDir: join(real, "office"),
            plan: {
              argv: ["/bin/sleep", "600"],
              env: { PATH: "/usr/bin:/bin" },
              cwd: real,
              files: [],
              stdin: [],
            },
            record: () =>
              recordAgent(f.office, {
                agentId: f.agent,
                runId: f.run,
                role: "developer",
                model: "haiku",
                startedAt: systemClock.now(),
              }),
          });
          // Followed as the launcher follows a started host: tracked, ingested and claimed.
          control.track(f.office.officeId as OfficeId, {
            runId: f.run,
            work,
            caps: CAPS,
            startedAt: systemClock.now(),
          });
          ingest.start(f.office, host, {
            run: f.run,
            agent: f.agent,
            role: "developer",
            tier: "M",
            model: "haiku",
            budgetLimit: CAPS.budgetTokens,
            work,
            adapter: claude,
            initialState: START,
          });
          await Bun.sleep(host.launchDeadline - systemClock.now() + PAST_DEADLINE_MS);

          // Past its deadline the claimed host still runs its worker.
          expect(await running(host.pid)).toBe(true);
          const log = readFileSync(join(host.runDir, "host.log"), "utf8");
          expect(log).not.toContain("no daemon claimed the worker host by its launch deadline");
          expect(workerHostsOf(f.office, f.run)).toEqual([
            expect.objectContaining({ agentId: f.agent, pending: false, pid: host.pid }),
          ]);
          // Neither the settlement nor a re-attach decides anything for it.
          await reattacher.settleStarted(f.office.officeId as OfficeId, f.run, f.agent);
          expect(await reattacher.reattach(f.office.officeId as OfficeId)).toEqual([]);
          await control.idle();
          expect(control.isTracked(f.run)).toBe(true);
          expect(nexts).toEqual([]);
          expect(
            f.office.get<{ ended_at: number | null }>(
              "select ended_at from agents where office_id = $office_id and agent_id = $agent",
              { agent: f.agent },
            ),
          ).toEqual({ ended_at: null });
          expect(f.office.all("select reason from parks where office_id = $office_id")).toEqual([]);
        } finally {
          if (host !== null && (await running(host.pid))) {
            // The host's own SIGTERM stop ends its worker, then the host.
            process.kill(host.pid, "SIGTERM");
            const until = systemClock.now() + EXIT_GRACE_MS;
            while ((await running(host.pid)) && systemClock.now() < until) await Bun.sleep(50);
            if (await running(host.pid)) process.kill(host.pid, "SIGKILL");
          }
        }
      },
      DEADLINE_MS + PAST_DEADLINE_MS + EXIT_GRACE_MS + 10_000,
    );
  });
}
