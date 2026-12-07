// The `desk`, `queue` and `office` tools of the chat and the record of each call (DIPO-582, 0025):
// each returns the facts its room shows with a first line and its time, a list is cut at
// `CHAT_LIST_MAX` with its count, and every call is recorded on the run with its tool, input,
// size, time and outcome, the kinds of secret a scrub found, and never the result's text.

import { describe, expect, it } from "bun:test";

import { type DeskItem, type OfficeId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import { deriveOfficeSummary } from "../../src/overview/summary";
import { CHAT_LIST_MAX } from "../../src/run/chat-facts";
import {
  type ChatCallRecord,
  createChatTools,
  OFFICE_TOOL,
  CHAT_TOOLS,
} from "../../src/run/chat-tools";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { pass, task } from "../stories/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T582";

const item = (n: number, overrides: Partial<DeskItem> = {}): DeskItem =>
  ({
    kind: "parked",
    story: `TASK-${n}`,
    detail: `TASK-${n} waits for you`,
    since: "2026-12-05T10:00:00.000Z",
    blocks: [],
    actions: [],
    ...overrides,
  }) as DeskItem;

async function withTools(
  fn: (w: {
    t: TestState;
    owner: ProxyOwner;
    call: (name: string, input?: Record<string, unknown>) => Promise<McpCallOutcome>;
    records: ChatCallRecord[];
  }) => Promise<void>,
  desk: readonly DeskItem[] = [],
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      const records: ChatCallRecord[] = [];
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock: t.clock,
        desk: () => desk,
        summary: (handle, id) =>
          deriveOfficeSummary({ office: id, name: "", path: "" }, handle, { optIns: [], slots: 3 }),
        record: (call) => records.push(call),
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A582",
        kind: "planning",
        thread: THREAD,
      };
      pass(t, office, [
        task("TASK-1", { title: "First", status: "Ready" }),
        task("TASK-2", { title: "Second", status: "Ready", waitingOn: ["TASK-1"] }),
      ]);
      await fn({ t, owner, call: (name, input = {}) => tools.call(owner, name, input), records });
    } finally {
      t.state.close();
    }
  });
}

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

