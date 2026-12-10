// The `memory` tool of the chat (DIPO-601, 0028, 0025): rules, watch or all, each entry with its
// mark; the watch list filtered by state; the result cut and scrubbed by `emit`; the tool on the
// planning kind's exact list, which the plan check compares.

import { describe, expect, it } from "bun:test";

import type { OfficeId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import type { OfficeHandle } from "../../src/db/office";
import { addWatch, seeWatch } from "../../src/records/ideas";
import { CHAT_RESULT_MAX_CHARS, CHAT_TOOLS, createChatTools } from "../../src/run/chat-tools";
import { MEMORY_FILE } from "../../src/roles/memory";
import { memoryView } from "../../src/views/memory";
import { initToolsProblem, PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState } from "../commands/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T601";
const DAY = 86_400_000;
const GITHUB = `ghp_${"a1B2".repeat(9)}`;

const FILE = [
  "- The code wins over a stale mock. (2026-12-01) [docs/gone.md]",
  `- Never paste ${GITHUB} anywhere. (2026-12-02)`,
].join("\n");

async function withMemory(
  fn: (call: (input?: Record<string, unknown>) => Promise<McpCallOutcome>) => Promise<void>,
  file: string = FILE,
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      const now = t.clock.now();
      office.immediate(() => {
        addWatch(office, {
          title: "old gap",
          evidence: "src/a.ts:1 x",
          thread: null,
          at: now - 90 * DAY,
        });
        const added = addWatch(office, {
          title: "new gap",
          evidence: "src/b.ts:2 y",
          thread: null,
          at: now - 2 * DAY,
        });
        if (added.added) seeWatch(office, added.id, now - DAY);
      });
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock: t.clock,
        memory: (_id, handle: OfficeHandle, at) =>
          memoryView(
            handle,
            { files: new Map([[MEMORY_FILE, file]]), present: new Set() },
            { ruleDays: 180, watchDays: 60 },
            at,
          ),
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A601",
        kind: "planning",
        thread: THREAD,
      };
      await fn((input = {}) => tools.call(owner, "memory", input));
    } finally {
      t.state.close();
    }
  });
}

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

describe("the memory tool (0028)", () => {
  it("is on the planning kind's list, and the plan check compares the longer list", () => {
    expect(CHAT_TOOLS.map((tool) => tool.name)).toContain("memory");
    expect(PLANNING_DIPO_TOOLS).toContain("mcp__dipo__memory");
    expect(PLANNING_DIPO_TOOLS).toEqual(CHAT_TOOLS.map((tool) => `mcp__dipo__${tool.name}`));
    const without = PLANNING_DIPO_TOOLS.filter((tool) => tool !== "mcp__dipo__memory");
    expect(
      initToolsProblem("planning", without, [{ name: "dipo", status: "connected" }]),
    ).toContain("memory");
    expect(
      initToolsProblem("planning", PLANNING_DIPO_TOOLS, [{ name: "dipo", status: "connected" }]),
    ).toBeNull();
  });

  it("returns rules and the watch list with their marks for all, the default", () =>
    withMemory(async (call) => {
      const out = text(await call());
      const lines = out.split("\n");
      expect(lines[0]).toStartWith("memory all as of ");
      expect(out).toContain("rules: 2, marked check need a second look");
      expect(out).toContain(
        "- The code wins over a stale mock. (2026-12-01) [docs/gone.md] -- check: docs/gone.md is not on the base",
      );
      expect(out).toContain("watch list: 2");
      expect(out).toMatch(/- [0-9a-f]{12} new gap -- src\/b.ts:2 y \[seen 2 times, 2 days old\]/);
      expect(out).toMatch(/old gap -- src\/a.ts:1 x \[seen 1 time, 90 days old, stale\]/);
    }));

  it("returns only the rules or only the watch list, and filters the watch list by state", () =>
    withMemory(async (call) => {
      const rules = text(await call({ kind: "rules" }));
      expect(rules).toContain("rules: 2");
      expect(rules).not.toContain("watch list");
      const watch = text(await call({ kind: "watch" }));
      expect(watch).toContain("watch list: 2");
      expect(watch).not.toContain("rules:");
      const stale = text(await call({ kind: "watch", state: "stale" }));
      expect(stale).toContain("watch list: 1");
      expect(stale).toContain("old gap");
      expect(stale).not.toContain("new gap");
      const none = text(await call({ kind: "watch", state: "filed" }));
      expect(none).toContain("watch list: 0\nnone");
    }));

  it("refuses an input outside its strict schema", () =>
    withMemory(async (call) => {
      expect((await call({ kind: "everything" })).kind).toBe("bad-input");
      expect((await call({ state: "dropped" })).kind).toBe("bad-input");
      expect((await call({ office: "office-b" })).kind).toBe("bad-input");
    }));

  it("scrubs a secret in a rule and cuts a long result at a line", () =>
    withMemory(
      async (call) => {
        const out = text(await call({ kind: "rules" }));
        expect(out).not.toContain(GITHUB);
        expect(out.length).toBeLessThanOrEqual(CHAT_RESULT_MAX_CHARS);
        expect(out).toMatch(/\[cut: \d+ more lines\]/);
        const small = text(await call({ kind: "watch" }));
        expect(small).not.toContain("[cut:");
      },
      [
        `- Never paste ${GITHUB} anywhere. (2026-12-02)`,
        ...Array.from(
          { length: 40 },
          (_, n) => `- ${`Rule ${n} `.repeat(30).slice(0, 239)}. (2026-12-01)`,
        ),
      ].join("\n"),
    ));
});
