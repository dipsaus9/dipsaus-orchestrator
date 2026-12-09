// The daemon's box workers (DIPO-271): at start the daemon sweeps the export folders a post-run
// token check left behind (criterion 9) and the part stage folders a stopped daemon left (DIPO-290),
// it finds Apple `container` on its PATH without running it, and a box run counts as ended only
// once its run ended and every worker host exited; the box runs get each office's package cache
// from a root in dipo's state folder (DIPO-295). Temp
// folders only; no `container`, no Keychain and no daemon process.

import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import type { OfficeId, RunId } from "@dipsaus-orchestrator/contract";
import { PACKAGE_CACHE_DIR } from "../../src/box/cache";
import { BoxCollisions } from "../../src/box/collisions";
import type { DoorPart } from "../../src/box/door";
import { PART_STAGE_PREFIX, type PartOutcome, partStageRoot } from "../../src/box/parts";
import { CATCH_UP_PART_MESSAGE } from "../../src/box/collisions";
import type { StoredRun } from "../../src/records/run-records";
import { boxName, type BoxPort } from "../../src/box/port";
import { TOKEN_CHECK_DIR_PREFIX } from "../../src/box/token-check";
import { BOX_INDEX_DIR, BOX_WAITING, BoxWorkers } from "../../src/box/workers";
import type { OfficeHandle } from "../../src/db/office";
import type { WorkerHostRow } from "../../src/records/worker-hosts";
import { AdapterPauses } from "../../src/run/starts-paused";
import { ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import { buildRuns, type RunsOptions } from "../../src/create/runs";
import {
  BOX_BEHIND_TEXT,
  boxBehind,
  boxPartOf,
  boxPackageCache,
  boxRunEnded,
  containerOnPath,
  deliverThenCheck,
  finishEndedBoxRuns,
  sweepBoxPartStages,
  sweepBoxTokenChecks,
} from "../../src/run/box-runs";

function leftovers(dir: string): void {
  mkdirSync(join(dir, `${TOKEN_CHECK_DIR_PREFIX}a1`));
  writeFileSync(join(dir, `${TOKEN_CHECK_DIR_PREFIX}a1`, "box.tar"), "export");
  mkdirSync(join(dir, `${TOKEN_CHECK_DIR_PREFIX}b2`));
  mkdirSync(join(dir, "dipo-run-keep"));
}

const quiet = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} };

/** A worker host row that ended at `endedAt`, or still runs. */
function host(endedAt: number | null): WorkerHostRow {
  return { endedAt, exitCode: null, exitSignal: null } as unknown as WorkerHostRow;
}

