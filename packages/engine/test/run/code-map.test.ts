// The code map the chat queries (0027, DIPO-592): built in memory from git objects at the base
// commit, a card per non-test source file with its package, purpose, ADRs and exports, importers
// through relative and package paths, barrels and `as` aliases, kept while the base sha is the same,
// and the tools `code_map` and `code_symbol` with 0025's sizes.

import { describe, expect, it } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { withBareRemote } from "@dipsaus-orchestrator/testkit";

import { clockSleep, createObjectReader, type GitObjectReader, spawnGitExec } from "../../src/git";
import { systemClock } from "../../src/platform/clock";
import { systemSpawn } from "../../src/platform/process";
import { buildCodeMap, buildMap, CodeMapCache, purposeOf } from "../../src/run/code-map";
import {
  CHAT_RESULT_MAX_CHARS,
  CHAT_TOOLS,
  CODE_MAP_TOOL,
  CODE_SYMBOL_TOOL,
  emit,
  type ReadContext,
} from "../../src/run/chat-tools";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { officeGit, pushFromElsewhere } from "../git/helpers";

const FIXTURE: Readonly<Record<string, string>> = {
  "docs/decisions/0024-office-chat.md": "# 0024 Office chat\n\nStatus: accepted.\n",
  "docs/decisions/0025-chat-dipo-tools.md": "# 0025 The chat reaches dipo's state\n",
  "packages/alpha/src/index.ts": [
    "// The alpha package's entry: it passes on the core and the extras (0024).",
    'export { widget, gadget as tool, type Shape } from "./core";',
    'export * from "./extra";',
    "",
  ].join("\n"),
  "packages/alpha/src/core.ts": [
    "// Core things of alpha (0024, 0025, DIPO-1): the widget and the gadget. A second sentence.",
    "export function widget(): number {",
    "  return 1;",
    "}",
    "export const gadget = 2;",
    "export type Shape = { readonly side: number };",
    "",
  ].join("\n"),
  "packages/alpha/src/extra.ts": [
    "/** Extra names. */",
    "export const extraOne = 1;",
    "export interface Extra {}",
    "",
  ].join("\n"),
  "packages/beta/src/use.ts": [
    "// Uses alpha.",
    'import { widget, tool as t, type Shape } from "@dipsaus-orchestrator/alpha";',
    "import {",
    "  extraOne,",
    '} from "../../alpha/src/extra";',
    "export const used = [widget, t, extraOne];",
    "export type Shapes = Shape[];",
    "",
  ].join("\n"),
  "packages/beta/src/barrel.ts": [
    "// Passes gadget on under another name.",
    'import { gadget } from "@dipsaus-orchestrator/alpha/core";',
    "export { gadget as renamed };",
    "",
  ].join("\n"),
  "packages/beta/src/user.ts": [
    "// Uses the renamed gadget and a namespace.",
    'import { renamed } from "./barrel";',
    'import * as core from "@dipsaus-orchestrator/alpha/core";',
    "export const user = [renamed, core];",
    "",
  ].join("\n"),
  "packages/beta/src/use.test.ts": "// A test.\nexport const fromTest = 1;\n",
  "packages/beta/test/helper.ts": "// A test helper.\nexport const helper = 1;\n",
  "packages/beta/src/unused.ts": "export const lonely = 1;\n",
};

interface Fixture {
  readonly reader: GitObjectReader;
  readonly sha: string;
  /** Pushes a commit to the remote and fetches it: the base moves. */
  readonly moveBase: () => Promise<string>;
}

async function withFixture(
  files: Readonly<Record<string, string>>,
  fn: (fixture: Fixture) => Promise<void>,
): Promise<void> {
  await withBareRemote(async (repo) => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo.dir, name)), { recursive: true });
      writeFileSync(join(repo.dir, name), text);
    }
    const sha = await repo.commitAll("fixture");
    await repo.git("push", "--quiet", "origin", "main");
    const office = officeGit(repo);
    expect((await office.fetch()).ok).toBe(true);
    await fn({
      reader: office.objects(),
      sha,
      moveBase: async () => {
        const next = await pushFromElsewhere(repo, "moved.txt");
        expect((await office.fetch()).ok).toBe(true);
        return next;
      },
    });
  });
}

/** The context of a handler over a map built from memory. */
function contextOf(map: ReturnType<typeof buildMap>, time = 0, now = 3 * 3_600_000): ReadContext {
  return { now, codeMap: async () => ({ map, time }) } as unknown as ReadContext;
}

