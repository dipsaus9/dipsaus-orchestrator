// The git tools of the chat (DIPO-588, 0025 section 1.4): git_refs, git_log, git_show and git_diff
// answer from git's objects through the object reader, as of the engine's last fetch and within the
// sizes; a ref or path that could carry an option, a range, a pattern or a chained command never
// reaches git; a secret path is listed without content and left out of a diff; and the facts of each
// message carry the base-copy line.

import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { type OfficeId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import { baseCopyLine, chatFacts } from "../../src/run/chat-facts";
import {
  CHAT_DIFF_FILES,
  CHAT_RESULT_MAX_CHARS,
  CHAT_TOOLS,
  createChatTools,
  pathProblem,
} from "../../src/run/chat-tools";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState } from "../commands/helpers";
import { snapshot, withScratch, type Scratch } from "../git/scratch";
import { keyOf, pass, task } from "../stories/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T588";

type Call = (name: string, input?: Record<string, unknown>) => Promise<McpCallOutcome>;

async function withGitTools(fn: (w: Scratch & { call: Call }) => Promise<void>): Promise<void> {
  await withScratch(async (scratch) => {
    await withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [task("DIPO-1", { status: "Ready" })]);
        office.immediate(() => {
          office.run(
            `insert into runs (office_id, run_id, kind, key, story_id, tier, role, model, start_sha,
               branch, budget_unit, budget_limit, loop_cap, config_hash, started_at)
             values ($office_id, $run, 'story', $key, 'DIPO-1', 'M', 'developer', 'haiku', $sha,
               'DIPO-1/probe', 'tokens', 400000, 3, 'h', 0)`,
            {
              run: "run_01J9ZK5Q8W3V4X6Y7Z0000R588",
              key: keyOf(office, "DIPO-1"),
              sha: "a".repeat(40),
            },
          );
        });
        const tools = createChatTools({
          read: (id: OfficeId) => t.state.readOffice(id),
          clock: t.clock,
          git: () => scratch.reader,
        });
        const owner: ProxyOwner = {
          office: office.officeId,
          run: THREAD,
          agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A588",
          kind: "planning",
          thread: THREAD,
        };
        // Each call is its own answer-turn: the limits of one session are not this test's.
        let calls = 0;
        await fn({
          ...scratch,
          call: (name, input = {}) => {
            calls += 1;
            return tools.call({ ...owner, run: `${THREAD}${calls}` }, name, input);
          },
        });
      } finally {
        t.state.close();
      }
    });
  });
}

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

