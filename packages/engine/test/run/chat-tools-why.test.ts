// The `why`, `backlog_prs`, `drafts` and `retro` tools of the chat (DIPO-587, 0025): why prints the
// causes in the Desk's order with their sources, its verdict is the Desk's reason, a failed read is
// `unknown: <read> failed`, and each tool returns its facts with a first line and its time.

import { describe, expect, it } from "bun:test";

import { type DeskItem, type OfficeId, type StoryKey } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { liveEntries } from "../../src/backlog/lane/journal";
import { blockStories, insertPr, recordCheck } from "../../src/backlog/pr/records";
import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import type { OfficeHandle } from "../../src/db/office";
import { deriveOfficeSummary } from "../../src/overview/summary";
import { CHAT_LIST_MAX } from "../../src/run/chat-facts";
import { createChatTools } from "../../src/run/chat-tools";
import { WHY_LINES_MAX } from "../../src/views/why";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { keyOf, pass, task } from "../stories/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T587";
const DESK_REASON = "TASK-2 waits for TASK-1, which is not Done";
const FAILURE = {
  rule: "ready-decision" as const,
  task: "TASK-2",
  message: "no passing Ready decision covers this content",
};

interface World {
  readonly t: TestState;
  readonly office: OfficeHandle;
  readonly call: (name: string, input?: Record<string, unknown>) => Promise<McpCallOutcome>;
}

async function withWorld(
  fn: (w: World) => Promise<void>,
  desk: () => readonly DeskItem[] = () => [
    {
      kind: "MERGE",
      story: "TASK-2",
      detail: DESK_REASON,
      since: "2026-12-05T10:00:00.000Z",
      blocks: [],
      actions: [],
    } as unknown as DeskItem,
  ],
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock: t.clock,
        desk,
        journal: liveEntries,
        summary: (handle, id) =>
          deriveOfficeSummary({ office: id, name: "", path: "" }, handle, { optIns: [], slots: 3 }),
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A587",
        kind: "planning",
        thread: THREAD,
      };
      pass(t, office, [
        task("TASK-1", { title: "First", status: "Ready" }),
        task("TASK-2", { title: "Second", status: "Refined", waitingOn: ["TASK-1"] }),
      ]);
      await fn({ t, office, call: (name, input = {}) => tools.call(owner, name, input) });
    } finally {
      t.state.close();
    }
  });
}

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

/** A merged backlog PR 7 whose check failed on TASK-2's missing ready decision. */
function recordBlock(w: World): void {
  const key = keyOf(w.office, "TASK-2") as StoryKey;
  w.office.immediate(() => {
    insertPr(
      w.office,
      { number: 7, url: "https://github.com/o/r/pull/7", branch: "b", title: "t" },
      1,
    );
    recordCheck(
      w.office,
      7,
      { head: "h", base: "b", passed: false, failures: [{ ...FAILURE, key }], touched: [key] },
      2,
    );
    blockStories(w.office, 7, [{ key, failures: [{ ...FAILURE, key }] }], 3);
  });
}

