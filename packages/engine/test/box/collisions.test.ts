// Changed files and collisions of box runs (DIPO-277, 0008): the prefix rule, the texts,
// git's output and the conflict item read as data, and on real git the guard that runs no merge
// driver and the catch-up of a conflict in a workflow file, the worker's only for a ci-change run
// (DIPO-617). The rest of the flow on real git with a bare remote is in collisions.ci.test.ts (CI only,
// DIPO-225).

import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import type { OfficeId, Signal } from "@dipsaus-orchestrator/contract";
import {
  ManualClock,
  type TempRepoWithRemote,
  withBareRemote,
} from "@dipsaus-orchestrator/testkit";

import {
  baseRefOf,
  BoxCollisions,
  type CatchUpFound,
  type CatchUpMerged,
  catchUpMessage,
  catchUpNotice,
  changedLockfiles,
  COLLISION_NOTICES,
  CONFLICT_MARKER,
  conflicted,
  conflictFeedbackItem,
  conflictSignature,
  type CollisionNotice,
  type ConflictFile,
  conflictSummary,
  fileHunks,
  findOverlaps,
  hunksWithin,
  markerLines,
  markersLeftText,
  overlapMessage,
  overlapNotice,
  overlappingPaths,
  overlapSignature,
  parseBoxChanges,
  parseMergeTree,
  pathsOverlap,
  planCatchUp,
  SHOWN_PATHS_MAX,
  shownPaths,
  unwritableNotice,
} from "../../src/box/collisions";
import { taskFileStatus } from "../../src/backlog/task-file";
import { deliveredCode } from "../../src/box/lifetime";
import { BoxParts, type PartPark, type PartRun } from "../../src/box/parts";
import type { BoxPort } from "../../src/box/port";
import { BOX_GIT_ENV } from "../../src/box/box-git";
import { BOX_STAGE_ROOT } from "../../src/box/user";
import { OfficeGit, spawnGitExec } from "../../src/git";
import { systemSpawn } from "../../src/platform/process";
import { backlogLayout } from "../story-store/backlog";

const TREE = "a".repeat(40);

// ---- the flow on real git -------------------------------------------------------------------------

const OFFICE = "office-collisions" as OfficeId;
const SHARED = ["one", "two", "three", "four", "five", "six", "seven", "eight", ""].join("\n");

const START: Readonly<Record<string, string>> = {
  "README.md": "# Collisions\n",
  "src/shared.ts": SHARED,
  "src/old.ts": "export const old = 1;\n",
  ".github/workflows/ci.yml": "name: ci\n",
  "backlog/tasks/dipo-1 - One.md": "---\nid: DIPO-1\nstatus: Ready\n---\n",
  "backlog/tasks/dipo-2 - Two.md": "---\nid: DIPO-2\nstatus: Ready\n---\n",
};

interface Story {
  readonly run: PartRun;
  /** The box's `/work`. */
  readonly work: string;
}

interface World {
  readonly repo: TempRepoWithRemote;
  readonly git: OfficeGit;
  readonly parts: BoxParts;
  readonly collisions: BoxCollisions;
  readonly a: Story;
  readonly b: Story;
  readonly startSha: string;
  /** The runs as dipo knows them now: `viewed` keeps the last copied merge on them (DIPO-551). */
  readonly runs: Map<string, PartRun>;
  readonly told: { runId: string; text: string }[];
  readonly notices: CollisionNotice[];
  readonly parks: { runId: string; park: PartPark }[];
  readonly copies: string[];
  /** The merges dipo recorded and the conflicts it found In Review (DIPO-149). */
  readonly recorded: CatchUpMerged[];
  readonly found: { runId: string; found: CatchUpFound }[];
  /** The task-file statuses written back after a merge took the base's version (DIPO-149). */
  readonly statuses: { runId: string; status: string }[];
  /** The runs a check In Review cleared, and the installs after a catch-up changed a lockfile. */
  readonly cleared: string[];
  readonly reinstalls: { runId: string; lockfiles: readonly string[] }[];
  /** The runs whose story is In Review: no longer in progress. */
  inReview: PartRun[];
  readonly reviewing: Set<string>;
  failCopy: boolean;
  /** Runs before each stream out of a box, with how many streams that box gave so far. */
  onStream: ((box: string, n: number) => void) | null;
  /** Runs when the merge is copied into a box, before it is. */
  onCopy: (() => Promise<void>) | null;
  /** Why a run's box lacks a merge dipo made outside it (DIPO-324), by run. */
  readonly behind: Map<string, string>;
}

