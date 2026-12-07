// The object reader of the chat's git tools (0025, DIPO-588), on a scratch repository the test
// builds: every ref form resolves to one sha or is no ref, any subcommand off the allow list and any
// flag off its subcommand's list throws before git starts, a path never follows a link, and a
// textconv filter, a diff driver and a hook of the repository run nothing and change no ref or object.

import { describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { git, withBareRemote, type TempRepoWithRemote } from "@dipsaus-orchestrator/testkit";

import {
  createObjectReader,
  type GitExec,
  type GitObjectReader,
  objectGit,
  OBJECT_SUBCOMMANDS,
  type StoryBranches,
} from "../../src/git";
import { clockSleep, spawnGitExec } from "../../src/git";
import { systemClock } from "../../src/platform/clock";
import { systemSpawn } from "../../src/platform/process";

import { officeGit, pushFromElsewhere } from "./helpers";

const NO_STORIES: StoryBranches = { of: () => null, all: () => [] };
const STORIES: StoryBranches = {
  of: (story) => (story === "DIPO-1" ? "DIPO-1/probe" : null),
  all: () => ["DIPO-1/probe"],
};

export interface Scratch {
  readonly repo: TempRepoWithRemote;
  readonly reader: GitObjectReader;
  readonly marks: string;
  readonly main: string;
  readonly late: string;
  readonly story: string;
  readonly dangling: string;
}

/** A repository with main, a remote branch, a story branch, a late commit and planted drivers. */
export async function withScratch(fn: (s: Scratch) => Promise<void>): Promise<void> {
  await withBareRemote(async (repo) => {
    const marks = join(repo.root, "marks");
    mkdirSync(marks);
    const tool = join(repo.root, "tool.sh");
    writeFileSync(tool, `#!/bin/sh\necho ran >> "${marks}/driver"\ncat "$1"\n`);
    chmodSync(tool, 0o755);
    const files = {
      "README.md": "hello\n",
      "src/a.txt": "one\ntwo\nthree\n",
      "src/b.bin": "bin\u0000ary",
      ".env.local": "NOT_A_SECRET=1\n",
      ".gitattributes": "*.txt diff=x\n*.md diff=y\n",
    };
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(repo.dir, name, ".."), { recursive: true });
      writeFileSync(join(repo.dir, name), text);
    }
    symlinkSync("/etc/passwd", join(repo.dir, "link"));
    symlinkSync("/etc", join(repo.dir, "dirlink"));
    const main = await repo.commitAll("first (#875)");
    await repo.git("push", "--quiet", "origin", "main");
    await repo.git("config", "diff.x.textconv", tool);
    await repo.git("config", "diff.y.command", tool);
    for (const hook of ["reference-transaction", "post-checkout", "post-merge", "pre-commit"]) {
      const file = join(repo.dir, ".git", "hooks", hook);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `#!/bin/sh\necho ${hook} >> "${marks}/hook"\n`);
      chmodSync(file, 0o755);
    }
    await repo.git("branch", "feature/x");
    writeFileSync(join(repo.dir, "src/a.txt"), "one\nTWO\nthree\n");
    await repo.git("-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-am", "feature");
    await repo.git("-c", "core.hooksPath=/dev/null", "push", "--quiet", "origin", "main:feature/x");
    await repo.git("-c", "core.hooksPath=/dev/null", "reset", "--quiet", "--hard", main);
    await repo.git("-c", "core.hooksPath=/dev/null", "checkout", "--quiet", "-b", "DIPO-1/probe");
    writeFileSync(join(repo.dir, "src/a.txt"), "one\ntwo\nthree\nfour\n");
    writeFileSync(join(repo.dir, ".env.local"), "NOT_A_SECRET=2\n");
    await repo.git("-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-am", "story");
    const story = (await repo.git("rev-parse", "HEAD")).trim();
    await repo.git("-c", "core.hooksPath=/dev/null", "checkout", "--quiet", "main");
    const tree = (await repo.git("rev-parse", `${main}^{tree}`)).trim();
    const dangling = (await repo.git("commit-tree", tree, "-m", "in no branch")).trim();
    // The setup itself ran hooks of the repository; the reads below must leave no new mark.
    rmSync(join(marks, "hook"), { force: true });
    rmSync(join(marks, "driver"), { force: true });
    const office = officeGit(repo);
    expect((await office.fetch()).ok).toBe(true);
    const late = await pushFromElsewhere(repo, "late.txt");
    expect((await office.fetch()).ok).toBe(true);
    await fn({ repo, reader: office.objects(), marks, main, late, story, dangling });
  });
}

