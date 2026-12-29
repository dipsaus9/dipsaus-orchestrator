// The Mac app's reads (0030, cli-json.md): the app's argv of each action (`--office`, `--yes` and
// `confirm` where the command asks, never a command that needs a typed id), the desk's three lanes
// and the one "for you" count, a recommendation only where a rule makes one and never on a gate
// that waits for decision wording, the board's next story and what each row waits on, the
// briefing's suggested order, and insights and the plan from fixture databases.

import { describe, expect, it } from "bun:test";

import {
  type AppDeskItem,
  DeskItem,
  type OfficeId,
  RequestId,
  type RunId,
  type StoryKey,
} from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { buildRegistry } from "../../src/commands/registry";
import type { OfficeDirectory } from "../../src/commands/offices";
import type { OfficeHandle } from "../../src/db/office";
import { appAction } from "../../src/overview/app-actions";
import { appFeature } from "../../src/overview/app-feature";
import { asksOf, forYouOf, laneOf, laterOf } from "../../src/overview/asks";
import { boardOf } from "../../src/overview/board";
import { briefingOf, groupAsks } from "../../src/overview/briefing";
import { desk, DESK_SOURCES, type DeskSources } from "../../src/overview/desk";
import { insightsOf } from "../../src/overview/insights";
import { planOf } from "../../src/overview/plan";
import { pulseOf } from "../../src/overview/pulse";
import { executeRead } from "../../src/reads/execute";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { insertPark as insertParkRow } from "../run/park-fixture";
import { pass, task } from "../stories/helpers";
import { backlogLayout } from "../story-store/backlog";
import { keyOf, startRun } from "../views/helpers";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D" as OfficeId;
const all = () => true;
/** A story read whole, so its milestone and priority are kept (`applyIndex`). */
const PARSED = { met: 0, total: 1, numbers: [1] };

function item(fields: Record<string, unknown>): DeskItem {
  return DeskItem.parse({
    detail: "d",
    since: "2026-12-29T09:00:00.000Z",
    blocks: [],
    actions: [],
    ...fields,
  });
}

describe("the app's actions", () => {
  it("adds --office, and takes the typed text out at its flag", () => {
    expect(appAction("gate.approve", "dipo approve DIPO-641", OFFICE, true)).toEqual({
      key: "A",
      label: "Approve",
      primary: true,
      argv: ["approve", "DIPO-641", "--office", OFFICE],
      text: null,
    });
    expect(appAction("work.answer", 'dipo answer qst_1 --text "<answer>"', OFFICE)).toMatchObject({
      argv: ["answer", "qst_1", "--office", OFFICE],
      text: { flag: "--text" },
    });
  });

  it("adds --yes and confirm where the command asks first, and a top-up only with --budget", () => {
    expect(appAction("gate.reject", 'dipo reject DIPO-1 --note "<why>"', OFFICE)).toMatchObject({
      key: "B",
      argv: ["reject", "DIPO-1", "--office", OFFICE, "--yes"],
      text: { flag: "--note" },
      confirm: true,
    });
    expect(appAction("work.resume", "dipo resume DIPO-1 --budget +50%", OFFICE)).toMatchObject({
      key: "T",
      label: "Top up",
      argv: ["resume", "DIPO-1", "--budget", "+50%", "--office", OFFICE, "--yes"],
      confirm: true,
    });
    const plain = appAction("work.resume", "dipo resume DIPO-1", OFFICE);
    expect(plain?.argv).toEqual(["resume", "DIPO-1", "--office", OFFICE]);
    expect(plain?.confirm).toBeUndefined();
  });

  it("never offers a command that needs the id typed at a terminal", () => {
    expect(appAction("work.discard", 'dipo discard DIPO-1 --note "<why>"', OFFICE)).toBeNull();
    expect(appAction("story.drop", "dipo drop DIPO-1 --delete-branch", OFFICE)).toBeNull();
    expect(appAction("story.drop", "dipo drop DIPO-1", OFFICE)?.argv).toEqual([
      "drop",
      "DIPO-1",
      "--office",
      OFFICE,
      "--yes",
    ]);
  });

  it("sends a daemon command without --office", () => {
    expect(appAction("daemon.resumeStarts", "dipo daemon resume-starts", OFFICE)?.argv).toEqual([
      "daemon",
      "resume-starts",
    ]);
  });
});