describe("the git tools answer from git's objects (0025)", () => {
  it("are on the planning kind's list, with a strict schema and a short description", () => {
    const names = ["git_refs", "git_log", "git_show", "git_diff"];
    for (const name of names) {
      expect(CHAT_TOOLS.map((tool) => tool.name)).toContain(name);
      expect(PLANNING_DIPO_TOOLS).toContain(`mcp__dipo__${name}`);
    }
    expect(PLANNING_DIPO_TOOLS).toEqual(CHAT_TOOLS.map((tool) => `mcp__dipo__${tool.name}`));
    for (const tool of CHAT_TOOLS) expect(tool.description.length).toBeLessThanOrEqual(200);
  });

  it("git_refs lists the base, the story branch and the remote's other branches as last fetched", async () => {
    await withGitTools(async ({ call, late, story }) => {
      const result = text(await call("git_refs"));
      expect(result.split("\n")[0]).toMatch(/^git_refs, as of the engine's last fetch at \d{4}-/);
      expect(result).toContain(`main (main): ${late.slice(0, 8)}`);
      expect(result).toContain(`story branch DIPO-1/probe: ${story.slice(0, 8)}`);
      expect(result).toContain("ahead 1 behind 1 of main");
      expect(result).toContain("feature/x:");
      expect(result).not.toContain("HEAD");
    });
  });

  it("git_log, git_show and git_diff answer for main, a story, a remote branch and a sha, including a commit the copy lacks", async () => {
    await withGitTools(async ({ call, main, late, story }) => {
      const log = text(await call("git_log", { ref: "main", lines: 5 }));
      expect(log).toContain(`${late.slice(0, 8)} `);
      expect(log).toContain(": late.txt");
      expect(log).toContain("first (#875) (PR #875)");
      expect(text(await call("git_log", { ref: "main", path: "src/a.txt" }))).not.toContain(
        "late.txt",
      );
      expect(text(await call("git_log", { ref: "story:DIPO-1" }))).toContain(": story");
      expect(text(await call("git_log", { ref: "feature/x" }))).toContain(": feature");
      expect(text(await call("git_log", { ref: main }))).not.toContain("late.txt");

      // A file the base copy of the session lacks: it was pushed after the copy was made.
      const lateFile = text(await call("git_show", { ref: "main", path: "late.txt" }));
      expect(lateFile).toContain("late.txt\n");
      expect(text(await call("git_show", { ref: "story:DIPO-1", path: "src/a.txt" }))).toContain(
        "four",
      );
      const window = text(
        await call("git_show", { ref: main, path: "src/a.txt", from: 2, lines: 1 }),
      );
      expect(window).toContain("lines 2 to 2 of 3");
      expect(window).toContain("\ntwo\n");
      expect(window).not.toContain("three");
      const commit = text(await call("git_show", { ref: story }));
      expect(commit).toContain("story");
      expect(commit).toContain("src/a.txt (M)");

      const diff = text(await call("git_diff", { base: "main", head: "story:DIPO-1" }));
      expect(diff).toContain("src/a.txt (M, +1 -0)");
      expect(diff).toContain("+four");
      expect(
        text(await call("git_diff", { base: main, head: "feature/x", path: "src/a.txt" })),
      ).toContain("+TWO");
    });
  });

  it("says no such ref for a sha in no known branch, and a ref no fetch holds", async () => {
    await withGitTools(async ({ call, dangling }) => {
      for (const ref of [dangling, "no/such/branch", "story:DIPO-77", "0".repeat(40)]) {
        for (const tool of ["git_log", "git_show"]) {
          expect(text(await call(tool, { ref }))).toContain("no such ref in this office");
        }
        expect(text(await call("git_diff", { base: ref, head: "main" }))).toContain(
          "no such ref in this office",
        );
        expect(text(await call("git_diff", { base: "main", head: ref }))).toContain(
          "no such ref in this office",
        );
      }
    });
  });

  it("shows a link, a submodule-free tree and a binary file as one line, and never follows a link", async () => {
    await withGitTools(async ({ call }) => {
      expect(text(await call("git_show", { ref: "main", path: "link" }))).toContain(
        'link is a symbolic link to "/etc/passwd" (not followed)',
      );
      expect(text(await call("git_show", { ref: "main", path: "dirlink/passwd" }))).toContain(
        "no such path in this office",
      );
      expect(text(await call("git_show", { ref: "main", path: "src/b.bin" }))).toContain(
        "src/b.bin is a binary file of 7 bytes",
      );
      const dir = text(await call("git_show", { ref: "main", path: "src" }));
      expect(dir).toContain("src is a directory of 2 entries");
      expect(dir).toContain("- src/a.txt");
    });
  });
});

describe("hostile inputs never reach git (0025)", () => {
  it("refuses a ref with an option, a range, HEAD, a pattern or a chained command (-32602)", async () => {
    await withGitTools(async ({ call, repo }) => {
      const before = await snapshot(repo);
      for (const ref of [
        "--output=x",
        "-p",
        "main..HEAD",
        "main...feature/x",
        "HEAD",
        "origin/HEAD",
        "refs/heads/*",
        "feature/*",
        "main^",
        "main~1",
        "@{u}",
        "story:DIPO-1;id",
        "main; id",
        "main && id",
        "main | cat",
        "main\nid",
        "main`id`",
        "$(id)",
        "feature//x",
        "",
        "a".repeat(201),
        ":/magic",
      ]) {
        for (const [tool, input] of [
          ["git_log", { ref }],
          ["git_show", { ref }],
          ["git_diff", { base: ref, head: "main" }],
          ["git_diff", { base: "main", head: ref }],
        ] as const) {
          expect((await call(tool, input)).kind).toBe("bad-input");
        }
      }
      expect(await snapshot(repo)).toBe(before);
    });
  });

  it("refuses a path with .., a leading -, a newline, a NUL, a magic prefix or a wrong size", async () => {
    await withGitTools(async ({ call }) => {
      for (const path of [
        "../x",
        "a/../b",
        "a/..",
        "..",
        "-p",
        "--output=x",
        "src/a.txt\nid",
        "src/a.txt\rid",
        "a\u0000b",
        "/etc/passwd",
        ":(glob)*",
        "",
        "a".repeat(301),
      ]) {
        for (const tool of ["git_log", "git_show"]) {
          expect((await call(tool, { ref: "main", path })).kind).toBe("bad-input");
        }
        expect((await call("git_diff", { base: "main", head: "feature/x", path })).kind).toBe(
          "bad-input",
        );
        expect(pathProblem(path)).toBe("refused: path");
      }
      expect(pathProblem("a..b/c.txt")).toBeNull();
      expect((await call("git_show", { ref: "main", path: "x".repeat(300) })).kind).toBe("result");
    });
  });

  it("refuses an input outside the schema and a lines count out of range", async () => {
    await withGitTools(async ({ call }) => {
      for (const [tool, input] of [
        ["git_log", {}],
        ["git_log", { ref: "main", lines: 0 }],
        ["git_log", { ref: "main", lines: 61 }],
        ["git_log", { ref: "main", lines: "30" }],
        ["git_show", { ref: "main", lines: 201 }],
        ["git_show", { ref: "main", from: 0 }],
        ["git_refs", { ref: "main" }],
        ["git_diff", { base: "main" }],
        ["git_diff", { base: "main", head: "main", office: "off_other" }],
      ] as const) {
        expect((await call(tool, input)).kind).toBe("bad-input");
      }
    });
  });

  it("runs no textconv filter, diff driver or hook and changes no ref or object", async () => {
    await withGitTools(async ({ call, repo, marks, main }) => {
      const before = await snapshot(repo);
      await call("git_refs");
      await call("git_log", { ref: "story:DIPO-1", path: "src/a.txt" });
      await call("git_show", { ref: "story:DIPO-1", path: "src/a.txt" });
      await call("git_show", { ref: main });
      await call("git_diff", { base: "main", head: "story:DIPO-1" });
      await call("git_diff", { base: main, head: "feature/x", path: "src/a.txt" });
      expect(existsSync(join(marks, "driver"))).toBe(false);
      expect(existsSync(join(marks, "hook"))).toBe(false);
      expect(await snapshot(repo)).toBe(before);
    });
  });
});

describe("secrets and sizes (0025)", () => {
  it("lists a secret path without content and leaves it out of a diff", async () => {
    await withGitTools(async ({ call }) => {
      const shown = text(await call("git_show", { ref: "story:DIPO-1", path: ".env.local" }));
      expect(shown).toContain("(secret path: content not shown)");
      expect(shown).not.toContain("NOT_A_SECRET");
      const diff = text(await call("git_diff", { base: "main", head: "story:DIPO-1" }));
      expect(diff).toContain(".env.local (M, secret path: diff left out)");
      expect(diff).not.toContain("NOT_A_SECRET");
      expect(diff).toContain("+four");
      expect(text(await call("git_show", { ref: "story:DIPO-1" }))).toContain(
        "- .env.local (secret path: content not shown) (M)",
      );
    });
  });

  it("keeps git_diff within 40 files and 8,000 characters", async () => {
    await withGitTools(async ({ call, repo, main }) => {
      const { writeFileSync, mkdirSync } = await import("node:fs");
      mkdirSync(join(repo.dir, "many"));
      for (let n = 0; n < CHAT_DIFF_FILES + 10; n += 1) {
        writeFileSync(
          join(repo.dir, "many", `f${String(n).padStart(2, "0")}.txt`),
          `${"x".repeat(400)}\n`,
        );
      }
      const many = await repo.commitAll("many files");
      await repo.git("push", "--quiet", "origin", "HEAD:refs/heads/many");
      await repo.git("fetch", "--quiet", "origin");
      const diff = text(await call("git_diff", { base: main, head: many }));
      expect(diff).toContain("50 changed files");
      expect(diff).toContain("[cut: 10 more files]");
      expect(diff.split("\n").filter((line) => line.startsWith("- many/"))).toHaveLength(
        CHAT_DIFF_FILES,
      );
      expect(diff.length).toBeLessThanOrEqual(CHAT_RESULT_MAX_CHARS);
    });
  });
});

describe("the base-copy line of the facts (0025)", () => {
  it("is built by code from the two shas and the base's age", () => {
    const base = { sha: "a".repeat(40), time: Date.parse("2026-12-07T08:00:00Z") };
    expect(baseCopyLine(base, "b".repeat(40), Date.parse("2026-12-07T08:30:00Z"))).toBe(
      "base is aaaaaaaa (30m), your copy is bbbbbbbb",
    );
    expect(baseCopyLine(base, "b".repeat(40), Date.parse("2026-12-07T13:00:00Z"))).toContain(
      "(5h)",
    );
    expect(baseCopyLine(base, "b".repeat(40), Date.parse("2026-12-10T08:00:00Z"))).toContain(
      "(3d)",
    );
  });

  it("is in the facts of a place, after the first line, when the session has one", async () => {
    await withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const line = baseCopyLine({ sha: "a".repeat(40), time: 0 }, "b".repeat(40), 60_000);
        const facts = chatFacts(office, { room: "queue" }, { now: 0, baseLine: line }) ?? "";
        const lines = facts.split("\n");
        expect(lines[2]).toBe("base is aaaaaaaa (1m), your copy is bbbbbbbb");
        expect(chatFacts(office, { room: "queue" }, { now: 0 })).not.toContain("your copy is");
      } finally {
        t.state.close();
      }
    });
  });
});
