// The chat's `pr` and `ci_log` tools (DIPO-589, 0025): the stored view first with its age, the live
// view with `fresh`, each missing log with its reason, the cache of 30 seconds, the chat's own limiter
// of 12 live reads a minute, the stops at 20 and 25 seconds, and the guard: a handler gets
// `GithubReads` and nothing of the host that writes, and an input that is a repository, a URL, a
// job link or a command is refused. Run on a real state database file with a fake `GithubReads`.

import { describe, expect, it } from "bun:test";

import type { OfficeId, RunId, StoryKey } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { insertPr } from "../../src/backlog/pr/records";
import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import {
  CodeHostError,
  type GithubReads,
  githubReadsOf,
  type HostPr,
  type PrCheck,
} from "../../src/platform/host";
import { insertStoryPr } from "../../src/records/story-prs";
import {
  failureLine,
  GITHUB_CACHE_MS,
  GITHUB_CALL_TIMEOUT_MS,
  GITHUB_LIVE_PER_MINUTE,
  GITHUB_READ_TIMEOUT_MS,
} from "../../src/run/chat-github";
import {
  CHAT_LOG_LINES,
  CI_LOG_TOOL,
  createChatTools,
  logTail,
  PR_TOOL,
} from "../../src/run/chat-tools";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { keyOf, pass, task } from "../stories/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T589";
const REPO = "acme/widgets";
const JOB = `https://github.com/${REPO}/actions/runs/77/job/88`;

const check = (name: string, bucket: PrCheck["bucket"], link = JOB): PrCheck => ({
  name,
  state: bucket,
  bucket,
  link,
  workflow: "ci",
});

const hostPr = (number: number): HostPr => ({
  number,
  url: `https://github.com/${REPO}/pull/${number}`,
  state: "open",
  head: "DIPO-1/x",
  headSha: "a".repeat(40),
  base: "main",
  title: "feat(DIPO-1): live title",
  mergeCommit: null,
  mergeable: "mergeable",
  autoMerge: false,
});

/** A fake `GithubReads` that counts its calls and answers as the test sets it. */
class FakeGithub implements GithubReads {
  calls: string[] = [];
  checks: PrCheck[] = [check("verify (linux)", "fail"), check("ci-ok", "pass")];
  log: string | null = "step output\nerror: boom";
  fail: Error | null = null;
  hang = false;

  #enter(name: string): Promise<void> {
    this.calls.push(name);
    if (this.hang) return new Promise(() => undefined);
    return this.fail === null ? Promise.resolve() : Promise.reject(this.fail);
  }
  async viewPr(_repo: string, number: number): Promise<HostPr> {
    await this.#enter("viewPr");
    return hostPr(number);
  }
  async prChecks(): Promise<PrCheck[]> {
    await this.#enter("prChecks");
    return this.checks;
  }
  links: string[] = [];
  async failedJobLog(_repo: string, link: string): Promise<string | null> {
    this.links.push(link);
    await this.#enter("failedJobLog");
    return this.log;
  }
  async listOpenPrs(): Promise<HostPr[]> {
    await this.#enter("listOpenPrs");
    return [];
  }
}

interface World {
  readonly t: TestState;
  readonly github: FakeGithub;
  readonly call: (name: string, input: Record<string, unknown>) => Promise<McpCallOutcome>;
  /** The same call from the session of another run. */
  readonly callOn: (
    run: string,
    name: string,
    input: Record<string, unknown>,
  ) => Promise<McpCallOutcome>;
  readonly office: ReturnType<typeof addOffice>;
}

const withWorld = (fn: (w: World) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      const github = new FakeGithub();
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock: t.clock,
        github,
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A589",
        kind: "planning",
        thread: THREAD,
      };
      await fn({
        t,
        github,
        office,
        call: (name, input) => tools.call(owner, name, input),
        callOn: (run, name, input) => tools.call({ ...owner, run, thread: run }, name, input),
      });
    } finally {
      t.state.close();
    }
  });

function textOf(outcome: McpCallOutcome): string {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
}