describe("the daemon's box workers", () => {
  it("sweeps the token check's leftover exports at start", () =>
    withTempDir(async (dir) => {
      leftovers(dir);
      const lines: unknown[] = [];
      expect(await sweepBoxTokenChecks(dir, { info: (...line) => lines.push(line) })).toBe(2);
      expect(readdirSync(dir)).toEqual(["dipo-run-keep"]);
      expect(lines).toHaveLength(1);
    }));

  it("sweeps the part stage folders it left at start, only in its own folder of stages", () =>
    withTempDir(async (dir) => {
      const own = partStageRoot(join(dir, "state"));
      // A hand-test daemon with another DIPO_HOME has its own folder of stages.
      const other = partStageRoot(join(dir, "other-home"));
      mkdirSync(join(own, `${PART_STAGE_PREFIX}a1`, "files"), { recursive: true });
      writeFileSync(join(own, `${PART_STAGE_PREFIX}a1`, "files", "a.ts"), "box files\n");
      mkdirSync(join(other, `${PART_STAGE_PREFIX}live`), { recursive: true });
      const lines: unknown[] = [];
      expect(await sweepBoxPartStages(own, null, { info: (...line) => lines.push(line) })).toBe(1);
      expect(readdirSync(own)).toEqual([]);
      expect(readdirSync(other)).toEqual([`${PART_STAGE_PREFIX}live`]);
      expect(lines).toHaveLength(1);
      // With the box backend, the delivery's own sweep runs, which leaves the stages it uses.
      const used = { sweepStages: async () => 0 };
      expect(await sweepBoxPartStages(own, used, { info: () => {} })).toBe(0);
    }));

  it("sweeps them when the daemon's run services start", () =>
    withTempDir(async (dir) => {
      leftovers(dir);
      const stages = partStageRoot(join(dir, "state"));
      mkdirSync(join(stages, `${PART_STAGE_PREFIX}c3`), { recursive: true });
      const clock = new ManualClock();
      const options = {
        tools: {},
        probe: async () => null,
        spawn: () => {
          throw new Error("nothing spawns here");
        },
        clock,
        ids: { next: () => "x" },
        env: { PATH: "/usr/bin:/bin" },
        home: dir,
        uid: process.getuid?.() ?? 0,
        runtimeDir: join(dir, "rt"),
        tmpRoot: dir,
        stateDir: join(dir, "state"),
        holds: new AdapterPauses({ clock, notify: () => {} }),
        engineGit: { forOffice: () => undefined },
        claims: {},
        offices: {
          config: () => undefined,
          get: () => undefined,
          loadedOffices: () => [],
          onLoaded: () => () => {},
        },
        slots: {},
        base: {},
        database: () => null,
        onChanged: () => {},
        logger: { ...quiet, child: () => quiet },
        cli: {},
        implemented: () => false,
        // No box backend: the sweep still runs, since a crash may have left an export behind.
        boxes: null,
      } as unknown as RunsOptions;
      const runs = buildRuns(options);
      expect(runs.boxes).toBeNull();
      for (
        let i = 0;
        i < 50 && readdirSync(dir).some((n) => n.startsWith(TOKEN_CHECK_DIR_PREFIX));
        i++
      ) {
        await Bun.sleep(5);
      }
      expect(readdirSync(dir).filter((n) => n.startsWith(TOKEN_CHECK_DIR_PREFIX))).toEqual([]);
      for (let i = 0; i < 50 && readdirSync(stages).length > 0; i++) await Bun.sleep(5);
      expect(readdirSync(stages)).toEqual([]);
      await runs.finishEndedBoxes();
      runs.control.close();
    }));

  it("logs the deletion of an ended box run once when an exit and its ingestion both finish it (DIPO-307)", () =>
    withTempDir(async (dir) => {
      const run = "run_01J9ZK5Q8W3V4X6Y7Z00000307";
      const indexDir = join(dir, "state", BOX_INDEX_DIR);
      mkdirSync(indexDir, { recursive: true });
      mkdirSync(join(dir, "run"));
      writeFileSync(join(indexDir, boxName(run)), JSON.stringify({ runDir: join(dir, "run") }));
      // The box is gone already, so its finish needs no token check.
      const boxes = { list: async () => [] } as unknown as BoxPort;
      const clock = new ManualClock();
      const workers = new BoxWorkers({
        info: () => undefined,
        boxes,
        startWebRoute: async () => ({ ok: false, reason: "not used" }),
        startModelProxy: async () => {
          throw new Error("not used");
        },
        readBaseBox: async () => ({ ok: false, errors: [] }),
        code: { spawn: () => ({}) as never, clock },
        holds: new AdapterPauses({ clock, notify: () => {} }),
        adapter: "claude-cli",
        tmpRoot: dir,
        indexDir,
        scratchRoot: dir,
        netToolsRoot: join(dir, "state", "box-net-tools"),
      });
      const lines: unknown[][] = [];
      const logger = { info: (...line: unknown[]) => lines.push(line) };
      const ended = (runId: string) => runId === run;
      await Promise.all([
        finishEndedBoxRuns(workers, ended, logger),
        finishEndedBoxRuns(workers, ended, logger),
      ]);
      expect(lines).toEqual([["ended box runs checked and deleted", { finished: [run] }]]);
      expect(workers.pending()).toEqual([]);
    }));

  it("keeps each office's package cache root in dipo's state folder (DIPO-295)", () => {
    const office = "off_01J9ZK5Q8W3V4X6Y7Z00000295" as OfficeId;
    const cache = boxPackageCache("/state/dipo");
    expect(cache.root(office)).toBe(`/state/dipo/${PACKAGE_CACHE_DIR}/${office}`);
    // The lockfile is read from the base branch and filled by the engine's defaults.
    expect(cache.readSource).toBeUndefined();
    expect(cache.ensure).toBeUndefined();
  });

  it("finds container on the PATH by absolute path only, without running it", () => {
    const executable = new Set(["/opt/tools/bin/container"]);
    const isExecutable = (path: string) => executable.has(path);
    expect(containerOnPath("relative/bin:/usr/bin:/opt/tools/bin", isExecutable)).toBe(
      "/opt/tools/bin/container",
    );
    expect(containerOnPath("/usr/bin", isExecutable)).toBeUndefined();
    expect(containerOnPath(undefined, isExecutable)).toBeUndefined();
  });

  it("deletes a box once its claim ended, stops it while the story waits, and leaves a working one (DIPO-278)", () => {
    const office = "off_1" as OfficeId;
    const rows: Record<
      string,
      { endedAt: number | null; hosts: WorkerHostRow[]; released: number | null | "none" }
    > = {
      run_live: { endedAt: null, hosts: [host(null)], released: null },
      run_ending: { endedAt: 5, hosts: [host(null)], released: null },
      run_waiting: { endedAt: 5, hosts: [host(6)], released: null },
      run_reopened: { endedAt: null, hosts: [host(6)], released: null },
      run_merged: { endedAt: 5, hosts: [host(6)], released: 9 },
      run_dropped_live_host: { endedAt: 5, hosts: [host(null)], released: 9 },
      run_no_claim: { endedAt: 5, hosts: [host(6)], released: "none" },
    };
    const offices = {
      loadedOffices: () => [office],
      get: () => ({}) as OfficeHandle,
    };
    const read = {
      run: (_handle: OfficeHandle, runId: RunId) => rows[runId] ?? null,
      hosts: (_handle: OfficeHandle, runId: string) => rows[runId]?.hosts ?? [],
      claim: (_handle: OfficeHandle, runId: RunId) => {
        const released = rows[runId]?.released;
        return released === undefined || released === "none" ? null : { releasedAt: released };
      },
    };
    expect(boxRunEnded(offices, "run_live", read)).toBe(false);
    expect(boxRunEnded(offices, "run_ending", read)).toBe(false);
    expect(boxRunEnded(offices, "run_waiting", read)).toBe(BOX_WAITING);
    // A run reopened for a review or a fix round waits for its place: its box is left as it is.
    expect(boxRunEnded(offices, "run_reopened", read)).toBe(false);
    expect(boxRunEnded(offices, "run_merged", read)).toBe(true);
    expect(boxRunEnded(offices, "run_dropped_live_host", read)).toBe(false);
    expect(boxRunEnded(offices, "run_no_claim", read)).toBe(true);
    expect(boxRunEnded(offices, "run_unknown", read)).toBeNull();
  });
});

