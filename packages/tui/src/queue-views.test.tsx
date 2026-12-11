// The Queue's two views (DIPO-532): `10-queue-now.txt` and `11-queue-plan.txt` cell for cell, the
// arrow keys that switch them and the choice that survives a restart, a Ready story with an open
// dependency in neither list, and ⏎ on a milestone head and on `+ N more`.

import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { Event, StoryView } from "@dipsaus-orchestrator/contract";

import { goldenHello, goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";
import { fileQueueView, memoryQueueView } from "./queue-view";

const mounted: { unmount(): Promise<void> }[] = [];
const STREAM = `office:${OFFICES.dipsaus}`;
const keyOf = (n: number) => `sto_01J9ZK5Q8W3V4X6Y7Z8A9B${String(n).padStart(3, "0")}`;
const id = (n: number) => `DIPO-${n}`;

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

function story(
  n: number,
  title: string,
  column: string,
  extra: Record<string, unknown> = {},
): StoryView {
  return {
    key: keyOf(n),
    story: id(n),
    provisional: false,
    title,
    lifecycle: column === "ready" || column === "waiting" ? "Ready" : "Refined",
    tier: "M",
    column,
    ...extra,
  } as unknown as StoryView;
}
const failure = (text: string) => ({ rule: "R15", text, message: `ready X failed R15: ${text}` });
const ref = (n: number) => ({ story: id(n), key: keyOf(n) });
const level = (...ns: number[]) => ns.map(id);
const node = (n: number, state: string, unblocks: number[], reason?: string) => ({
  story: id(n),
  key: keyOf(n),
  state,
  unblocks: level(...unblocks),
  ...(reason === undefined ? {} : { reason }),
});

/** The office's counts and the spend of the mocks' header, and the events of their tickers. */
function stamp(view: Awaited<ReturnType<typeof mount>>, events: [number, string, number][]) {
  view.session.active("software")?.options.onEvent({
    cursor: { stream: "software", seq: 90 },
    at: "2026-11-28T14:02:00.000Z",
    type: "office.summary",
    data: {
      ...goldenHello.offices[0],
      office: OFFICES.dipsaus,
      slots: 3,
      running: 1,
      waitingOnMaintainer: 2,
      ready: 2,
      dayUsage: { tokens: 1_200_000, alert: false, estimatedCost: 6.4 },
    },
  } as Event);
  for (const [seq, other] of [
    [91, OFFICES.couchcade],
    [92, OFFICES.slaydoku],
  ] as const) {
    view.session.active("software")?.options.onEvent({
      cursor: { stream: "software", seq },
      at: "2026-11-28T14:02:00.000Z",
      type: "office.summary",
      data: { ...goldenHello.offices[0], office: other, waitingOnMaintainer: 0 },
    } as Event);
  }
  const office = view.session.active(STREAM);
  for (const [seq, time, n] of events) {
    office?.options.onEvent({
      cursor: { stream: STREAM, seq },
      at: `2026-11-28T${time}:00.000Z`,
      type: "story.state",
      data: {
        story: id(n),
        key: keyOf(n),
        from: "Refined",
        to: "Ready",
        view: story(n, "x", "ready"),
      },
    } as Event);
  }
}

const SKILLS = "Write proposed decision 0023 on granting skills and plugins to each session";
const SKILLS_LINE =
  "As maintainer I want a proposed decision on how each session is granted skills and plugins so that every role gets only what it needs.";

/** The mock of `now`: two stories can start, two wait, three are not Ready yet. */
function nowScenario() {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const stories = [
    story(519, SKILLS, "ready"),
    story(521, "Show granted skills in the card", "ready", { tier: "S" }),
    story(518, "Run the skills and plugins in the box", "waiting", { waitingOn: level(519) }),
    story(523, "One standing chat in threads", "waiting", { waitingOn: level(522) }),
    story(116, "Propose decision 0023 on granting skills", "refined", {
      gateFailures: [failure("replaced")],
    }),
    story(288, "Yarn, bun.lockb, pnpm", "refined", { gateFailures: [failure("no test plan")] }),
    story(522, "Decide ADR 0024, the chat", "refined", { gateFailures: [failure("1 unknown")] }),
    story(1, "An old story", "done"),
  ];
  return {
    snapshot: { ...base, work: [], stories, questions: [], gates: [] } as typeof base,
    milestones: {
      now: { canStart: [ref(519), ref(521)], waiting: 2, notReady: 3 },
      milestones: [],
      done: 470,
    },
    chain: {
      rows: [{ levels: [level(519), level(518)] }],
      nodes: [node(519, "moving", [518]), node(518, "waiting", [])],
    },
    gates: new Map([
      [
        id(519),
        {
          story: id(519),
          key: keyOf(519),
          passed: true,
          failures: [],
          warnings: [],
          rules: 31,
          touches: ["docs/decisions/", "packages/engine/src/workers/"],
          storyLine: SKILLS_LINE,
        },
      ],
    ]),
  };
}

const SECTION = (title: string, stories: number[], total: number, done: number, extra = {}) => ({
  id: `m-${title.slice(1, 2)}`,
  title,
  description: "",
  done,
  total,
  ready: 0,
  notYet: { unknowns: 0, waiting: 0, other: 0 },
  open: stories.map(ref),
  chain: [],
  ...extra,
});

/** The mock of `plan`: M3 finished, M4 with a story next up, M5 behind an open unknown, M6. */
function planScenario() {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const stories = [
    story(519, SKILLS, "ready"),
    story(518, "Run the skills and plugins in the box", "waiting", { waitingOn: level(519) }),
    story(116, "Propose decision 0023 on granting skills", "refined", {
      gateFailures: [failure("replaced")],
    }),
    story(522, "Decide ADR 0024, the chat", "refined", {
      tier: "S",
      gateFailures: [failure("1 unknown")],
    }),
    story(523, "One standing chat in threads", "waiting", { tier: "L", waitingOn: level(522) }),
    story(524, "Context with every message", "waiting", { waitingOn: level(523) }),
    story(525, "Action cards", "waiting", { waitingOn: level(523) }),
    story(526, "Read the context", "waiting", { waitingOn: level(523) }),
    story(529, "Context line", "waiting", { waitingOn: level(526) }),
    story(520, "Screens cell for cell", "refined", { gateFailures: [failure("1 unknown")] }),
    story(530, "Close the gaps to the mocks", "waiting", { waitingOn: level(520) }),
    ...Array.from({ length: 470 }, (_, i) => story(1000 + i, `Done ${i}`, "done")),
  ];
  const milestones = [
    SECTION("M3 Rituals", [], 36, 36, { id: "m-3" }),
    SECTION("M4 Roster", [519, 518, 116], 22, 19, {
      id: "m-4",
      description: "Skills and plugins.",
      ready: 1,
      chain: [{ levels: [level(519), level(518)] }],
    }),
    SECTION("M5 Conversation", [522, 523, 524, 525, 526, 529], 6, 0, {
      id: "m-5",
      description:
        "The chat: dipo's voice in every room, mapping your words to commands you confirm",
      ready: 0,
      notYet: { unknowns: 1, waiting: 5, other: 0 },
      chain: [{ levels: [level(522), level(523), level(524, 525, 526), level(529)] }],
      next: { story: id(522), text: "a spike: decide ADR 0024" },
      blocker: { story: id(522), why: "open unknown" },
    }),
    // Three of its five open stories have no row here yet: they count in `+ 3 more`.
    SECTION("M6 TUI v2", [520, 530, 531, 532, 533], 21, 16, {
      id: "m-6",
      notYet: { unknowns: 1, waiting: 4, other: 0 },
    }),
  ];
  return {
    snapshot: { ...base, work: [], stories, questions: [], gates: [] } as typeof base,
    milestones: {
      now: { canStart: [ref(519)], waiting: 7, notReady: 2 },
      milestones,
      done: 470,
    },
    chain: {
      rows: [
        { levels: [level(519), level(518)] },
        { levels: [level(522), level(523), level(524, 525, 526), level(529)] },
      ],
      nodes: [
        node(519, "moving", [518]),
        node(518, "waiting", []),
        node(522, "refined", [523], "1 unknown"),
        node(523, "waiting", [524, 525, 526]),
        node(524, "waiting", []),
        node(525, "waiting", []),
        node(526, "waiting", [529]),
        node(529, "waiting", []),
      ],
    },
  };
}

interface Scenario {
  readonly snapshot: ReturnType<typeof nowScenario>["snapshot"];
  readonly milestones: unknown;
  readonly chain: unknown;
  readonly gates?: ReadonlyMap<string, unknown>;
}

async function openMock(scenario: Scenario, view?: "plan") {
  const mountedView = await mount({
    columns: 113,
    rows: 30,
    snapshots: new Map([[OFFICES.dipsaus, scenario.snapshot]]),
    chain: scenario.chain,
    milestones: scenario.milestones,
    ...(scenario.gates === undefined ? {} : { gates: scenario.gates }),
    now: "2026-11-28T14:02:00.000Z",
  });
  mounted.push(mountedView.ui);
  await mountedView.ui.waitFor("daemon live");
  stamp(mountedView, [
    [100, "13:19", 519],
    [101, "14:01", 521],
  ]);
  await mountedView.ui.waitFor("$6.40 today");
  await mountedView.ui.press("3");
  if (view === "plan") await mountedView.ui.press("right");
  return mountedView;
}

describe("the Queue's views (DIPO-532)", () => {
  it("shows now as 10-queue-now.txt: only what can start, the slots and what it leaves out", async () => {
    const view = await openMock(nowScenario());
    await view.ui.waitFor("plan view shows them by milestone");
    await view.ui.waitFor("Touches  docs/decisions/");
    expectScreen(view.ui, "10-queue-now.txt");
  });

  it("shows plan as 11-queue-plan.txt: milestones with their bars, chain order, folds and the preview", async () => {
    const view = await openMock(planScenario(), "plan");
    await view.ui.waitFor("M5 Conversation");
    for (let i = 0; i < 5; i++) await view.ui.press("j");
    await view.ui.waitFor("MILESTONE · M5 Conversation");
    expectScreen(view.ui, "11-queue-plan.txt");
  });
});

describe("switching the views (DIPO-532)", () => {
  it("switches with the arrow keys, stops at the ends and keeps the choice for the next run", async () => {
    const kept = memoryQueueView();
    const first = await mount({ columns: 120, rows: 30, queueView: kept });
    mounted.push(first.ui);
    await first.ui.waitFor("daemon live");
    await first.ui.press("3");
    await first.ui.waitFor("CAN START NOW");
    expect(first.ui.frame()).toMatch(/\n1 Desk .* now {2}plan\n/);
    await first.ui.press("left");
    expect(first.ui.frame()).toContain("CAN START NOW");
    await first.ui.press("right");
    await first.ui.waitFor("NO MILESTONE");
    await first.ui.press("right");
    expect(first.ui.frame()).toContain("NO MILESTONE");
    expect(kept.read()).toBe("plan");
    await first.ui.unmount();
    mounted.pop();
    // A new run opens the Queue on the view that was left.
    const second = await mount({ columns: 120, rows: 30, queueView: kept });
    mounted.push(second.ui);
    await second.ui.waitFor("daemon live");
    await second.ui.press("3");
    await second.ui.waitFor("NO MILESTONE");
    await second.ui.press("left");
    await second.ui.waitFor("CAN START NOW");
    expect(kept.read()).toBe("now");
  });

  it("keeps the view in a file between processes, and opens on now when it holds nothing usable", () => {
    const dir = mkdtempSync(join(process.env["DIPO_TMP"] ?? "/tmp", "queue-view-"));
    try {
      const file = join(dir, "state", "tui.json");
      expect(fileQueueView(file).read()).toBe("now");
      fileQueueView(file).write("plan");
      expect(fileQueueView(file).read()).toBe("plan");
      Bun.write(file, "not json");
      expect(fileQueueView(file).read()).toBe("now");
      Bun.write(file, JSON.stringify({ queueView: "elsewhere", other: 1 }));
      expect(fileQueueView(file).read()).toBe("now");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("folding in plan (DIPO-532)", () => {
  it("folds a milestone's stories on ⏎ on its head and unfolds them on the next", async () => {
    const view = await openMock(planScenario(), "plan");
    await view.ui.waitFor("M4 Roster");
    await view.ui.press("j");
    expect(view.ui.frame()).toMatch(/▌ M4 Roster/);
    expect(view.ui.frame()).toContain("DIPO-518");
    await view.ui.press("enter");
    expect(view.ui.frame()).not.toContain("DIPO-518");
    expect(view.ui.frame()).toMatch(/▌ M4 Roster/);
    expect(view.ui.frame()).toContain("M5 Conversation");
    await view.ui.press("enter");
    await view.ui.waitFor("DIPO-518");
  });

  it("shows four stories of a milestone and folds the rest behind + N more, which ⏎ unfolds", async () => {
    const view = await openMock(planScenario(), "plan");
    await view.ui.waitFor("M5 Conversation");
    const frame = view.ui.frame();
    for (const shown of ["DIPO-522", "DIPO-523", "DIPO-524", "DIPO-525"]) {
      expect(frame).toContain(shown);
    }
    for (const folded of ["DIPO-526", "DIPO-529"]) expect(frame).not.toContain(folded);
    expect(frame).toContain("+ 2 more · ⏎ unfolds");
    // Heads 0, 1 (M4) and its 3 stories, then M5 and its four: the line is the 11th row.
    for (let i = 0; i < 10; i++) await view.ui.press("j");
    expect(view.ui.frame()).toMatch(/▌ {3}\+ 2 more/);
    await view.ui.press("enter");
    await view.ui.waitFor("DIPO-529");
    expect(view.ui.frame()).not.toContain("+ 2 more");
    // The focus moved to the first story the line unfolded.
    expect(view.ui.frame()).toMatch(/▌ ○ DIPO-526/);
  });

  it("keeps a finished milestone to one line, with nothing to open under it", async () => {
    const view = await openMock(planScenario(), "plan");
    const frame = await view.ui.waitFor("all 36 done");
    expect(frame).toMatch(/M3 Rituals +━{14} 36\/36/);
    await view.ui.press("enter");
    expect(view.ui.frame()).toContain("all 36 done");
  });
});