function write(dir: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

function lines(replace: Readonly<Record<number, string>>): string {
  return SHARED.split("\n")
    .map((line, at) => replace[at] ?? line)
    .join("\n");
}

/** Boxes that are folders: `tar` of the folder for a part, `rm` and a folder copy for a catch-up. */
function folderBoxes(
  folders: ReadonlyMap<string, string>,
  w: () => World,
): Pick<BoxPort, "execLive" | "stop" | "exec" | "copyIn"> {
  const folder = (box: string) => {
    const dir = folders.get(box);
    if (dir === undefined) throw new Error(`no box ${box}`);
    return dir;
  };
  const streams = new Map<string, number>();
  // A copy for the box user (DIPO-334): the stage's source, copied on at the box user's `cp`.
  const staged = new Map<string, string>();
  return {
    execLive: (box) => {
      const n = (streams.get(box) ?? 0) + 1;
      streams.set(box, n);
      w().onStream?.(box, n);
      const packed = spawnSync("tar", ["-C", folder(box), "-cf", "-", "."], {
        env: { PATH: "/usr/bin:/bin", COPYFILE_DISABLE: "1" },
        maxBuffer: 64 * 1024 * 1024,
      });
      let finish!: (exit: { code: number | null; signal: Signal | null }) => void;
      const exited = new Promise<{ code: number | null; signal: Signal | null }>((resolve) => {
        finish = resolve;
      });
      return {
        stdin: { write: () => {}, end: () => {} },
        stdout: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(packed.stdout));
            controller.close();
            finish({ code: packed.status, signal: null });
          },
        }),
        stderr: new ReadableStream({ start: (controller) => controller.close() }),
        exited,
        kill: () => {},
      };
    },
    stop: async () => {},
    exec: async (box, command) => {
      const stage = command
        .find((part) => part.startsWith(`${BOX_STAGE_ROOT}/`))
        ?.replace(/\/files\.tar$/, "");
      if (stage !== undefined) {
        if (command[0] === "/bin/tar") {
          await w().onCopy?.();
          expect(command.at(-3)).toBe("/work");
          w().copies.push(box);
          cpSync(staged.get(stage)!, folder(box), { recursive: true, force: true });
        }
        return { code: 0, stdout: "", stderr: "" };
      }
      // dipo's fixed script of the box's own git (DIPO-464), run by the real /bin/sh and git with
      // the box's `/work` swapped for the box's folder.
      if (command[0] === "/bin/sh" && command[3]?.startsWith("dipo-box-git") === true) {
        const [shell, flag, script, ...rest] = command;
        const ran = spawnSync(
          shell,
          [flag ?? "", (script ?? "").replaceAll("'/work'", `'${folder(box)}'`), ...rest],
          {
            env: {
              PATH: process.env["PATH"] ?? "/usr/bin:/bin",
              HOME: folder(box),
              ...BOX_GIT_ENV,
            },
            encoding: "utf8",
          },
        );
        return { code: ran.status, stdout: ran.stdout, stderr: ran.stderr };
      }
      const [program, flag, dashes, ...paths] = command;
      if (program !== "rm" || flag !== "-f" || dashes !== "--") {
        return { code: 127, stdout: "", stderr: "unexpected command" };
      }
      for (const path of paths) {
        if (!path.startsWith("/work/")) return { code: 1, stdout: "", stderr: "outside /work" };
        rmSync(join(folder(box), path.slice("/work/".length)), { force: true });
      }
      return { code: 0, stdout: "", stderr: "" };
    },
    copyIn: async (_box, from, to) => {
      if (w().failCopy) throw new Error("the box is gone");
      expect(to.startsWith(`${BOX_STAGE_ROOT}/`)).toBe(true);
      expect(to).toEndWith("/files.tar");
      // The archive is unpacked as the box's tar does, byte for byte.
      const unpacked = mkdtempSync(join(process.env["DIPO_TMP"] ?? "/tmp", "fake-catch-up-"));
      const result = spawnSync("tar", ["-x", "-f", from, "-C", unpacked], {
        env: { PATH: "/usr/bin:/bin", LC_ALL: "C" },
      });
      if (result.status !== 0) throw new Error("tar failed");
      staged.set(to.slice(0, -"/files.tar".length), unpacked);
    },
  };
}

async function world(repo: TempRepoWithRemote): Promise<World> {
  write(repo.dir, START);
  const startSha = await repo.commitAll("start");
  await repo.git("push", "--quiet", "origin", "main");
  await repo.git("fetch", "--quiet", "origin");
  const tmp = join(repo.root, "tmp");
  mkdirSync(tmp);
  const real = realpathSync(repo.dir);
  const git = new OfficeGit({
    officeId: OFFICE,
    mainWorktree: real,
    commonDir: join(real, ".git"),
    settings: { remote: "origin", base: "main" },
    runner: { exec: spawnGitExec(systemSpawn), env: repo.env, sleep: async () => {} },
    clock: new ManualClock(),
  });
  const story = async (id: string, n: number, task: string): Promise<Story> => {
    const branch = `${id}/story-${n}`;
    await repo.git("branch", branch, startSha);
    // dipo's claim commit of the task file: the box never gets it.
    await repo.git("checkout", "--quiet", branch);
    writeFileSync(join(repo.dir, task), `---\nid: ${id}\nstatus: In Progress\n---\n`);
    await repo.commitAll(`${id}: status In Progress`);
    await repo.git("push", "--quiet", "origin", branch);
    await repo.git("checkout", "--quiet", "main");
    const work = join(repo.root, `box-${n}`);
    write(work, START);
    return {
      run: {
        runId: `run_${n}`,
        office: OFFICE,
        story: id,
        branch,
        startSha,
        box: `dipo-run_${n}`,
      },
      work,
    };
  };
  const a = await story("DIPO-1", 1, "backlog/tasks/dipo-1 - One.md");
  const b = await story("DIPO-2", 2, "backlog/tasks/dipo-2 - Two.md");
  const runs = new Map([a, b].map((s) => [s.run.runId, s.run]));
  const folders = new Map([a, b].map((s) => [s.run.box, s.work]));
  const clock = new ManualClock();
  const told: { runId: string; text: string }[] = [];
  const notices: CollisionNotice[] = [];
  const parks: { runId: string; park: PartPark }[] = [];
  let self: World | null = null;
  const boxes = folderBoxes(folders, () => self!);
  const parts = new BoxParts({
    stories: backlogLayout,
    boxes,
    clock,
    stageRoot: join(realpathSync(tmp), "box-parts"),
    run: (runId) => runs.get(runId) ?? null,
    git: (office) => (office === OFFICE ? git : undefined),
    live: (runId) => !parks.some((p) => p.runId === runId) && !self!.reviewing.has(runId),
    behind: (run) => self!.behind.get(run.runId) ?? null,
    park: (runId, park) => {
      parks.push({ runId, park });
      return true;
    },
  });
  const collisions = new BoxCollisions({
    stories: backlogLayout,
    boxes,
    code: { spawn: systemSpawn, clock },
    tmpRoot: realpathSync(tmp),
    runs: () => [...runs.values()].filter((run) => !self!.reviewing.has(run.runId)),
    git: (office) => (office === OFFICE ? git : undefined),
    live: (runId) => !parks.some((p) => p.runId === runId) && !self!.reviewing.has(runId),
    parts,
    park: (runId, park) => {
      parks.push({ runId, park });
      return true;
    },
    tell: async (runId, text) => {
      told.push({ runId, text });
    },
    notice: (_office, _runId, notice) => notices.push(notice),
    inReview: () => self!.inReview,
    recorded: async (_run, merged) => {
      self!.recorded.push(merged);
    },
    found: (run, found) => self!.found.push({ runId: run.runId, found }),
    cleared: (run) => self!.cleared.push(run.runId),
    reinstall: async (run, lockfiles) => {
      self!.reinstalls.push({ runId: run.runId, lockfiles });
    },
    taskStatus: async (run, status) => {
      self!.statuses.push({ runId: run.runId, status });
    },
    viewed: (run, commit) => {
      runs.set(run.runId, { ...run, viewSha: commit });
    },
  });
  self = {
    repo,
    git,
    parts,
    collisions,
    a,
    b,
    startSha,
    runs,
    told,
    notices,
    parks,
    copies: [],
    recorded: [],
    found: [],
    statuses: [],
    cleared: [],
    reinstalls: [],
    inReview: [],
    reviewing: new Set(),
    failCopy: false,
    onStream: null,
    onCopy: null,
    behind: new Map(),
  };
  return self;
}