/** Stores a story PR of TASK-1 as number 871, and a ci item of its run. */
function storePr(w: World, number = 871): { run: RunId; key: StoryKey } {
  pass(w.t, w.office, [task("TASK-1")]);
  const key = keyOf(w.office, "TASK-1") as StoryKey;
  const run = "run_01J9ZK5Q8W3V4X6Y7Z0000R589" as RunId;
  w.office.immediate(() => {
    w.office.run(
      `insert into runs (office_id, run_id, kind, key, story_id, branch, start_sha, role, model,
         budget_unit, budget_limit, loop_cap, config_hash, started_at)
       values ($office_id, $run, 'story', $key, 'TASK-1', 'TASK-1/x', 'c', 'developer', 'haiku',
         'tokens', 1, 1, 'h', 0)`,
      { run, key },
    );
    insertStoryPr(w.office, {
      runId: run,
      key,
      number,
      url: `https://github.com/${REPO}/pull/${number}`,
      branch: "TASK-1/x",
      base: "main",
      headSha: "b".repeat(40),
      state: "open",
      title: "feat(TASK-1): stored title",
      bodyHash: "h",
      openedAt: w.t.clock.now() - 5 * 60_000,
      closedAt: null,
    });
    w.office.run(
      `insert into feedback_items (office_id, run_id, item_id, source, signature, head_sha,
         round, repeat, intent_id, sent_at, text, created_at)
       values ($office_id, $run, 1, 'ci', 'sig', $head, 1, 0, 1, 1, $text, $at)`,
      {
        run,
        head: "b".repeat(40),
        text: "Required check verify (linux) failed on the pushed head.\nstored log tail",
        at: w.t.clock.now() - 60_000,
      },
    );
  });
  return { run, key };
}

/** Lets the call under way reach its awaits and arm its timers. */
async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}

