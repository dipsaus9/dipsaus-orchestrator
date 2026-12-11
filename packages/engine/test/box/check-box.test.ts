// The chat's check box (DIPO-590, 0025, 0008): the refusals before any box starts, the commands
// dipo runs (the test capability with the file as one more argv slot, the office's verify), the box
// made from the resolved sha and deleted when the check ends, at daemon stop and as a leftover at
// the next start, the runner's deadline, and the host's repository unchanged by a check that
// writes, pushes or reaches for git. On the fake backend.

import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import type { OfficeId } from "@dipsaus-orchestrator/contract";
import { ManualClock, withTempDir, withTempRepo } from "@dipsaus-orchestrator/testkit";

import {
  CheckBoxes,
  type CheckBoxesDeps,
  type CheckOffice,
  type CheckScripts,
  checkScripts,
  testCommands,
} from "../../src/box/check-box";
import {
  CHECK_TEST_MINUTES,
  type CheckOutcome,
  type CheckRequest,
  checkRefusal,
} from "../../src/box/check-port";
import { stageBoxCode } from "../../src/box/code";
import { boxName, CHECK_BOX_RUN_PREFIX } from "../../src/box/port";
import { OfficeGit, spawnGitExec } from "../../src/git";
import { systemSpawn } from "../../src/platform/process";

import { FakeBoxes } from "./fake-boxes";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z0000CHK1" as OfficeId;
const SHA = "4b4171c2a1e3f5d7b9c0e2f4a6b8d0c2e4f6a8b0";

describe("a check request is refused before any box starts", () => {
  const ok = { check: "test", ref: SHA, file: "packages/engine/test/a.test.ts" };

  it("takes a plain test file and the verify", () => {
    expect(checkRefusal(ok)).toBeNull();
    expect(checkRefusal({ ...ok, file: "ui/button.test.tsx" })).toBeNull();
    expect(checkRefusal({ check: "verify", ref: SHA })).toBeNull();
  });

  it("refuses a check name off the list", () => {
    for (const check of ["lint", "TEST", "test;verify", "", "bash"]) {
      expect(checkRefusal({ ...ok, check })).toContain("is not a check");
    }
  });

  it("refuses a file with a shell metacharacter, a quote, a chained or quoted argument", () => {
    for (const file of [
      "a.test.ts; rm -rf /",
      "a.test.ts && curl x",
      "a.test.ts | sh",
      "$(id).test.ts",
      "`id`.test.ts",
      "a b.test.ts",
      "a'.test.ts",
      'a".test.ts',
      "'a.test.ts'",
      "a.test.ts --bail",
      "a.test.ts\nb.test.ts",
      "a*.test.ts",
      "a\\.test.ts",
      "a>b.test.ts",
    ]) {
      expect(checkRefusal({ ...ok, file })).not.toBeNull();
    }
  });

  it("refuses a leading dash, a `..`, an absolute or empty part, and a non-test file", () => {
    for (const file of [
      "--config=evil.test.ts",
      "-x.test.ts",
      "dir/-x.test.ts",
      "../a.test.ts",
      "a/../b.test.ts",
      "a..b.test.ts",
      "/etc/a.test.ts",
      "a//b.test.ts",
      "a/./b.test.ts",
      "a.ts",
      "a.test.js",
      "a.test.ts.sh",
      "package.json",
      ".test.ts",
    ]) {
      expect(checkRefusal({ ...ok, file })).not.toBeNull();
    }
  });

  it("wants a file for test, none for verify, and a resolved sha", () => {
    expect(checkRefusal({ check: "test", ref: SHA })).toContain("needs one test file");
    expect(checkRefusal({ check: "verify", ref: SHA, file: "a.test.ts" })).toContain(
      "takes no file",
    );
    expect(checkRefusal({ ...ok, ref: "main" })).toContain("resolved commit");
    expect(checkRefusal({ ...ok, ref: "--upload-pack=x" })).toContain("resolved commit");
  });
});

