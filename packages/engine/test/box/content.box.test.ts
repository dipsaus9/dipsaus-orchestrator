// The content check of a box's files on a real box (DIPO-565, 0008), opt-in: it registers only
// with DIPO_TEST_BOX=1 and never in CI (a real box needs macOS with Apple container, as
// box-git.box.test.ts does; the maintainer runs it by hand):
//
//   DIPO_TEST_BOX=1 bun test packages/engine/test/box/content.box.test.ts
//
// One box is made through `BoxWorkers.create`; then:
// - the run record holds the box repository's start commit, and the box passes the check;
// - a box stopped and started again passes it (`BoxWorkers.holds` starts a stopped box);
// - a box whose repository the worker packed with `git gc` still passes;
// - fail closed: a stopped box makes the check throw (it cannot run), and a box whose `/work`
//   contents are removed counts as gone with a cause, never as ready.
// The test deletes the box it made.

import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import type { OfficeId } from "@dipsaus-orchestrator/contract";
import { cleanEnv, ManualClock, withBareRemote, withTempDir } from "@dipsaus-orchestrator/testkit";

import { AppleContainerBoxes } from "../../src/box/apple-container";
import { readBaseBox } from "../../src/box/image";
import { startModelProxy } from "../../src/box/model-proxy";
import { boxName } from "../../src/box/port";
import { startBoxWebRoute } from "../../src/box/safe-chain-box";
import { BOX_INDEX_DIR, BoxWorkers, readBoxRun } from "../../src/box/workers";
import { OfficeGit, spawnGitExec } from "../../src/git";
import { systemListenHttp } from "../../src/platform/box-host";
import { systemClock } from "../../src/platform/clock";
import { systemSpawn } from "../../src/platform/process";
import { AdapterPauses } from "../../src/run/starts-paused";
import { cleanUpRealBoxes } from "./real-box-cleanup";

const registers =
  process.env["DIPO_TEST_BOX"] === "1" &&
  process.env["DIPO_TEST_CI"] !== "1" &&
  process.env["CI"] === undefined;

const TIMEOUT_MS = 45 * 60_000;
const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z0000CNT1" as OfficeId;

if (registers) {
  const cleanup = cleanUpRealBoxes(import.meta.path);
  describe("the content check on a real box", () => {
    it(
      "passes a box stopped and started again, and counts a box whose /work was removed as gone",
      async () => {
        const env = cleanEnv();
        const cliEnv = {
          PATH: env["PATH"] ?? "/usr/bin:/bin:/usr/local/bin",
          HOME: homedir(),
        };
        await withTempDir(async (tmp) => {
          await withBareRemote(async (repo) => {
            writeFileSync(join(repo.dir, "README.md"), "# a box content test\n");
            const start = await repo.commitAll("start");
            await repo.git("push", "--quiet", "origin", "main");
            await repo.git("fetch", "--quiet", "origin");
            const real = realpathSync(repo.dir);
            const git = new OfficeGit({
              officeId: OFFICE,
              mainWorktree: real,
              commonDir: join(real, ".git"),
              settings: { remote: "origin", base: "main" },
              runner: { exec: spawnGitExec(systemSpawn), env: repo.env, sleep: async () => {} },
              clock: new ManualClock(),
            });
            const boxes = new AppleContainerBoxes({
              stateLabel: cleanup.stateLabel,
              spawn: systemSpawn,
              clock: systemClock,
              cli: "/usr/local/bin/container",
              env: cliEnv,
              netToolsRoot: join(tmp, "state", "box-net-tools"),
            });
            expect(await boxes.check()).toMatchObject({ ok: true });
            const workers = new BoxWorkers({
              info: () => undefined,
              boxes,
              startWebRoute: (network, ids) =>
                startBoxWebRoute(
                  network,
                  {
                    info: () => undefined,
                    boxes,
                    clock: systemClock,
                    scratchRoot: tmp,
                    toolsRoot: join(tmp, "state", "box-net-tools"),
                    caFile: join(tmp, "route", "ca.pem"),
                    boxId: ids.boxId,
                    buildId: ids.buildId,
                  },
                  { clock: systemClock },
                ),
              startModelProxy: (network, owner) =>
                startModelProxy({
                  network,
                  ledger: { owner, open: () => () => undefined },
                  keychain: { spawn: systemSpawn, clock: systemClock, env: cliEnv },
                  listen: systemListenHttp,
                }),
              readBaseBox,
              code: { spawn: systemSpawn, clock: systemClock },
              holds: new AdapterPauses({ clock: systemClock, notify: () => {} }),
              adapter: "claude-cli",
              tmpRoot: tmp,
              indexDir: join(tmp, "state", BOX_INDEX_DIR),
              scratchRoot: tmp,
              netToolsRoot: join(tmp, "state", "box-net-tools"),
            });
            const runId = `test-${crypto.randomUUID().slice(0, 8)}`;
            const box = boxName(runId);
            const runDir = join(tmp, "runs", runId);
            mkdirSync(runDir, { recursive: true });
            try {
              await workers.create({ office: OFFICE, runId, runDir, git, startCommit: start });
              expect(readBoxRun(runDir)?.startCommit).toMatch(/^[0-9a-f]{40}$/);
              expect(await workers.holds(runId, runDir)).toEqual({ kind: "ready" });

              // Stopped and started again: the files are kept, and the check starts the box.
              await boxes.stop(box);
              expect(await workers.holds(runId, runDir)).toEqual({ kind: "ready" });

              // A packed repository passes.
              await boxes.exec(box, ["/bin/sh", "-c", "git gc -q --prune=now"], { cwd: "/work" });
              expect(await workers.holds(runId, runDir)).toEqual({ kind: "ready" });

              // Fail closed: a check that cannot run (a stopped box) throws, it never says gone.
              await boxes.stop(box);
              await expect(workers.content(box)).rejects.toBeDefined();
              await boxes.start(box);

              // The files removed: the backend still lists the box, and it counts as gone.
              await boxes.exec(box, ["/bin/sh", "-c", "rm -rf /work/.git /work/* /work/.[!.]*"]);
              expect(await workers.has(runId, runDir)).toBe("ready");
              expect(await workers.holds(runId, runDir)).toEqual({
                kind: "gone",
                why: { kind: "content", cause: "git" },
              });
            } finally {
              await workers.discard(runId, "the content test is done").catch(() => undefined);
            }
          });
        });
      },
      TIMEOUT_MS,
    );
  });
}