const texts = (entries: Record<string, string>): Map<string, string> =>
  new Map(Object.entries(entries));

describe("the code map's build from git objects (0027)", () => {
  it("has a card per non-test source file and importers through relative and package paths, barrels and aliases", async () => {
    await withFixture(FIXTURE, async ({ reader, sha }) => {
      const map = await buildCodeMap(reader, sha);
      expect(map.cards.map((card) => card.path)).toEqual([
        "packages/alpha/src/core.ts",
        "packages/alpha/src/extra.ts",
        "packages/alpha/src/index.ts",
        "packages/beta/src/barrel.ts",
        "packages/beta/src/unused.ts",
        "packages/beta/src/use.ts",
        "packages/beta/src/user.ts",
      ]);
      const core = map.cards.find((card) => card.path === "packages/alpha/src/core.ts");
      expect(core).toEqual({
        path: "packages/alpha/src/core.ts",
        package: "alpha",
        purpose: "Core things of alpha (0024, 0025, DIPO-1): the widget and the gadget.",
        adrs: [
          { number: "0024", title: "Office chat" },
          { number: "0025", title: "The chat reaches dipo's state" },
        ],
        exports: ["widget", "gadget", "Shape"],
      });
      // The barrel lists what it passes on, under its own names.
      expect(map.cards.find((card) => card.path.endsWith("alpha/src/index.ts"))?.exports).toEqual([
        "widget",
        "tool",
        "Shape",
        "extraOne",
        "Extra",
      ]);
      expect(map.packages).toEqual([
        {
          name: "alpha",
          files: 3,
          role: "The alpha package's entry: it passes on the core and the extras (0024).",
        },
        { name: "beta", files: 4, role: "" },
      ]);

      const widget = map.byName.get("widget")?.[0];
      expect(widget).toMatchObject({
        path: "packages/alpha/src/core.ts",
        line: 2,
        kind: "function",
      });
      expect(widget?.importers).toEqual([
        { path: "packages/beta/src/use.ts", line: 2, as: "widget" },
      ]);
      // An `as` alias of a barrel is found by either name and counts for the defining name.
      expect(map.byName.get("tool")).toEqual(map.byName.get("gadget"));
      const gadget = map.byName.get("gadget")?.[0];
      expect(gadget?.exposures).toEqual([
        { path: "packages/alpha/src/index.ts", as: "tool", line: 2 },
        { path: "packages/beta/src/barrel.ts", as: "renamed", line: 3 },
      ]);
      expect(map.byName.get("renamed")?.[0]).toBe(gadget);
      expect(gadget?.importers).toEqual([
        { path: "packages/beta/src/barrel.ts", line: 2, as: "gadget" },
        { path: "packages/beta/src/use.ts", line: 2, as: "tool" },
        { path: "packages/beta/src/user.ts", line: 2, as: "renamed" },
      ]);
      // `export *` is followed, a multi-line import and a `type` form are read.
      expect(map.byName.get("extraOne")?.[0]?.importers.map((item) => item.path)).toEqual([
        "packages/beta/src/use.ts",
      ]);
      expect(map.byName.get("Shape")?.[0]?.importers).toHaveLength(1);
      // Tests and a test directory are no cards, a name nobody imports has no importer.
      expect(map.byName.has("fromTest")).toBe(false);
      expect(map.byName.has("helper")).toBe(false);
      expect(map.byName.get("lonely")?.[0]?.importers).toEqual([]);
    });
  });

  it("reads a file's first comment as its purpose", () => {
    expect(purposeOf("#!/usr/bin/env bun\n// One. Two.\n")).toBe("One.");
    expect(purposeOf("/**\n * A block: and more.\n */\nexport const a = 1;\n")).toBe(
      "A block: and more.",
    );
    expect(purposeOf("export const a = 1;\n")).toBe("");
    expect(purposeOf(`// ${"word ".repeat(60)}\n`).length).toBeLessThanOrEqual(140);
  });
});

