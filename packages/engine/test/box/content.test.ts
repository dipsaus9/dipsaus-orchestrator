// The content check of a box's files (DIPO-565): dipo's script runs here on a real folder with
// real git, as `/bin/sh` would run it in a box (the work folder is swapped for a temp folder), and
// the check's parsing and failures are tested with scripted execs.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "bun:test";

import {
  type BoxContentCause,
  boxContentCommand,
  boxGoneText,
  checkBoxContent,
} from "../../src/box/content";
import { BOX_WORKDIR } from "../../src/box/code";
import { BoxError } from "../../src/box/port";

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

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const ran = spawnSync("git", args, { cwd, env: GIT_ENV, encoding: "utf8" });
  expect(ran.status).toBe(0);
  return ran.stdout.trim();
}

/** A folder with a box-like repository: one commit, whose id is the start commit. */
function boxFolder(): { root: string; work: string; start: string } {
  const root = mkdtempSync(join(TMP, "dipo-content-"));
  roots.push(root);
  const work = join(root, "work");
  mkdirSync(work);
  writeFileSync(join(work, "a.txt"), "a\n");
  git(work, "init", "-q", "--template=", "-b", "main");
  git(work, "add", "-A");
  git(work, "commit", "-q", "--no-verify", "-m", "start");
  return { root, work, start: git(work, "rev-parse", "HEAD") };
}

/** What the script prints for `start` with `work` as the box's `/work`. */
function run(work: string, start: string | undefined): string {
  const [shell, flag, script, ...rest] = boxContentCommand(start);
  const ran = spawnSync(
    shell,
    [flag!, script!.replaceAll(`'${BOX_WORKDIR}'`, `'${work}'`), ...rest],
    {
      encoding: "utf8",
    },
  );
  expect(ran.status).toBe(0);
  return ran.stdout.trim();
}

describe("the content check script", () => {
  it("passes a box whose repository holds its start commit, and runs no git", () => {
    const { work, start } = boxFolder();
    expect(run(work, start)).toBe("ok");
    expect(boxContentCommand(start)[2]).not.toMatch(/(^|[\s;&|(])git[ \t]+-?[a-z]/m);
  });

  it("passes a packed repository: packed objects and packed refs after git gc", () => {
    const { work, start } = boxFolder();
    writeFileSync(join(work, "b.txt"), "b\n");
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "second");
    git(work, "gc", "-q", "--prune=now");
    expect(existsSync(join(work, ".git", "objects", start.slice(0, 2), start.slice(2)))).toBe(
      false,
    );
    expect(() => readFileSync(join(work, ".git", "refs", "heads", "main"))).toThrow();
    expect(readFileSync(join(work, ".git", "packed-refs"), "utf8")).toContain("refs/heads/main");
    expect(run(work, start)).toBe("ok");
  });

  it("passes a record without a start commit when .git/HEAD exists, and fails without it", () => {
    const { work } = boxFolder();
    expect(run(work, undefined)).toBe("ok");
    rmSync(join(work, ".git", "HEAD"));
    expect(run(work, undefined)).toBe("gone head");
  });

  it("counts the box as gone, with the cause, for each way /work or its .git is lost", () => {
    const cases: [string, (f: ReturnType<typeof boxFolder>) => string, string][] = [
      [
        ".git deleted",
        (f) => (rmSync(join(f.work, ".git"), { recursive: true }), f.work),
        "gone git",
      ],
      [
        ".git replaced by a gitfile",
        (f) => {
          rmSync(join(f.work, ".git"), { recursive: true });
          writeFileSync(join(f.work, ".git"), "gitdir: /elsewhere\n");
          return f.work;
        },
        "gone git",
      ],
      [
        ".git replaced by a symlink",
        (f) => {
          const kept = join(f.root, "kept-git");
          mkdirSync(kept);
          writeFileSync(join(f.work, ".git", "HEAD"), "ref: refs/heads/main\n");
          rmSync(join(f.work, ".git"), { recursive: true });
          symlinkSync(kept, join(f.work, ".git"));
          return f.work;
        },
        "gone git",
      ],
      [
        ".git replaced by a plain file",
        (f) => {
          rmSync(join(f.work, ".git"), { recursive: true });
          writeFileSync(join(f.work, ".git"), "");
          return f.work;
        },
        "gone git",
      ],
      [
        "/work emptied",
        (f) => {
          for (const name of readdirSync(f.work)) rmSync(join(f.work, name), { recursive: true });
          return f.work;
        },
        "gone git",
      ],
      ["/work removed", (f) => (rmSync(f.work, { recursive: true }), f.work), "gone work"],
      [
        "/work replaced by a symlink",
        (f) => {
          const link = join(f.root, "link");
          symlinkSync(f.work, link);
          return link;
        },
        "gone work",
      ],
      [
        "a fresh repository without the start commit",
        (f) => {
          rmSync(join(f.work, ".git"), { recursive: true });
          git(f.work, "init", "-q", "--template=", "-b", "main");
          writeFileSync(join(f.work, "other.txt"), "x\n");
          git(f.work, "add", "-A");
          git(f.work, "commit", "-q", "-m", "forged");
          return f.work;
        },
        "gone start",
      ],
      [
        "HEAD pointing at nothing",
        (f) => {
          writeFileSync(join(f.work, ".git", "HEAD"), "ref: refs/heads/nope\n");
          return f.work;
        },
        "gone head",
      ],
      [
        "HEAD naming a path outside refs",
        (f) => {
          writeFileSync(join(f.work, ".git", "HEAD"), "ref: refs/../../etc/passwd\n");
          return f.work;
        },
        "gone head",
      ],
    ];
    for (const [name, lose, printed] of cases) {
      const f = boxFolder();
      const at = lose(f);
      expect([name, run(at, f.start)]).toEqual([name, printed]);
    }
  });

  it("names every cause in words for the maintainer", () => {
    expect(boxGoneText({ kind: "backend" })).toBe("it was gone from the backend");
    const causes = {
      work: "its /work is missing, empty of a repository or not a plain folder",
      git: "its /work/.git is missing or not a plain folder",
      head: "its repository's HEAD does not resolve to a commit",
      start: "its repository no longer holds the commit the box started from",
    } as const;
    for (const [cause, words] of Object.entries(causes)) {
      expect(boxGoneText({ kind: "content", cause: cause as BoxContentCause })).toBe(
        `the backend listed it but ${words}`,
      );
    }
  });
});

const exec = (code: number, stdout: string) => async () => ({ code, stdout, stderr: "" });

const failing = async (): Promise<never> => {
  throw new BoxError("box.failed", "the exec timed out");
};

describe("checkBoxContent", () => {
  it("reads the script's answer", async () => {
    expect(await checkBoxContent({ exec: exec(0, "ok\n") }, "b", undefined)).toEqual({
      kind: "ready",
    });
    expect(await checkBoxContent({ exec: exec(0, "gone start\n") }, "b", "a".repeat(40))).toEqual({
      kind: "gone",
      cause: "start",
    });
  });

  it("throws when the check cannot run: an exec that errors or times out, a failed or odd answer", async () => {
    await expect(checkBoxContent({ exec: failing }, "b", undefined)).rejects.toThrow("timed out");
    for (const bad of [exec(1, ""), exec(0, ""), exec(0, "gone elsewhere"), exec(2, "ok")]) {
      await expect(checkBoxContent({ exec: bad }, "b", undefined)).rejects.toBeInstanceOf(BoxError);
    }
  });
});
