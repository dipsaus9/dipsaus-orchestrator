// The wrap-up message (DIPO-534): a run that reaches 80% of a cap is told once to wrap up, through
// the one feedback path, source `wrap-up`. Run control is driven with events and a recording
// steering fake, on a migrated state database with one story run.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

import { StoryId } from "@dipsaus-orchestrator/contract";

import { CONTRACT_TEMPLATES } from "../../src/prompts/templates";
import { findRun, insertRun } from "../../src/records";
import { recordGrant } from "../../src/records/grants";
import { addStory } from "../../src/records/story-keys";
import { RunControl } from "../../src/run";
import {
  closeUnreadSteers,
  deliverHeld,
  feedbackIntents,
  heldFeedback,
} from "../../src/run/feedback";
import { blockedParkOf } from "../../src/run/blocked-park";
import { sendWrapUps, storeStartWrapUps, wrapUpsDue } from "../../src/run/wrap-up";
import { encode } from "../../src/workers/claude-cli/encode";
import type { HostOp, WorkerReport } from "../../src/workers/types";
import { ingestFixture, type IngestFixture } from "../ingest/helpers";
import { backlogLayout } from "../story-store/backlog";

const CAPS = { budgetTokens: 1_000_000, maxTurns: 10, maxMinutes: 10 };
const NOTHING = { t: "messageRead", text: "nothing" } as const;

let dir: string;
let f: IngestFixture;
let sent: HostOp[][];
let made: RunControl[];

beforeEach(async () => {
  dir = mkdtempSync(join(process.env["DIPO_TMP"] || "/tmp", "wrapup-"));
  f = await ingestFixture(dir);
  const { office, run } = f;
  const { key } = office.immediate(() =>
    addStory(office, f.t.ids, { story: StoryId.parse("DIPO-1") }, f.t.clock.now()),
  );
  office.immediate(() => {
    insertRun(office, {
      runId: run,
      kind: "story",
      key,
      story: "DIPO-1",
      tier: "S",
      role: "developer",
      model: "haiku",
      startSha: "b".repeat(40),
      branch: "DIPO-1/add-a-greeting",
      budgetUnit: "tokens",
      budgetLimit: CAPS.budgetTokens,
      loopCap: 3,
      reviewRoundCap: null,
      configHash: "h",
      overrideKeys: null,
      runProfileId: null,
      startedAt: f.t.clock.now(),
    });
    office.run(
      `insert into agents (office_id, agent_id, run_id, role, model, session_id, started_at)
       values ($office_id, $agent, $run, 'developer', 'haiku', 'session-534', $at)`,
      { agent: f.agent, run, at: f.t.clock.now() },
    );
  });
  sent = [];
  made = [];
});

afterEach(() => {
  for (const one of made) one.close();
  f.t.state.close();
  rmSync(dir, { recursive: true, force: true });
});

function control(options: { gate?: Promise<void>; entered?: () => void; caps?: typeof CAPS } = {}) {
  const c = new RunControl({
    stories: backlogLayout,
    clock: f.t.clock,
    offices: { get: () => f.office },
    writer: { write: async () => Promise.reject(new Error("no park expected")) },
    steering: {
      send: async (_office, _run, ops) => {
        sent.push([...ops]);
        return { ok: true };
      },
    },
    encode,
    finisher: {
      afterTurn: async () => {
        options.entered?.();
        await options.gate;
        return { kind: "ended" };
      },
      summarize: async () => undefined,
    },
  });
  c.track(f.office.officeId, {
    runId: f.run,
    work: { ...f.work },
    caps: options.caps ?? CAPS,
    startedAt: f.t.clock.now(),
  });
  made.push(c);
  return c;
}

/** Sets what the developer agent has used. */
function use(tokens: number, turns: number): void {
  f.office.immediate(() => {
    f.office.run(`delete from usage_totals where office_id = $office_id and run_id = $run`, {
      run: f.run,
    });
    f.office.run(
      `insert into usage_totals (office_id, run_id, agent_id, model, role, tier, input, turns, final, updated_at)
       values ($office_id, $run, $agent, 'haiku', 'developer', 'S', $tokens, $turns, 0, 0)`,
      { run: f.run, agent: f.agent, tokens, turns },
    );
  });
}