function inWorld(fn: (w: World) => Promise<void>): Promise<void> {
  return withBareRemote(async (repo) => fn(await world(repo)));
}

/** The worker of `s` hands a part with what its box holds now. */
function handPart(w: World, s: Story, message: string): Promise<void> {
  return w.parts.onPart({
    runId: s.run.runId,
    box: s.run.box,
    n: 1,
    name: "1700000000-1.part",
    message,
    at: 0,
  });
}

/** The first story's branch merges into the base on the remote, as its PR would. */
async function mergeFirst(w: World): Promise<string> {
  await w.repo.git("merge", "--quiet", "--no-ff", "-m", "Merge DIPO-1", w.a.run.branch);
  await w.repo.git("push", "--quiet", "origin", "main");
  await w.repo.git("fetch", "--quiet", "origin");
  return (await w.repo.git("rev-parse", "refs/remotes/origin/main")).trim();
}

async function tipOf(w: World, s: Story, where: "local" | "remote" = "local"): Promise<string> {
  if (where === "remote") await w.repo.git("fetch", "--quiet", "origin");
  const ref =
    where === "local" ? `refs/heads/${s.run.branch}` : `refs/remotes/origin/${s.run.branch}`;
  return (await w.repo.git("rev-parse", ref)).trim();
}

/** Both stories change `src/shared.ts` in lines apart, then the first merges. */
async function overlapAndMerge(w: World): Promise<{ before: string; onto: string }> {
  write(w.a.work, { "src/shared.ts": lines({ 0: "ONE" }), "src/a.ts": "a\n" });
  await handPart(w, w.a, "A changes shared");
  write(w.b.work, { "src/shared.ts": lines({ 7: "EIGHT" }) });
  await handPart(w, w.b, "B changes shared");
  const before = await tipOf(w, w.b);
  return { before, onto: await mergeFirst(w) };
}

// ---- the sync before In Review and the check In Review (DIPO-149) ----------------------------------

describe("the prefix rule", () => {
  it("matches a path, and a folder above a path, never a shared name start", () => {
    expect(pathsOverlap("src/a.ts", "src/a.ts")).toBe(true);
    expect(pathsOverlap("src", "src/a.ts")).toBe(true);
    expect(pathsOverlap("src/a.ts", "src")).toBe(true);
    expect(pathsOverlap("src/a.ts", "src/a.tsx")).toBe(false);
    expect(pathsOverlap("src/a", "src/ab/c.ts")).toBe(false);
    expect(
      overlappingPaths(["src/a.ts", "docs/x.md", "lib"], ["src/a.ts", "lib/y.ts", "doc"]),
    ).toEqual(["lib", "src/a.ts"]);
  });

  it("finds each overlapping pair once, with the paths of both sides", () => {
    const overlaps = findOverlaps([
      { runId: "run_a", story: "DIPO-1", files: ["src/shared.ts", "src/a.ts"] },
      { runId: "run_b", story: "DIPO-2", files: ["src/shared.ts", "src/b.ts"] },
      { runId: "run_c", story: "DIPO-3", files: ["docs/c.md"] },
      { runId: "run_d", story: "DIPO-4", files: ["src"] },
    ]);
    expect(overlaps.map((o) => [o.a.story, o.b.story, o.paths])).toEqual([
      ["DIPO-1", "DIPO-2", ["src/shared.ts"]],
      ["DIPO-1", "DIPO-4", ["src", "src/a.ts", "src/shared.ts"]],
      ["DIPO-2", "DIPO-4", ["src", "src/b.ts", "src/shared.ts"]],
    ]);
    const [first] = overlaps;
    // The same overlap seen from the other side is the same overlap.
    expect(overlapSignature({ ...first!, a: first!.b, b: first!.a })).toBe(
      overlapSignature(first!),
    );
  });
});

