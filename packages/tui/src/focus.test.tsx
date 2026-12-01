// Focus (DIPO-529, 0024): `!` to the next thing that needs the maintainer, `'` back to where they
// were, each room keeping its place, and the links in an answer.

import { afterEach, describe, expect, it } from "bun:test";

import {
  DeskItem,
  type Event,
  type OfficeSnapshot,
  type PlanningView,
  type RunId,
  type StoryView,
} from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";
import { memoryQueueView } from "./queue-view";
import { DEFAULT_VIEWER, memoryViewerStore } from "./viewer";

const mounted: { unmount(): Promise<void> }[] = [];
const STREAM = `office:${OFFICES.dipsaus}`;
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as RunId;
const KEY_512 = "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C12";
const KEY_506 = "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C06";
const Q_91 = "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0Q91";
/** 11:05 on 2026-11-28 in the local time zone, the clock of the mock. */
const NOW = new Date(2026, 10, 28, 11, 5).getTime();

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

const question = DeskItem.parse({
  kind: "QUESTION",
  story: "DIPO-512",
  key: KEY_512,
  question: Q_91,
  detail: "asked in build, loop 3",
  fullDetail:
    "“A restart reads the old pid file. Deleting it on acquire fixes the test, but a second daemon could then start. Delete it, or check the process first?”",
  since: ago(3),
  blocks: [],
  actions: [
    { command: "work.answer", cli: 'dipo answer q_91ab "…"' },
    { command: "story.park", cli: "dipo park DIPO-512" },
  ],
});

const parked = DeskItem.parse({
  kind: "PARKED",
  story: "DIPO-506",
  key: KEY_506,
  reason: "by-maintainer",
  detail: "waiting on its test",
  since: ago(60),
  blocks: [],
  actions: [{ command: "work.resume", cli: 'dipo resume DIPO-506 --note "<direction>"' }],
});