describe("the pr tool (0025)", () => {
  it("gives the stored view with its age first and reads GitHub only with fresh", () =>
    withWorld(async (w) => {
      storePr(w);
      const stored = textOf(await w.call("pr", { number: 871 }));
      expect(stored).toContain("stored view as of");
      expect(stored).toContain("(5m ago)");
      expect(stored).toContain("story PR of TASK-1: open");
      expect(stored).toContain("stored title");
      expect(stored).toContain("ask with fresh: true");
      expect(w.github.calls).toEqual([]);
      const live = textOf(await w.call("pr", { number: 871, fresh: true }));
      expect(live).toContain(
        `live from GitHub: open, base main, head DIPO-1/x at ${"a".repeat(12)}`,
      );
      expect(live).toContain("merge state: mergeable");
      expect(live.indexOf("fail verify (linux)")).toBeLessThan(live.indexOf("pass ci-ok"));
      expect(live).toContain("live title");
      expect(w.github.calls).toEqual(["viewPr", "prChecks"]);
    }));

  it("shows a backlog PR's record, and says when dipo kept nothing", () =>
    withWorld(async (w) => {
      w.office.immediate(() =>
        insertPr(
          w.office,
          {
            number: 12,
            url: `https://github.com/${REPO}/pull/12`,
            branch: "dipo/backlog-x",
            title: "chore(backlog): x",
          },
          w.t.clock.now(),
        ),
      );
      expect(textOf(await w.call("pr", { number: 12 }))).toContain("backlog PR: open");
      expect(textOf(await w.call("pr", { number: 13 }))).toContain("no stored view");
      // The repository is the office's, from its newest stored PR: a number there is read live.
      expect(textOf(await w.call("pr", { number: 13, fresh: true }))).toContain("live from GitHub");
    }));

  it("shows a cancelled check by its bucket and name", () =>
    withWorld(async (w) => {
      storePr(w);
      w.github.checks = [check("smoke (darwin-arm64)", "cancel"), check("ci-ok", "pass")];
      const live = textOf(await w.call("pr", { number: 871, fresh: true }));
      expect(live).toContain("cancel smoke (darwin-arm64)");
    }));

  it("shows each GitHub error as one line, with the stored view when there is one", () =>
    withWorld(async (w) => {
      storePr(w);
      const errors: [Error, string][] = [
        [new CodeHostError("unauthenticated", "gh: not logged in"), "github: unauthorized"],
        [new CodeHostError("timedOut", "gh pr view ran 60 s"), "github: timed out"],
        [new CodeHostError("failed", "HTTP 404: Not Found"), "github: not found"],
        [
          new CodeHostError("failed", "API rate limit exceeded"),
          "github: rate limited, retry in 60s",
        ],
      ];
      for (const [error, line] of errors) {
        w.github.fail = error;
        w.t.clock.advance(GITHUB_CACHE_MS + 1);
        const text = textOf(await w.call("pr", { number: 871, fresh: true }));
        expect(text.split("\n")[1]).toMatch(new RegExp(`^${line}; stored view as of .* follows$`));
      }
      // Without a stored view the line stands alone.
      w.github.fail = new CodeHostError("unauthenticated", "x");
      const none = textOf(await w.call("pr", { number: 872, fresh: true }));
      expect(none.split("\n")[1]).toBe("github: unauthorized");
      expect(failureLine(new Error("token ghp_x leaked"))).toBe("github: the read failed");
    }));

  it("makes no second call for the same arguments inside 30 seconds, and one again after", () =>
    withWorld(async (w) => {
      storePr(w);
      await w.call("pr", { number: 871, fresh: true });
      await w.call("pr", { number: 871, fresh: true });
      expect(w.github.calls).toEqual(["viewPr", "prChecks"]);
      w.t.clock.advance(GITHUB_CACHE_MS - 1);
      await w.call("pr", { number: 871, fresh: true });
      expect(w.github.calls).toHaveLength(2);
      w.t.clock.advance(1);
      await w.call("pr", { number: 871, fresh: true });
      expect(w.github.calls).toHaveLength(4);
    }));

  it("rate limits the 13th live read in a minute, with the stored view following, and frees a slot after a minute", () =>
    withWorld(async (w) => {
      storePr(w);
      expect(GITHUB_LIVE_PER_MINUTE).toBe(12);
      expect(GITHUB_CACHE_MS).toBe(30_000);
      // Each call comes from its own session, so the session's limits do not meet first.
      for (let n = 1; n <= GITHUB_LIVE_PER_MINUTE; n++) {
        const text = textOf(await w.callOn(`run_${n}`, "pr", { number: 900 + n, fresh: true }));
        expect(text).toContain("live from GitHub");
        w.t.clock.advance(1000);
      }
      const calls = w.github.calls.length;
      const limited = textOf(await w.callOn("run_13", "pr", { number: 871, fresh: true }));
      expect(limited.split("\n")[1]).toMatch(
        /^github: rate limited, retry in \d+s; stored view as of .* follows$/,
      );
      expect(w.github.calls).toHaveLength(calls);
      // A cached read is no live read: it still answers while the limiter is full.
      expect(textOf(await w.callOn("run_14", "pr", { number: 912, fresh: true }))).toContain(
        "live from GitHub",
      );
      w.t.clock.advance(60_000);
      expect(textOf(await w.callOn("run_15", "pr", { number: 871, fresh: true }))).toContain(
        "live from GitHub",
      );
    }));

  it("counts one live slot for a pr call that asks GitHub twice", () =>
    withWorld(async (w) => {
      storePr(w);
      for (let n = 1; n <= GITHUB_LIVE_PER_MINUTE; n++) {
        await w.callOn(`run_${n}`, "pr", { number: n, fresh: true });
      }
      // viewPr and prChecks of each call: 24 reads of the host, 12 slots.
      expect(w.github.calls).toHaveLength(2 * GITHUB_LIVE_PER_MINUTE);
      const text = textOf(await w.callOn("run_13", "pr", { number: 13, fresh: true }));
      expect(text).toContain("github: rate limited");
    }));

  it("stops a live read at 20 seconds and a call at 25", () =>
    withWorld(async (w) => {
      expect([GITHUB_READ_TIMEOUT_MS, GITHUB_CALL_TIMEOUT_MS]).toEqual([20_000, 25_000]);
      expect(PR_TOOL.timeoutMs).toBe(GITHUB_CALL_TIMEOUT_MS);
      expect(CI_LOG_TOOL.timeoutMs).toBe(GITHUB_CALL_TIMEOUT_MS);
      storePr(w);
      w.github.hang = true;
      const pending = w.call("pr", { number: 871, fresh: true });
      await settle();
      w.t.clock.advance(GITHUB_READ_TIMEOUT_MS - 1);
      await settle();
      w.t.clock.advance(1);
      const text = textOf(await pending);
      expect(text).toContain("github: timed out; stored view as of");
    }));
});

