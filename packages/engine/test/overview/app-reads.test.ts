// The Mac app's reads (0030, cli-json.md): the app's argv of each action (`--office`, `--yes` and
// `confirm` where the command asks, never a command that needs a typed id), the desk's three lanes
// and the one "for you" count, a recommendation only where a rule makes one and never on a gate
// that waits for decision wording, the board's next story and what each row waits on, the
// briefing's suggested order, and insights and the plan from fixture databases.

import { describe, expect, it } from "bun:test";

import {
  type AppDeskItem,
  type CommandName,
  DeskItem,
  type OfficeId,
  RequestId,
  type RunId,
  type StoryId,
  type StoryKey,
} from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { buildRegistry } from "../../src/commands/registry";
import type { OfficeDirectory } from "../../src/commands/offices";
import type { OfficeHandle } from "../../src/db/office";
import { appAction, uniqueKeys } from "../../src/overview/app-actions";
import { appFeature } from "../../src/overview/app-feature";
import { asksOf, forYouOf, laneOf, laterOf } from "../../src/overview/asks";
import { boardOf } from "../../src/overview/board";
import { briefingOf, groupAsks } from "../../src/overview/briefing";
import { desk, DESK_SOURCES, type DeskSources } from "../../src/overview/desk";
import { insightsOf } from "../../src/overview/insights";
import { planOf } from "../../src/overview/plan";
import { pulseOf } from "../../src/overview/pulse";
import { deriveOfficeSummary } from "../../src/overview/summary";
import { insertWorkerQuestion } from "../../src/run-state/questions";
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
      text: { flag: "--text", required: true },
    });
  });

  it("adds --yes and confirm where the command asks first, and a top-up only with --budget", () => {
    expect(appAction("gate.reject", 'dipo reject DIPO-1 --note "<why>"', OFFICE)).toMatchObject({
      key: "B",
      argv: ["reject", "DIPO-1", "--office", OFFICE, "--yes"],
      text: { flag: "--note", required: true },
      confirm: true,
    });
    // A top-up: the share is a choice the maintainer makes, and resume-policy requires the note.
    expect(
      appAction("work.resume", 'dipo resume DIPO-1 --budget +50% --note "<why>"', OFFICE),
    ).toEqual({
      key: "T",
      label: "Top up",
      primary: false,
      argv: ["resume", "DIPO-1", "--office", OFFICE, "--yes"],
      text: { flag: "--note", required: true },
      choice: {
        flag: "--budget",
        options: [
          { label: "+25%", detail: "the run's caps grow by 25%", value: "+25%" },
          { label: "+50%", detail: "the run's caps grow by 50% (suggested)", value: "+50%" },
          { label: "+100%", detail: "the run's caps grow by 100%", value: "+100%" },
        ],
      },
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
        // A gate that exists so you read the wording has no primary action either.
        expect(merge("DIPO-1")?.actions.some((action) => action.primary)).toBe(false);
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
        const pulse = pulseOf(office, asks, {
          paused: null,
          slots: 3,
          spendToday: 4.1,
          now: t.clock.now(),
        });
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
        // DIPO-11 comes first in the order, but the maintainer declined it: next up offers DIPO-10.
        const offer = {
          story: "DIPO-10" as StoryId,
          key: keyOf(office, "DIPO-10"),
          title: "Story DIPO-10",
          why: "next Ready story by milestone (m-8); priority high",
          shared: [],
          since: t.clock.now(),
        };
        const board = boardOf(office, {
          asks: [],
          nextUp: [offer],
          paused: null,
          slots: 3,
          now: t.clock.now(),
        });
        expect(board.slots).toEqual({ used: 1, total: 3, free: 2 });
        expect(board.inFlight.map((row) => [row.story, row.waitingOn.who])).toEqual([
          ["DIPO-1", "nothing"],
        ]);
        expect(board.ready.map((row) => [row.story, row.state])).toEqual([
          ["DIPO-11", "ready"],
          ["DIPO-10", "next"],
          ["DIPO-12", "waits"],
        ]);
        expect(board.ready[0]?.reason).toBe(
          "m-7 is the earliest milestone with a Ready story that can start; priority low; not offered for the free slot",
        );
        expect(board.ready[0]?.actions[0]).toMatchObject({ primary: false });
        expect(board.ready[1]?.reason).toBe(
          "next Ready story by milestone (m-8); priority high · its references share no files with running stories",
        );
        expect(board.ready[1]?.actions[0]).toMatchObject({
          primary: true,
          argv: ["run", "DIPO-10", "--office", office.officeId],
        });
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
        expect(full.ready.map((row) => row.state)).toEqual(["ready", "ready", "waits"]);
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
          // DIPO-1's run took two review rounds; DIPO-2's stopped on its budget before review.
          const outcome = `insert into run_outcomes (office_id, run_id, story_id, story_key, tier, role,
              model, outcome, park_reasons, loops, review_rounds, verify_failures, budget_tokens,
              minutes, ended_at)
            values ($office_id, $run, $story, $key, 'S', 'developer', 'haiku', $outcome, $parks, 1,
              $rounds, 0, 0, 1, $at)`;
          office.run(outcome, {
            run: run.run,
            story: "DIPO-1",
            key: run.key,
            outcome: "done",
            parks: "[]",
            rounds: 2,
            at: start + 7000,
          });
          office.run(outcome, {
            run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0C9Z",
            story: "DIPO-2",
            key: keyOf(office, "DIPO-2"),
            outcome: "parked",
            parks: '["budget-exceeded"]',
            rounds: 0,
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
        // Only the story that reached review counts in the rounds.
        expect(insights.rounds).toEqual([{ label: "2 review rounds", count: 1 }]);
        expect(insights.patterns).toEqual([{ name: "budget-exceeded", count: 1 }]);
        expect(insights.findings.map((finding) => finding.text)).toEqual([
          "CI was the slowest stage for 1 of the last 1 merged story.",
          "The most common stop was budget-exceeded: 1 time.",
        ]);

        const plan = planOf(office, {
          defs: [{ id: "m-7", title: "Assistant", description: "" }],
          roles: [{ name: "developer", purpose: "Builds a story", instructions: "", kind: "code" }],
          memory: null,
          now,
        });
        expect(plan.milestones[0]).toMatchObject({ id: "m-7", done: 1, inFlight: 0, left: 0 });
        expect(plan.roles).toEqual([
          { name: "developer", purpose: "Builds a story", done: 1, parked: 0 },
        ]);
        expect(plan.rules).toEqual([]);
      } finally {
        t.state.close();
      }
    }));
});