function story(n: number, title: string, patch: Partial<StoryView> = {}): StoryView {
  return {
    key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C${String(n).padStart(2, "0")}`,
    story: `DIPO-${n}`,
    provisional: false,
    title,
    lifecycle: "In Progress",
    tier: "M",
    column: "running",
    ...patch,
  } as StoryView;
}

function snapshot(planning?: PlanningView): OfficeSnapshot {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  return {
    ...base,
    stories: [
      story(512, "clear the pid file?", {
        key: KEY_512 as never,
        column: "desk",
      }),
      story(506, "waiting on its test", { key: KEY_506 as never, column: "desk" }),
      story(513, "Next in line", { lifecycle: "Ready", column: "waiting" }),
    ],
    work: [],
    gates: [],
    questions: [],
    ...(planning === undefined ? {} : { planning }),
  } as OfficeSnapshot;
}

function planningView(patch: Partial<PlanningView> = {}): PlanningView {
  return {
    run: RUN,
    kind: "plan",
    goal: "what is left?",
    model: "claude-opus-5-5",
    state: "waiting",
    turns: 1,
    usage: {
      inputTokens: 12_000,
      outputTokens: 3_000,
      cacheCreateTokens: 1_000,
      cacheReadTokens: 40_000,
      turns: 1,
      elapsedMs: 5_000,
    },
    startedAt: ago(5),
    ...patch,
  } as PlanningView;
}

/** The summaries of the three offices: only this one has anything for the maintainer. */
function summaryEvents(): Event[] {
  const at = new Date(NOW).toISOString();
  const quiet = (office: string, name: string) => ({
    cursor: { stream: "software", seq: 98 },
    at,
    type: "office.summary",
    data: {
      office,
      name,
      path: `/work/${name}`,
      running: 0,
      parked: 0,
      waitingOnMaintainer: 0,
      ready: 0,
    },
  });
  return [
    quiet(OFFICES.couchcade, "couchcade"),
    quiet(OFFICES.slaydoku, "slaydoku"),
    {
      cursor: { stream: "software", seq: 99 },
      at,
      type: "office.summary",
      data: {
        office: OFFICES.dipsaus,
        name: "dipsaus-orchestrator",
        path: "/work/dipsaus",
        running: 1,
        parked: 0,
        waitingOnMaintainer: 2,
        ready: 0,
        dayUsage: { tokens: 90_000, alert: false, estimatedCost: 5.4 },
      },
    },
  ] as Event[];
}

function failedEvent(): Event {
  const item = {
    kind: "pr",
    ref: "#698",
    subject: "PR #698",
    state: "failed",
    since: new Date(NOW - 35 * 60_000).toISOString(),
  };
  return {
    cursor: { stream: STREAM, seq: 50 },
    at: new Date(NOW - 35 * 60_000).toISOString(),
    type: "background.changed",
    data: {
      item,
      line: "PR #698 CI failed",
      list: [item],
    },
  } as Event;
}

function askedEvent(): Event {
  return {
    cursor: { stream: STREAM, seq: 51 },
    at: new Date(NOW - 60_000).toISOString(),
    type: "question.asked",
    data: {
      question: Q_91,
      work: { story: "DIPO-512", key: KEY_512, run: RUN },
      kind: "question",
      text: "Delete it, or check the process first?",
      askedAt: new Date(NOW - 3 * 60_000).toISOString(),
    },
  } as Event;
}

interface OpenOptions {
  readonly columns?: number;
  readonly output?: string;
  readonly viewer?: ReturnType<typeof memoryViewerStore>;
}

/** The Desk of the mock: a question and a parked story for the maintainer, a failed PR behind, an answer unseen. */
async function openDesk(options: OpenOptions = {}) {
  const view = await mount({
    columns: options.columns ?? 113,
    rows: 30,
    now: NOW,
    chat: false,
    ...(options.viewer === undefined ? {} : { viewer: options.viewer }),
    snapshots: new Map([[OFFICES.dipsaus, snapshot(planningView())]]),
    ...(options.output === undefined
      ? {}
      : { output: new Map([[`${RUN}:worker`, options.output]]) }),
  });
  mounted.push(view.ui);
  view.session.desk = [question, parked];
  await view.ui.waitFor("daemon live");
  for (const event of summaryEvents()) view.session.active("software")?.options.onEvent(event);
  view.session.active(STREAM)?.options.onEvent(failedEvent());
  view.session.active(STREAM)?.options.onEvent(askedEvent());
  await view.ui.waitFor("1 failed in background");
  await view.ui.press("1");
  await view.ui.waitFor("NEEDS YOU");
  return view;
}

describe("the attention list (DIPO-529)", () => {
  it("matches screens/06-desk-jump-and-line.txt", async () => {
    const { ui } = await openDesk({ output: "Two files changed.\n" });
    await ui.waitFor("4 for you");
    expectScreen(ui, "06-desk-jump-and-line.txt");
  });
});

describe("! and ' (DIPO-529)", () => {
  it("visits a desk item, a failed background item and an unseen answer in that order, and ' returns", async () => {
    const { ui } = await openDesk({ output: "Two files changed.\n" });
    await ui.press("3");
    await ui.waitFor("3 Queue");
    await ui.press("!");
    await ui.waitFor("▌ ? DIPO-512");
    await ui.press("!");
    await ui.waitFor("▌ ✗ DIPO-506");
    await ui.press("!");
    await ui.waitFor("▌ ✗ PR        PR #698");
    expect(ui.frame()).toContain("! 4 for you");
    await ui.press("!");
    // The answer: the chat takes the keyboard, and it counts as seen.
    await ui.waitFor("! 3 for you");
    await ui.press("escape");
    await ui.press("'");
    await ui.waitFor("3 Queue");
    expect(ui.frame()).not.toContain("PR #698  ");
    // Back at the place before the first jump, a second round starts at the first item again.
    await ui.press("!");
    await ui.waitFor("▌ ? DIPO-512");
  });
});

/** The focused row of a frame. */
const focused = (frame: string) => frame.split("\n").find((line) => line.startsWith("▌"));

describe("each room keeps its place (DIPO-529)", () => {
  it("keeps the Queue's focused row and scroll over 3, 2, 3", async () => {
    const base = goldenSnapshots.get(OFFICES.dipsaus)!;
    const many = Array.from({ length: 40 }, (_, i) =>
      story(600 + i, `Ready story ${600 + i}`, {
        key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D${String(i).padStart(2, "0")}` as never,
        lifecycle: "Ready",
        column: "ready",
      }),
    );
    const view = await mount({
      columns: 113,
      rows: 30,
      now: NOW,
      chat: false,
      queueView: memoryQueueView("now"),
      snapshots: new Map([
        [OFFICES.dipsaus, { ...base, stories: many, work: [], gates: [], questions: [] } as never],
      ]),
    });
    mounted.push(view.ui);
    const { ui } = view;
    await ui.waitFor("daemon live");
    await ui.press("3");
    await ui.waitFor("DIPO-600");
    for (let i = 0; i < 30; i++) await ui.press("j");
    await ui.waitFor("▌");
    const before = ui.frame();
    expect(focused(before)).toContain("DIPO-630");
    // The first row has scrolled out of the window.
    expect(before).not.toContain("DIPO-600");
    await ui.press("2");
    await ui.waitFor("2 Floor");
    await ui.press("3");
    await ui.waitFor("DIPO-630");
    const after = ui.frame();
    expect(focused(after)).toBe(focused(before));
    expect(after.split("\n").slice(3, 28)).toEqual(before.split("\n").slice(3, 28));
  });

  it("keeps each room's filter while the TUI runs", async () => {
    const { ui } = await openDesk();
    await ui.press("/");
    for (const ch of "waiting") await ui.press(ch);
    await ui.press("enter");
    await ui.waitFor("DIPO-506");
    expect(ui.frame()).not.toContain("DIPO-512 clear");
    await ui.press("2");
    await ui.waitFor("2 Floor");
    await ui.press("1");
    await ui.waitFor("DIPO-506");
    expect(ui.frame()).not.toContain("DIPO-512 clear");
  });
});