describe("the desk's lanes", () => {
  it("puts what holds up work in blocks, what is ready to judge in ready, the rest in later", () => {
    const test = { command: "test.start", cli: "dipo test DIPO-3" };
    expect(laneOf(item({ kind: "PARKED", story: "DIPO-1", reason: "conflict" }))).toBe("blocks");
    expect(laneOf(item({ kind: "MERGE", story: "DIPO-2" }))).toBe("blocks");
    expect(laneOf(item({ kind: "MERGE", story: "DIPO-3", actions: [test] }))).toBe("ready");
    expect(laneOf(item({ kind: "NEXT UP", story: "DIPO-4" }))).toBe("ready");
    expect(laneOf(item({ kind: "STARTS PAUSED" }))).toBe("blocks");
    expect(laneOf(item({ kind: "PARKED BY YOU", story: "DIPO-5" }))).toBe("later");
    expect(laneOf(item({ kind: "DECISION NOTE", story: "DIPO-6" }))).toBe("later");
    expect(laneOf(item({ kind: "PROFILE" }))).toBe("later");
    expect(laneOf(item({ kind: "PROFILE", stops: "dipo run" }))).toBe("blocks");
  });

  it("counts for you only the blocks and ready lanes, and folds the later lane by kind", () => {
    const items = [
      { lane: "blocks", kind: "MERGE" },
      { lane: "ready", kind: "NEXT UP" },
      { lane: "later", kind: "PROPOSED STORY" },
      { lane: "later", kind: "PROPOSED STORY" },
      { lane: "later", kind: "DECISION NOTE" },
    ] as AppDeskItem[];
    expect(forYouOf(items)).toBe(2);
    expect(laterOf(items)).toEqual({ count: 3, kinds: { proposals: 2, notes: 1 } });
  });
});

describe("the briefing's order", () => {
  it("groups the asks and puts the merge gates before the answers and the later lane last", () => {
    const asks = [
      { lane: "blocks", kind: "PARKED", story: "DIPO-1", question: "qst_1" },
      { lane: "blocks", kind: "MERGE", story: "DIPO-2" },
      { lane: "later", kind: "DECISION NOTE", story: "DIPO-3" },
      { lane: "blocks", kind: "MERGE", story: "DIPO-4" },
    ] as unknown as AppDeskItem[];
    const { groups, order, orderReason } = groupAsks(asks);
    expect(groups).toEqual([
      { title: "Answers", detail: "DIPO-1", count: 1, kind: "ANSWER" },
      { title: "Merge gates", detail: "DIPO-2, DIPO-4", count: 2, kind: "MERGE" },
      { title: "When you have a moment", detail: "DIPO-3", count: 1, kind: "LATER" },
    ]);
    expect(order).toEqual([1, 0, 2]);
    expect(orderReason).toContain("merge gate");
  });
});

function insertMergeGate(
  office: OfficeHandle,
  gate: { id: string; key: StoryKey; run: RunId; waits: readonly string[]; at: number },
): void {
  office.immediate(() =>
    office.run(
      `insert into gates (office_id, gate_id, kind, key, run_id, opened_at, waiting_on, summary, waits)
       values ($office_id, $gate, 'merge', $key, $run, $at, 'maintainer', 'merge waits for you', $waits)`,
      {
        gate: gate.id,
        key: gate.key,
        run: gate.run,
        at: gate.at,
        waits: JSON.stringify(gate.waits),
      },
    ),
  );
}

function insertStoryPr(
  office: OfficeHandle,
  pr: { key: StoryKey; run: RunId; number: number; at: number },
): void {
  office.immediate(() =>
    office.run(
      `insert into story_prs (office_id, run_id, key, pr_number, url, branch, base, head_sha, state,
         title, body_hash, opened_at)
       values ($office_id, $run, $key, $number, $url, 'b', 'main', 'abc', 'open', 't', 'h', $at)`,
      {
        run: pr.run,
        key: pr.key,
        number: pr.number,
        url: `https://github.com/o/r/pull/${pr.number}`,
        at: pr.at,
      },
    ),
  );
}

/** The engine's desk sources with every merge gate's checks passed. */
const SOURCES: DeskSources = {
  ...DESK_SOURCES,
  stories: backlogLayout,
  prFacts: () => ({ checks: { required: 14, state: "passed" } }),
};

function asksIn(t: TestState, office: OfficeHandle): AppDeskItem[] {
  return asksOf(office, desk(office, all, SOURCES, t.clock.now()), { nextUp: [] });
}