describe("the texts", () => {
  it("names both stories and the files, cleaned and counted past the limit", () => {
    const overlap = {
      a: { runId: "run_a", story: "DIPO-1" },
      b: { runId: "run_b", story: "DIPO-2" },
      paths: ["src/shared.ts"],
    };
    expect(overlapNotice(overlap)).toBe(
      "DIPO-1 and DIPO-2 are both in progress and change the same 1 file: src/shared.ts. Both continue; while they run, dipo merges the base into a story's branch and box only when git reports a conflict.",
    );
    expect(overlapMessage("DIPO-1", ["src/shared.ts"])).toContain(
      "another story in progress, DIPO-1, changes the same 1 file as you: src/shared.ts. Both stories continue.",
    );
    const many = Array.from({ length: SHOWN_PATHS_MAX + 3 }, (_, n) => `f${n}.ts`);
    expect(shownPaths(many)).toEndWith("f19.ts and 3 more");
    expect(shownPaths(["a\u001b[2J.ts"])).toBe("a.ts");
  });

  it("tells a task-file-only conflict and a fix round apart", () => {
    const facts = {
      story: "DIPO-2",
      base: "main",
      onto: "b".repeat(40),
      conflicts: [] as ConflictFile[],
      written: 2,
      removed: 1,
      storyFiles: [] as string[],
    };
    expect(catchUpNotice(facts)).toBe(
      `git merged main at ${"b".repeat(12)} into DIPO-2's branch with a conflict only in the story's task file. dipo took the base's version of it, kept the branch's status, and copied the merge into the box.`,
    );
    expect(catchUpMessage(facts)).toContain("a conflict only in your story's task file");
    expect(catchUpMessage(facts)).toContain("2 files written, 1 file removed");
    const conflict = {
      ...facts,
      conflicts: [{ path: "src/shared.ts", kind: "content" as const }],
    };
    expect(catchUpNotice(conflict)).toBe(
      `1 file conflicted when git merged main at ${"b".repeat(12)} into DIPO-2's branch (content: src/shared.ts). dipo committed the merge as git left it, copied it into the box, and gave the worker a fix round.`,
    );
    expect(catchUpMessage(conflict)).toStartWith(
      "dipo: fix round. main changed files your story changes too, and 1 file conflicted when git merged main into your branch: content: src/shared.ts.",
    );
    expect(catchUpMessage(conflict)).toContain("conflict markers (<<<<<<<, =======, >>>>>>>)");
    expect(catchUpMessage(conflict)).toContain("hand a part with dipo-part");
    // Markers are named only for a content conflict.
    const binary = {
      ...facts,
      conflicts: [
        { path: "logo.png", kind: "binary" as const },
        { path: "src/gone.ts", kind: "deleted" as const },
        { path: "lib", kind: "folder" as const },
      ],
    };
    expect(conflictSummary(binary.conflicts)).toBe(
      "binary: logo.png; file vs folder: lib; modify/delete: src/gone.ts",
    );
    expect(catchUpMessage(binary)).not.toContain("markers");
    expect(catchUpMessage(binary)).toContain("kept your version");
    expect(catchUpMessage(binary)).toContain("decide whether the file stays");
    expect(catchUpMessage(binary)).toContain("a file and a folder share one name");
  });

  it("says that a conflict the worker cannot resolve merged nothing and parked the story", () => {
    expect(unwritableNotice("DIPO-2", "main", [".github/workflows/ci.yml"])).toBe(
      "git could not merge main into DIPO-2's branch cleanly, and the conflict is in 1 file the worker cannot write (.github/workflows/ci.yml). dipo merged nothing, into neither the branch nor the box, and parked DIPO-2: resolve the conflict on the base or the branch by hand, then resume the story.",
    );
  });
});

describe("git's output, as data", () => {
  it("reads the tree and the conflicted files of merge-tree", () => {
    expect(parseMergeTree(`${TREE}\0`)).toEqual({ tree: TREE, conflicts: [] });
    const messages = [
      TREE,
      "src/b.ts",
      "src/a.ts",
      "logo.png",
      "lib~s",
      "gone.ts",
      "",
      "1",
      "src/a.ts",
      "Auto-merging",
      "Auto-merging src/a.ts\n",
      "1",
      "src/a.ts",
      "CONFLICT (contents)",
      "CONFLICT (content): Merge conflict in src/a.ts\n",
      "1",
      "logo.png",
      "CONFLICT (binary)",
      "warning: Cannot merge binary files: logo.png\n",
      "1",
      "logo.png",
      "CONFLICT (contents)",
      "CONFLICT (content): Merge conflict in logo.png\n",
      "2",
      "lib~s",
      "lib",
      "CONFLICT (file/directory)",
      "CONFLICT (file/directory): directory in the way of lib from s; moving it to lib~s instead.\n",
      "1",
      "lib~s",
      "CONFLICT (modify/delete)",
      "CONFLICT (modify/delete): lib~s deleted in main and modified in s.\n",
      "1",
      "gone.ts",
      "CONFLICT (modify/delete)",
      "CONFLICT (modify/delete): gone.ts deleted in s and modified in main.\n",
      "",
    ].join("\0");
    expect(parseMergeTree(messages)).toEqual({
      tree: TREE,
      conflicts: [
        { path: "gone.ts", kind: "deleted" },
        { path: "lib~s", kind: "folder" },
        { path: "logo.png", kind: "binary" },
        { path: "src/a.ts", kind: "content" },
        { path: "src/b.ts", kind: "other" },
      ],
    });
    expect(() => parseMergeTree("no tree here\0")).toThrow("printed no tree");
  });

  it("writes and removes what the merge changed, never the backlog or a submodule", () => {
    const z = "0".repeat(40);
    const raw = [
      `:100644 100644 ${TREE} ${TREE} M`,
      "src/a.ts",
      `:000000 100644 ${z} ${TREE} A`,
      "src/new.ts",
      `:100644 000000 ${TREE} ${z} D`,
      "src/gone.ts",
      `:100644 100644 ${TREE} ${TREE} M`,
      "backlog/tasks/dipo-2 - Two.md",
      `:100644 160000 ${TREE} ${TREE} T`,
      "vendor/lib",
      "",
    ].join("\0");
    expect(parseBoxChanges(raw, ["backlog", ".backlog"])).toEqual({
      written: ["src/a.ts", "src/new.ts"],
      removed: ["src/gone.ts", "vendor/lib"],
    });
  });
});