const wrapUps = () => feedbackIntents(f.office, f.run, "wrap-up");
const texts = () => sent.map((ops) => JSON.stringify(ops));

function grantBudget(turns: number): void {
  f.office.immediate(() =>
    recordGrant(f.office, f.run, {
      kind: "budget",
      amount: { tokens: 0, turns, minutes: 0 },
      grantId: `grant-${turns}`,
      note: null,
      origin: "maintainer",
      client: null,
      at: f.t.clock.now(),
    }),
  );
}

describe("a run that reaches 80% of a cap (AC #1, #2)", () => {
  it("sends one wrap-up steer naming the turn cap, and none at the next event", async () => {
    const c = control();
    use(0, 7);
    c.onWorkerEvents(f.run, [NOTHING]);
    expect(sent).toEqual([]);
    use(0, 8);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toHaveLength(1);
    expect(texts()[0]).toContain("turn cap");
    expect(texts()[0]).toContain("8 of 10 turns");
    expect(texts()[0]).toContain("2 turns left");
    expect(wrapUps().map((i) => [i.source, i.via, i.state])).toEqual([["wrap-up", "now", "sent"]]);
    use(0, 9);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toHaveLength(1);
  });

  it("sends the token and the minute caps their own, and none below 80% on all", async () => {
    const c = control();
    use(799_999, 7);
    f.t.clock.advance(7 * 60_000);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toEqual([]);
    use(800_000, 7);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    f.t.clock.advance(60_000);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(wrapUps().map((i) => i.key)).toEqual(["wrap-up-tokens-0", "wrap-up-minutes-0"]);
    expect(texts()[0]).toContain("token budget");
    expect(texts()[1]).toContain("time cap");
  });

  it("sends again after a budget grant brought the run under 80%", async () => {
    const c = control();
    use(0, 8);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    grantBudget(10);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toHaveLength(1);
    use(0, 16);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toHaveLength(2);
    expect(wrapUps().map((i) => i.key)).toEqual([
      "wrap-up-turns-0",
      "wrap-up-turns-rearm-0",
      "wrap-up-turns-1",
    ]);
  });

  it("sends nothing again after a grant that leaves the cap at or above 80%", async () => {
    const c = control();
    use(0, 9);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    grantBudget(1);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    use(0, 10);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toHaveLength(1);
    expect(wrapUps().map((i) => i.key)).toEqual(["wrap-up-turns-0"]);
  });

  it("sends nothing for a cap with no limit, and is not the maintainer's words", async () => {
    const c = control({ caps: { ...CAPS, maxTurns: Number.POSITIVE_INFINITY } });
    use(0, 1_000);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toEqual([]);
    use(850_000, 1_000);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(sent).toHaveLength(1);
    const run = findRun(f.office, f.run);
    if (run === null) throw new Error("no run");
    // Never resolved unread at the run's end.
    f.office.immediate(() => closeUnreadSteers(f.office, run, f.t.clock.now()));
    expect(wrapUps().map((i) => i.state)).toEqual(["sent"]);
  });
});

describe("a wrap-up that cannot be delivered now (AC #5)", () => {
  it("is held while a decision is under way, goes once with the next session, and not again after a restart", async () => {
    let enter!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve));
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const c = control({ gate, entered: enter });
    const report: WorkerReport = {
      status: "done",
      criteria: [{ n: 1, status: "met", evidence: "x" }],
      summary: "done",
      commitSubject: "Do it",
    };
    c.onWorkerEvents(f.run, [
      { t: "turn", report, totals: {}, numTurns: 2, terminal: "completed" },
    ]);
    await entered;
    use(0, 8);
    c.onWorkerEvents(f.run, [NOTHING]);
    expect(sent).toEqual([]);
    expect(wrapUps().map((i) => [i.via, i.state])).toEqual([["next", "pending"]]);
    open();
    await c.idle();

    // A restarted daemon tracks the run again and stores nothing more.
    const again = control();
    again.onWorkerEvents(f.run, [NOTHING]);
    expect(wrapUps()).toHaveLength(1);

    const held = heldFeedback(f.office, f.run);
    expect(held.texts).toHaveLength(1);
    expect(held.texts[0]).toContain("turn cap");
    f.office.immediate(() => deliverHeld(f.office, f.run, held.ids, f.t.clock.now()));
    expect(heldFeedback(f.office, f.run).texts).toEqual([]);
    expect(wrapUps().map((i) => [i.state])).toEqual([["resolved"]]);
  });
});