describe("the commands of a check", () => {
  it("puts the file as one more argv slot of the last command of the test capability", () => {
    expect(testCommands([["bun", "run", "test"]], "a.test.ts")).toEqual([
      ["bun", "run", "test", "a.test.ts"],
    ]);
    expect(
      testCommands(
        [
          ["bun", "run", "build"],
          ["bun", "test"],
        ],
        "a.test.ts",
      ),
    ).toEqual([
      ["bun", "run", "build"],
      ["bun", "test", "a.test.ts"],
    ]);
  });
});

interface Ran {
  readonly runId: string;
  readonly commands: readonly (readonly string[])[];
  readonly cwd: string;
  readonly timeoutMs: number;
}

interface World {
  readonly boxes: FakeBoxes;
  readonly checks: CheckBoxes;
  readonly steps: string[];
  readonly ran: Ran[];
  readonly created: Record<string, unknown>[];
  readonly clock: ManualClock;
  readonly root: string;
}

const SCRIPTS: CheckScripts = {
  install: { commands: [["bun", "install", "--frozen-lockfile"]], timeoutMs: 60_000 },
  test: { commands: [["bun", "run", "test"]], cwd: "." },
  verify: { commands: [["bun", "run", "verify"]], cwd: ".", timeoutMs: 20 * 60_000 },
};

function world(
  root: string,
  options: {
    readonly scripts?: CheckScripts;
    readonly tracked?: boolean;
    readonly verify?: (input: Ran) => Promise<unknown> | unknown;
    readonly installFails?: boolean;
    readonly deadlineMs?: number;
    readonly office?: CheckOffice | null;
  } = {},
): World {
  const steps: string[] = [];
  const ran: Ran[] = [];
  const created: Record<string, unknown>[] = [];
  const clock = new ManualClock();
  const boxes = new FakeBoxes({});
  const workers = {
    create: async (input: { readonly runId: string; readonly startCommit: string }) => {
      steps.push(`create ${input.runId} at ${input.startCommit}`);
      created.push(input);
      await boxes.create({
        runId: input.runId,
        image: "dipo-box:x",
        network: await boxes.network(),
      });
      await boxes.start(boxName(input.runId));
      return { name: boxName(input.runId), cache: { kind: "off" as const } };
    },
    install: async () => {
      steps.push("install");
      return options.installFails === true
        ? { ok: false as const, reason: "`bun install` exited 1", output: "", ended: null }
        : { ok: true as const };
    },
    verify: async (input: Ran) => {
      steps.push("verify");
      ran.push(input);
      return (
        (await options.verify?.(input)) ?? {
          kind: "green" as const,
          command: input.commands.at(-1)?.join(" "),
        }
      );
    },
    discard: async (runId: string, why: string) => {
      steps.push(`discard ${runId}: ${why}`);
      await boxes.delete(boxName(runId)).catch(() => undefined);
    },
  };
  let count = 0;
  const git = {} as OfficeGit;
  const checks = new CheckBoxes({
    workers: workers as unknown as CheckBoxesDeps["workers"],
    boxes,
    clock,
    office: () =>
      options.office !== undefined
        ? options.office
        : { ok: true, git, scripts: options.scripts ?? SCRIPTS },
    tracked: async () => options.tracked ?? true,
    newId: () =>
      `${CHECK_BOX_RUN_PREFIX}01J9ZK5Q8W3V4X6Y7Z8A9B0C${String(++count).padStart(2, "0")}`,
    root,
    ...(options.deadlineMs === undefined ? {} : { testDeadlineMs: options.deadlineMs }),
  });
  return { boxes, checks, steps, ran, created, clock, root };
}

const TEST: CheckRequest = { check: "test", ref: SHA, file: "packages/engine/test/a.test.ts" };

async function finish(w: World, request = TEST): Promise<CheckOutcome> {
  const started = await w.checks.start(OFFICE, request);
  if (!started.ok) throw new Error(`refused: ${started.reason}`);
  return started.done;
}

