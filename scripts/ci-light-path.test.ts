// The light CI paths of backlog-only PRs (0016, DIPO-341) and of a story's close-out (DIPO-618),
// read from ci.yml as it is in the repository. The `changes` step and the `ci-ok` step run here as
// written, with bash and jq: the changes job finds a PR that changes only regular Backlog and role
// files from GitHub's merge commit, or a close-out head on a parent whose ci run passed, read
// through a stub gh on PATH, and ci-ok passes that PR with its heavy jobs skipped, and fails a job
// that failed, or was skipped for any other reason.

import { describe, expect, it } from "bun:test";
import { chmodSync, readFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";

import { type TempRepo, withTempRepo } from "../packages/testkit/src/index";
import { SHARD_RUN } from "./test-shards";

const ROOT = resolve(import.meta.dir, "..");

interface Step {
  name?: string;
  id?: string;
  uses?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}

interface Job {
  needs?: string | string[];
  if?: string;
  "runs-on"?: string;
  env?: Record<string, string>;
  permissions?: Record<string, string>;
  strategy?: {
    "fail-fast"?: boolean;
    matrix?: { shard?: number[]; include?: Record<string, string>[] };
  };
  steps?: Step[];
}

/** The checkout step of the job `id`. */
function checkout(id: string): Step | undefined {
  return job(id).steps?.find((step) => step.uses?.startsWith("actions/checkout@"));
}

const flow = Bun.YAML.parse(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")) as {
  jobs: Record<string, Job>;
};

function job(id: string): Job {
  const found = flow.jobs[id];
  if (found === undefined) throw new Error(`no job ${id}`);
  return found;
}

function needs(id: string): string[] {
  const list = job(id).needs ?? [];
  return Array.isArray(list) ? list : [list];
}

function script(jobId: string, match: (step: Step) => boolean): string {
  const run = job(jobId).steps?.find(match)?.run;
  if (run === undefined) throw new Error(`no such step in ${jobId}`);
  return run;
}

/** Runs `run` as GitHub Actions runs a bash step. */
function bash(run: string, env: Record<string, string>, cwd = ROOT) {
  const result = Bun.spawnSync(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", run], {
    cwd,
    env: { PATH: process.env["PATH"] ?? "/usr/bin:/bin", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: result.exitCode, out: `${result.stdout.toString()}${result.stderr.toString()}` };
}

const HEAVY = [
  "checks",
  "test-shards",
  "verify",
  "shellcheck",
  "actionlint",
  "dependency-review",
  "smoke",
];

describe("ci.yml light path: the jobs", () => {
  it("skips every heavy job when the changes job finds a backlog-only PR or a close-out", () => {
    for (const id of HEAVY) {
      expect(needs(id)).toContain("changes");
      expect(job(id).if ?? "").toContain("needs.changes.outputs.scope == 'full'");
    }
    expect(job("dependency-review").if).toBe(
      "github.event_name == 'pull_request' && needs.changes.outputs.scope == 'full'",
    );
  });

  it("leaves no other job to skip on the light path, and ci-ok needs ready-gate", () => {
    const others = Object.keys(flow.jobs).filter(
      (id) => !HEAVY.includes(id) && id !== "ci-ok" && id !== "changes",
    );
    expect(others).toEqual(["ready-gate"]);
    expect(job("ready-gate").if).toBeUndefined();
    expect(needs("ci-ok")).toEqual(expect.arrayContaining(["changes", "ready-gate", ...HEAVY]));
  });

  it("runs the Ready gate always and the structural check only on a backlog-only PR, never on a close-out", () => {
    const steps = job("ready-gate").steps ?? [];
    const gate = steps.find((step) => step.run === "bun scripts/check-ready-gate.ts");
    expect(gate?.if).toBeUndefined();
    const structural = steps.find((step) =>
      step.run?.startsWith("bun scripts/check-backlog-pr.ts"),
    );
    expect(structural?.run).toBe("bun scripts/check-backlog-pr.ts HEAD^1 HEAD");
    expect(structural?.if).toBe("needs.changes.outputs.scope == 'backlog-only'");
    // gh names the story PR of a Parked to Done with the job's own read token (DIPO-468).
    expect(structural?.env).toEqual({ GH_TOKEN: "${{ github.token }}" });
    expect(job("ready-gate").permissions).toEqual({ contents: "read", "pull-requests": "read" });
  });

  it("checks out the base and the PR head with its parents next to the merge commit, and the whole history for the structural check", () => {
    expect(checkout("changes")?.with).toEqual({ "persist-credentials": false, "fetch-depth": 3 });
    // The last commit on the base that touched a task file may be far back (DIPO-468).
    expect(checkout("ready-gate")?.with).toEqual({
      "persist-credentials": false,
      "fetch-depth": 0,
    });
  });
});

describe("ci.yml test shards (DIPO-406)", () => {
  it("runs no tests on macOS: smoke (darwin-arm64) is the one macOS job", () => {
    expect(Object.keys(flow.jobs)).not.toContain("verify-macos");
    expect(needs("ci-ok")).not.toContain("verify-macos");
    const macos = Object.keys(flow.jobs).filter((id) => JSON.stringify(job(id)).includes("macos-"));
    expect(macos).toEqual(["smoke"]);
    expect(job("smoke").strategy?.matrix?.include).toEqual([
      expect.objectContaining({ target: "darwin-arm64", runner: "macos-26" }),
    ]);
  });

  it("runs format, lint and typecheck once, in the checks job", () => {
    const runs = (job("checks").steps ?? []).map((step) => step.run).filter(Boolean);
    expect(runs).toEqual(["bun install --frozen-lockfile", "bun run check"]);
    expect(job("checks")["runs-on"]).toBe("ubuntu-24.04");
  });

  it("runs the coverage check in the test-shards job", () => {
    const runs = (job("test-shards").steps ?? []).map((step) => step.run).filter(Boolean);
    expect(runs).toEqual(["bun scripts/test-shards.ts check"]);
  });

  it("keeps verify as a matrix of at least three shards on Linux that run only bun test", () => {
    const sharded = job("verify");
    expect(sharded["runs-on"]).toBe("ubuntu-24.04");
    expect(sharded.strategy?.["fail-fast"]).toBe(false);
    const shards = sharded.strategy?.matrix?.shard ?? [];
    expect(shards.length).toBeGreaterThanOrEqual(3);
    expect(shards).toEqual(shards.map((_, i) => i + 1));
    expect(sharded.env).toEqual({ DIPO_TEST_CI: "1" });
    const runs = (sharded.steps ?? []).map((step) => step.run).filter(Boolean);
    expect(runs).toEqual([
      "bun install --frozen-lockfile",
      'echo "DIPO_TMP=$(mktemp -d /tmp/d.XXXXXX)" >> "$GITHUB_ENV"',
      SHARD_RUN,
    ]);
  });
});

const CHANGES = script("changes", (step) => step.id === "scope");

/** Writes `text` to `path` in the work tree and stages it. */
async function put(repo: TempRepo, path: string, text = "changed\n"): Promise<void> {
  await Bun.write(join(repo.dir, path), text);
  await repo.git("add", "--", path);
}

/**
 * A repository with `main`, a PR branch on which `change` stages its changes, and GitHub's merge
 * commit of that branch checked out after `main` moved on. Returns the PR head.
 */
async function mergeCheckout(
  repo: TempRepo,
  change: (repo: TempRepo) => Promise<unknown>,
): Promise<string> {
  await put(repo, "backlog/config.yml", "project_name: x\n");
  await put(repo, "backlog/tasks/a.md", "a\n");
  await put(repo, "backlog/tasks/gone.md", "gone\n");
  await repo.git("commit", "--quiet", "-m", "base");
  await repo.git("switch", "--quiet", "-c", "pr");
  await change(repo);
  await repo.git("commit", "--quiet", "--allow-empty", "-m", "pr");
  const head = (await repo.git("rev-parse", "HEAD")).trim();
  await repo.git("switch", "--quiet", "main");
  await put(repo, "README.md", "main moved on\n");
  await repo.git("commit", "--quiet", "-m", "main moves");
  await repo.git("merge", "--quiet", "--no-ff", "-m", "merge", "pr");
  return head;
}

/**
 * A stub gh first on PATH (DIPO-618): it logs its arguments to `gh.log` and prints `body`, or fails
 * as a read that cannot reach GitHub when `body` is null.
 */
async function stubGh(repo: TempRepo, body: string | null): Promise<Record<string, string>> {
  const bin = join(repo.root, "bin");
  const log = join(repo.root, "gh.log");
  const bodyFile = join(repo.root, "gh-body.json");
  await Bun.write(
    join(bin, "gh"),
    [
      "#!/bin/bash",
      'printf "%s\\n" "$*" >> "$GH_STUB_LOG"',
      'if [ -z "$GH_STUB_BODY" ]; then echo "gh: cannot reach GitHub" >&2; exit 1; fi',
      'cat "$GH_STUB_BODY"',
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "gh"), 0o755);
  await Bun.write(log, "");
  if (body !== null) await Bun.write(bodyFile, body);
  return {
    PATH: `${bin}:${process.env["PATH"] ?? "/usr/bin:/bin"}`,
    GH_STUB_LOG: log,
    GH_STUB_BODY: body === null ? "" : bodyFile,
  };
}

async function scope(repo: TempRepo, env: Record<string, string>, gh: string | null = null) {
  const output = join(repo.root, "github-output");
  await Bun.write(output, "");
  const stub = await stubGh(repo, gh);
  const result = bash(
    CHANGES,
    { GITHUB_OUTPUT: output, RUNNER_TEMP: repo.root, REPO: "o/r", ...stub, ...env },
    repo.dir,
  );
  const calls = readFileSync(stub["GH_STUB_LOG"] as string, "utf8")
    .split("\n")
    .filter(Boolean);
  return { ...result, output: readFileSync(output, "utf8"), gh: calls };
}

async function prScope(change: (repo: TempRepo) => Promise<unknown>): Promise<string> {
  return withTempRepo(async (repo) => {
    const head = await mergeCheckout(repo, change);
    const result = await scope(repo, { EVENT: "pull_request", PR_HEAD: head });
    expect(result.code).toBe(0);
    return result.output;
  });
}

async function symlink(repo: TempRepo): Promise<void> {
  symlinkSync("../README.md", join(repo.dir, "backlog/tasks/link.md"));
  await repo.git("add", "--", "backlog/tasks/link.md");
}
async function executable(repo: TempRepo): Promise<void> {
  chmodSync(join(repo.dir, "backlog/tasks/a.md"), 0o755);
  await repo.git("add", "--", "backlog/tasks/a.md");
}
async function roleSymlink(repo: TempRepo): Promise<void> {
  await Bun.write(join(repo.dir, ".dipo/roles/keep.md"), "x\n");
  symlinkSync("keep.md", join(repo.dir, ".dipo/roles/link.md"));
  await repo.git("add", "--", ".dipo/roles/keep.md", ".dipo/roles/link.md");
}
async function roleExecutable(repo: TempRepo): Promise<void> {
  await put(repo, ".dipo/roles/designer.md");
  chmodSync(join(repo.dir, ".dipo/roles/designer.md"), 0o755);
  await repo.git("add", "--", ".dipo/roles/designer.md");
}
async function submodule(repo: TempRepo): Promise<void> {
  const sha = (await repo.git("rev-parse", "HEAD")).trim();
  await repo.git("update-index", "--add", "--cacheinfo", `160000,${sha},backlog/sub.md`);
}

describe("ci.yml light path: the changes job", () => {
  it("is decided in ci.yml with git and the shell, never by a script of the checkout", () => {
    expect(CHANGES).not.toMatch(/\bbun\b|scripts\//);
    expect(job("changes").steps?.some((step) => step.uses?.startsWith("oven-sh/"))).toBe(false);
  });

  it("finds a PR that changes only Backlog files, although the base changed more", async () => {
    const output = await prScope(async (repo) => {
      await put(repo, "backlog/tasks/a.md");
      await put(repo, "backlog/tasks/task-2 - With spaces.md");
      await put(repo, "backlog/tasks/odd\nname.md");
      await put(repo, "backlog/config.yml", "project_name: y\n");
      await repo.git("rm", "--quiet", "backlog/tasks/gone.md");
    });
    expect(output).toBe("scope=backlog-only\n");
  });

  it("runs everything for a PR that changes a path outside backlog/", async () => {
    expect(await prScope((repo) => put(repo, "scripts/x.ts"))).toBe("scope=full\n");
    // A newline in the path does not make it look like a backlog/ path.
    expect(await prScope((repo) => put(repo, "x\nbacklog/a.md"))).toBe("scope=full\n");
  });

  it("runs everything for a file under backlog/ that is not a .md file or backlog/config.yml", async () => {
    expect(await prScope((repo) => put(repo, "backlog/x.test.ts"))).toBe("scope=full\n");
    expect(await prScope((repo) => put(repo, "backlog/config.yaml"))).toBe("scope=full\n");
  });

  it("runs everything for a symlink, an executable or a submodule under backlog/", async () => {
    expect(await prScope(symlink)).toBe("scope=full\n");
    expect(await prScope(executable)).toBe("scope=full\n");
    expect(await prScope(submodule)).toBe("scope=full\n");
  });

  it("finds a PR that changes Backlog files and role files under .dipo/roles/ (DIPO-514)", async () => {
    const output = await prScope(async (repo) => {
      await put(repo, "backlog/tasks/b.md");
      await put(repo, ".dipo/roles/designer.md");
    });
    expect(output).toBe("scope=backlog-only\n");
  });

  it("runs everything for a role file next to a path outside backlog/ and .dipo/roles/ (DIPO-514)", async () => {
    const output = await prScope(async (repo) => {
      await put(repo, ".dipo/roles/designer.md");
      await put(repo, "packages/engine/src/index.ts");
    });
    expect(output).toBe("scope=full\n");
    // Another .dipo/ file is not a role file.
    expect(await prScope((repo) => put(repo, ".dipo/planning.md"))).toBe("scope=full\n");
    expect(await prScope((repo) => put(repo, ".dipo/roles/designer.yaml"))).toBe("scope=full\n");
  });

  it("runs everything for a role file that is a symlink or an executable (DIPO-514)", async () => {
    expect(await prScope(roleSymlink)).toBe("scope=full\n");
    expect(await prScope(roleExecutable)).toBe("scope=full\n");
  });

  it("runs everything for a PR that changes nothing", async () => {
    expect(await prScope(async () => {})).toBe("scope=full\n");
  });

  it("runs everything on a push", async () => {
    await withTempRepo(async (repo) => {
      await mergeCheckout(repo, (r) => put(r, "backlog/tasks/a.md"));
      expect((await scope(repo, { EVENT: "push", PR_HEAD: "" })).output).toBe("scope=full\n");
    });
  });

  it("fails when the checkout is not the merge commit of the PR head", async () => {
    await withTempRepo(async (repo) => {
      await mergeCheckout(repo, (r) => put(r, "backlog/tasks/a.md"));
      const result = await scope(repo, { EVENT: "pull_request", PR_HEAD: "0".repeat(40) });
      expect(result.code).not.toBe(0);
      expect(result.output).toBe("");
    });
  });
});

/**
 * GitHub's merge commit of a story PR after `main` moved on: the branch changes code in one commit,
 * the reviewed head, and `change` in the next, the PR head. With `mergeHead` the PR head is instead
 * a merge of `main`, whose diff to its first parent is only a task file. Returns the PR head and
 * its first parent.
 */
async function closeoutCheckout(
  repo: TempRepo,
  change: (repo: TempRepo) => Promise<unknown>,
  mergeHead = false,
): Promise<{ head: string; parent: string }> {
  await put(repo, "backlog/tasks/x.md", "x\n");
  await put(repo, "backlog/tasks/task-2 - With spaces.md", "y\n");
  await put(repo, "README.md", "base\n");
  await repo.git("commit", "--quiet", "-m", "base");
  await repo.git("switch", "--quiet", "-c", "pr");
  await put(repo, "packages/engine/src/x.ts", "export const x = 1;\n");
  await repo.git("commit", "--quiet", "-m", "reviewed head");
  const parent = (await repo.git("rev-parse", "HEAD")).trim();
  await repo.git("switch", "--quiet", "main");
  await put(repo, mergeHead ? "backlog/tasks/x.md" : "README.md", "main moved on\n");
  await repo.git("commit", "--quiet", "-m", "main moves");
  await repo.git("switch", "--quiet", "pr");
  if (mergeHead) {
    await repo.git("merge", "--quiet", "--no-ff", "-m", "merge main", "main");
  } else {
    await change(repo);
    await repo.git("commit", "--quiet", "--allow-empty", "-m", "close-out");
  }
  const head = (await repo.git("rev-parse", "HEAD")).trim();
  await repo.git("switch", "--quiet", "main");
  await repo.git("merge", "--quiet", "--no-ff", "-m", "merge", "pr");
  return { head, parent };
}

type Run = { status: string; conclusion: string | null; sha?: string; event?: string };

/** The body of GitHub's workflow runs list of the ci workflow on `sha`, oldest first. */
function runsBody(sha: string, runs: Run[]): string {
  return JSON.stringify({
    total_count: runs.length,
    workflow_runs: runs.map((run, i) => ({
      id: 9000 + i,
      run_number: 40 + i,
      head_sha: run.sha ?? sha,
      event: run.event ?? "pull_request",
      status: run.status,
      conclusion: run.conclusion,
    })),
  });
}

const SUCCESS: Run = { status: "completed", conclusion: "success" };

async function closeoutScope(
  change: (repo: TempRepo) => Promise<unknown>,
  runs: Run[] | null,
  options: { mergeHead?: boolean; event?: string } = {},
): Promise<{ output: string; gh: string[]; parent: string }> {
  return withTempRepo(async (repo) => {
    const { head, parent } = await closeoutCheckout(repo, change, options.mergeHead === true);
    const result = await scope(
      repo,
      { EVENT: options.event ?? "pull_request", PR_HEAD: head },
      runs === null ? null : runsBody(parent, runs),
    );
    expect(result.code).toBe(0);
    return { output: result.output, gh: result.gh, parent };
  });
}

const closeOutCommit = (repo: TempRepo) => put(repo, "backlog/tasks/x.md", "status: Done\n");

describe("ci.yml closeout path: the changes job (DIPO-618)", () => {
  it("finds a close-out: one parent, only task files changed, and a successful ci run on the parent", async () => {
    const found = await closeoutScope(closeOutCommit, [SUCCESS]);
    expect(found.output).toBe("scope=closeout\n");
    expect(found.gh).toEqual([
      `api repos/o/r/actions/workflows/ci.yml/runs?head_sha=${found.parent}&event=pull_request&per_page=100`,
    ]);
  });

  it("finds a close-out that changes two task files, after an older failed run of the parent", async () => {
    const found = await closeoutScope(
      async (repo) => {
        await closeOutCommit(repo);
        await put(repo, "backlog/tasks/task-2 - With spaces.md", "status: Done\n");
      },
      [{ status: "completed", conclusion: "failure" }, SUCCESS],
    );
    expect(found.output).toBe("scope=closeout\n");
  });

  it("runs everything for a merge-commit head, without asking GitHub", async () => {
    const found = await closeoutScope(async () => {}, [SUCCESS], { mergeHead: true });
    expect(found.output).toBe("scope=full\n");
    expect(found.gh).toEqual([]);
  });

  it("runs everything for a head that changes any other path, a file mode, or nothing", async () => {
    const changes: ((repo: TempRepo) => Promise<unknown>)[] = [
      async (repo) => {
        await closeOutCommit(repo);
        await put(repo, "packages/engine/src/x.ts", "export const x = 2;\n");
      },
      (repo) => put(repo, "backlog/config.yml", "project_name: y\n"),
      (repo) => put(repo, "backlog/docs/x.md"),
      (repo) => put(repo, "backlog/tasks/new.md"),
      (repo) => repo.git("rm", "--quiet", "backlog/tasks/x.md"),
      async (repo) => {
        chmodSync(join(repo.dir, "backlog/tasks/x.md"), 0o755);
        await repo.git("add", "--", "backlog/tasks/x.md");
      },
      async (repo) => {
        await repo.git("rm", "--quiet", "backlog/tasks/x.md");
        symlinkSync("../../README.md", join(repo.dir, "backlog/tasks/x.md"));
        await repo.git("add", "--", "backlog/tasks/x.md");
      },
      async () => {},
    ];
    for (const change of changes) {
      const found = await closeoutScope(change, [SUCCESS]);
      expect(found.output).toBe("scope=full\n");
      expect(found.gh).toEqual([]);
    }
  });

  it("runs everything when the parent's ci run failed, was cancelled, is still going, or is not there", async () => {
    const cases: Run[][] = [
      [{ status: "completed", conclusion: "failure" }],
      [{ status: "completed", conclusion: "cancelled" }],
      [{ status: "completed", conclusion: "timed_out" }],
      [{ status: "in_progress", conclusion: null }],
      [{ status: "queued", conclusion: null }],
      // The newest run counts: a success before a failed or a running re-run is not enough.
      [SUCCESS, { status: "completed", conclusion: "failure" }],
      [SUCCESS, { status: "in_progress", conclusion: null }],
      [],
      // A success of another commit or of a push is no run of the parent's pull request.
      [{ ...SUCCESS, sha: "0".repeat(40) }],
      [{ ...SUCCESS, event: "push" }],
    ];
    for (const runs of cases) {
      const found = await closeoutScope(closeOutCommit, runs);
      expect(found.output).toBe("scope=full\n");
      expect(found.gh).toHaveLength(1);
    }
  });

  it("runs everything when the read of the runs fails or gives no run list", async () => {
    const failed = await closeoutScope(closeOutCommit, null);
    expect(failed.output).toBe("scope=full\n");
    expect(failed.gh).toHaveLength(1);
    await withTempRepo(async (repo) => {
      const { head } = await closeoutCheckout(repo, closeOutCommit);
      for (const body of ["not json", "{}", '{"workflow_runs": null}', ""]) {
        const result = await scope(repo, { EVENT: "pull_request", PR_HEAD: head }, body);
        expect(result.code).toBe(0);
        expect(result.output).toBe("scope=full\n");
      }
    });
  });

  it("runs everything on a push to main, without asking GitHub", async () => {
    const found = await closeoutScope(closeOutCommit, [SUCCESS], { event: "push" });
    expect(found.output).toBe("scope=full\n");
    expect(found.gh).toEqual([]);
  });

  it("asks GitHub with the job's read token and nothing more", () => {
    expect(job("changes").permissions).toEqual({ contents: "read", actions: "read" });
    const step = job("changes").steps?.find((s) => s.id === "scope");
    expect(step?.env).toEqual({
      EVENT: "${{ github.event_name }}",
      PR_HEAD: "${{ github.event.pull_request.head.sha }}",
      REPO: "${{ github.repository }}",
      GH_TOKEN: "${{ github.token }}",
    });
  });
});

const CI_OK = script("ci-ok", (step) => step.run?.includes("Not green") === true);

type Result = "success" | "failure" | "skipped" | "cancelled";

function needsJson(jobs: Record<string, Result>, scopeOut?: string): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(jobs).map(([key, result]) => [
        key,
        { result, outputs: key === "changes" && scopeOut !== undefined ? { scope: scopeOut } : {} },
      ]),
    ),
  );
}