describe("the code map on this repository's tree (0027)", () => {
  it("code_symbol HARDENED_CONFIG finds HARDENED_GIT_CONFIG in hardened.ts and counts the alias's importers", async () => {
    const reader = createObjectReader({
      runner: { exec: spawnGitExec(systemSpawn), env: process.env, sleep: clockSleep(systemClock) },
      commonDir: join(import.meta.dir, "../../../../.git"),
      remote: "origin",
      base: () => undefined,
      fetchedAt: () => null,
    });
    const sha = (await Bun.$`git rev-parse HEAD`.cwd(import.meta.dir).text()).trim();
    const map = await buildCodeMap(reader, sha);
    const alias = map.byName.get("HARDENED_CONFIG") ?? [];
    expect(alias).toHaveLength(1);
    expect(alias).toEqual(map.byName.get("HARDENED_GIT_CONFIG") ?? []);
    expect(alias[0]?.path).toBe("packages/contract/src/git-hardening.ts");
    expect(alias[0]?.exposures.map((item) => `${item.path} as ${item.as}`)).toEqual([
      "packages/engine/src/git/hardened.ts as HARDENED_CONFIG",
      "packages/engine/src/git/index.ts as HARDENED_CONFIG",
    ]);
    expect(alias[0]?.importers.map((item) => item.path)).toEqual([
      "packages/engine/src/git/hardened.ts",
    ]);
    const now = 1_800_000_000_000;
    const asked = emit(
      await CODE_SYMBOL_TOOL.run(contextOf(map, now / 1000, now), { name: "HARDENED_CONFIG" }),
    );
    expect(asked.text).toContain(
      "also exported: as HARDENED_CONFIG in packages/engine/src/git/hardened.ts:",
    );
    expect(asked.text).toContain("importers: 1");
    const named = emit(await CODE_SYMBOL_TOOL.run(contextOf(map), { name: "HARDENED_GIT_CONFIG" }));
    expect(named.text).toContain("as HARDENED_CONFIG in packages/engine/src/git/index.ts:");
    // The tools and the planning kind's list name the two tools.
    for (const tool of ["code_map", "code_symbol"]) {
      expect(CHAT_TOOLS.map((item) => item.name)).toContain(tool);
      expect(PLANNING_DIPO_TOOLS).toContain(`mcp__dipo__${tool}`);
    }
  });
});

describe("the code map is rebuilt only when the base sha changes (0027)", () => {
  it("builds once for a base commit and again after the base moved", async () => {
    await withFixture(FIXTURE, async ({ reader, sha, moveBase }) => {
      let builds = 0;
      const counting = {
        base: () => reader.base(),
        log: (...args: Parameters<GitObjectReader["log"]>) => reader.log(...args),
        blobs: (...args: Parameters<GitObjectReader["blobs"]>) => reader.blobs(...args),
        files: (...args: Parameters<GitObjectReader["files"]>) => {
          builds += 1;
          return reader.files(...args);
        },
      } as unknown as GitObjectReader;
      const cache = new CodeMapCache();
      const first = await cache.get("office", counting);
      const again = await cache.get("office", counting);
      expect(first?.map.sha).toBe(sha);
      expect(again).toBe(first ?? null);
      expect(builds).toBe(1);
      const moved = await moveBase();
      const next = await cache.get("office", counting);
      expect(next?.map.sha).toBe(moved);
      expect(builds).toBe(2);
      // Another office's map is its own.
      await cache.get("other", counting);
      expect(builds).toBe(3);
    });
  });
});

/** A map of `count` files in package `bulk`, each with the exports `many` names. */
function bulk(count: number, many = 1) {
  const sources: Record<string, string> = {
    "docs/decisions/0024-office-chat.md": "# 0024 Office chat\n",
  };
  const files: Record<string, string> = {};
  for (let n = 1; n <= count; n += 1) {
    const id = String(n).padStart(2, "0");
    files[`packages/bulk/src/f${id}.ts`] = [
      `// File ${id} does one thing (0024). More.`,
      ...Array.from({ length: many }, (_, k) => `export const n${id}x${k} = ${k};`),
      "",
    ].join("\n");
  }
  return buildMap("abcdef0123456789abcdef0123456789abcdef01", texts(files), texts(sources));
}