describe("a catch-up's guards on real git", () => {
  it("runs no merge driver from the config or any attributes file, and calls such a path conflicted", () =>
    inWorld(async (w) => {
      const { before, onto } = await overlapAndMerge(w);
      // Set after the base merged, so only dipo's merge meets them.
      const ran = join(w.repo.root, "driver-ran");
      const attributes = join(w.repo.root, "attributes");
      writeFileSync(attributes, "* merge=evil\n");
      // The maintainer's global config, which dipo's git reads (the test's own git does not).
      const global = join(w.repo.home, ".gitconfig");
      await w.repo.git("config", "--file", global, "merge.evil.driver", `touch ${ran}`);
      await w.repo.git("config", "--file", global, "core.attributesFile", attributes);
      const seen = await w.git.run((session) =>
        session.ok(session.repository, ["config", "--get", "merge.evil.driver"]),
      );
      expect(seen.trim()).toBe(`touch ${ran}`);
      writeFileSync(join(w.repo.dir, ".git/info/attributes"), "src/shared.ts merge=evil\n");

      await w.collisions.check();
      expect(existsSync(ran)).toBe(false);
      expect(w.parks).toEqual([]);
      const tip = await tipOf(w, w.b);
      expect((await w.repo.git("rev-list", "--parents", "-n", "1", tip)).trim()).toBe(
        `${tip} ${before} ${onto}`,
      );
      // The blanked driver leaves git the story's side and a conflict to resolve.
      expect(readFileSync(join(w.b.work, "src/shared.ts"), "utf8")).toBe(lines({ 7: "EIGHT" }));
      expect(w.notices.at(-1)).toMatchObject({ code: COLLISION_NOTICES.conflict });
      expect(w.told.at(-1)!.text).toContain("content: src/shared.ts");
    }));
});

describe("the catch-up plan of a conflict in a workflow file (DIPO-617)", () => {
  /**
   * The base and the second story's branch change `.github/workflows/ci.yml` in the same line,
   * and the base also changes `src/shared.ts`; the plan of that branch, with `ciChange` as given.
   */
  async function workflowConflict(w: World, ciChange: boolean | undefined) {
    const branch = w.b.run.branch;
    await w.repo.git("checkout", "--quiet", branch);
    write(w.repo.dir, { ".github/workflows/ci.yml": "name: story\n" });
    await w.repo.commitAll("story changes ci");
    await w.repo.git("checkout", "--quiet", "main");
    write(w.repo.dir, { ".github/workflows/ci.yml": "name: base\n" });
    await w.repo.commitAll("base changes ci");
    await w.repo.git("push", "--quiet", "origin", "main");
    await w.repo.git("fetch", "--quiet", "origin");
    return w.git.run(async (session) => {
      const base = await baseRefOf(w.git, session);
      return planCatchUp(session, {
        stories: backlogLayout,
        branch,
        startSha: w.startSha,
        story: w.b.run.story,
        base: base!.base,
        baseRef: base!.ref,
        write: false,
        ...(ciChange === undefined ? {} : { ciChange }),
      });
    });
  }

  it("leaves the conflict to the developer of a ci-change story", () =>
    inWorld(async (w) => {
      const plan = await workflowConflict(w, true);
      expect(plan.kind).toBe("merge");
      if (plan.kind !== "merge") return;
      expect(plan.conflicts.map((file) => file.path)).toEqual([".github/workflows/ci.yml"]);
      expect(conflicted(plan)).toBe(true);
    }));

  for (const flag of [undefined, false] as const) {
    it(`finds it unwritable when the flag is ${flag === undefined ? "absent" : "false"}`, () =>
      inWorld(async (w) => {
        const plan = await workflowConflict(w, flag);
        expect(plan).toMatchObject({ kind: "unwritable", paths: [".github/workflows/ci.yml"] });
      }));
  }

  it("hands the conflict of a ci-change run's part to its worker in the catch-up, with no park", () =>
    inWorld(async (w) => {
      w.runs.set(w.b.run.runId, { ...w.b.run, ciChange: true });
      write(w.b.work, { ".github/workflows/ci.yml": "name: story\n" });
      await handPart(w, w.b, "B changes ci");
      expect(w.parks).toEqual([]);
      write(w.repo.dir, { ".github/workflows/ci.yml": "name: base\n" });
      await w.repo.commitAll("base changes ci");
      await w.repo.git("push", "--quiet", "origin", "main");
      await w.repo.git("fetch", "--quiet", "origin");
      await w.collisions.check();
      expect(w.parks).toEqual([]);
      expect(w.notices.at(-1)).toMatchObject({ code: COLLISION_NOTICES.conflict });
      expect(w.told.at(-1)).toMatchObject({ runId: w.b.run.runId });
      expect(w.told.at(-1)!.text).toContain(".github/workflows/ci.yml");
      expect(
        markerLines(readFileSync(join(w.b.work, ".github/workflows/ci.yml"), "utf8")),
      ).not.toEqual([]);
    }));

  it("still finds a conflict in .github/CODEOWNERS unwritable for a ci-change story", () =>
    inWorld(async (w) => {
      await w.repo.git("checkout", "--quiet", w.b.run.branch);
      write(w.repo.dir, { ".github/CODEOWNERS": "* @story\n" });
      await w.repo.commitAll("story changes owners");
      await w.repo.git("checkout", "--quiet", "main");
      write(w.repo.dir, { ".github/CODEOWNERS": "* @base\n" });
      await w.repo.commitAll("base changes owners");
      const plan = await workflowConflict(w, true);
      expect(plan).toMatchObject({ kind: "unwritable", paths: [".github/CODEOWNERS"] });
    }));
});

