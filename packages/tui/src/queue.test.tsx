// The queue (DIPO-54, DIPO-460 and DIPO-532 test plans): `now` lists what can start and `plan` the
// open stories by milestone, each with the reason column and the preview with the gate; `.` for the
// Done stories, `R` on the selected story through `work.run`, started and skipped stories with
// reasons on one ticker line that clears on the next key, read-your-writes on the reply cursor, and
// errors with ^R retry. The two views held to their mocks are in `queue-views.test.tsx`.

import { afterEach, describe, expect, it } from "bun:test";

import type { Event, StoryView } from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];
const STREAM = `office:${OFFICES.dipsaus}`;
const KEY_30 = "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C02";
const KEY_31 = "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C31";

async function openQueue(columns = 120, shown: "now" | "plan" = "now") {
  const view = await mount({ columns, rows: 30 });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  await view.ui.press("3");
  await view.ui.waitFor("CAN START NOW");
  if (shown === "plan") {
    await view.ui.press("right");
    await view.ui.waitFor("NO MILESTONE");
  }
  return view;
}

/** Moves the focus down to the row of `story` in `plan`, unfolding a `+ N more` line on the way. */
async function focus(ui: Awaited<ReturnType<typeof mount>>["ui"], story: string) {
  for (let i = 0; i < 40; i++) {
    const row = lines(ui.frame()).find((line) => line.startsWith("▌")) ?? "";
    if (row.includes(story)) return;
    await ui.press(row.includes("more ·") ? "enter" : "j");
  }
  throw new Error(`no row of ${story} to focus`);
}