describe("links in an answer (DIPO-529)", () => {
  it("opens DIPO-512 with Enter on its link and comes back with esc, the draft kept", async () => {
    const { ui } = await openDesk({
      output: "DIPO-512 is parked on a question; see `src/pid.ts:42` and PR #698.\n",
    });
    await ui.press("5");
    await ui.waitFor("is parked on a question");
    for (const ch of "hi") await ui.press(ch);
    await ui.waitFor("> hi");
    // tab moves over the links of the latest answer: DIPO-512, the path, then #698.
    await ui.press("tab");
    await ui.press("enter");
    await ui.waitFor("clear the pid file?");
    expect(ui.frame()).toContain("' back to where you were");
    await ui.press("escape");
    await ui.waitFor("> hi");
    // The second link is a path: Enter copies it and stays.
    await ui.press("tab");
    await ui.press("tab");
    await ui.press("enter");
    await ui.waitFor("copied src/pid.ts:42");
  });

  it("returns with ' from a PR link to the place before it", async () => {
    const { ui } = await openDesk({ output: "PR #698 is failing.\n" });
    await ui.press("5");
    await ui.waitFor("is failing");
    await ui.press("tab");
    await ui.press("enter");
    await ui.waitFor("▌ ✗ PR        PR #698");
    await ui.press("'");
    await ui.waitFor("PR #698 is failing");
  });
});

describe("a restart (DIPO-529)", () => {
  it("opens the room, the dock and the draft again", async () => {
    const viewer = memoryViewerStore({ ...DEFAULT_VIEWER, chat: true });
    const first = await openDesk({ viewer });
    await first.ui.press("3");
    await first.ui.waitFor("3 Queue");
    await first.ui.press("tab");
    for (const ch of "ok") await first.ui.press(ch);
    await first.ui.waitFor("> ok");
    await first.ui.unmount();
    expect(viewer.load()).toMatchObject({ room: "queue", dock: true });
    const second = await mount({
      columns: 113,
      rows: 30,
      now: NOW,
      viewer,
      snapshots: new Map([[OFFICES.dipsaus, snapshot()]]),
    });
    mounted.push(second.ui);
    // The Queue, with the chat holding the keyboard and its draft.
    await second.ui.waitFor("> ok_");
    expect(second.ui.frame()).toContain("3 Queue");
    expect(second.ui.frame()).not.toContain("NEEDS YOU");
  });
});