describe("the conflict item and its markers, as data", () => {
  it("names git's own markers only, never a heading underline", () => {
    const text = [
      "a",
      "<<<<<<< ours",
      "b",
      "=======",
      "c",
      ">>>>>>> theirs",
      "Title",
      "========",
      "=======\r",
      "======= not quite",
    ].join("\n");
    expect(markerLines(text)).toEqual([2, 4, 6, 9, 10]);
    expect(CONFLICT_MARKER.test("<<<<<<<")).toBe(false);
  });

  it("cuts the hunks to the item budget and signs over the base commit and the sorted paths", () => {
    const text = ["x", "y", "<<<<<<< a", "1", "=======", "2", ">>>>>>> b", "z", "w", "v"].join(
      "\n",
    );
    const [hunk] = fileHunks("src/a.ts", text);
    expect(hunk).toBe("--- src/a.ts (lines 1-9)\nx\ny\n<<<<<<< a\n1\n=======\n2\n>>>>>>> b\nz\nw");
    expect(hunksWithin([hunk!, hunk!], hunk!.length + 10)).toBe(
      `${hunk!}\n\n[dipo: 1 more conflict hunk not shown; open the files in your box.]`,
    );
    const item = conflictFeedbackItem({
      base: "main",
      onto: "b".repeat(40),
      conflicts: [
        { path: "src/z.ts", kind: "content" },
        { path: "src/a.ts", kind: "content" },
      ],
      hunks: [hunk!],
    });
    expect(item.source).toBe("conflict");
    expect(item.signature).toBe(conflictSignature("b".repeat(40), ["src/a.ts", "src/z.ts"]));
    expect(item.signature).not.toBe(conflictSignature("c".repeat(40), ["src/a.ts", "src/z.ts"]));
    expect(item.text).toContain(`git could not merge main at ${"b".repeat(12)} into your branch`);
    expect(item.text).toContain("Conflicted files: content: src/a.ts, src/z.ts");
    expect(item.text).toContain(hunk!);
    expect(item.text.length).toBeLessThanOrEqual(3_000);
    const small = conflictFeedbackItem({
      base: "main",
      onto: "b".repeat(40),
      conflicts: [{ path: "src/a.ts", kind: "content" }],
      hunks: [hunk!],
      itemMax: 200,
    });
    expect(small.text).toContain("1 more conflict hunk not shown");
    expect(
      markersLeftText(
        new Map([
          ["src/b.ts", [4, 6, 8, 12, 14, 16, 20]],
          ["src/a.ts", [3]],
        ]),
      ),
    ).toContain("- src/a.ts: line 3\n- src/b.ts: lines 4, 6, 8, 12, 14 and 2 more");
  });

  it("reads a task file's status from its front matter", () => {
    expect(taskFileStatus("---\nid: DIPO-2\nstatus: In Progress\n---\nbody")).toBe("In Progress");
    expect(taskFileStatus("---\nid: DIPO-2\nstatus: 'In Review'\n---\n")).toBe("In Review");
    expect(taskFileStatus("---\nid: DIPO-2\n---\nstatus: Done\n")).toBeNull();
    expect(changedLockfiles(["bun.lock", "src/a.ts", "web/package-lock.json"])).toEqual([
      "bun.lock",
      "web/package-lock.json",
    ]);
  });
});

// ---- the box's story folders follow its branch (DIPO-551) -----------------------------------------

const NINE = "backlog/tasks/dipo-9 - Nine.md";
const EIGHT = "backlog/tasks/dipo-8 - Eight.md";
const OWN_B = "backlog/tasks/dipo-2 - Two.md";

/** Commits `files` on the base and pushes it; returns the base commit. */
async function onBase(w: World, files: Readonly<Record<string, string>>): Promise<string> {
  write(w.repo.dir, files);
  const sha = await w.repo.commitAll("Change the base");
  await w.repo.git("push", "--quiet", "origin", "main");
  await w.repo.git("fetch", "--quiet", "origin");
  return sha;
}

/** Every file below `dir` in `folder`, by path, with its text. */
function filesBelow(dir: string, folder: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of readdirSync(join(dir, folder), { recursive: true, encoding: "utf8" })) {
    const path = `${folder}/${name}`;
    if (statSync(join(dir, path)).isFile()) out[path] = readFileSync(join(dir, path), "utf8");
  }
  return out;
}