/** The queue scenario opened on `plan`, where its waiting and Refined stories are listed. */
async function openScenario(
  options: {
    columns?: number;
    display?: { color: boolean; ascii: boolean };
    chain?: unknown;
    milestones?: unknown;
    stories?: StoryView[];
  } = {},
) {
  const { snapshot, chain, gates, milestones } = queueScenario();
  const view = await mount({
    columns: options.columns ?? 120,
    rows: 30,
    ...(options.display === undefined ? {} : { display: options.display }),
    snapshots: new Map([
      [OFFICES.dipsaus, { ...snapshot, stories: options.stories ?? snapshot.stories }],
    ]),
    chain: options.chain ?? chain,
    milestones: options.milestones ?? milestones,
    gates,
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  await view.ui.press("3");
  await view.ui.press("right");
  await view.ui.waitFor("NO MILESTONE");
  return { view, scenario: { snapshot, chain, gates } };
}

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

function lines(frame: string): string[] {
  return frame.split("\n").map((line) => line.trimEnd());
}

function storyEvent(seq: number, view: StoryView, from: string): Event {
  return {
    cursor: { stream: STREAM, seq },
    at: "2026-10-14T10:05:00.000Z",
    type: "story.state",
    data: { story: view.story, key: view.key, from, to: view.lifecycle, view },
  } as Event;
}

/** What the engine answers once DIPO-30 started: only DIPO-32 can start. */
function leaveReady(session: { milestones: unknown }) {
  session.milestones = {
    now: {
      canStart: [{ story: "DIPO-32", key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C32" }],
      waiting: 1,
      notReady: 1,
    },
    milestones: [],
    done: 1,
  };
}

function golden(key: string): StoryView {
  const view = goldenSnapshots.get(OFFICES.dipsaus)?.stories.find((story) => story.key === key);
  if (view === undefined) throw new Error(`no story ${key}`);
  return view;
}

const queued = (n: number, title: string, column: string, extra: Record<string, unknown> = {}) =>
  ({
    key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B${String(n).padStart(3, "0")}`,
    story: `DIPO-${n}`,
    provisional: false,
    title,
    lifecycle: column === "ready" || column === "waiting" ? "Ready" : "Refined",
    tier: "M",
    column,
    ...extra,
  }) as unknown as StoryView;
const failure = (rule: string, text: string) => ({
  rule,
  text,
  message: `ready X failed ${rule}: ${text}`,
});
const level = (...ids: number[]) => ids.map((n) => `DIPO-${n}`);

const ref = (n: number) => ({
  story: `DIPO-${n}`,
  key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B${String(n).padStart(3, "0")}`,
});

/** The ux-spec's S2b scenario: DIPO-447 parked on the Desk, DIPO-452 next up, 418 Done. */
function queueScenario() {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const stories = [
    queued(452, "File every idea as a draft", "ready"),
    queued(448, "Keep session decisions", "waiting", { waitingOn: ["DIPO-447"] }),
    queued(449, "Plan in the TUI", "waiting", { waitingOn: ["DIPO-447"] }),
    queued(450, "File confirmed stories", "waiting", { waitingOn: ["DIPO-449"] }),
    queued(453, "Retro view", "waiting", { waitingOn: ["DIPO-452"] }),
    queued(116, "Skills and plugins", "refined", {
      tier: "L",
      gateFailures: [failure("R15", "2 unknowns")],
    }),
    queued(288, "Yarn, bun.lockb, pnpm", "refined", {
      gateFailures: [failure("R09", "no test plan")],
    }),
    ...Array.from({ length: 418 }, (_, i) => queued(1000 + i, `Done ${i}`, "done")),
  ];
  const node = (n: number, state: string, unblocks: number[]) => ({
    story: `DIPO-${n}`,
    key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B${String(n).padStart(3, "0")}`,
    state,
    unblocks: level(...unblocks),
  });
  const chain = {
    rows: [
      { levels: [level(447), level(448, 449), level(450), level(451)], parked: "DIPO-447" },
      { levels: [level(452), level(453)] },
    ],
    nodes: [
      node(447, "parked", [448, 449]),
      node(448, "waiting", []),
      node(449, "waiting", [450]),
      node(450, "waiting", [451]),
      node(452, "moving", [453]),
      node(453, "waiting", []),
    ],
  };
  const gate = {
    story: "DIPO-452",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B452",
    passed: true,
    failures: [],
    warnings: [{ rule: "R29", message: "ready DIPO-452 warning R29: no test file" }],
    rules: 31,
    touches: ["engine/src/backlog/", "contract/src/office.ts"],
  };
  return {
    snapshot: { ...base, work: [], stories, questions: [], gates: [] } as typeof base,
    chain,
    // The engine's answer: one group of the stories without a milestone, with the chain of the mock.
    milestones: {
      now: { canStart: [ref(452)], waiting: 4, notReady: 2 },
      milestones: [
        {
          title: "NO MILESTONE",
          description: "",
          done: 418,
          total: 425,
          ready: 1,
          notYet: { unknowns: 0, waiting: 4, other: 2 },
          open: [452, 448, 449, 450, 453, 116, 288].map(ref),
          chain: chain.rows,
        },
      ],
      done: 418,
    },
    gates: new Map([["DIPO-452", gate]]),
  };
}

describe("queue view", () => {
  it("now lists only what can start, with the slots and a count of what it leaves out", async () => {
    const { ui } = await openQueue();
    await ui.waitFor("Gate     ✓ 28 rules");
    const frame = lines(ui.frame());
    expect(frame[0]).toMatch(
      /^dipo \/ dipsaus-orchestrator {3}\+1 elsewhere · O +! 2 for you {4}● daemon live {4}\d\d:\d\d$/,
    );
    expect(frame.slice(1, 14)).toEqual([
      "1 Desk 2    2 Floor 3    3 Queue 2·1    4 Retro                                                               now  plan",
      "─".repeat(119),
      "CAN START NOW                                              2  │  READY · tier S · next up",
      "▌ → DIPO-30   Add park reasons to digest      S  next up      │  DIPO-30 Add park reasons to digest",
      "  → DIPO-32   Desk sort order                 M  ready        │",
      "                                                              │  Gate     ✓ 28 rules",
      "SLOTS                                              3 running  │  Needs    all done",
      "                                                              │  Unblocks -",
      "  1 waiting on a dependency · 2 not Ready yet                 │  Touches  -",
      "  → plan view shows them by milestone                         │",
      "                                                              │  Starts on r, or by itself as next up once",
      "                                                              │  its files overlap no running story.",
      "                                                              │",
    ]);
    // A waiting, a Refined, a running and a draft story are not in the list of what can start.
    for (const id of ["DIPO-31", "DIPO-33", "DIPO-24"]) expect(ui.frame()).not.toContain(id);
    expect(ui.frame()).not.toContain("DRAFT");
    expect(frame.at(-1)).toMatch(/⏎ story {3}←→ view/);
  });

  it("leaves a Ready story with a dependency that is not Done out of the list and out of its Ready count", async () => {
    const { snapshot, chain } = queueScenario();
    const view = await mount({
      columns: 120,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, snapshot]]),
      chain,
    });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("3");
    await view.ui.waitFor("CAN START NOW");
    const frame = view.ui.frame();
    // 452 can start; 448, 449, 450 and 453 wait on a dependency that is not Done.
    expect(frame).toContain("DIPO-452");
    expect(frame).not.toMatch(/○ DIPO-4/);
    expect(frame).toContain("4 waiting on a dependency · 2 not Ready yet");
    expect(frame).toMatch(/CAN START NOW +1 /);
  });

  it("plan lists the open stories of a group with the reason column, folds past the fourth and previews the focused group", async () => {
    const { view } = await openScenario();
    const frame = lines(view.ui.frame());
    expect(frame.slice(3, 10)).toEqual([
      "▌ NO MILESTONE                        ━━━━━━━━━━━━━━ 418/425  │  STORIES · NO MILESTONE",
      "  → DIPO-452  File every idea as a draft    M  next up        │",
      "  ○ DIPO-448  Keep session decisions        M  needs 447✗     │  Progress ━━━━━━━━━━━━━━ 418 of 425 done",
      "  ○ DIPO-449  Plan in the TUI               M  needs 447✗     │  Ready    1",
      "  ○ DIPO-450  File confirmed stories        M  needs 449      │  Not yet  4 wait, 2 other",
      "    + 3 more · ⏎ unfolds                                      │",
      "                                                              │  CHAIN",
    ]);
    expect(frame[10]).toMatch(/^ {2}\. show done stories \(418\)/);
  });

  it("prints Gate ✓ N rules from story.gate and reads it for each selected story", async () => {
    const { view } = await openScenario();
    await view.ui.press("j");
    await view.ui.waitFor("Gate     ✓ 31 rules · 1 warning R29");
    const gates = () => view.session.reads.filter((read) => read.name === "story.gate");
    expect(gates().at(-1)).toEqual({
      name: "story.gate",
      args: { office: OFFICES.dipsaus, story: "DIPO-452" },
    });
    const before = gates().length;
    await view.ui.press("j");
    await view.ui.waitFor("▌ ○ DIPO-448");
    await view.ui.waitFor("WAITING ON A DEPENDENCY · tier M");
    expect(view.ui.frame()).toContain("Waiting on DIPO-447");
    expect(view.ui.frame()).toContain("Needs    447✗");
    expect(gates()).toHaveLength(before + 1);
  });

  it("never shows a Refined row and its preview with different gate states (DIPO-530)", async () => {
    const { snapshot, chain, gates, milestones } = queueScenario();
    const read = new Map<string, unknown>([
      [
        "DIPO-116",
        {
          story: "DIPO-116",
          key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B116",
          passed: true,
          failures: [],
          rules: 28,
        },
      ],
      ...gates,
    ]);
    const view = await mount({
      columns: 120,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, snapshot]]),
      chain,
      milestones,
      gates: read,
    });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("3");
    await view.ui.press("right");
    await focus(view.ui, "DIPO-116");
    // The snapshot lists a failed rule for DIPO-116; the read says the gate passes: both say so.
    await view.ui.waitFor("Gate     ✓ 28 rules");
    const frame = view.ui.frame();
    expect(frame).toMatch(/▌ ✓ DIPO-116 .*gate passes/);
    expect(frame).not.toContain("✗ DIPO-116");
  });

  it("shows a failed gate rule with its text for a Refined story", async () => {
    const { snapshot, chain, gates, milestones } = queueScenario();
    const refined = new Map<string, unknown>([
      [
        "DIPO-116",
        {
          story: "DIPO-116",
          key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B116",
          passed: false,
          failures: [{ rule: "R15", message: "ready DIPO-116 failed R15: 2 unknowns" }],
          rules: 28,
        },
      ],
      ...gates,
    ]);
    const view = await mount({
      columns: 120,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, snapshot]]),
      chain,
      milestones,
      gates: refined,
    });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("3");
    await view.ui.press("right");
    await focus(view.ui, "DIPO-116");
    await view.ui.waitFor("▌ ✗ DIPO-116");
    await view.ui.waitFor("Gate     ✗ R15 2 unknowns");
  });

  it("shows a Refined dependency as Refined, not Ready yet with its first gate failure, in the preview (DIPO-484)", async () => {
    const { snapshot, chain, gates, milestones } = queueScenario();
    const stories = [
      ...snapshot.stories,
      queued(454, "Show the spend", "waiting", { waitingOn: ["DIPO-116"] }),
    ];
    const refinedChain = {
      rows: [...chain.rows, { levels: [level(116), level(454)] }],
      nodes: [
        ...chain.nodes,
        {
          story: "DIPO-116",
          key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B116",
          state: "refined",
          reason: "2 unknowns",
          unblocks: level(454),
        },
      ],
    };
    const open = [
      ...milestones.milestones[0]!.open,
      { story: "DIPO-454", key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B454" },
    ];
    const view = await mount({
      columns: 120,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, { ...snapshot, stories }]]),
      chain: refinedChain,
      milestones: { ...milestones, milestones: [{ ...milestones.milestones[0]!, open }] },
      gates,
    });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("3");
    await view.ui.press("right");
    await focus(view.ui, "DIPO-454");
    const frame = await view.ui.waitFor("Refined  DIPO-116");
    // The row says the number; the preview says why it is not Ready.
    expect(frame).toMatch(/needs 116 /);
    expect(frame).toContain("Needs    116◌ Refined");
    expect(frame).toContain("Refined  DIPO-116 Refined, not Ready yet: 2 unknowns");
  });

  it("draws the arrows and marks of the chain with the ascii twins", async () => {
    const { view } = await openScenario({ display: { color: false, ascii: true } });
    const frame = await view.ui.waitFor("CHAIN");
    expect(frame).toContain("447x -> 448 - 449 -> 450 -> 451");
    expect(frame).toContain("452  -> 453");
    await view.ui.press("j");
    await view.ui.press("j");
    expect(await view.ui.waitFor("needs 447x")).toMatch(/needs 447x/);
  });

  it("shows Done stories after ., with the count on the toggle", async () => {
    const { ui } = await openQueue(120, "plan");
    expect(ui.frame()).not.toContain("DIPO-12");
    expect(ui.frame()).toContain(". show done stories (1)");
    await ui.press(".");
    const frame = await ui.waitFor("✓ DIPO-12");
    expect(frame).toContain("✓ DIPO-12   Office registry");
    expect(frame).toContain(". hide done stories (1)");
    await ui.press(".");
    await ui.waitFor(". show done stories (1)");
    expect(ui.frame()).not.toContain("DIPO-12");
    // `now` has no Done stories to show: the key is not offered there.
    await ui.press("left");
    await ui.waitFor("CAN START NOW");
    expect(ui.frame()).not.toContain("show done");
  });

  it("shows no preview below 100 columns and keeps every line in the terminal", async () => {
    for (const columns of [99, 80, 60]) {
      const { ui } = await openQueue(columns);
      const shown = lines(ui.frame());
      expect(ui.frame()).not.toContain("Gate ");
      for (const line of shown) expect(line.length).toBeLessThanOrEqual(columns);
      expect(shown.at(-1)).toContain("? keys");
    }
  });
});

describe("R runs stories", () => {
  it("shows a run's started and skipped stories on one ticker line, as an event with its time (DIPO-530)", async () => {
    const { ui, session } = await openQueue();
    session.runReply = () => ({
      ok: true,
      result: {
        started: [{ story: "DIPO-30", key: KEY_30, run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0R30" }],
        skipped: [
          { story: "DIPO-31", key: KEY_31, reason: "dependency" },
          { story: "DIPO-32", key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C32", reason: "starting" },
        ],
      },
      changed: false,
    });
    await ui.press("r");
    const done = await ui.waitFor("run DIPO-30: done");
    const ticker = lines(done).filter((line) => line.includes("skipped"));
    expect(ticker).toHaveLength(1);
    expect(ticker[0]).toStartWith(
      "10:04 run DIPO-30: done  ·  started DIPO-30  ·  skipped DIPO-31: a dependency is not Done (needs DIPO-21)  ·  skipp",
    );
    // The next key leaves it in the ticker as the newest event, until a newer one comes.
    await ui.press("j");
    await ui.waitFor("▌ → DIPO-32");
    expect(ui.frame()).toContain("10:04 run DIPO-30: done");
  });

  it("shows the decision at once and the story in setup from it: the answer's cursor is the decision's own entry (DIPO-456)", async () => {
    const { ui, session } = await openQueue();
    // work.run answers at its decision; its one change moves the story out of Ready.
    session.runReply = () => ({
      ok: true,
      result: {
        started: [{ story: "DIPO-30", key: KEY_30, run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0R30" }],
        skipped: [{ story: "DIPO-32", key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C32", reason: "starting" }],
      },
      changed: true,
      cursor: { stream: STREAM, seq: 9 },
    });
    await ui.press("r");
    await ui.waitFor("waiting for the office stream");
    const starting = { ...golden(KEY_30), column: "running" } as StoryView;
    leaveReady(session);
    session.active(STREAM)?.options.onEvent(storyEvent(9, starting, "Ready"));
    const done = await ui.waitFor("run DIPO-30: done");
    expect(done).toContain("started DIPO-30");
    expect(done).toContain("skipped DIPO-32: already starting");
    expect(done).not.toContain("→ DIPO-30");
    expect(done).not.toContain("wait for its reply");
    // A second u is sent at once: nothing waits for the first start's setup.
    await ui.press("r");
    expect(ui.frame()).not.toContain("wait for its reply");
    expect(session.commands).toHaveLength(2);
  });

  it("sends work.run with the selected story; done once the stream passes the reply cursor", async () => {
    const { ui, session } = await openQueue();
    const reply = Promise.withResolvers<unknown>();
    session.runReply = () => reply.promise;
    await ui.press("r");
    await ui.waitFor("run DIPO-30: sending");
    expect(session.commands).toEqual([
      {
        name: "work.run",
        args: { stories: [KEY_30] },
        options: { office: OFFICES.dipsaus, requestId: "01J9ZK5Q8W3V4X6Y7Z8A9B0R01" },
      },
    ]);

    reply.resolve({
      ok: true,
      result: {
        started: [{ story: "DIPO-30", key: KEY_30, run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0R30" }],
        skipped: [],
      },
      changed: true,
      cursor: { stream: STREAM, seq: 9 },
    });
    const syncing = await ui.waitFor("waiting for the office stream");
    expect(syncing).toContain("started DIPO-30");

    // Seq 8 is not yet the reply cursor; seq 9 is.
    const office = session.active(STREAM);
    const running = { ...golden(KEY_30), lifecycle: "In Progress", column: "running" } as StoryView;
    leaveReady(session);
    office?.options.onEvent(storyEvent(8, running, "Ready"));
    await ui.waitFor("▌ → DIPO-32");
    expect(ui.frame()).toContain("waiting for the office stream");
    // The story left the Ready group; the selection stays on the row now in its place.
    expect(ui.frame()).not.toContain("→ DIPO-30");
    office?.options.onEvent(storyEvent(9, running, "Ready"));
    const done = await ui.waitFor("run DIPO-30: done");
    expect(done).toContain("started DIPO-30");
  });

  it("counts a re-read after the reply as caught up", async () => {
    const { ui, session } = await openQueue();
    session.runReply = () => ({
      ok: true,
      result: {
        started: [{ story: "DIPO-30", key: KEY_30, run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0R30" }],
        skipped: [],
      },
      changed: true,
      cursor: { stream: STREAM, seq: 9 },
    });
    await ui.press("r");
    await ui.waitFor("waiting for the office stream");
    // A history gap: the store reads the snapshot again, at seq 2, before seq 9 came.
    const base = goldenSnapshots.get(OFFICES.dipsaus)!;
    session.nextSnapshots.set(OFFICES.dipsaus, {
      ...base,
      cursor: { stream: STREAM, seq: 2 },
    } as typeof base);
    const stream = session.active(STREAM)!;
    stream.active = false;
    stream.options.onEnded?.({ code: "stream.resetRequired", message: "gap", retryable: false });
    await ui.waitFor("run DIPO-30: done");
  });

  it("handles RR in one write: the first R sends, the second is refused, and the refusal clears when the run ends", async () => {
    const { ui, session } = await openQueue();
    const reply = Promise.withResolvers<unknown>();
    session.runReply = () => reply.promise;
    await ui.press("rr");
    await ui.waitFor("run DIPO-30 is being sent; wait for its reply");
    expect(session.commands).toHaveLength(1);
    reply.resolve({ ok: true, result: { started: [], skipped: [] }, changed: false });
    await ui.waitFor("run DIPO-30: done");
    expect(ui.frame()).not.toContain("wait for its reply");
  });

  it("clears a refusal on the next key", async () => {
    const { ui, session } = await openQueue();
    session.runReply = () => new Promise(() => {});
    await ui.press("r");
    await ui.press("r");
    await ui.waitFor("wait for its reply");
    await ui.press("j");
    await ui.waitFor("▌ → DIPO-32");
    expect(ui.frame()).not.toContain("wait for its reply");
  });

  it("refuses a second R while the first run waits for the office stream, and keeps its lines", async () => {
    const { ui, session } = await openQueue();
    session.runReply = () => ({
      ok: true,
      result: {
        started: [{ story: "DIPO-30", key: KEY_30, run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0R30" }],
        skipped: [],
      },
      changed: true,
      cursor: { stream: STREAM, seq: 9 },
    });
    await ui.press("r");
    await ui.waitFor("waiting for the office stream");
    await ui.press("r");
    await ui.waitFor("waits for the office stream; wait until it is done");
    expect(session.commands).toHaveLength(1);
  });

  it("sends the selected Ready story and shows a dependency skip with its reason", async () => {
    const { ui, session } = await openQueue();
    session.runReply = () => ({
      ok: true,
      result: { started: [], skipped: [{ story: "DIPO-31", key: KEY_31, reason: "dependency" }] },
      changed: false,
    });
    await ui.press("r");
    const frame = await ui.waitFor("run DIPO-30: done");
    expect(frame).toContain("skipped DIPO-31: a dependency is not Done (needs DIPO-21)");
    expect(session.commands.map((command) => command.args)).toEqual([{ stories: [KEY_30] }]);
  });

  it("sends the waiting story when it is selected", async () => {
    const { ui, session } = await openQueue(120, "plan");
    await focus(ui, "DIPO-31");
    await ui.waitFor("▌ ○ DIPO-31");
    await ui.press("r");
    await ui.waitFor("run DIPO-31: done");
    expect(session.commands.map((command) => command.args)).toEqual([{ stories: [KEY_31] }]);
  });

  it("shows an error in the footer and retries a retryable one with Ctrl-R and the same request id", async () => {
    const { ui, session } = await openQueue();
    let calls = 0;
    session.runReply = () => {
      calls += 1;
      return calls === 1
        ? {
            ok: false,
            error: { code: "engine.recovering", message: "the daemon recovers", retryable: true },
          }
        : { ok: true, result: { started: [], skipped: [] }, changed: false };
    };
    await ui.press("r");
    const failed = await ui.waitFor("engine.recovering: the daemon recovers");
    expect(failed).toContain("^R retry");
    await ui.press("ctrl-r");
    const retried = await ui.waitFor("no Ready story to start");
    expect(retried).not.toContain("^R retry");
    const ids = session.commands.map(
      (command) => (command.options as { requestId: string }).requestId,
    );
    expect(ids).toEqual(["01J9ZK5Q8W3V4X6Y7Z8A9B0R01", "01J9ZK5Q8W3V4X6Y7Z8A9B0R01"]);
  });

  it("offers no retry for an error that is not retryable", async () => {
    const { ui, session } = await openQueue();
    session.runReply = () => ({
      ok: false,
      error: { code: "daemon.draining", message: "scheduling is off", retryable: false },
    });
    await ui.press("r");
    expect(await ui.waitFor("daemon.draining: scheduling is off")).not.toContain("^R");
    await ui.press("ctrl-r");
    expect(session.commands).toHaveLength(1);
  });

  it("sends nothing while the connection is lost", async () => {
    const { ui, session } = await openQueue();
    session.setState("reconnecting");
    await ui.waitFor("lost the daemon, reconnecting…");
    await ui.press("r");
    expect(session.commands).toEqual([]);
  });
});

describe("run now on r (DIPO-479)", () => {
  it("does nothing on R in the queue", async () => {
    const { ui, session } = await openQueue();
    await ui.press("R");
    await Bun.sleep(100);
    expect(session.commands.some((c) => c.name === "work.run")).toBe(false);
  });
});

async function openRefined(columns = 120) {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const stories = [
    queued(501, "Passing story", "refined", { gatePasses: true }),
    queued(502, "Failing story", "refined", {
      gateFailures: [failure("R09", "no test plan")],
    }),
    queued(503, "Second passing", "refined", { gatePasses: true }),
    queued(504, "Ready already", "ready"),
  ];
  const view = await mount({
    columns,
    rows: 30,
    snapshots: new Map([[OFFICES.dipsaus, { ...base, work: [], stories } as typeof base]]),
    gates: new Map<string, unknown>([
      [
        "DIPO-502",
        {
          story: "DIPO-502",
          key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B502",
          passed: false,
          failures: [{ rule: "R09", message: "ready DIPO-502 failed R09: no test plan" }],
          rules: 28,
        },
      ],
    ]),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  await view.ui.press("3");
  await view.ui.press("right");
  await view.ui.waitFor("NO MILESTONE");
  return view;
}

describe("setting Refined stories Ready from the Queue (DIPO-482)", () => {
  const PR = "https://github.com/o/r/pull/8";

  it("shows on each Refined row that the gate passes, or its first failure", async () => {
    const { ui } = await openRefined();
    const frame = ui.frame();
    expect(frame).toMatch(/✓ DIPO-501 +Passing story +M +gate passes/);
    expect(frame).toMatch(/✗ DIPO-502 +Failing story +M +no test plan/);
    expect(frame).toMatch(/✓ DIPO-503 +Second passing +M +gate passes/);
  });

  it("ends the preview of a Refined story with the next step (DIPO-496)", async () => {
    const { ui } = await openRefined();
    await ui.press("j");
    await ui.waitFor("▌ ✓ DIPO-501");
    await ui.waitFor("Next  space then Y here, or dipo ready DIPO-501");
    await ui.press("j");
    await ui.waitFor("▌ ✗ DIPO-502");
    await ui.waitFor("Next  fix R09, then set it Ready");
  });

  it("reads gate not checked yet on a Refined row with no decision for its content (DIPO-496)", async () => {
    const base = goldenSnapshots.get(OFFICES.dipsaus)!;
    const view = await mount({
      columns: 120,
      rows: 30,
      snapshots: new Map([
        [
          OFFICES.dipsaus,
          {
            ...base,
            work: [],
            stories: [queued(505, "Unchecked", "refined"), queued(506, "Unchecked too", "refined")],
          } as typeof base,
        ],
      ]),
    });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("3");
    await view.ui.press("right");
    // The selected row shows what its preview read; the others show the stored decision (none).
    await view.ui.waitFor("not checked");
  });

  it("marks with space, lists the marked ones in one confirm on Y, and shows the result per story", async () => {
    const { ui, session } = await openRefined();
    // Ready is the first group; move down onto the Refined rows.
    await ui.press("j");
    await ui.press(" ");
    await ui.press("j");
    await ui.press(" ");
    await ui.press("j");
    await ui.press(" ");
    expect(ui.frame()).toMatch(/ ●✗ DIPO-502/);
    expect(ui.frame()).toMatch(/▌●✓ DIPO-503/);
    session.commandReply = (name) =>
      name === "story.ready"
        ? {
            ok: true,
            changed: true,
            result: {
              queued: ["DIPO-501", "DIPO-503"],
              refused: [{ story: "DIPO-502", messages: ["R09: no test plan"] }],
              flush: { state: "opened", branch: "dipo/backlog-1", pr: PR },
            },
            cursor: { stream: STREAM, seq: 9 },
          }
        : undefined;
    expect(session.commands.filter((sent) => sent.name === "story.ready")).toEqual([]);
    await ui.press("Y");
    const asked = await ui.waitFor("Ready?");
    expect(asked).toContain("Set DIPO-501, DIPO-502, DIPO-503 Ready?");
    expect(session.commands.filter((sent) => sent.name === "story.ready")).toEqual([]);
    await ui.press("y");
    const shown = await ui.waitFor("SET READY");
    expect(session.commands.find((sent) => sent.name === "story.ready")).toMatchObject({
      args: { stories: ["DIPO-501", "DIPO-502", "DIPO-503"] },
    });
    expect(shown).toContain(`DIPO-501  waiting for the backlog PR ${PR}`);
    expect(shown).toContain(`DIPO-503  waiting for the backlog PR ${PR}`);
    expect(shown).toContain("DIPO-502  refused: R09: no test plan");
    // The marks were used up.
    expect(shown).not.toMatch(/●[✓✗] DIPO/);
  });

  it("sets the focused story when none is marked, and marks only Refined rows", async () => {
    const { ui, session } = await openRefined();
    // The first row is a Ready story: it cannot be marked, and Y has nothing to set.
    await ui.press(" ");
    await ui.waitFor("only a Refined story can be marked");
    await ui.press("Y");
    await ui.waitFor("select a Refined story first");
    await ui.press("j");
    await ui.press("Y");
    const asked = await ui.waitFor("Ready?");
    expect(asked).toContain("Set DIPO-501 Ready?");
    await ui.press("n");
    expect(session.commands.filter((sent) => sent.name === "story.ready")).toEqual([]);
  });
});

/** The preview's lines: the part of each frame line right of the pane, trimmed. */
function previewOf(frame: string): string[] {
  return lines(frame).map((line) => {
    const at = line.indexOf("│  ");
    return at === -1 ? "" : line.slice(at + 3).trimEnd();
  });
}

const STORY_LINE =
  "As maintainer I want every failed rule named in the preview so that I can fix a story without the decision file.";

/** Opens `plan` focused on DIPO-610, a Refined story whose gate read is `gate`. */
async function openGate(gate: Record<string, unknown>) {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const stories = [
    queued(610, "Name every failed rule", "refined", {
      gateFailures: [failure("R05", "Story line holds a backtick; write it in plain words")],
    }),
  ];
  const view = await mount({
    columns: 120,
    rows: 30,
    snapshots: new Map([[OFFICES.dipsaus, { ...base, work: [], stories } as typeof base]]),
    gates: new Map<string, unknown>([
      ["DIPO-610", { story: "DIPO-610", key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B610", rules: 29, ...gate }],
    ]),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  await view.ui.press("3");
  await view.ui.press("right");
  await focus(view.ui, "DIPO-610");
  return view;
}

/** A failure of DIPO-610 as a `story.gate` that names its rule sends it. */
const named = (rule: string, name: string, text: string) => ({
  rule,
  name,
  text,
  message: `ready DIPO-610 failed ${rule}: ${text}`,
});

describe("the preview names every failed rule and shows the Story line (DIPO-616)", () => {
  it("lists each failure with its id, name and text, and names the rules to fix", async () => {
    const view = await openGate({
      passed: false,
      storyLine: STORY_LINE,
      failures: [
        named("R05", "Story line", "Story line holds a backtick; write it in plain words"),
        named("R05", "Story line", "Story line holds code (`a.b()`); write it in plain words"),
        named("R17", "Role", "needs a role label role:<name>; the roster has developer"),
      ],
    });
    const frame = await view.ui.waitFor("2 rules fail");
    const preview = previewOf(frame);
    const at = preview.indexOf("Gate     ✗ 2 rules fail");
    // At 120 columns the preview is 54 wide: each entry wraps under its id.
    expect(preview.slice(at, at + 7)).toEqual([
      "Gate     ✗ 2 rules fail",
      "         R05 Story line: Story line holds a backtick;",
      "             write it in plain words",
      "         R05 Story line: Story line holds code",
      "             (`a.b()`); write it in plain words",
      "         R17 Role: needs a role label role:<name>; the",
      "             roster has developer",
    ]);
    const next = preview.findIndex((line) => line.startsWith("Next  "));
    expect(
      preview
        .slice(next, next + 2)
        .join(" ")
        .replace(/ +/g, " "),
    ).toBe("Next fix the Story line (R05) and the Role (R17), then set it Ready");
    // The Story line sits under the title, wrapped to the preview's width.
    const title = preview.indexOf("DIPO-610 Name every failed rule");
    expect(preview.slice(title + 1, title + 4)).toEqual([
      "As maintainer I want every failed rule named in the",
      "preview so that I can fix a story without the decision",
      "file.",
    ]);
    // The row's reason column still shows the first failure's text, cut to the column.
    expect(frame).toMatch(/▌ ✗ DIPO-610 .* Story line hol…│/);
  });

  it("shows a Ready story's Story line under its title in now and still ends with its start lines", async () => {
    const base = goldenSnapshots.get(OFFICES.dipsaus)!;
    const view = await mount({
      columns: 120,
      rows: 30,
      snapshots: new Map([
        [
          OFFICES.dipsaus,
          {
            ...base,
            work: [],
            stories: [queued(611, "Show the Story line", "ready")],
          } as typeof base,
        ],
      ]),
      milestones: {
        now: { canStart: [ref(611)], waiting: 0, notReady: 0 },
        milestones: [],
        done: 0,
      },
      gates: new Map<string, unknown>([
        [
          "DIPO-611",
          {
            story: "DIPO-611",
            key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B611",
            passed: true,
            failures: [],
            rules: 29,
            storyLine: STORY_LINE,
          },
        ],
      ]),
    });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("3");
    const all = previewOf(await view.ui.waitFor("Gate     ✓ 29 rules"));
    const preview = all.slice(all.indexOf("READY · tier M · next up"));
    expect(preview.slice(0, 6)).toEqual([
      "READY · tier M · next up",
      "DIPO-611 Show the Story line",
      "As maintainer I want every failed rule named in the",
      "preview so that I can fix a story without the decision",
      "file.",
      "",
    ]);
    const shown = preview.filter((line) => line !== "");
    expect(shown.slice(-2)).toEqual([
      "Starts on r, or by itself as next up once",
      "its files overlap no running story.",
    ]);
  });

  it("shows each failure's id and message and no Story line from an engine without names", async () => {
    const view = await openGate({
      passed: false,
      failures: [
        { rule: "R05", message: "ready DIPO-610 failed R05: Story line holds a backtick" },
        { rule: "R17", message: "ready DIPO-610 failed R17: needs a role label" },
      ],
    });
    const frame = await view.ui.waitFor("Gate     ✗ R05");
    const preview = previewOf(frame);
    const title = preview.indexOf("DIPO-610 Name every failed rule");
    expect(preview[title + 1]).toBe("");
    const at = preview.findIndex((line) => line.startsWith("Gate "));
    // As before names: the line and each further failure are cut to the preview's width.
    expect(preview.slice(at, at + 2)).toEqual([
      "Gate     ✗ R05 Story line holds a backtick; write it i",
      "           R17 ready DIPO-610 failed R17: needs a role",
    ]);
    expect(frame).toContain("Next  fix R05, R17, then set it Ready");
  });
});