describe("the daemon's collision check of box runs (DIPO-277)", () => {
  const part: DoorPart = {
    runId: "run_1",
    box: "dipo-run_1",
    n: 1,
    name: "1700000000-1.part",
    message: "A part",
    at: 0,
  };

  it("starts a collision check once a part was delivered, and none for a part left queued", async () => {
    const clock = new ManualClock();
    let passes = 0;
    const collisions = new BoxCollisions({
      // No story file is read: no catch-up runs.
      stories: { fileAt: async () => null, statusIn: () => null, storyFolders: async () => [] },
      boxes: {
        copyIn: async () => {},
        exec: async () => ({ code: 0, stdout: "", stderr: "" }),
      },
      code: { spawn: () => Promise.reject(new Error("no tar here")) as never, clock },
      tmpRoot: "/nonexistent",
      runs: () => {
        passes += 1;
        return [];
      },
      git: () => undefined,
      live: () => true,
      parts: {
        deliverLast: async () => ({ kind: "empty" }),
        deliverInTurn: async () => ({ kind: "empty" }),
        inTurn: (_runId, fn) => fn(),
      },
      park: () => true,
      tell: async () => {},
      notice: () => {},
    });
    const delivered: string[] = [];
    const onPart = deliverThenCheck(
      async (p) => {
        delivered.push(p.message);
      },
      () => void collisions.check(),
    );
    await onPart(part);
    expect(delivered).toEqual(["A part"]);
    // The delivered part started one pass over the box runs.
    expect(passes).toBe(1);
    const after = passes;
    const queued = deliverThenCheck(
      () => Promise.reject(new Error("the run is not going on")),
      () => void collisions.check(),
    );
    await expect(queued(part)).rejects.toThrow("not going on");
    expect(passes).toBe(after);
    collisions.stop();
  });
});