/** Every file of `commit` in `folder`, by path, with its text. */
async function committedBelow(
  w: World,
  commit: string,
  folder: string,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const listed = await w.repo.git("ls-tree", "-r", "--name-only", "-z", commit, "--", folder);
  for (const path of listed.split("\0").filter((name) => name !== "")) {
    out[path] = await w.repo.git("show", `${commit}:${path}`);
  }
  return out;
}

/** The story folders of the box of `s` equal `commit`'s, but for the story's own task file. */
async function expectInStep(w: World, s: Story, commit: string, own: string): Promise<void> {
  const held = filesBelow(s.work, "backlog");
  const wanted = await committedBelow(w, commit, "backlog");
  expect(held[own]).toBe(START[own]!);
  delete held[own];
  delete wanted[own];
  expect(held).toEqual(wanted);
}

/** The story's own task file as the box holds it; no later copy ever changes it. */
const STARTED: Readonly<Record<string, string>> = {
  [OWN_B]: START[OWN_B]!,
};

describe("the box's story folders after a merge is copied into it (DIPO-551)", () => {
  it("writes the task file another story's merge brought, and keeps the story's own as the box has it", () =>
    inWorld(async (w) => {
      await overlapAndMerge(w);
      await onBase(w, {
        [NINE]: "---\nid: DIPO-9\nstatus: Ready\n---\n",
        // Main changes the story's own task file and a task of another story.
        [OWN_B]: "---\nid: DIPO-2\nstatus: Done\n---\n",
      });
      await w.collisions.check();
      expect(w.parks).toEqual([]);
      const tip = await tipOf(w, w.b);
      expect(readFileSync(join(w.b.work, NINE), "utf8")).toContain("id: DIPO-9");
      // The first story's merge changed DIPO-1's task file on the base: the box has that too.
      expect(readFileSync(join(w.b.work, "backlog/tasks/dipo-1 - One.md"), "utf8")).toContain(
        "status: In Progress",
      );
      await expectInStep(w, w.b, tip, OWN_B);
      expect(STARTED[OWN_B]).toContain("status: Ready");
      // What the box holds is what the run records, so a restart reads the same view.
      expect(w.runs.get(w.b.run.runId)?.viewSha).toBe(tip);
      expect(w.runs.get(w.a.run.runId)?.viewSha).toBeUndefined();
      // The texts name the story-folder files the box got.
      expect(w.notices.at(-1)!.text).toContain(`story folders in step with the branch's`);
      expect(w.told.at(-1)!.text).toContain(NINE);
    }));

  it("brings the task files of an earlier merge with the next copied merge, and the next part is not refused", () =>
    inWorld(async (w) => {
      write(w.b.work, { "src/b.ts": "b\n" });
      await handPart(w, w.b, "B adds b");
      // An earlier merge of the base into the branch reached the box without the story folders.
      await onBase(w, { [EIGHT]: "---\nid: DIPO-8\nstatus: Ready\n---\n" });
      await w.repo.git("checkout", "--quiet", w.b.run.branch);
      await w.repo.git("merge", "--quiet", "--no-edit", "origin/main");
      await w.repo.git("checkout", "--quiet", "main");
      const earlier = await tipOf(w, w.b);
      expect(existsSync(join(w.b.work, EIGHT))).toBe(false);
      // The next merge, copied now.
      await onBase(w, { [NINE]: "---\nid: DIPO-9\nstatus: Ready\n---\n", "docs/n.md": "n\n" });
      await w.repo.git("checkout", "--quiet", w.b.run.branch);
      await w.repo.git("merge", "--quiet", "--no-edit", "origin/main");
      await w.repo.git("checkout", "--quiet", "main");
      const merged = await tipOf(w, w.b);
      const copied = await w.collisions.copyPending(w.runs.get(w.b.run.runId)!, earlier, "main");
      expect(copied.inFolders).toEqual([EIGHT, NINE]);
      expect(copied.written).toEqual([EIGHT, NINE, "docs/n.md"]);
      await expectInStep(w, w.b, merged, OWN_B);
      expect(w.runs.get(w.b.run.runId)?.viewSha).toBe(merged);
      // Nothing the merges brought counts as the worker's: the part holds only its own file.
      write(w.b.work, { "src/b.ts": "b2\n" });
      await handPart(w, w.b, "B changes b");
      expect(w.parks).toEqual([]);
      const part = await tipOf(w, w.b);
      expect((await w.repo.git("diff", "--name-only", merged, part)).trim()).toBe("src/b.ts");
      // Copied again, the box is in step already: nothing is written.
      const again = await w.collisions.copyPending(w.runs.get(w.b.run.runId)!, part, "main");
      expect(again).toEqual({ written: [], removed: [], inFolders: [] });
    }));

  it("removes a story-folder file the merge no longer holds", () =>
    inWorld(async (w) => {
      await onBase(w, { [NINE]: "---\nid: DIPO-9\nstatus: Ready\n---\n" });
      await w.repo.git("checkout", "--quiet", w.b.run.branch);
      await w.repo.git("merge", "--quiet", "--no-edit", "origin/main");
      await w.repo.git("checkout", "--quiet", "main");
      const first = await tipOf(w, w.b);
      await w.collisions.copyPending(w.runs.get(w.b.run.runId)!, w.startSha, "main");
      expect(existsSync(join(w.b.work, NINE))).toBe(true);
      await w.repo.git("rm", "--quiet", NINE);
      await onBase(w, {});
      await w.repo.git("checkout", "--quiet", w.b.run.branch);
      await w.repo.git("merge", "--quiet", "--no-edit", "origin/main");
      await w.repo.git("checkout", "--quiet", "main");
      const copied = await w.collisions.copyPending(w.runs.get(w.b.run.runId)!, first, "main");
      expect(copied.removed).toEqual([NINE]);
      expect(existsSync(join(w.b.work, NINE))).toBe(false);
    }));

  it("takes the story folders of a rebuilt box and its start check from the last copied merge", () =>
    inWorld(async (w) => {
      await onBase(w, { [NINE]: "---\nid: DIPO-9\nstatus: Ready\n---\n" });
      await w.repo.git("checkout", "--quiet", w.b.run.branch);
      await w.repo.git("merge", "--quiet", "--no-edit", "origin/main");
      await w.repo.git("checkout", "--quiet", "main");
      const merged = await tipOf(w, w.b);
      await w.collisions.copyPending(w.runs.get(w.b.run.runId)!, w.startSha, "main");
      const run = w.runs.get(w.b.run.runId)!;
      // A rebuilt box holds the same story folders as the box that got the copy.
      const code = await deliveredCode(w.git, {
        stories: backlogLayout,
        story: run.story,
        branch: run.branch,
        startSha: run.startSha,
        viewSha: run.viewSha!,
        tmpRoot: realpathSync(w.repo.root),
      });
      expect(code.tip).toBe(merged);
      const tree = async (path: string) =>
        (await w.repo.git("ls-tree", "-r", code.tree, "--", path)).trim().split("\n");
      const own = (await w.repo.git("ls-tree", "-r", w.startSha, "--", OWN_B)).trim();
      expect(await tree(OWN_B)).toEqual([own]);
      expect((await tree(NINE))[0]).toContain(NINE);
      // The start check of that box sees nothing the worker changed.
      expect(await w.parts.changedSinceStart({ ...run, codeTip: code.tip })).toEqual({
        kind: "same",
      });
      // Without the last copied merge it would see the task file as a change.
      const stale = await w.parts.changedSinceStart({
        ...run,
        codeTip: code.tip,
        viewSha: w.startSha,
      });
      expect(stale).toEqual({ kind: "changed", paths: [NINE] });
    }));

  it("still refuses a part that changes a story-folder path, and a merge that writes a symlink into one", () =>
    inWorld(async (w) => {
      await onBase(w, { [NINE]: "---\nid: DIPO-9\nstatus: Ready\n---\n" });
      await w.repo.git("checkout", "--quiet", w.b.run.branch);
      await w.repo.git("merge", "--quiet", "--no-edit", "origin/main");
      await w.repo.git("checkout", "--quiet", "main");
      await w.collisions.copyPending(w.runs.get(w.b.run.runId)!, w.startSha, "main");
      const before = await tipOf(w, w.b);
      // The worker edits a file the box got, and adds one of its own, in the story folders.
      write(w.b.work, { [NINE]: "changed\n", "backlog/tasks/dipo-10 - Ten.md": "ten\n" });
      await handPart(w, w.b, "B edits the backlog");
      expect(w.parks).toHaveLength(1);
      expect(w.parks[0]!.park.detail).toContain("protected");
      expect(await tipOf(w, w.b)).toBe(before);
    }));

  it("refuses the catch-up of a merge that writes a symlink into a story folder, copying nothing", () =>
    inWorld(async (w) => {
      await overlapAndMerge(w);
      mkdirSync(join(w.repo.dir, "docs"), { recursive: true });
      symlinkSync("../backlog/tasks", join(w.repo.dir, "docs/tasks"));
      // The story's own task file conflicts too, which is what makes dipo merge the base.
      await onBase(w, {
        [NINE]: "---\nid: DIPO-9\nstatus: Ready\n---\n",
        [OWN_B]: "---\nid: DIPO-2\nstatus: Done\n---\n",
      });
      const before = await tipOf(w, w.b);
      await w.collisions.check();
      expect(w.parks).toHaveLength(1);
      expect(w.parks[0]!.park.reason).toBe("conflict");
      expect(w.parks[0]!.park.detail).toContain("the symlink docs/tasks");
      expect(existsSync(join(w.b.work, "docs/tasks"))).toBe(false);
      expect(existsSync(join(w.b.work, NINE))).toBe(false);
      expect(await tipOf(w, w.b)).toBe(before);
    }));
});