describe("the asks of an office (fixture database)", () => {
  it("recommends approve only for a green gate held by auto-merge off, never for decision wording", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [
          task("DIPO-1", { status: "In Review" }),
          task("DIPO-2", { status: "In Review" }),
          task("DIPO-3", { status: "Parked" }),
        ]);
        const at = t.clock.now();
        const adr = startRun(t, office, "DIPO-1", dir);
        const plain = startRun(t, office, "DIPO-2", dir);
        insertMergeGate(office, {
          id: "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C1A",
          key: adr.key,
          run: adr.run,
          waits: ["adrChange"],
          at,
        });
        insertMergeGate(office, {
          id: "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C1B",
          key: plain.key,
          run: plain.run,
          waits: ["autoMergeOff"],
          at,
        });
        insertStoryPr(office, { key: adr.key, run: adr.run, number: 11, at });
        insertStoryPr(office, { key: plain.key, run: plain.run, number: 12, at });
        office.immediate(() =>
          insertParkRow(office, {
            key: keyOf(office, "DIPO-3"),
            story: "DIPO-3",
            runId: null,
            reason: "verify-failing",
            detail: "verify stayed red",
            at,
          }),
        );
        const asks = asksIn(t, office);
        const merge = (story: string) =>
          asks.find((ask) => ask.kind === "MERGE" && ask.story === story);
        expect(merge("DIPO-1")).toMatchObject({
          lane: "blocks",
          ask: "Approve the wording of the decision records DIPO-1 changes?",
          recommended: null,
        });
        expect(merge("DIPO-1")?.rows[0]).toEqual({
          label: "PR",
          text: "#11 open · checks passed (14 required)",
          tone: "ok",
        });
        expect(merge("DIPO-2")?.recommended?.key).toBe("A");
        expect(merge("DIPO-2")?.actions.find((action) => action.primary)?.argv[0]).toBe("approve");
        const park = asks.find((ask) => ask.kind === "PARKED");
        expect(park).toMatchObject({
          lane: "blocks",
          laneText: "holds up work",
          recommended: null,
        });
        expect(park?.ask).toContain("verify or CI stayed red");
        for (const ask of asks) {
          expect(ask.actions.some((action) => action.command === "work.discard")).toBe(false);
          expect(ask.itemKey).toStartWith(`["${ask.kind}"`);
        }
        const pulse = pulseOf(office, asks, { paused: null, slots: 3, now: t.clock.now() });
        expect(pulse).toMatchObject({ office: "demo", forYou: 3, held: null, paused: null });
        expect(pulse.calm).toContain("stopped in the last 24 hours");
      } finally {
        t.state.close();
      }
    }));

  it("answers office.attention through the registry with the desk's items in order", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [task("DIPO-3", { status: "Parked" })]);
        office.immediate(() =>
          insertParkRow(office, {
            key: keyOf(office, "DIPO-3"),
            story: "DIPO-3",
            runId: null,
            reason: "worker-failed",
            detail: "the box was lost",
            at: t.clock.now(),
          }),
        );
        const offices: OfficeDirectory = {
          get: (id) => (id === office.officeId ? office : undefined),
          load: async () => ({ ok: true, office }),
        };
        const reply = await executeRead(
          { registry: buildRegistry([appFeature({ desk: SOURCES })]), offices, clock: t.clock },
          {
            requestId: RequestId.parse("01J9ZK5Q8W3V4X6Y7Z00000001"),
            name: "office.attention",
            args: { office: office.officeId },
          },
        );
        if (!reply.ok) throw new Error(reply.error.message);
        const result = reply.result as { forYou: number; items: AppDeskItem[] };
        expect(result.forYou).toBe(1);
        expect(result.items.map((entry) => [entry.kind, entry.story, entry.lane])).toEqual([
          ["PARKED", "DIPO-3", "blocks"],
        ]);
      } finally {
        t.state.close();
      }
    }));
});

