// A scratch repository for the object reader's tests and the chat's git tools (0025, DIPO-588):
// main, a branch of the remote, a story branch, a commit that reached the remote after the first
// fetch, a commit in no branch, a link that points outside, and a textconv filter, a diff driver
// and hooks planted in the repository, whose marks the tests look for.

import { chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "bun:test";

import { type TempRepoWithRemote, withBareRemote } from "@dipsaus-orchestrator/testkit";

import { type GitObjectReader, type StoryBranches } from "../../src/git";

import { officeGit, pushFromElsewhere } from "./helpers";

export const NO_STORIES: StoryBranches = { of: () => null, all: () => [] };
export const STORIES: StoryBranches = {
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