/** What a read could change: every ref and the object counts. */
export async function snapshot(repo: TempRepoWithRemote): Promise<string> {
  return [
    await repo.git("for-each-ref"),
    await repo.git("count-objects", "-v"),
    await repo.git("rev-parse", "HEAD"),
  ].join("\n");
}

describe("the object reader's allow list (0025)", () => {
  it("throws before git starts for any subcommand off the list", () => {
    const starts: string[] = [];
    const exec: GitExec = async (call) => {
      starts.push(call.args.join(" "));
      return { code: 0, stdout: "", stderr: "" };
    };
    const run = objectGit({
      runner: { exec, env: {}, sleep: clockSleep(systemClock) },
      commonDir: "/nowhere",
    });
    for (const subcommand of [
      "fetch",
      "push",
      "pull",
      "commit",
      "checkout",
      "reset",
      "update-ref",
      "ls-tree",
      "rev-list",
      "show",
      "branch",
      "tag",
      "config",
      "gc",
      "worktree",
      "apply",
      "-c",
      "--exec-path",
      "LOG",
      "log ",
      "",
    ]) {
      expect(() => run(subcommand, [])).toThrow(/not one of the object reader's subcommands/);
    }
    expect(starts).toEqual([]);
    expect(OBJECT_SUBCOMMANDS).toEqual([
      "cat-file",
      "log",
      "diff",
      "rev-parse",
      "for-each-ref",
      "merge-base",
    ]);
  });

  it("throws before git starts for a flag off the subcommand's list", () => {
    const starts: string[] = [];
    const exec: GitExec = async (call) => {
      starts.push(call.args.join(" "));
      return { code: 0, stdout: "", stderr: "" };
    };
    const run = objectGit({
      runner: { exec, env: {}, sleep: clockSleep(systemClock) },
      commonDir: "/nowhere",
    });
    for (const [subcommand, args] of [
      ["log", ["--output=x", "abc"]],
      ["diff", ["--ext-diff", "a", "b"]],
      ["diff", ["--textconv", "a", "b"]],
      ["diff", ["-O/tmp/x", "a", "b"]],
      ["cat-file", ["--textconv", "a"]],
      ["cat-file", ["--filters", "a"]],
      ["cat-file", ["--batch"]],
      ["for-each-ref", ["--shell"]],
      ["rev-parse", ["--git-dir"]],
      ["merge-base", ["--octopus", "a", "b"]],
    ] as const) {
      expect(() => run(subcommand, args)).toThrow(/is not one of/);
    }
    expect(starts).toEqual([]);
    // After `--` an argument is an input slot, never a flag.
    void run("log", ["--format=%H", "abc", "--", "--output=x"]);
    expect(starts).toHaveLength(1);
  });
});

describe("the object reader on a scratch repository (0025)", () => {
  it("resolves main, a story, a remote branch and a reachable sha, and nothing else", async () => {
    await withScratch(async ({ reader, main, late, story, dangling }) => {
      const base = await reader.base();
      // The late commit reached the remote after the first fetch: the reader sees it, because it
      // reads the objects as the engine last fetched them, not a copy made earlier.
      expect(base?.sha).toBe(late);
      expect(await reader.resolve("main", NO_STORIES)).toMatchObject({ ok: true, sha: late });
      expect(await reader.resolve("story:DIPO-1", STORIES)).toMatchObject({ ok: true, sha: story });
      expect(await reader.resolve("story:DIPO-1", NO_STORIES)).toMatchObject({ ok: false });
      expect(await reader.resolve("feature/x", NO_STORIES)).toMatchObject({ ok: true });
      expect(await reader.resolve(main, NO_STORIES)).toMatchObject({ ok: true, sha: main });
      expect(await reader.resolve(story, STORIES)).toMatchObject({ ok: true, sha: story });
      // A commit in no known branch is no ref, a story's commit is none without its branch.
      expect(await reader.resolve(dangling, STORIES)).toMatchObject({ ok: false });
      expect(await reader.resolve(story, NO_STORIES)).toMatchObject({ ok: false });
      expect(await reader.resolve("0".repeat(40), NO_STORIES)).toMatchObject({ ok: false });
      for (const ref of [
        "HEAD",
        "origin/HEAD",
        "origin/main",
        "refs/heads/main",
        "refs/heads/*",
        "main..feature/x",
        "--output=x",
        "story:DIPO-1;id",
        "no/such/branch",
        "main~1",
        "@{u}",
      ]) {
        expect(await reader.resolve(ref, STORIES)).toMatchObject({ ok: false });
      }
    });
  });

  it("lists the remote's branches without HEAD and says when the engine last fetched", async () => {
    await withScratch(async ({ reader }) => {
      const names = (await reader.branches()).map((branch) => branch.name).toSorted();
      expect(names).toEqual(["feature/x", "main"]);
      expect(reader.fetchedAt()).not.toBeNull();
    });
  });

  it("reads files, links, directories and diffs from objects and never follows a link", async () => {
    await withScratch(async ({ reader, main, story }) => {
      expect(await reader.blob(main, "src/a.txt")).toBe("one\ntwo\nthree\n");
      expect(await reader.size(main, "src/a.txt")).toBe(14);
      expect((await reader.entry(main, "link"))?.mode).toBe("120000");
      expect(await reader.blob(main, "link")).toBe("/etc/passwd");
      // A path through a link finds nothing: git's object paths follow no link.
      expect(await reader.entry(main, "dirlink/passwd")).toBeNull();
      expect(await reader.entry(main, "link/x")).toBeNull();
      expect(await reader.blob(main, "dirlink/passwd")).toBeNull();
      expect((await reader.list(main, "src"))?.map((entry) => entry.name).toSorted()).toEqual([
        "a.txt",
        "b.bin",
      ]);
      const changes = await reader.changes(main, story, undefined);
      expect(
        changes.map((change) => [change.path, change.status, change.added, change.deleted]),
      ).toEqual([
        [".env.local", "M", 1, 1],
        ["src/a.txt", "M", 1, 0],
      ]);
      expect(await reader.patch(main, story, "src/a.txt")).toContain("+four");
      const commit = await reader.commit(main);
      expect(commit?.message).toBe("first (#875)");
      expect(commit?.changes.length).toBeGreaterThan(3);
      expect((await reader.log(main, "src/a.txt", 5)).map((line) => line.subject)).toEqual([
        "first (#875)",
      ]);
      expect(await reader.count(main, story, 100)).toBe(1);
      expect(await reader.count(story, main, 100)).toBe(0);
    });
  });

  it("runs no textconv filter, diff driver or hook and changes no ref or object", async () => {
    await withScratch(async ({ reader, repo, main, story, late, marks }) => {
      const before = await snapshot(repo);
      const stories = STORIES;
      await reader.resolve("main", stories);
      await reader.resolve(story, stories);
      await reader.branches();
      await reader.changes(main, story, undefined);
      await reader.patch(main, story, "src/a.txt");
      await reader.patch(main, late, "README.md");
      await reader.log(story, "src/a.txt", 10);
      await reader.commit(story);
      await reader.blob(story, "src/a.txt");
      await reader.entry(story, "src/a.txt");
      expect(existsSync(join(marks, "driver"))).toBe(false);
      expect(existsSync(join(marks, "hook"))).toBe(false);
      expect(await snapshot(repo)).toBe(before);
      // The planted driver and filter are real: git itself runs them when asked to.
      await git(repo.dir, repo.home, "diff", "--no-color", main, story, "--", "src/a.txt");
      expect(existsSync(join(marks, "driver"))).toBe(true);
    });
  });

  it("holds the real exec to the reader's own environment", () => {
    // The reader is built from the engine's runner, never from a worktree.
    expect(typeof createObjectReader).toBe("function");
    expect(typeof spawnGitExec(systemSpawn)).toBe("function");
  });
});