describe("the desk, queue and office tools (0025)", () => {
  it("are on the planning kind's list of dipo's tools", () => {
    expect(PLANNING_DIPO_TOOLS).toEqual(CHAT_TOOLS.map((tool) => `mcp__dipo__${tool.name}`));
<<<<<<< e39501e452ad79b2f49fc2e6c120f38536463c0c
    expect(CHAT_TOOLS.map((tool) => tool.name)).toEqual([
=======
    expect(CHAT_TOOLS.map((tool) => tool.name).slice(0, 4)).toEqual([
>>>>>>> 3cf1edf966af6015d8581c0903b4cccad71b58fc
      "story",
      "desk",
      "queue",
      "office",
<<<<<<< e39501e452ad79b2f49fc2e6c120f38536463c0c
      "pr",
      "ci_log",
=======
>>>>>>> 3cf1edf966af6015d8581c0903b4cccad71b58fc
    ]);
  });

  it("desk returns the items with their reason, blocks and actions, a first line and its time", () =>
    withTools(
      async (w) => {
        const out = text(await w.call("desk"));
        const lines = out.split("\n");
        expect(lines[0]).toBe(`desk as of ${new Date(w.t.clock.now()).toISOString()}`);
        expect(out).toContain("items: 1");
        expect(out).toContain("- parked TASK-1: TASK-1 waits for you; blocks TASK-2");
        expect(out).toContain("offers dipo resume TASK-1");
      },
      [
        item(1, {
          blocks: ["TASK-2" as never],
          actions: [{ command: "story.resume", cli: "dipo resume TASK-1" } as never],
        }),
      ],
    ));

  it("desk says nothing waits for an empty desk, and cuts a long one with its count", async () => {
    await withTools(async (w) => {
      expect(text(await w.call("desk"))).toContain("Nothing waits on the maintainer.");
    });
    const many = Array.from({ length: CHAT_LIST_MAX + 5 }, (_, n) => item(n + 1));
    await withTools(async (w) => {
      const out = text(await w.call("desk"));
      expect(out).toContain(`items: ${CHAT_LIST_MAX + 5}`);
      expect(out).toContain("[cut: 5 more items]");
    }, many);
  });

  it("queue returns the Ready and waiting stories with their counts and chains", () =>
    withTools(async (w) => {
      const out = text(await w.call("queue"));
      expect(out.split("\n")[0]).toBe(`queue as of ${new Date(w.t.clock.now()).toISOString()}`);
      expect(out).toContain("Ready (2):");
      expect(out).toContain("- TASK-1: First (Ready)");
      expect(out).toContain("- TASK-2: Second (Ready), waits on TASK-1");
      expect(out).toContain("waiting (1):");
      expect(out).toContain("TASK-2");
      expect(out).toContain("waits on TASK-1");
    }));

  it("office returns the slots, the stories and what waits, with a first line and its time", () =>
    withTools(async (w) => {
      const out = text(await w.call("office"));
      expect(out.split("\n")[0]).toBe(`office as of ${new Date(w.t.clock.now()).toISOString()}`);
      expect(out).toContain("run slots: 0 used, 3 free of 3");
      expect(out).toContain("open questions (0):");
    }));

  it("office says its counts cannot be read when the engine gives no summary", () =>
    withTools(async (w) => {
      const read = w.t.state.readOffice(w.owner.office as OfficeId);
      const answered = await OFFICE_TOOL.run({ office: read, now: w.t.clock.now() }, {});
      expect(answered.lines[0]).toBe("the office's counts cannot be read now");
      expect(answered.lines).toContain("open questions (0):");
    }));
});

describe("the record of each call (0025)", () => {
  it("holds the tool, input, size, time and outcome of a result, and never its text", () =>
    withTools(async (w) => {
      const out = text(await w.call("story", { story: "TASK-1" }));
      expect(w.records).toHaveLength(1);
      const [record] = w.records;
      expect(record).toMatchObject({
        run: THREAD,
        thread: THREAD,
        tool: "story",
        input: 'story: "TASK-1"',
        size: out.length,
        outcome: "ok",
        kinds: [],
      });
      expect(JSON.stringify(record)).not.toContain("Ready gate");
    }));

  it("records a refused call with its reason, and a tool error as an error", () =>
    withTools(async (w) => {
      await w.call("desk", { office: "other" });
      await w.call("nothing");
      expect(w.records.map((r) => [r.tool, r.outcome, r.error])).toEqual([
        ["desk", "refused", 'unknown input "office"'],
        ["nothing", "refused", "unknown tool"],
      ]);
      expect(w.records.every((r) => r.size === 0 && r.input === "")).toBe(true);
    }));

  it("records the kinds of secret a scrub found, without the secret", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const key = ["AK", "IA", "ABCDEFGHIJKLMNOP"].join("");
        pass(t, office, [task("TASK-1", { title: `leaks ${key}` })]);
        const records: ChatCallRecord[] = [];
        const tools = createChatTools({
          read: (id: OfficeId) => t.state.readOffice(id),
          clock: t.clock,
          record: (call) => records.push(call),
        });
        const owner: ProxyOwner = {
          office: office.officeId,
          run: THREAD,
          agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A582",
          kind: "planning",
          thread: THREAD,
        };
        await tools.call(owner, "story", { story: "TASK-1" });
        expect(records[0]?.kinds).toContain("an AWS access key");
        expect(JSON.stringify(records)).not.toContain(key);
      } finally {
        t.state.close();
      }
    }));

  it("a failure to record never fails the call", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const tools = createChatTools({
          read: (id: OfficeId) => t.state.readOffice(id),
          clock: t.clock,
          record: () => {
            throw new Error("disk full");
          },
        });
        const owner: ProxyOwner = {
          office: office.officeId,
          run: THREAD,
          agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A582",
          kind: "planning",
          thread: THREAD,
        };
        expect((await tools.call(owner, "queue", {})).kind).toBe("result");
      } finally {
        t.state.close();
      }
    }));
});
