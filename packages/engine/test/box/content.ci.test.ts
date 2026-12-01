// CI only (0017): the content check fails closed on the real path (DIPO-565): dipo's real script
// and real git on a real folder, through the box interface's exec of a box that is stopped, started
// and emptied. The folder stands in for the box's `/work` (the script's work folder is swapped).

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import { BOX_WORKDIR } from "../../src/box/code";
import { checkBoxContent } from "../../src/box/content";
import { boxName } from "../../src/box/port";

import { FakeBoxes } from "./fake-boxes";

const TMP = process.env["DIPO_TMP"] ?? "/tmp";
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8" });
  expect(ran.status).toBe(0);
  return ran.stdout.trim();
}

if (process.env["DIPO_TEST_CI"] === "1") {
  describe("the content check on the real path", () => {
    it("passes a box stopped and started again, throws on a stopped one, and counts an emptied /work as gone", async () => {
      const root = mkdtempSync(join(TMP, "dipo-content-ci-"));
      try {
        const work = join(root, "work");
        mkdirSync(work);
        writeFileSync(join(work, "a.txt"), "a\n");
        git(work, "init", "-q", "--template=", "-b", "main");
        git(work, "add", "-A");
        git(work, "commit", "-q", "--no-verify", "-m", "start");
        const start = git(work, "rev-parse", "HEAD");
        const boxes = new FakeBoxes({
          exec: (_box, command) => {
            const [shell, flag, script, ...rest] = command;
            const ran = spawnSync(
              shell!,
              [flag!, script!.replaceAll(`'${BOX_WORKDIR}'`, `'${work}'`), ...rest],
              { encoding: "utf8" },
            );
            return { code: ran.status ?? -1, stdout: ran.stdout, stderr: ran.stderr };
          },
        });
        const name = boxName("run_ci");
        await boxes.create({ runId: "run_ci" } as never);
        await boxes.start(name);
        expect(await checkBoxContent(boxes, name, start)).toEqual({ kind: "ready" });
        await boxes.stop(name);
        await expect(checkBoxContent(boxes, name, start)).rejects.toBeDefined();
        await boxes.start(name);
        expect(await checkBoxContent(boxes, name, start)).toEqual({ kind: "ready" });
        for (const entry of readdirSync(work)) rmSync(join(work, entry), { recursive: true });
        expect(await checkBoxContent(boxes, name, start)).toEqual({ kind: "gone", cause: "git" });
        rmSync(work, { recursive: true });
        expect(await checkBoxContent(boxes, name, start)).toEqual({ kind: "gone", cause: "work" });
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  });
}