describe("a check runs in a box made like a developer's", () => {
  it("runs test as the test capability with the file as one more argv slot, in a box of the sha", async () => {
    await withTempDir(async (root) => {
      const w = world(root);
      const outcome = await finish(w);
      expect(outcome.kind).toBe("green");
      expect(w.ran).toHaveLength(1);
      expect(w.ran[0]?.commands).toEqual([
        ["bun", "run", "test", "packages/engine/test/a.test.ts"],
      ]);
      expect(w.ran[0]?.timeoutMs).toBe(CHECK_TEST_MINUTES * 60_000);
      // The box is made from the resolved sha with nothing else: no remote, no code, no mount.
      expect(w.created).toHaveLength(1);
      expect(Object.keys(w.created[0] ?? {}).sort()).toEqual([
        "git",
        "office",
        "runDir",
        "runId",
        "startCommit",
      ]);
      expect(w.created[0]?.["startCommit"]).toBe(SHA);
      expect(w.steps.slice(0, 3)).toEqual([
        expect.stringMatching(/^create chk_/),
        "install",
        "verify",
      ]);
    });
  });

  it("runs verify as the office's verify commands within its deadline", async () => {
    await withTempDir(async (root) => {
      const w = world(root);
      const outcome = await finish(w, { check: "verify", ref: SHA });
      expect(outcome).toEqual({ kind: "green", command: "bun run verify" });
      expect(w.ran[0]).toMatchObject({
        commands: [["bun", "run", "verify"]],
        timeoutMs: 20 * 60_000,
      });
    });
  });

  it("reports a red command with its output", async () => {
    await withTempDir(async (root) => {
      const w = world(root, {
        verify: () => ({
          kind: "red",
          command: "bun run test a.test.ts",
          exitCode: 1,
          signal: null,
          timedOutMinutes: null,
          output: "1 fail",
        }),
      });
      expect(await finish(w)).toEqual({
        kind: "red",
        command: "bun run test a.test.ts",
        exitCode: 1,
        signal: null,
        output: "1 fail",
      });
    });
  });

  it("fails with the install's reason and still deletes the box", async () => {
    await withTempDir(async (root) => {
      const w = world(root, { installFails: true });
      const outcome = await finish(w);
      expect(outcome.kind).toBe("failed");
      expect(w.ran).toEqual([]);
      expect(w.boxes.boxes.size).toBe(0);
    });
  });

  it("refuses test for an unresolved test capability, and a file not at the ref, before a box starts", async () => {
    await withTempDir(async (root) => {
      const noTest = world(root, { scripts: { ...SCRIPTS, test: null } });
      const refused = await noTest.checks.start(OFFICE, TEST);
      expect(refused).toMatchObject({ ok: false });
      expect(refused.ok ? "" : refused.reason).toContain("test capability is unresolved");
      const missing = world(root, { tracked: false });
      const notThere = await missing.checks.start(OFFICE, TEST);
      expect(notThere.ok ? "" : notThere.reason).toContain("not a tracked file at the ref");
      const noVerify = world(root, { scripts: { ...SCRIPTS, verify: null } });
      expect((await noVerify.checks.start(OFFICE, { check: "verify", ref: SHA })).ok).toBe(false);
      const refusedProfile = world(root, {
        office: { ok: false, reason: "install is in conflict" },
      });
      expect((await refusedProfile.checks.start(OFFICE, TEST)).ok).toBe(false);
      for (const w of [noTest, missing, noVerify, refusedProfile]) {
        expect(w.steps).toEqual([]);
        expect(w.boxes.boxes.size).toBe(0);
      }
    });
  });

  it("refuses a bypass form before a box starts", async () => {
    await withTempDir(async (root) => {
      const w = world(root);
      for (const file of ["a.test.ts; id", "../x.test.ts", "-x.test.ts", "a.ts", "'a.test.ts'"]) {
        expect((await w.checks.start(OFFICE, { ...TEST, file })).ok).toBe(false);
      }
      expect((await w.checks.start(OFFICE, { ...TEST, check: "lint" })).ok).toBe(false);
      expect(w.steps).toEqual([]);
    });
  });
});