describe("the texts of a catch-up that brought story-folder files (DIPO-551)", () => {
  const facts = {
    story: "DIPO-2",
    base: "main",
    onto: "b".repeat(40),
    conflicts: [] as ConflictFile[],
    written: 1,
    removed: 0,
    storyFiles: [NINE, EIGHT],
  };

  it("names them in the maintainer's notice and in the worker's message", () => {
    expect(catchUpNotice(facts)).toContain(
      `It also brought the box's story folders in step with the branch's (2 files: ${NINE}, ${EIGHT}); the story's own task file stays as the box has it.`,
    );
    expect(catchUpMessage(facts)).toContain(
      "1 file written, 0 files removed outside the story folders.",
    );
    expect(catchUpMessage(facts)).toContain(`(2 files: ${NINE}, ${EIGHT})`);
    const conflict = { ...facts, conflicts: [{ path: "src/shared.ts", kind: "content" as const }] };
    expect(catchUpNotice(conflict)).toContain("story folders in step with the branch's");
    expect(catchUpMessage(conflict)).toContain(NINE);
  });

  it("says nothing of the story folders when the box got none", () => {
    const none = { ...facts, storyFiles: [] };
    expect(catchUpNotice(none)).not.toContain("story folders");
    expect(catchUpMessage(none)).not.toContain("story folders in step");
  });
});