describe("the board (fixture database)", () => {
  it("names the first Ready story next while a slot is free, and what the rest wait on", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [
          task("DIPO-1", { status: "In Progress" }),
          task("DIPO-10", {
            status: "Ready",
            milestone: "m-8",
            priority: "high",
            criteria: PARSED,
          }),
          task("DIPO-11", { status: "Ready", milestone: "m-7", priority: "low", criteria: PARSED }),
          task("DIPO-12", { status: "Ready", waitingOn: ["DIPO-11"] }),
          task("DIPO-13", { status: "Refined" }),
        ]);
        startRun(t, office, "DIPO-1", dir);
        const board = boardOf(office, {
          asks: [],
          nextUp: [],
          paused: null,
          slots: 3,
          now: t.clock.now(),
        });
        expect(board.slots).toEqual({ used: 1, total: 3 });
        expect(board.inFlight.map((row) => [row.story, row.waitingOn.who])).toEqual([
          ["DIPO-1", "nothing"],
        ]);
        expect(board.ready.map((row) => [row.story, row.state])).toEqual([
          ["DIPO-11", "next"],
          ["DIPO-10", "ready"],
          ["DIPO-12", "waits"],
        ]);
        expect(board.ready[0]?.reason).toContain("m-7 is the earliest milestone");
        expect(board.ready[0]?.actions[0]?.argv).toEqual([
          "run",
          "DIPO-11",
          "--office",
          office.officeId,
        ]);
        expect(board.ready[2]?.after).toEqual(["DIPO-11"]);
        expect(board.notReady.map((row) => [row.story, row.state])).toEqual([
          ["DIPO-13", "refined"],
        ]);

        const full = boardOf(office, {
          asks: [],
          nextUp: [],
          paused: null,
          slots: 1,
          now: t.clock.now(),
        });
        expect(full.ready[0]).toMatchObject({ story: "DIPO-11", state: "ready" });
        expect(full.ready[0]?.reason).toEndWith("; waits for a free slot");
      } finally {
        t.state.close();
      }
    }));
});

describe("the briefing, insights and plan (fixture database)", () => {
  it("lists what merged and stopped since a time, and the stage times of a merged story", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [
          task("DIPO-1", { status: "Done", milestone: "m-7", criteria: PARSED }),
          task("DIPO-2", { status: "Parked" }),
        ]);
        const start = t.clock.now();
        const run = startRun(t, office, "DIPO-1", dir);
        office.immediate(() => {
          office.run(
            `insert into run_steps (office_id, run_id, step, kind, value, at)
             values ($office_id, $run, 100, 'phase', 'review', $review),
                    ($office_id, $run, 101, 'ci', 'abc', $ci),
                    ($office_id, $run, 102, 'phase', 'merge', $merge)`,
            { run: run.run, review: start + 1000, ci: start + 3000, merge: start + 6000 },
          );
          office.run(
            "update stories set ready_at = $ready, merged_at = $merged where office_id = $office_id and key = $key",
            { key: run.key, ready: start - 500, merged: start + 7000 },
          );
          insertParkRow(office, {
            key: keyOf(office, "DIPO-2"),
            story: "DIPO-2",
            runId: null,
            reason: "budget-exceeded",
            detail: "turn cap 61 of 60",
            at: start + 2000,
          });
        });
        const now = start + 10_000;
        const briefing = briefingOf(office, [], start - 1, now);
        expect(briefing.merged).toEqual([{ story: "DIPO-1", title: "Story DIPO-1", by: "rule" }]);
        expect(briefing.stopped).toEqual([
          { story: "DIPO-2", cause: "budget-exceeded: turn cap 61 of 60", resolved: null },
        ]);
        expect(briefing.byRule).toEqual(["Merged 1 story by rule"]);
        expect(briefing.orderReason).toBe("nothing waits on you");

        const insights = insightsOf(office, 30, now);
        expect(insights.stages).toEqual([
          { story: "DIPO-1", ms: { ready: 500, build: 1000, review: 2000, ci: 3000, merge: 1000 } },
        ]);
        expect(insights.findings[0]?.text).toBe(
          "CI was the slowest stage for 1 of the last 1 merged story.",
        );

        const plan = planOf(office, {
          defs: [{ id: "m-7", title: "Assistant", description: "" }],
          roles: [{ name: "developer", purpose: "Builds a story", instructions: "", kind: "code" }],
          memory: null,
          now,
        });
        expect(plan.milestones[0]).toMatchObject({ id: "m-7", done: 1, inFlight: 0, left: 0 });
        expect(plan.roles).toEqual([
          { name: "developer", purpose: "Builds a story", done: 0, parked: 0 },
        ]);
        expect(plan.rules).toEqual([]);
      } finally {
        t.state.close();
      }
    }));
});