describe("the check box is deleted", () => {
  it("when the check ends, and its run folder with it", async () => {
    await withTempDir(async (root) => {
      const w = world(root);
      await finish(w);
      expect(w.boxes.boxes.size).toBe(0);
      expect(w.steps.at(-1)).toMatch(/^discard chk_.*: its check ended$/);
      expect(readdirSync(root)).toEqual([]);
    });
  });

  it("at daemon stop, while the check runs", async () => {
    await withTempDir(async (root) => {
      let release: () => void = () => undefined;
      const w = world(root, {
        verify: () => new Promise((resolve) => (release = () => resolve(undefined))),
      });
      const started = await w.checks.start(OFFICE, TEST);
      if (!started.ok) throw new Error("refused");
      await Bun.sleep(5);
      expect(w.boxes.boxes.size).toBe(1);
      await w.checks.close();
      expect(w.boxes.boxes.size).toBe(0);
      expect(w.steps.some((step) => step.endsWith("the daemon stopped"))).toBe(true);
      release();
      expect((await started.done).kind).toBe("failed");
    });
  });

  it("as a leftover at the next start, only this state folder's, and no held check's", async () => {
    await withTempDir(async (root) => {
      const w = world(root);
      await w.boxes.create({ runId: "chk_LEFT", image: "x", network: await w.boxes.network() });
      await w.boxes.create({ runId: "tst_OPEN", image: "x", network: await w.boxes.network() });
      await w.boxes.create({ runId: "run_STORY", image: "x", network: await w.boxes.network() });
      mkdirSync(join(root, "chk_LEFT"));
      writeFileSync(join(root, "chk_LEFT", "dipo-box.json"), "{}");
      const deleted = await w.checks.sweep();
      expect(deleted).toEqual(["chk_LEFT"]);
      expect([...w.boxes.boxes.keys()].sort()).toEqual(
        [boxName("run_STORY"), boxName("tst_OPEN")].sort(),
      );
      expect(readdirSync(root)).toEqual([]);
    });
  });
});

describe("a check past its deadline", () => {
  it("has its box deleted by the runner and ends as timed out", async () => {
    await withTempDir(async (root) => {
      // A check that sleeps past a short deadline: the verify never returns.
      const w = world(root, { deadlineMs: 30_000, verify: () => new Promise(() => undefined) });
      const started = await w.checks.start(OFFICE, TEST);
      if (!started.ok) throw new Error("refused");
      await Bun.sleep(5);
      expect(w.boxes.boxes.size).toBe(1);
      w.clock.advance(29_999);
      await Bun.sleep(5);
      expect(w.boxes.boxes.size).toBe(1);
      w.clock.advance(1);
      expect(await started.done).toEqual({ kind: "timed out", minutes: 1 });
      expect(w.boxes.boxes.size).toBe(0);
      expect(w.steps.some((step) => step.endsWith("its check passed its deadline"))).toBe(true);
      expect(w.clock.pendingTimers).toBe(0);
    });
  });

  it("is timed out when the box's own command deadline passed first", async () => {
    await withTempDir(async (root) => {
      const w = world(root, {
        verify: () => ({
          kind: "red",
          command: "bun run verify",
          exitCode: null,
          signal: "SIGTERM",
          timedOutMinutes: 20,
          output: "",
        }),
      });
      expect(await finish(w, { check: "verify", ref: SHA })).toEqual({
        kind: "timed out",
        minutes: 20,
      });
    });
  });
});

