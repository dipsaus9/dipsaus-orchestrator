// `story.ready` on a Ready story a `ready-decision` block holds (DIPO-577): the gate runs again on
// the base, a pass clears the block rows that name only that rule, everything else stays refused.

import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { type OfficeId, RequestId, StoryId, type StoryKey } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import {
  backlogCheckBlocked,
  blockStories,
  insertPr,
  recordCheck,
} from "../../src/backlog/pr/records";
import { executeCommand } from "../../src/commands/execute";
import { stateOfficeDirectory } from "../../src/commands/offices";
import { buildRegistry } from "../../src/commands/registry";
import { MemoryRequestTable } from "../../src/commands/requests";
import { StoryPlanning } from "../../src/run/planning";
import { findStoryByKey } from "../../src/records/story-keys";
import { addOffice, openTestState } from "../commands/helpers";
import { pass, task } from "../stories/helpers";
import { backlogLayout } from "../story-store/backlog";

let n = 0;
type Rule = "ready-decision" | "transition";

async function world(dir: string, passes: boolean) {
  const t = await openTestState(join(dir, "state"));
  const office = addOffice(t);
  pass(t, office, [task("TASK-1", { status: "Ready" }), task("TASK-2", { status: "Refined" })]);
  const row = office.get<{ key: string }>(
    "select key from stories where office_id = $office_id and story_id = 'TASK-1'",
  );
  const key = row?.key as StoryKey;
  expect(findStoryByKey(office, key)?.story).toBe(StoryId.parse("TASK-1"));
  const gate = {
    async recordGateDecision() {
      return {
        result: {
          passed: passes,
          failures: passes ? [] : [{ rule: "R01a", message: "moved on" }],
        },
      };
    },
  };
  const planning = new StoryPlanning({
    stories: backlogLayout,
    lane: () => ({}),
    gate: () => gate,
  } as never);
  const block = (rules: Rule[], pr = 5) =>
    office.immediate(() =>
      blockStories(
        office,
        pr,
        [
          {
            key,
            failures: rules.map((rule) => ({ rule, task: "TASK-1", key, message: rule })),
          },
        ],
        1,
      ),
    );
  const ready = async () => {
    const reply = await executeCommand(
      {
        registry: buildRegistry([planning.feature]),
        offices: stateOfficeDirectory(t.state),
        clock: t.clock,
        ids: t.ids,
        softwareRequests: new MemoryRequestTable(t.clock),
      },
      {
        requestId: RequestId.parse(`01J9ZK5Q8W3V4X6Y7Z${String(++n).padStart(8, "0")}`),
        name: "story.ready",
        args: { stories: ["TASK-1"] },
        origin: "cli",
        confirmed: true,
        office: office.officeId as OfficeId,
      },
    );
    if (!reply.ok) throw new Error(reply.error.message);
    return reply.result as { queued: string[]; refused: { story: string; messages: string[] }[] };
  };
  return { t, office, key, block, ready };
}

describe("story.ready on a Ready story a structural check blocked (DIPO-577)", () => {
  it("a passing gate stores the decision path and clears the block, so the story is runnable", async () => {
    await withTempDir(async (dir) => {
      const w = await world(dir, true);
      w.block(["ready-decision"]);
      expect(backlogCheckBlocked(w.office, w.key)).not.toBeNull();
      const result = await w.ready();
      expect(result.queued).toEqual(["TASK-1"]);
      expect(backlogCheckBlocked(w.office, w.key)).toBeNull();
    });
  });

  it("a failing gate keeps the block and names the rules; a mixed row stays", async () => {
    await withTempDir(async (dir) => {
      const w = await world(dir, false);
      w.block(["ready-decision"]);
      const result = await w.ready();
      expect(result.refused[0]?.messages.join(" ")).toContain("R01a");
      expect(backlogCheckBlocked(w.office, w.key)).not.toBeNull();
    });
    await withTempDir(async (dir) => {
      const w = await world(dir, true);
      w.block(["ready-decision", "transition"], 6);
      await w.ready();
      expect(backlogCheckBlocked(w.office, w.key)?.prs).toEqual([6]);
    });
  });

  it("is refused without a block, and while an open backlog PR or a lane operation touches it", async () => {
    await withTempDir(async (dir) => {
      const w = await world(dir, true);
      expect((await w.ready()).refused[0]?.messages.join(" ")).toContain("only a Refined");
      w.block(["ready-decision"]);
      w.office.immediate(() => {
        insertPr(w.office, { number: 9, url: "u", branch: "b", title: "t" }, 1);
        recordCheck(
          w.office,
          9,
          { head: "h", base: "b", passed: true, failures: [], touched: [w.key] },
          2,
        );
      });
      const open = await w.ready();
      expect(open.refused[0]?.messages.join(" ")).toContain("#9");
      expect(backlogCheckBlocked(w.office, w.key)).not.toBeNull();
      w.office.immediate(() =>
        w.office.run("update backlog_prs set state = 'closed' where office_id = $office_id"),
      );
      w.office.immediate(() =>
        w.office.run(
          `insert into backlog_journal (office_id, op_id, key, subject, op_kind, target, state,
             created_at, updated_at) values ($office_id, 1, $key, 's', 'ready', 't', 'pending', 1, 1)`,
          { key: w.key },
        ),
      );
      const pending = await w.ready();
      expect(pending.refused[0]?.messages.join(" ")).toContain("pending");
      expect(backlogCheckBlocked(w.office, w.key)).not.toBeNull();
    });
  });
});