/** A box run of office `off-1`. */
const BOX_RUN = {
  runId: "run_1",
  office: "off-1" as OfficeId,
  story: "DIPO-1",
  branch: "DIPO-1/one",
  startSha: "a".repeat(40),
  box: "dipo-run_1",
};

/** An office whose `catch_ups` read returns `rows`. */
function officeWith(rows: { catch_up_id: number; tip_sha: string }[]): OfficeHandle {
  return { all: () => rows } as unknown as OfficeHandle;
}

/** The parts' `behind` check of `BOX_RUN` with `handle` as its office, or none loaded. */
function behindWith(handle: OfficeHandle | undefined): string | null {
  return boxBehind({ get: (office) => (office === BOX_RUN.office ? handle : undefined) })(BOX_RUN);
}

describe("the daemon's guards of a box run's merges (DIPO-324)", () => {
  it("refuses a part while a merge the box lacks is pending, and fails closed without the office", () => {
    const behind = behindWith;
    expect(behind(officeWith([]))).toBeNull();
    expect(behind(officeWith([{ catch_up_id: 1, tip_sha: "b".repeat(40) }]))).toBe(BOX_BEHIND_TEXT);
    // No office here: dipo cannot tell, so the part is refused.
    expect(behind(undefined)).toContain("cannot read the office of DIPO-1");
  });
});

describe("the box's part before a merge of a moved base (DIPO-464, boxPartOf)", () => {
  const stored = { runId: "run_1" } as unknown as StoredRun;
  const world = (input: {
    readonly presence: "ready" | "gone";
    readonly content?: "ready" | "gone";
    readonly pending: { catch_up_id: number; tip_sha: string }[];
    readonly outcome?: PartOutcome;
    readonly box?: boolean;
  }) => {
    const calls: string[] = [];
    const take = boxPartOf({
      offices: { get: () => officeWith(input.pending) },
      partRun: () => (input.box === false ? null : { ...BOX_RUN, runDir: "/run-dir" }),
      workers: {
        has: async () => {
          calls.push("has");
          return input.presence;
        },
        awake: async () => {
          calls.push("awake");
          return BOX_RUN.box;
        },
        content: async () => {
          calls.push("content");
          return input.content === "gone"
            ? { kind: "gone", why: { kind: "content", cause: "work" } }
            : { kind: "ready" };
        },
      },
      parts: {
        deliverBeforeSession: async (_runId, message) => {
          calls.push(`part: ${message}`);
          return input.outcome ?? { kind: "empty" };
        },
      },
    });
    return { calls, take: () => take(BOX_RUN.office, stored) };
  };

  it("wakes a box that is there and takes its work as a part", async () => {
    const w = world({ presence: "ready", pending: [] });
    expect(await w.take()).toEqual({ kind: "taken" });
    expect(w.calls).toEqual(["has", "awake", "content", `part: ${CATCH_UP_PART_MESSAGE}`]);
  });

  it("takes no part from a box the backend lists but whose files are gone (DIPO-565)", async () => {
    const w = world({ presence: "ready", content: "gone", pending: [] });
    expect(await w.take()).toEqual({ kind: "taken" });
    expect(w.calls).toEqual(["has", "awake", "content"]);
  });

  it("takes no part from a box that is gone: it holds nothing undelivered", async () => {
    const w = world({ presence: "gone", pending: [] });
    expect(await w.take()).toEqual({ kind: "taken" });
    expect(w.calls).toEqual(["has"]);
  });

  it("takes no part while the box waits for an earlier merge dipo made outside it", async () => {
    const w = world({ presence: "ready", pending: [{ catch_up_id: 1, tip_sha: "b".repeat(40) }] });
    expect(await w.take()).toEqual({ kind: "taken" });
    expect(w.calls).toEqual(["has"]);
  });

  it("hands on the park a part asks for, and throws for a run with no box here", async () => {
    const w = world({
      presence: "ready",
      pending: [],
      outcome: { kind: "hit", hit: "protected-file", detail: "a protected file" } as PartOutcome,
    });
    expect(await w.take()).toEqual({
      kind: "park",
      reason: "scope-violation",
      detail: "a protected file",
    });
    await expect(world({ presence: "ready", pending: [], box: false }).take()).rejects.toThrow(
      "has no box dipo can take a part from here",
    );
  });
});