describe("the review fixes: gates to read, next up, profile keys, loading, one count", () => {
  it("recommends nothing and makes nothing primary on a release-path, foreign-head or criteria gate", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [
          task("DIPO-1", { status: "In Review" }),
          task("DIPO-2", { status: "In Review" }),
          task("DIPO-3", { status: "In Review" }),
        ]);
        const at = t.clock.now();
        const waits: [string, string, string][] = [
          ["DIPO-1", "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C2A", "releasePath"],
          ["DIPO-2", "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C2B", "foreignHead"],
          ["DIPO-3", "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C2C", "maintainerCriteria"],
        ];
        for (const [story, id, wait] of waits) {
          const run = startRun(t, office, story, dir);
          insertMergeGate(office, {
            id,
            key: run.key,
            run: run.run,
            waits: ["autoMergeOff", wait],
            at,
          });
        }
        const asks = asksIn(t, office).filter((ask) => ask.kind === "MERGE");
        expect(asks).toHaveLength(3);
        for (const ask of asks) {
          expect(ask.recommended).toBeNull();
          expect(ask.actions.some((action) => action.primary)).toBe(false);
        }
      } finally {
        t.state.close();
      }
    }));

  it("recommends starting a NEXT UP offer that shares no files, as its primary action", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [task("DIPO-5", { status: "Ready" }), task("DIPO-6", { status: "Ready" })]);
        const offer = (story: string, shared: { story: string; paths: string[] }[]) => ({
          story: story as StoryId,
          key: keyOf(office, story),
          title: `Story ${story}`,
          why: "next Ready story",
          shared,
          since: t.clock.now(),
        });
        const offers = [
          offer("DIPO-5", []),
          offer("DIPO-6", [{ story: "DIPO-1", paths: ["src/a.ts"] }]),
        ];
        const sources: DeskSources = { ...SOURCES, nextUp: () => offers };
        const asks = asksOf(office, desk(office, all, sources, t.clock.now()), { nextUp: offers });
        const next = (story: string) => asks.find((ask) => ask.story === story);
        expect(next("DIPO-5")).toMatchObject({
          lane: "ready",
          laneText: "a slot is free",
          recommended: { key: "S", rule: "it shares no files with the running stories" },
        });
        expect(next("DIPO-5")?.actions.find((action) => action.primary)?.argv).toEqual([
          "next",
          "confirm",
          "DIPO-5",
          "--office",
          office.officeId,
        ]);
        expect(next("DIPO-6")?.recommended).toBeNull();
      } finally {
        t.state.close();
      }
    }));

  it("gives every profile action its own key and puts --office before the typed command", () => {
    const lines: [CommandName, string][] = [
      ["office.infer", "dipo office infer"],
      ["office.confirm", "dipo office confirm pick verify 1"],
      ["office.confirm", "dipo office confirm pick verify 2"],
      ["office.confirm", "dipo office confirm set verify -- <command>"],
      ["office.confirm", "dipo office confirm nothing-to-start"],
    ];
    const built = lines.map(([command, cli]) => appAction(command, cli, OFFICE));
    expect(built.map((action) => [action?.key, action?.label])).toEqual([
      ["I", "Infer the command"],
      ["1", "Pick 1"],
      ["2", "Pick 2"],
      ["E", "Set the command"],
      ["N", "Nothing to start"],
    ]);
    expect(built[3]).toMatchObject({
      argv: ["office", "confirm", "set", "verify", "--office", OFFICE, "--"],
      text: { position: "end", required: true },
    });
    const pending = (["accept", "edit", "reject"] as const).map((action) =>
      appAction(
        "office.confirm",
        `dipo office confirm ${action} verify${action === "edit" ? " -- <command>" : ""}`,
        OFFICE,
      ),
    );
    expect(pending.map((action) => action?.key)).toEqual(["A", "E", "X"]);
    expect(appAction("office.confirm", "dipo office confirm keep verify", OFFICE)?.key).toBe("K");
    expect(uniqueKeys([{ key: "t" }, { key: "t" }, { key: "R" }]).map((a) => a.key)).toEqual([
      "t",
      "1",
      "R",
    ]);
  });

  it("answers office.attention and office.pulse while the office loads, with nothing counted", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const offices: OfficeDirectory = {
          get: () => undefined,
          load: async () => ({ ok: true, office }),
          loading: () => true,
        };
        const deps = {
          registry: buildRegistry([appFeature({ desk: SOURCES })]),
          offices,
          clock: t.clock,
        };
        const read = async (name: string) => {
          const reply = await executeRead(deps, {
            requestId: RequestId.parse("01J9ZK5Q8W3V4X6Y7Z00000002"),
            name,
            args: { office: office.officeId },
          });
          if (!reply.ok) throw new Error(reply.error.message);
          return reply.result as Record<string, unknown>;
        };
        const attention = await read("office.attention");
        expect(attention).toMatchObject({ forYou: 0, later: { count: 0, kinds: {} } });
        expect(
          (attention["items"] as AppDeskItem[]).map((entry) => [entry.kind, entry.lane]),
        ).toEqual([["LOADING", "later"]]);
        expect(await read("office.pulse")).toMatchObject({
          office: office.officeId,
          forYou: 0,
          running: 0,
          spendToday: null,
          calm: "the office is loading",
        });
      } finally {
        t.state.close();
      }
    }));

  it("counts for you what the TUI's waitingOnMaintainer counts on gates, questions and parks", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [
          task("DIPO-1", { status: "In Progress" }),
          task("DIPO-2", { status: "In Review" }),
          task("DIPO-3", { status: "Parked" }),
        ]);
        const at = t.clock.now();
        const asking = startRun(t, office, "DIPO-1", dir);
        const gated = startRun(t, office, "DIPO-2", dir);
        insertMergeGate(office, {
          id: "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C3A",
          key: gated.key,
          run: gated.run,
          waits: ["autoMergeOff"],
          at,
        });
        office.immediate(() => {
          insertWorkerQuestion(office, {
            questionId: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C3A",
            runId: asking.run,
            agentId: asking.agent,
            text: "Which port?",
            at,
          });
          insertParkRow(office, {
            key: keyOf(office, "DIPO-3"),
            story: "DIPO-3",
            runId: null,
            reason: "conflict",
            detail: "a conflict in src/a.ts",
            at,
          });
        });
        const asks = asksIn(t, office);
        const summary = deriveOfficeSummary(
          { office: office.officeId, name: "demo", path: "/repos/demo" },
          office,
        );
        expect(asks.map((ask) => ask.kind).toSorted()).toEqual(["MERGE", "PARKED", "QUESTION"]);
        expect(forYouOf(asks)).toBe(summary.waitingOnMaintainer);
      } finally {
        t.state.close();
      }
    }));
});

