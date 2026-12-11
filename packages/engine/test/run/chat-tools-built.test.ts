// The `code_built` tool of the chat (DIPO-593, 0027): which story built a file or a name, read from
// git's history on the base through the object reader: by story (commits and files), by path (the
// story of each squash subject) and by name (`git log -S` limited to one path); a name needs a path,
// a path is checked, a secret path's content is not shown, a result keeps 30 commits and 8,000
// characters, and a read past 5 seconds returns `timed out`.

import { describe, expect, it } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type OfficeId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import { CHAT_CALL_TIMEOUT_MS, CHAT_TOOLS, createChatTools } from "../../src/run/chat-tools";
import type { GitObjectReader } from "../../src/git";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState } from "../commands/helpers";
import { officeGit } from "../git/helpers";
import { withScratch, type Scratch } from "../git/scratch";
import { pass, task } from "../stories/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T593";

type Call = (name: string, input?: Record<string, unknown>) => Promise<McpCallOutcome>;

interface World extends Scratch {
  readonly call: Call;
  /** Commits `file` with `text` on main, pushes it and refetches. */
  readonly commit: (file: string, text: string, subject: string) => Promise<void>;
  readonly advance: (ms: number) => void;
  readonly reader: GitObjectReader;
  readonly slow: (reader: GitObjectReader) => void;
}

async function withBuilt(fn: (w: World) => Promise<void>): Promise<void> {
  await withScratch(async (scratch) => {
    await withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [task("DIPO-1", { status: "Ready" }), task("DIPO-2", { status: "Ready" })]);
        await scratch.repo.git("pull", "--quiet", "--ff-only", "origin", "main");
        const objects = officeGit(scratch.repo);
        let reader: GitObjectReader = objects.objects();
        const tools = createChatTools({
          read: (id: OfficeId) => t.state.readOffice(id),
          clock: t.clock,
          git: () => reader,
        });
        const owner: ProxyOwner = {
          office: office.officeId,
          run: THREAD,
          agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A593",
          kind: "planning",
          thread: THREAD,
        };
        let calls = 0;
        await objects.fetch();
        await fn({
          ...scratch,
          call: (name, input = {}) => {
            calls += 1;
            return tools.call({ ...owner, run: `${THREAD}${calls}` }, name, input);
          },
          commit: async (file, text, subject) => {
            const at = join(scratch.repo.dir, file);
            mkdirSync(join(at, ".."), { recursive: true });
            writeFileSync(at, text);
            await scratch.repo.commitAll(subject);
            await scratch.repo.git("push", "--quiet", "origin", "main");
            await objects.fetch();
          },
          reader,
          advance: (ms) => t.clock.advance(ms),
          slow: (next) => {
            reader = next;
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

describe("code_built tells which story built something (0027)", () => {
  it("is on the planning kind's list with a strict schema", () => {
    expect(CHAT_TOOLS.map((tool) => tool.name)).toContain("code_built");
    expect(PLANNING_DIPO_TOOLS).toContain("mcp__dipo__code_built");
    expect(PLANNING_DIPO_TOOLS).toEqual(CHAT_TOOLS.map((tool) => `mcp__dipo__${tool.name}`));
  });

  it("lists a story's commits with their files, by path shows each story, by name finds the commit", async () => {
    await withBuilt(async ({ call, commit }) => {
      await commit("src/one.ts", "export function alpha() {}\n", "feat(DIPO-1): add alpha (#901)");
      await commit(
        "src/one.ts",
        "export function alpha() {}\nexport const beta = 1;\n",
        "fix(DIPO-2): add beta (#902)",
      );
      await commit("src/two.ts", "export {};\n", "chore(main): tidy (#903)");
      await commit(".env.local", "X=1\n", "feat(DIPO-1): env (#904)");

      const story = text(await call("code_built", { story: "DIPO-1" }));
      expect(story.split("\n")[0]).toMatch(/^as of [0-9a-f]{8} \(/);
      expect(story).toContain("commits naming (DIPO-1): 2");
      expect(story).toContain("#901 DIPO-1 feat(DIPO-1): add alpha (#901)");
      expect(story).toContain("A src/one.ts");
      expect(story).not.toContain("DIPO-2 fix");
      expect(story).toContain(".env.local (secret path: content not shown)");

      const byPath = text(await call("code_built", { path: "src/one.ts" }));
      expect(byPath).toContain("#901 DIPO-1 feat(DIPO-1)");
      expect(byPath).toContain("#902 DIPO-2 fix(DIPO-2)");
      const chore = text(await call("code_built", { path: "src/two.ts" }));
      expect(chore).toMatch(/[0-9a-f]{8} #903 chore\(main\): tidy/);
      expect(chore).not.toMatch(/#903 \S+-\d+ /);

      const byName = text(await call("code_built", { name: "beta", path: "src/one.ts" }));
      expect(byName).toContain("#902 DIPO-2");
      expect(byName).not.toContain("#901");
    });
  });

  it("refuses a name without a path, a bad path, an unknown story and a secret path's search", async () => {
    await withBuilt(async ({ call }) => {
      expect(text(await call("code_built", { name: "alpha" }))).toContain(
        "refused: a name needs a path",
      );
      for (const path of ["../x", "-x", "a/../b"]) {
        const outcome = await call("code_built", { path });
        expect(outcome.kind).toBe("bad-input");
      }
      expect(text(await call("code_built", { story: "DIPO-77" }))).toContain("no such story");
      expect(text(await call("code_built", {}))).toContain("give a story");
      expect(text(await call("code_built", { name: "NOT", path: ".env.local" }))).toContain(
        "secret path: not searched",
      );
    });
  });

  it("keeps 30 commits with a stated cut, and 8,000 characters", async () => {
    await withBuilt(async ({ call, commit }) => {
      for (let n = 0; n < 33; n += 1) {
        await commit(
          "src/many.ts",
          `export const n = ${n};\n`,
          `feat(DIPO-1): step ${n} (#${1000 + n})`,
        );
      }
      const out = text(await call("code_built", { path: "src/many.ts" }));
      expect(out).toContain("[cut: 3 more commits]");
      expect(out.length).toBeLessThanOrEqual(8000);
      for (let n = 0; n < 30; n += 1) {
        await commit(
          "src/long.ts",
          `export const n = ${n};\n`,
          `feat(DIPO-1): step ${n} ${"x".repeat(400)} (#${2000 + n})`,
        );
      }
      const long = text(await call("code_built", { path: "src/long.ts" }));
      expect(long).toContain("[cut:");
      expect(long.length).toBeLessThanOrEqual(8000);
      const story = text(await call("code_built", { story: "DIPO-1" }));
      expect(story).toContain("[cut:");
      expect(story.length).toBeLessThanOrEqual(8000);
    });
  });

  it("returns timed out for a read past 5 seconds", async () => {
    await withBuilt(async ({ call, advance, reader, slow }) => {
      slow({
        ...reader,
        base: reader.base.bind(reader),
        log: reader.log.bind(reader),
        byName: () => new Promise(() => {}),
      } as GitObjectReader);
      const pending = call("code_built", { name: "alpha", path: "src/one.ts" });
      await Bun.sleep(50);
      advance(CHAT_CALL_TIMEOUT_MS);
      expect(await pending).toEqual({ kind: "result", text: "timed out", isError: true });
    });
  });
});