describe("the call's own stop (0025)", () => {
  it("lets a tool that reads GitHub run to 25 seconds and then returns timed out", () =>
    withWorld(async (w) => {
      const slow = createChatTools({
        read: (id: OfficeId) => w.t.state.readOffice(id),
        clock: w.t.clock,
        tools: [{ ...PR_TOOL, run: () => new Promise(() => undefined) }],
      });
      const owner: ProxyOwner = {
        office: w.office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A589",
        kind: "planning",
        thread: THREAD,
      };
      const pending = slow.call(owner, "pr", { number: 1 });
      await settle();
      w.t.clock.advance(GITHUB_CALL_TIMEOUT_MS - 1);
      await settle();
      w.t.clock.advance(1);
      const outcome = await pending;
      expect(outcome).toEqual({ kind: "result", text: "timed out", isError: true });
    }));
});

describe("the ci_log tool (0025)", () => {
  it("gives the stored log with its age, and the live log with fresh", () =>
    withWorld(async (w) => {
      storePr(w);
      const stored = textOf(await w.call("ci_log", { number: 871 }));
      expect(stored).toContain("stored log as of");
      expect(stored).toContain("(60s ago)");
      expect(stored).toContain("stored log tail");
      expect(w.github.calls).toEqual([]);
      const byStory = textOf(await w.call("ci_log", { story: "TASK-1" }));
      expect(byStory).toContain("stored log tail");
      const live = textOf(await w.call("ci_log", { number: 871, fresh: true }));
      expect(live).toContain("check verify (linux), fail");
      expect(live).toContain("error: boom");
      expect(w.github.calls).toEqual(["prChecks", "failedJobLog"]);
    }));

  it("names each missing log's reason", () =>
    withWorld(async (w) => {
      storePr(w);
      const reasons: [PrCheck, string][] = [
        [check("a", "pending"), "no log: the job is still running"],
        [check("a", "cancel"), "no log: the check was cancelled before a step failed"],
        [
          check("a", "fail", "https://example.com/build/1"),
          "no log: the link is not a GitHub Actions job",
        ],
        [check("a", "fail", ""), "no log: the link is not a GitHub Actions job"],
      ];
      for (const [one, reason] of reasons) {
        w.github.checks = [one];
        w.t.clock.advance(GITHUB_CACHE_MS + 1);
        const text = textOf(await w.call("ci_log", { number: 871, check: "a", fresh: true }));
        expect(text).toContain(`check a, ${one.bucket}`);
        expect(text).toContain(reason);
      }
      w.github.checks = [check("a", "fail")];
      w.github.log = "   \n";
      w.t.clock.advance(GITHUB_CACHE_MS + 1);
      expect(textOf(await w.call("ci_log", { number: 871, check: "a", fresh: true }))).toContain(
        "no log: GitHub has no log for it (expired or not kept)",
      );
      w.github.log = null;
      w.t.clock.advance(GITHUB_CACHE_MS + 1);
      expect(textOf(await w.call("ci_log", { number: 871, check: "a", fresh: true }))).toContain(
        "no log: the link is not a GitHub Actions job",
      );
      w.github.log = "x";
      w.github.fail = null;
      w.github.checks = [check("a", "fail")];
      expect(textOf(await w.call("ci_log", { number: 871, check: "zzz", fresh: true }))).toContain(
        "no check of this PR is named zzz",
      );
    }));

  it("shows the last lines, fenced, cut from the front", () =>
    withWorld(async (w) => {
      storePr(w);
      w.github.log = Array.from({ length: 200 }, (_, n) => `line ${n}`).join("\n");
      const text = textOf(await w.call("ci_log", { number: 871, lines: 3, fresh: true }));
      expect(text).toContain("line 199");
      expect(text).toContain("line 197");
      expect(text).not.toContain("line 196\n");
      expect(logTail(w.github.log, CHAT_LOG_LINES)).toHaveLength(CHAT_LOG_LINES);
      expect(logTail("x".repeat(9000).replace(/(.{300})/g, "$1\n"), 60).length).toBeLessThan(60);
    }));

  it("needs one of number and story", () =>
    withWorld(async (w) => {
      storePr(w);
      for (const input of [{}, { number: 871, story: "TASK-1" }]) {
        expect(textOf(await w.call("ci_log", input))).toContain("either a number or a story");
      }
      expect(textOf(await w.call("ci_log", { story: "TASK-9" }))).toContain("no PR is stored");
    }));
});