function start(): void {
  const run = findRun(f.office, f.run);
  if (run === null) throw new Error("no run");
  const now = f.t.clock.now();
  storeStartWrapUps(
    f.office,
    run,
    { budgetTokens: CAPS.budgetTokens, maxTurns: 10, maxMinutes: 10 },
    { budgetTokens: 0, turns: 9, elapsedMs: 0 },
    now,
  );
}

describe("a session that starts at or above 80% (AC #3)", () => {
  it("carries the wrap-up once, also when one was held before the park", () => {
    start();
    start();
    expect(heldFeedback(f.office, f.run).texts).toHaveLength(1);
    expect(heldFeedback(f.office, f.run).texts[0]).toContain("9 of 10 turns");
  });

  it("is the held one when a wrap-up was held before the park", () => {
    const run = findRun(f.office, f.run);
    if (run === null) throw new Error("no run");
    const totals = { budgetTokens: 0, turns: 8, elapsedMs: 0 };
    const caps = { budgetTokens: CAPS.budgetTokens, maxTurns: 10, maxMinutes: 10 };
    const now = f.t.clock.now();
    f.office.immediate(() => sendWrapUps(f.office, run, caps, totals, { at: now }));
    expect(heldFeedback(f.office, f.run).texts).toHaveLength(1);
    start();
    expect(wrapUps()).toHaveLength(1);
    expect(heldFeedback(f.office, f.run).texts).toHaveLength(1);
  });

  it("drops a held wrap-up whose cap a grant brought under 80%", () => {
    const run = findRun(f.office, f.run);
    if (run === null) throw new Error("no run");
    start();
    storeStartWrapUps(
      f.office,
      run,
      { budgetTokens: CAPS.budgetTokens, maxTurns: 30, maxMinutes: 10 },
      { budgetTokens: 0, turns: 9, elapsedMs: 0 },
      f.t.clock.now(),
    );
    expect(heldFeedback(f.office, f.run).texts).toEqual([]);
  });
});

describe("the worker contract (AC #4)", () => {
  it("points to the wrap-up message", () => {
    expect(CONTRACT_TEMPLATES["implement-box"]).toContain("dipo sends you a wrap-up message");
    expect(CONTRACT_TEMPLATES["implement-box"]).not.toContain("At about 80%");
  });
});

const blocked = (question?: string): WorkerReport =>
  ({
    status: "blocked",
    criteria: [],
    summary: "Left: 09 and 14, not started.",
    commitSubject: "nothing",
    testPlan: [],
    deviations: [],
    ...(question === undefined ? {} : { question }),
  }) as WorkerReport;

describe("a blocked report after a wrap-up (DIPO-567)", () => {
  it("tells the worker to report blocked with what is left, never done", () => {
    const [due] = wrapUpsDue(CAPS, { budgetTokens: 0, turns: 8, elapsedMs: 0 });
    expect(due?.text).toContain("report blocked with no question");
    expect(due?.text).toContain("what is left");
    expect(due?.text).not.toContain("report done");
  });

  it("parks budget-exceeded naming the wrap-up's cap when no question is asked", async () => {
    const c = control();
    use(0, 8);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(blockedParkOf(f.office, f.run, blocked(), f.t.clock.now(), null)).toEqual({
      reason: "budget-exceeded",
      detail: expect.stringContaining("turn cap"),
    });
  });

  it("parks ambiguous-spec with the question when one is asked after a wrap-up", async () => {
    const c = control();
    use(0, 8);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(blockedParkOf(f.office, f.run, blocked("Which one?"), f.t.clock.now(), null)).toEqual({
      reason: "ambiguous-spec",
      detail: "Which one?",
      question: "Which one?",
      intentDetail: "worker-question Which one?",
    });
  });

  it("parks ambiguous-spec on the summary once a top-up re-armed the cap", async () => {
    const c = control();
    use(0, 8);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    grantBudget(10);
    c.onWorkerEvents(f.run, [NOTHING]);
    await c.idle();
    expect(blockedParkOf(f.office, f.run, blocked(), f.t.clock.now(), null)).toEqual({
      reason: "ambiguous-spec",
      detail: "Left: 09 and 14, not started.",
    });
  });
});