describe("a check that writes, pushes or reaches for git changes nothing of the host", () => {
  it("leaves every ref, object, file and the box's own repository unchanged", async () => {
    await withTempRepo(async (repo) => {
      writeFileSync(join(repo.dir, "a.test.ts"), "// test\n");
      writeFileSync(join(repo.dir, "package.json"), "{}\n");
      const sha = await repo.commitAll("start");
      const snapshot = async (): Promise<string> =>
        [
          await repo.git("for-each-ref"),
          await repo.git("rev-list", "--all", "--objects"),
          await repo.git("status", "--porcelain", "--ignored"),
          await repo.git("remote", "-v"),
          readFileSync(join(repo.dir, ".git", "config"), "utf8"),
          readdirSync(repo.dir).sort().join(","),
        ].join("\n--\n");
      const before = await snapshot();
      const real = realpathSync(repo.dir);
      const git = new OfficeGit({
        officeId: OFFICE,
        mainWorktree: real,
        commonDir: join(real, ".git"),
        settings: { remote: "origin", base: "main" },
        runner: { exec: spawnGitExec(systemSpawn), env: repo.env, sleep: async () => {} },
        clock: new ManualClock(),
      });
      await withTempDir(async (root) => {
        const boxFiles = join(root, "box");
        mkdirSync(boxFiles);
        const outputs: string[] = [];
        const w = world(join(root, "checks"), {});
        // The real archive of the sha stands for the box's /work; the command writes there, pushes
        // and runs git: the archive has no repository and no remote, so nothing leaves it.
        const workers = {
          create: async (input: { readonly runId: string }) => {
            const staged = await stageBoxCode(
              { spawn: systemSpawn, clock: new ManualClock() },
              { git, commit: sha, files: [], source: real, tmpRoot: root },
            );
            outputs.push(readdirSync(staged.dir).sort().join(","));
            await Bun.write(join(staged.dir, "written.txt"), "x");
            const push = await repo.run(["git", "push", "origin", "HEAD"], staged.dir);
            outputs.push(`push exit ${push.exitCode}`);
            await staged.remove();
            return { name: boxName(input.runId), cache: { kind: "off" as const } };
          },
          install: async () => ({ ok: true as const }),
          verify: async () => ({ kind: "green" as const, command: "x" }),
          discard: async () => undefined,
        };
        const checks = new CheckBoxes({
          workers: workers as unknown as CheckBoxesDeps["workers"],
          boxes: w.boxes,
          clock: w.clock,
          office: () => ({ ok: true, git, scripts: SCRIPTS }),
          tracked: async () => true,
          newId: () => "chk_REAL",
          root: join(root, "checks"),
        });
        const started = await checks.start(OFFICE, { check: "test", ref: sha, file: "a.test.ts" });
        if (!started.ok) throw new Error(started.reason);
        expect((await started.done).kind).toBe("green");
        expect(outputs[0]).toBe("a.test.ts,package.json");
        expect(outputs[1]).not.toBe("push exit 0");
      });
      expect(await snapshot()).toBe(before);
    });
  });
});

describe("what a check may run, from the run profile", () => {
  it("is refused when the install is in conflict and takes the test capability as it is", () => {
    const profile = (capabilities: Record<string, unknown>) =>
      ({ capabilities }) as unknown as Parameters<typeof checkScripts>[0]["profile"];
    const config = { timeouts: { scriptMinutes: { verify: 7 } } } as unknown as Parameters<
      typeof checkScripts
    >[0]["config"];
    const resolved = (commands: string[][]) => ({
      status: "resolved",
      value: { commands, cwd: "." },
    });
    const none = { status: "unresolved" };
    const found = checkScripts({
      profile: profile({
        install: none,
        test: resolved([["bun", "test"]]),
        verify: resolved([["bun", "run", "verify"]]),
      }),
      config,
    });
    expect(found).toMatchObject({
      ok: true,
      scripts: {
        install: null,
        test: { commands: [["bun", "test"]], cwd: "." },
        verify: { timeoutMs: 7 * 60_000 },
      },
    });
    const noTest = checkScripts({
      profile: profile({ install: none, test: none, verify: none }),
      config,
    });
    expect(noTest).toMatchObject({ ok: true, scripts: { test: null, verify: null } });
    const conflict = checkScripts({
      profile: profile({ install: { status: "conflict" }, test: none, verify: none }),
      config,
    });
    expect(conflict.ok).toBe(false);
  });
});
