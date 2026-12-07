// The chat's `system/init` check on the real planning session path (DIPO-581, 0025 P7): a session
// whose `system/init` lists a tool or an MCP server beyond its own tools and dipo's is stopped
// there, with the reason in its events, and its box goes.

import { describe, expect, it } from "bun:test";

import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { openTestState } from "../commands/helpers";
import { entriesAfter } from "../stories/helpers";
import {
  answerLines,
  commandContext,
  initLine,
  planningRun,
  planningWorld,
  type PlanningWorld,
  until,
} from "./planning-world";

const withWorld = (fn: (w: PlanningWorld) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(planningWorld(t, dir));
    } finally {
      t.state.close();
    }
  });

/** The world's `system/init` line with `change` made to its message. */
function initWith(change: (init: Record<string, unknown>) => Record<string, unknown>): string {
  const line = JSON.parse(initLine) as { data: string };
  const message = JSON.parse(line.data) as Record<string, unknown>;
  return `${JSON.stringify({ ...line, data: JSON.stringify(change(message)) })}\n`;
}

const tools = (init: Record<string, unknown>) => init["tools"] as string[];

describe("a chat session whose system/init shows more than its plan (0025, P7)", () => {
  const cases: Record<
    string,
    [(init: Record<string, unknown>) => Record<string, unknown>, string]
  > = {
    "a 22nd tool of dipo's server": [
      (init) => ({ ...init, tools: [...tools(init), "mcp__dipo__extra"] }),
      "tools mcp__dipo__extra are not a planning session's",
    ],
    "a server named dipo2 in place of dipo": [
      (init) => ({
        ...init,
        tools: tools(init).map((tool) => tool.replace("mcp__dipo__", "mcp__dipo2__")),
        mcp_servers: [{ name: "dipo2", status: "connected" }],
      }),
<<<<<<< e39501e452ad79b2f49fc2e6c120f38536463c0c
      "tools mcp__dipo2__story, mcp__dipo2__desk, mcp__dipo2__queue, mcp__dipo2__office, mcp__dipo2__pr, mcp__dipo2__ci_log are not a planning session's",
=======
      `tools ${PLANNING_DIPO_TOOLS.map((tool) => tool.replace("mcp__dipo__", "mcp__dipo2__")).join(", ")} are not a planning session's`,
>>>>>>> 3cf1edf966af6015d8581c0903b4cccad71b58fc
    ],
    "a second server": [
      (init) => ({
        ...init,
        mcp_servers: [...(init["mcp_servers"] as unknown[]), { name: "extra", status: "pending" }],
      }),
      "MCP servers extra are not a planning session's",
    ],
  };

  for (const [name, [change, reason]] of Object.entries(cases)) {
    it(`is stopped at system/init for ${name}, with the reason in its events`, () =>
      withWorld(async (w) => {
        w.startLines = initWith(change) + answerLines(1, "I read dipo's state.");
        const { result } = await w.sessions.start(commandContext(w), {
          kind: "refine",
          goal: "Plan the chat tools",
        });
        await until(() => {
          w.t.clock.advance(1_000);
          return planningRun(w.office, result.run)?.end_kind !== null;
        });
        const ended = entriesAfter(w.office).find((entry) => entry.type === "planning.ended");
        expect(ended?.delta["reason"]).toBe("start-failed");
        expect((ended?.delta["view"] as { detail?: string } | undefined)?.detail).toBe(reason);
        // Its box went with it.
        expect(w.boxes.ended).toHaveLength(1);
      }));
  }
});