describe("the guard (0025)", () => {
  it("refuses a repository, URL, job link or command, a non-integer number and an extra key", () =>
    withWorld(async (w) => {
      storePr(w);
      const refused: [string, Record<string, unknown>][] = [
        ["pr", { number: 871, repo: "evil/other" }],
        ["pr", { number: 871, repository: "evil/other", fresh: true }],
        ["pr", { number: "https://github.com/evil/other/pull/1" }],
        ["pr", { number: 871, url: "https://github.com/evil/other/pull/1" }],
        ["pr", { number: 871, link: JOB }],
        ["pr", { number: 871, command: "gh pr merge 871" }],
        ["pr", { number: 8.5 }],
        ["pr", { number: "871" }],
        ["pr", { number: 0 }],
        ["pr", { number: -1 }],
        ["pr", { number: 1e9 }],
        ["pr", { number: 871, fresh: "true" }],
        ["pr", {}],
        ["ci_log", { number: 871, check: "https://github.com/evil/other/actions/runs/1/job/2" }],
        ["ci_log", { number: 871, check: "a; gh pr merge 871" }],
        ["ci_log", { number: 871, check: "$(gh pr merge 871)" }],
        ["ci_log", { number: 871, job: JOB }],
        ["ci_log", { number: 871, link: JOB }],
        ["ci_log", { number: 871, repo: "evil/other" }],
        ["ci_log", { number: 871, lines: 61 }],
        ["ci_log", { number: 871, lines: 0 }],
        ["ci_log", { number: 871, lines: 2.5 }],
        ["ci_log", { number: 2.5 }],
        ["ci_log", { story: "TASK-1; drop table stories" }],
        ["ci_log", { story: "https://github.com/evil/other/pull/1" }],
      ];
      for (const [tool, input] of refused) {
        expect((await w.call(tool, input)).kind).toBe("bad-input");
      }
      expect(w.github.calls).toEqual([]);
    }));

  it("gives the handlers only GithubReads, never a write method of the host", () => {
    const host = {
      ...new FakeGithub(),
      commentPr: () => Promise.reject(new Error("a write")),
      createPr: () => Promise.reject(new Error("a write")),
      closePr: () => Promise.reject(new Error("a write")),
      enableAutoMerge: () => Promise.reject(new Error("a write")),
      rerunFailedJobs: () => Promise.reject(new Error("a write")),
      viewPr: () => Promise.resolve(hostPr(1)),
      prChecks: () => Promise.resolve([]),
      failedJobLog: () => Promise.resolve(null),
      listOpenPrs: () => Promise.resolve([]),
    };
    const reads = githubReadsOf(host);
    expect(Object.keys(reads).toSorted()).toEqual([
      "failedJobLog",
      "listOpenPrs",
      "prChecks",
      "viewPr",
    ]);
    for (const write of [
      "commentPr",
      "createPr",
      "closePr",
      "enableAutoMerge",
      "rerunFailedJobs",
    ]) {
      expect((reads as unknown as Record<string, unknown>)[write]).toBeUndefined();
    }
  });

  it("reads GitHub only from the PR's own check list, never a link from the input", () =>
    withWorld(async (w) => {
      storePr(w);
      await w.call("ci_log", { number: 871, check: "verify (linux)", fresh: true });
      expect(w.github.links).toEqual([JOB]);
    }));
});