describe("the desk's top-up and the pulse's later line", () => {
  it("offers a budget-exceeded park's resume with a share to choose and a required note", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        pass(t, office, [
          task("DIPO-7", { status: "Parked" }),
          task("DIPO-8", { status: "Parked" }),
        ]);
        office.immediate(() => {
          insertParkRow(office, {
            key: keyOf(office, "DIPO-7"),
            story: "DIPO-7",
            runId: null,
            reason: "budget-exceeded",
            detail: "turn cap 61 of 60",
            at: t.clock.now(),
          });
          insertParkRow(office, {
            key: keyOf(office, "DIPO-8"),
            story: "DIPO-8",
            runId: null,
            reason: "scope-violation",
            detail: "a part touched .github/",
            at: t.clock.now(),
          });
        });
        const asks = asksIn(t, office);
        const topUp = asks.find((ask) => ask.story === "DIPO-7");
        expect(topUp?.ask).toBe("DIPO-7 stopped: it ran out of budget. Resume it?");
        expect(topUp?.actions).toHaveLength(1);
        expect(topUp?.actions[0]).toMatchObject({
          key: "T",
          primary: true,
          argv: ["resume", "DIPO-7", "--office", office.officeId, "--yes"],
          text: { flag: "--note", required: true },
          choice: { flag: "--budget" },
          confirm: true,
        });
        expect(topUp?.actions[0]?.choice?.options.map((option) => option.value)).toEqual([
          "+25%",
          "+50%",
          "+100%",
        ]);
        // A park no resume lifts names the terminal command and offers no action.
        const scope = asks.find((ask) => ask.story === "DIPO-8");
        expect(scope?.ask).toBe(
          "DIPO-8 stopped: a part broke the scope rules. It cannot resume: discard it at a terminal with dipo discard DIPO-8.",
        );
        expect(scope?.actions).toEqual([]);
      } finally {
        t.state.close();
      }
    }));

  it("folds the later lane into the pulse's later line", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const office = addOffice(t);
        const later = [
          { lane: "later", kind: "PROPOSED STORY" },
          { lane: "later", kind: "PROPOSED STORY" },
          { lane: "later", kind: "DECISION NOTE" },
          { lane: "blocks", kind: "MERGE" },
        ] as AppDeskItem[];
        const pulse = pulseOf(office, later, {
          paused: null,
          slots: null,
          spendToday: null,
          now: t.clock.now(),
        });
        expect(pulse.forYou).toBe(1);
        expect(pulse.later).toEqual({
          count: 3,
          text: "3 when you have a moment · proposals 2 · notes 1",
        });
        const none = pulseOf(office, [], { paused: null, slots: null, spendToday: null, now: 0 });
        expect(none.later).toEqual({ count: 0, text: "" });
      } finally {
        t.state.close();
      }
    }));
});