describe("the why tool (0025)", () => {
  it("is on the planning kind's list with backlog_prs, drafts and retro", () => {
    for (const tool of ["why", "backlog_prs", "drafts", "retro"]) {
      expect(PLANNING_DIPO_TOOLS).toContain(`mcp__dipo__${tool}`);
    }
  });

  it("prints the block and the unfinished dependency as separate lines, and the Desk's reason", () =>
    withWorld(async (w) => {
      recordBlock(w);
      const out = text(await w.call("why", { story: "TASK-2" }));
      const lines = out.split("\n");
      expect(lines[0]).toBe(`why TASK-2 as of ${new Date(w.t.clock.now()).toISOString()}`);
      const verdict = lines.find((line) => line.startsWith("verdict:"));
      expect(verdict).toContain(`Desk reason (MERGE): ${DESK_REASON}`);
      const chain = lines.find((line) => line.startsWith("chain:"));
      expect(chain).toContain("waits on TASK-1 (Ready); the first not Done is TASK-1");
      expect(chain).toContain("source: the backlog mirror; as of ");
      const block = lines.find((line) => line.startsWith("backlog PR block:"));
      expect(block).toContain("PR #7");
      expect(block).toContain("ready-decision (TASK-2): no passing Ready decision covers");
      expect(block).toContain("source: the structural check's record");
      expect(block).not.toBe(chain);
      // The Desk's order: the verdict, the gate, the chain, then the block.
      const order = ["verdict:", "Ready gate:", "chain:", "backlog PR block:"].map((head) =>
        lines.findIndex((line) => line.startsWith(head)),
      );
      expect(order).toEqual([...order].toSorted((a, b) => a - b));
      expect(order.every((index) => index > 0)).toBe(true);
    }));

  it("skips the causes that do not apply", () =>
    withWorld(async (w) => {
      const out = text(await w.call("why", { story: "TASK-1" }));
      for (const head of ["chain:", "backlog PR block:", "lane journal:", "run:", "story PR:"]) {
        expect(out).not.toContain(`\n${head}`);
      }
      expect(out).toContain("\nrun slots: 0 used of 3");
      expect(text(await w.call("why", { story: "TASK-9" }))).toContain(
        "no such story in this office",
      );
    }));

  it("prints unknown for a read that fails and never guesses", () =>
    withWorld(
      async (w) => {
        const out = text(await w.call("why", { story: "TASK-2" }));
        expect(out).toContain("unknown: the desk failed");
        expect(out).toContain("chain: waits on TASK-1");
        expect(out).not.toContain("Desk reason");
      },
      () => {
        throw new Error("boom");
      },
    ));

  it("stays within 40 lines", () =>
    withWorld(async (w) => {
      const key = keyOf(w.office, "TASK-2") as StoryKey;
      w.office.immediate(() => {
        for (let n = 1; n <= 60; n += 1) {
          w.office.run(
            `insert into backlog_journal (office_id, op_id, key, subject, op_kind, target, state,
               created_at, updated_at)
             values ($office_id, $n, $key, 'TASK-2', 'edit', '{}', 'pending', 1, 1)`,
            { n, key },
          );
        }
      });
      const out = text(await w.call("why", { story: "TASK-2" }));
      expect(out.split("\n").length - 1).toBeLessThanOrEqual(WHY_LINES_MAX);
      expect(out).toContain("[cut: ");
    }));
});

describe("the backlog_prs, drafts and retro tools (0025)", () => {
  it("backlog_prs shows the block with the structural check's failure, and one PR by number", () =>
    withWorld(async (w) => {
      recordBlock(w);
      const all = text(await w.call("backlog_prs"));
      expect(all.split("\n")[0]).toBe(
        `backlog_prs as of ${new Date(w.t.clock.now()).toISOString()}`,
      );
      expect(all).toContain("- TASK-2 blocked by PR #7");
      expect(all).toContain("ready-decision (TASK-2): no passing Ready decision");
      const one = text(await w.call("backlog_prs", { pr: "7" }));
      expect(one.split("\n")[0]).toContain("backlog_prs #7 as of");
      expect(one).toContain("PR #7 open");
      expect(one).toContain("fails ready-decision");
      expect(text(await w.call("backlog_prs", { pr: "99" }))).toContain(
        "no such backlog PR in this office",
      );
    }));

  it("backlog_prs cuts a long list at CHAT_LIST_MAX with its count", () =>
    withWorld(async (w) => {
      w.office.immediate(() => {
        for (let n = 1; n <= CHAT_LIST_MAX + 5; n += 1) {
          insertPr(w.office, { number: n, url: `https://x/${n}`, branch: `b${n}`, title: "t" }, n);
        }
      });
      const out = text(await w.call("backlog_prs"));
      expect(out).toContain(`open backlog PRs (${CHAT_LIST_MAX + 5}):`);
      expect(out).toContain("[cut: 5 more]");
    }));

  it("backlog_prs rejects a pr that is not a number", () =>
    withWorld(async (w) => {
      expect((await w.call("backlog_prs", { pr: "7; drop" })).kind).toBe("bad-input");
    }));

  it("drafts lists the drafts and the ideas with a first line and its time", () =>
    withWorld(async (w) => {
      const out = text(await w.call("drafts"));
      expect(out.split("\n")[0]).toBe(`drafts as of ${new Date(w.t.clock.now()).toISOString()}`);
      expect(out).toContain("drafts (0):");
      expect(out).toContain("ideas (0):");
      expect(text(await w.call("drafts", { item: "DRAFT-9" }))).toContain(
        "no such draft or idea in this office",
      );
    }));

  it("retro returns the figures of the period with a first line and its time", () =>
    withWorld(async (w) => {
      const out = text(await w.call("retro"));
      expect(out.split("\n")[0]).toBe(
        `retro of the last week as of ${new Date(w.t.clock.now()).toISOString()}`,
      );
      expect(out).toContain("No story run has ended yet.");
      expect(text(await w.call("retro", { period: "day" }))).toContain("retro of the last day");
      expect((await w.call("retro", { period: "year" })).kind).toBe("bad-input");
    }));
});