function results(base: Result, overrides: Record<string, Result> = {}): Record<string, Result> {
  return {
    changes: "success",
    "ready-gate": "success",
    ...Object.fromEntries(HEAVY.map((id) => [id, base])),
    ...overrides,
  };
}

function ciOk(event: string, jobs: Record<string, Result>, scopeOut?: string): number | null {
  return bash(CI_OK, { EVENT: event, NEEDS: needsJson(jobs, scopeOut) }).code;
}

describe("ci.yml light path: ci-ok", () => {
  it("passes a backlog-only PR whose heavy jobs were skipped by the changes job", () => {
    expect(ciOk("pull_request", results("skipped"), "backlog-only")).toBe(0);
  });

  it("passes a close-out PR whose heavy jobs were skipped by the changes job (DIPO-618)", () => {
    expect(ciOk("pull_request", results("skipped"), "closeout")).toBe(0);
  });

  it("fails a close-out PR whose heavy job failed or was cancelled, or whose ready-gate or changes job did not succeed (DIPO-618)", () => {
    for (const id of HEAVY) {
      expect(ciOk("pull_request", results("skipped", { [id]: "failure" }), "closeout")).toBe(1);
      expect(ciOk("pull_request", results("skipped", { [id]: "cancelled" }), "closeout")).toBe(1);
    }
    for (const result of ["failure", "skipped", "cancelled"] as const) {
      expect(ciOk("pull_request", results("skipped", { "ready-gate": result }), "closeout")).toBe(
        1,
      );
      expect(ciOk("pull_request", results("skipped", { changes: result }), "closeout")).toBe(1);
    }
    // A push never skips a heavy job, whatever the scope says.
    expect(ciOk("push", results("skipped"), "closeout")).toBe(1);
  });

  it("passes a full PR and a push to main, with dependency-review skipped on the push", () => {
    expect(ciOk("pull_request", results("success"), "full")).toBe(0);
    expect(ciOk("push", results("success", { "dependency-review": "skipped" }), "full")).toBe(0);
  });

  it("fails a backlog-only PR whose ready-gate or changes job did not succeed", () => {
    for (const result of ["failure", "skipped", "cancelled"] as const) {
      expect(
        ciOk("pull_request", results("skipped", { "ready-gate": result }), "backlog-only"),
      ).toBe(1);
      expect(ciOk("pull_request", results("skipped", { changes: result }), "backlog-only")).toBe(1);
    }
  });

  it("fails a backlog-only PR whose heavy job failed or was cancelled", () => {
    for (const id of HEAVY) {
      expect(ciOk("pull_request", results("skipped", { [id]: "failure" }), "backlog-only")).toBe(1);
      expect(ciOk("pull_request", results("skipped", { [id]: "cancelled" }), "backlog-only")).toBe(
        1,
      );
    }
  });

  it("fails a full PR and a push when one shard of verify failed", () => {
    // A matrix job's result in needs is failure when any of its shards failed.
    expect(ciOk("pull_request", results("success", { verify: "failure" }), "full")).toBe(1);
    expect(
      ciOk(
        "push",
        results("success", { verify: "failure", "dependency-review": "skipped" }),
        "full",
      ),
    ).toBe(1);
  });

  it("fails a full PR and a push when one shard of verify was cancelled", () => {
    expect(ciOk("pull_request", results("success", { verify: "cancelled" }), "full")).toBe(1);
    expect(
      ciOk(
        "push",
        results("success", { verify: "cancelled", "dependency-review": "skipped" }),
        "full",
      ),
    ).toBe(1);
  });

  it("fails a full PR whose checks or test-shards job failed, and passes the light path without them", () => {
    for (const id of ["checks", "test-shards"]) {
      for (const result of ["failure", "cancelled", "skipped"] as const) {
        expect(ciOk("pull_request", results("success", { [id]: result }), "full")).toBe(1);
      }
    }
    expect(ciOk("pull_request", results("skipped"), "backlog-only")).toBe(0);
  });

  it("fails a heavy job skipped for any other reason", () => {
    for (const id of HEAVY) {
      // A full PR, or a changes job that failed or gave no scope.
      expect(ciOk("pull_request", results("success", { [id]: "skipped" }), "full")).toBe(1);
      expect(ciOk("pull_request", results("skipped", { changes: "failure" }), "backlog-only")).toBe(
        1,
      );
      expect(ciOk("pull_request", results("success", { [id]: "skipped" }))).toBe(1);
    }
    // On a push nothing but dependency-review may skip, whatever the scope says.
    for (const id of HEAVY.filter((name) => name !== "dependency-review")) {
      expect(ciOk("push", results("success", { [id]: "skipped" }), "backlog-only")).toBe(1);
    }
  });
});