describe("the code_map and code_symbol results (0025, 0027)", () => {
  it("lists the packages under an as of line with the sha and the age", async () => {
    const out = emit(await CODE_MAP_TOOL.run(contextOf(bulk(2), 0, 3 * 3_600_000), {}));
    expect(out.text.split("\n")[0]).toBe("as of abcdef01 (3h)");
    expect(out.text).toContain("packages: 1");
    expect(out.text).toContain("- bulk: 2 files\n");
  });

  it("cuts a list of cards at 30 with [cut: N more cards] and shows exports only for a few files", async () => {
    const map = bulk(35, 15);
    const out = emit(await CODE_MAP_TOOL.run(contextOf(map), { package: "bulk" }));
    expect(out.text.split("\n")[0]).toMatch(/^as of abcdef01 \(/);
    expect(out.text).toContain("files: 35");
    expect(out.text).toContain("[cut: 5 more cards]");
    expect(out.text).toContain("5 more match: narrow with a package or a path.");
    expect(out.text).toContain(
      "- packages/bulk/src/f30.ts: File 30 does one thing (0024) (follows 0024 Office chat)",
    );
    expect(out.text).not.toContain("f31.ts");
    expect(out.text.length).toBeLessThanOrEqual(CHAT_RESULT_MAX_CHARS);
    const few = emit(await CODE_MAP_TOOL.run(contextOf(map), { path: "packages/bulk/src/f01" }));
    expect(few.text).toContain(
      "(follows 0024 Office chat) exports: n01x0, n01x1, n01x2, n01x3, n01x4, n01x5, n01x6, n01x7, n01x8, n01x9, n01x10, n01x11 +3",
    );
  });

  it("asks for a narrower package or path when a query matches more than 30 files, and finds by name", async () => {
    const map = bulk(40);
    const out = emit(await CODE_MAP_TOOL.run(contextOf(map), { query: "nothing-like-it" }));
    expect(out.text).toContain("no file matches");
    const word = emit(await CODE_MAP_TOOL.run(contextOf(map), { query: "BULK" }));
    expect(word.text).toContain("files: 40");
    expect(word.text).toContain("[cut: 10 more cards]");
    expect(word.text).toContain("narrow with a package or a path");
    const byName = emit(await CODE_MAP_TOOL.run(contextOf(map), { query: "n07x0" }));
    expect(byName.text).toContain("files: 1");
    expect(byName.text).toContain("packages/bulk/src/f07.ts");
  });

  it("lists importers, never callers, cuts them at 30 and says when no named importer is found", async () => {
    const files: Record<string, string> = {
      "packages/lib/src/core.ts":
        "// The core.\nexport const shared = 1;\nexport const alone = 2;\n",
    };
    for (let n = 1; n <= 33; n += 1) {
      files[`packages/app/src/u${String(n).padStart(2, "0")}.ts`] =
        'import { shared } from "@dipsaus-orchestrator/lib/core";\nexport const x = shared;\n';
    }
    const map = buildMap("abcdef0123456789abcdef0123456789abcdef01", texts(files), texts({}));
    const shared = emit(await CODE_SYMBOL_TOOL.run(contextOf(map), { name: "shared" }));
    expect(shared.text.split("\n")[0]).toMatch(/^as of abcdef01 \(/);
    expect(shared.text).toContain("shared: const in packages/lib/src/core.ts:2");
    expect(shared.text).toContain("importers: 33");
    expect(shared.text).toContain("- packages/app/src/u30.ts:1");
    expect(shared.text).not.toContain("u31.ts");
    expect(shared.text).toContain("[cut: 3 more importers]");
    expect(shared.text).not.toContain("callers");
    const alone = emit(await CODE_SYMBOL_TOOL.run(contextOf(map), { name: "alone" }));
    expect(alone.text).toContain("importers: 0");
    expect(alone.text).toContain("no named importer found");
    const none = emit(await CODE_SYMBOL_TOOL.run(contextOf(map), { name: "isSecretPath" }));
    expect(none.text).toContain("no exported name isSecretPath in the map");
  });

  it("tells two definitions of one name apart by path", async () => {
    const files = {
      "packages/a/src/x.ts": "// A.\nexport const same = 1;\n",
      "packages/b/src/y.ts": "// B.\nexport const same = 2;\n",
    };
    const map = buildMap("abcdef0123456789abcdef0123456789abcdef01", texts(files), texts({}));
    const both = emit(await CODE_SYMBOL_TOOL.run(contextOf(map), { name: "same" }));
    expect(both.text).toContain("packages/a/src/x.ts:2");
    expect(both.text).toContain("packages/b/src/y.ts:2");
    const one = emit(
      await CODE_SYMBOL_TOOL.run(contextOf(map), { name: "same", path: "packages/b" }),
    );
    expect(one.text).not.toContain("packages/a/src/x.ts");
  });

  it("says the map cannot be built when the office has no git", async () => {
    const out = emit(await CODE_MAP_TOOL.run({ now: 0 } as unknown as ReadContext, {}));
    expect(out.text).toContain("the code map cannot be built now");
  });
});
