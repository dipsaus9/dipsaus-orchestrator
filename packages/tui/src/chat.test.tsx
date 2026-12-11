// The chat in every room (DIPO-526, 0024): the panel, the strip and the line by width, `\` and Tab,
// the room keeping the keyboard until the chat takes it, the draft kept across steps and restarts,
// and the screens of `docs/design/chat-and-activity/screens/` cell for cell.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  DeskItem,
  type Event,
  type OfficeSnapshot,
  type PlanningView,
  type RunId,
  type StoryView,
  type WorkView,
} from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { memoryQueueView } from "./queue-view";
import { mount } from "../test/support/setup";
import { DEFAULT_VIEWER, memoryViewerStore } from "./viewer";

const mounted: { unmount(): Promise<void> }[] = [];
const STREAM = `office:${OFFICES.dipsaus}`;
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as RunId;
const KEY_446 = "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C46";
const GATE_446 = "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0G46";
const PROPOSAL = "ab".repeat(32);
/** 13:12 on 2026-11-28 in the local time zone, the clock of the Desk mock. */
const NOON = new Date(2026, 10, 28, 13, 12).getTime();

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

function ago(minutes: number): string {
  return new Date(NOON - minutes * 60_000).toISOString();
}

const merge = DeskItem.parse({
  kind: "MERGE",
  story: "DIPO-446",
  key: KEY_446,
  gate: GATE_446,
  pr: {
    number: 701,
    url: "https://github.com/o/r/pull/701",
    state: "open",
    checks: { required: 4, state: "passed" },
    change: { files: 6, additions: 214, deletions: 38 },
  },
  detail: "test before merge",
  since: ago(8),
  blocks: ["DIPO-447", "DIPO-448"],
  actions: [
    { command: "test.start", cli: "dipo test DIPO-446" },
    { command: "gate.approve", cli: "dipo approve DIPO-446" },
    { command: "gate.reject", cli: 'dipo reject DIPO-446 --note "<why>"' },
  ],
});

const proposal = DeskItem.parse({
  kind: "PROPOSED STORY",
  idea: {
    id: PROPOSAL,
    origin: "proposal",
    title: "CLI verbs for planning",
    run: RUN,
    story: {
      found: "The planning tools have no CLI.",
      evidence: [],
      storyLine: "As maintainer I want CLI verbs for planning so that I can script it.",
      proposed: "Add the verbs.",
      why: "It is missing.",
      serves: "m-3",
    },
  },
  detail: "",
  since: ago(120),
  blocks: [],
  actions: [{ command: "idea.accept", cli: `dipo idea accept ${PROPOSAL}` }],
});

function story(n: number, title: string, patch: Partial<StoryView> = {}): StoryView {
  return {
    key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C${n}`,
    story: `DIPO-${n}`,
    provisional: false,
    title,
    lifecycle: "In Progress",
    tier: "M",
    column: "running",
    ...patch,
  } as StoryView;
}

/** The office of the Desk mock: DIPO-446 in test, one story ready and two waiting. */
function snapshot(planning?: PlanningView): OfficeSnapshot {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const work = {
    ...base.work[0]!,
    work: { ...base.work[0]!.work, story: "DIPO-446", key: KEY_446 },
    phase: "test",
  } as WorkView;
  return {
    ...base,
    stories: [
      story(446, "Planning tools for workers", { key: KEY_446 as never, column: "desk" }),
      story(519, "Write proposed decision 0023", { lifecycle: "Ready", column: "ready" }),
      story(518, "Run the skills and plugins", { lifecycle: "Ready", column: "waiting" }),
      story(520, "Show granted skills", { lifecycle: "Ready", column: "waiting" }),
    ],
    work: [work],
    gates: [],
    questions: [],
    ...(planning === undefined ? {} : { planning }),
  } as OfficeSnapshot;
}

/** The summaries of the three offices: only this one has anything for the maintainer. */
function summaryEvents(waiting = 2, cost = 6.02): Event[] {
  const at = new Date(NOON).toISOString();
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
        waitingOnMaintainer: waiting,
        ready: 1,
        dayUsage: { tokens: 90_000, alert: false, estimatedCost: cost },
      },
    },
  ] as Event[];
}

function officeEvent(seq: number, type: string, data: unknown): Event {
  return { cursor: { stream: STREAM, seq }, at: new Date(NOON).toISOString(), type, data } as Event;
}

/** The list a `background.changed` event carries: every item sent so far, the new one in place. */
let listed: { kind: string; ref: string }[] = [];
beforeEach(() => {
  listed = [];
});
function listWith<T extends { kind: string; ref: string }>(item: T): T[] {
  listed = [...listed.filter((entry) => entry.ref !== item.ref), item];
  return listed as T[];
}

function backgroundEvent(seq: number, ref: string, state: string): Event {
  const item = {
    kind: "pr",
    ref,
    subject: `PR ${ref}`,
    state,
    since: new Date(NOON).toISOString(),
  };
  return officeEvent(seq, "background.changed", {
    item,
    line: `${ref} ${state}`,
    list: listWith(item),
  });
}

function planningView(patch: Partial<PlanningView> = {}): PlanningView {
  return {
    run: RUN,
    kind: "plan",
    goal: "what changed since round 1?",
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

interface OpenOptions {
  readonly columns?: number;
  readonly rows?: number;
  readonly planning?: PlanningView;
  readonly output?: string;
  readonly chat?: boolean;
  readonly viewer?: ReturnType<typeof memoryViewerStore>;
}

/** The Desk of the mock: DIPO-446 to merge, one proposal, two items for you, two things in the background. */
async function openDesk(options: OpenOptions = {}) {
  const view = await mount({
    columns: options.columns ?? 155,
    rows: options.rows ?? 30,
    now: NOON,
    chat: options.chat ?? true,
    ...(options.viewer === undefined ? {} : { viewer: options.viewer }),
    snapshots: new Map([[OFFICES.dipsaus, snapshot(options.planning)]]),
    ...(options.output === undefined
      ? {}
      : { output: new Map([[`${RUN}:worker`, options.output]]) }),
  });
  mounted.push(view.ui);
  view.session.desk = [merge, proposal];
  await view.ui.waitFor("daemon live");
  const software = view.session.active("software");
  for (const event of summaryEvents()) software?.options.onEvent(event);
  const office = view.session.active(STREAM);
  office?.options.onEvent(backgroundEvent(50, "#698", "running"));
  office?.options.onEvent(backgroundEvent(51, "#702", "waiting"));
  await view.ui.waitFor("2 in background");
  await view.ui.press("1");
  await view.ui.waitFor("DIPO-446 Planning tools");
  return view;
}

const ANSWER = [
  "Two files: the read-only tool set in",
  "`tools.ts` and its test. The reviewer's",
  "advisory on box-plan.ts is not addressed.",
  "",
].join("\n");

describe("the chat panel (DIPO-526)", () => {
  it("draws the thread beside the Desk at 155 columns, with the context line and the input", async () => {
    const planning = planningView({
      messages: [{ run: RUN, text: "what changed since round 1?", outputOffset: 0, at: ago(3) }],
    });
    const { ui } = await openDesk({ planning, output: ANSWER });
    const frame = await ui.waitFor("advisory on");
    expect(frame).toContain(" in Desk · on DIPO-446 · MERGE");
    expect(frame).toContain("> what changed since round 1?");
    expect(frame).toContain("⏺ Two files: the read-only tool set in");
    expect(frame).toContain("tab to type here");
  });
});

const level = (...ids: number[]) => ids.map((n) => `DIPO-${n}`);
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

/** The Queue of the strip mock: DIPO-519 next up, 518 and 520 behind it, 470 stories done. */
async function openQueue(options: OpenOptions & { readonly now?: number } = {}) {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const stories = [
    queued(519, "Write proposed decision 0023 on granting skills and plugins", "ready"),
    queued(518, "Run the skills and plugins protocol", "waiting", { waitingOn: ["DIPO-519"] }),
    queued(520, "Show granted skills in the card", "waiting", {
      tier: "S",
      waitingOn: ["DIPO-518"],
    }),
    ...Array.from({ length: 470 }, (_, i) => queued(1000 + i, `Done ${i}`, "done")),
  ];
  const node = (n: number, state: string, unblocks: number[]) => ({
    story: `DIPO-${n}`,
    key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B${String(n).padStart(3, "0")}`,
    state,
    unblocks: level(...unblocks),
  });
  const view = await mount({
    queueView: memoryQueueView("plan"),
    columns: options.columns ?? 113,
    rows: 30,
    now: options.now ?? new Date(2026, 10, 28, 13, 20).getTime(),
    chat: options.chat ?? true,
    snapshots: new Map([
      [
        OFFICES.dipsaus,
        {
          ...base,
          work: [],
          stories,
          questions: [],
          gates: [],
          ...(options.planning === undefined ? {} : { planning: options.planning }),
        } as OfficeSnapshot,
      ],
    ]),
    chain: {
      rows: [{ levels: [level(519), level(518), level(520)] }],
      nodes: [node(519, "moving", [518]), node(518, "waiting", [520]), node(520, "waiting", [])],
    },
    gates: new Map([
      [
        "DIPO-519",
        {
          story: "DIPO-519",
          key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B519",
          passed: true,
          failures: [],
          warnings: [],
          rules: 31,
          touches: [],
        },
      ],
    ]),
    ...(options.output === undefined
      ? {}
      : { output: new Map([[`${RUN}:worker`, options.output]]) }),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  const software = view.session.active("software");
  for (const event of summaryEvents()) software?.options.onEvent(event);
  const office = view.session.active(STREAM);
  office?.options.onEvent(backgroundEvent(50, "#698", "running"));
  office?.options.onEvent(backgroundEvent(51, "#702", "waiting"));
  await view.ui.waitFor("2 in background");
  await view.ui.press("3");
  await view.ui.waitFor("DIPO-519");
  return view;
}

describe("the chat strip (DIPO-526)", () => {
  it("matches screens/09-queue-chat-strip.txt at 113 columns", async () => {
    const planning = planningView({ goal: "" });
    const { ui } = await openQueue({
      planning,
      output: "519 starts when a slot frees; 518 and 520 follow it in that order.\n",
    });
    await ui.waitFor("⏎ more");
    await ui.press("j");
    expectScreen(ui, "09-queue-chat-strip.txt", undefined, rowOf(ui.frame(), "519 starts when"));
  });
});

/** The Queue of 01-queue-with-dock.txt: DIPO-116 refused by the gate, 518 waiting on 519, 469 done. */
async function openDock(
  options: {
    readonly columns?: number;
    readonly planning?: Partial<PlanningView>;
    readonly output?: string;
  } = {},
) {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const failure = {
    rule: "R15",
    text: "the unknowns list is missing",
    message: "ready DIPO-116 failed R15",
  };
  const stories = [
    queued(518, "Run the skills and plugins protocol", "waiting", { waitingOn: ["DIPO-519"] }),
    queued(
      116,
      "Propose decision 0023 on how roles and the office grant skills and plugins",
      "refined",
      {
        gateFailures: [failure],
      },
    ),
    queued(288, "Yarn, bun.lockb, pnpm", "refined", {
      gateFailures: [{ ...failure, rule: "R09", text: "no test plan" }],
    }),
    queued(437, "Keep dipo's temp folder", "refined", {
      gateFailures: [{ ...failure, rule: "R30", text: "not checked" }],
    }),
    ...Array.from({ length: 469 }, (_, i) => queued(1000 + i, `Done ${i}`, "done")),
  ];
  const view = await mount({
    queueView: memoryQueueView("plan"),
    columns: options.columns ?? 113,
    rows: 30,
    now: new Date(2026, 10, 28, 10, 12).getTime(),
    chat: true,
    snapshots: new Map([
      [
        OFFICES.dipsaus,
        {
          ...base,
          work: [],
          stories,
          questions: [],
          gates: [],
          planning: planningView({
            goal: "",
            cards: [
              {
                n: 1,
                card: {
                  kind: "command",
                  line: "dipo drop DIPO-116",
                  effect:
                    "Archives DIPO-116 and releases its claim. It has no branch or PR, so nothing is lost.",
                },
                target: "dipo drop DIPO-116",
                consequence: "",
                at: ago(1),
              },
            ],
            messages: [
              {
                run: RUN,
                text: "Why can't this one go Ready, and do I still need it?",
                outputOffset: 0,
                at: ago(2),
              },
            ],
            ...options.planning,
          }),
        } as OfficeSnapshot,
      ],
    ]),
    output: new Map([
      [
        `${RUN}:worker`,
        options.output ??
          "[thinking] 4.1s ~900 tokens\n[tool] Read a.ts\n[tool] Read b.ts\n[tool] Grep x\nIt fails R15: its field block has no `unknowns` list (`backlog/lane/stories.ts:13`). Its work moved to\nDIPO-519, which merged at 10:11, and DIPO-518 now waits on 519. Nothing needs DIPO-116 any more.\n",
      ],
    ]),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  const office = view.session.active(STREAM);
  const lines = [
    ["#698", "running", 9, "dipo answered in Chat"],
    ["#702", "waiting", 10, "backlog PR #702 CI passed"],
    ["#703", "waiting", 11, "merged DIPO-519"],
  ] as const;
  lines.forEach(([ref, state, minute, line], i) => {
    const item = { kind: "pr", ref, subject: `PR ${ref}`, state, since: ago(1) };
    office?.options.onEvent({
      cursor: { stream: STREAM, seq: 50 + i },
      at: new Date(2026, 10, 28, 10, minute).toISOString(),
      type: "background.changed",
      data: {
        item,
        line,
        list: listWith(item),
      },
    } as Event);
  });
  await view.ui.waitFor("3 in background");
  await view.ui.press("3");
  await view.ui.waitFor("DIPO-116");
  return view;
}

describe("the chat dock (DIPO-526)", () => {
  it("draws the thread's command card in the dock and no questions beside it", async () => {
    const { ui } = await openDock();
    await ui.press("j");
    await ui.press("j");
    await ui.press("tab");
    const frame = await ui.waitFor("dipo command");
    expect(frame).toContain("in Queue · on DIPO-116 · Refined, gate ✗ R15");
    expect(frame).toContain("dipo drop DIPO-116");
    expect(frame).toContain("Archives DIPO-116 and releases its claim.");
    expect(frame).toContain("Do you want to open its drop prompt?");
    expect(frame).not.toContain("ask about this");
  });
});

describe("the keyboard of the chat (DIPO-526)", () => {
  it("leaves the keys to the room until ` moves them to the chat, and esc gives them back", async () => {
    const { ui, session } = await openDesk();
    await ui.press("y");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "gate.approve"); i++)
      await Bun.sleep(5);
    expect(session.commands.some((c) => c.name === "gate.approve")).toBe(true);
    expect(ui.frame()).toContain("tab to type");
    await ui.press("tab");
    await ui.press("y");
    const typed = await ui.waitFor("> y");
    expect(typed).not.toContain("tab to type");
    expect(session.commands.filter((c) => c.name === "gate.approve")).toHaveLength(1);
    await ui.press("tab");
    const back = await ui.waitFor("tab ask");
    expect(back).toContain("↑↓ move");
    expect(back).toContain("> y");
  });

  it("opens Chat full screen with 5 from a room, the draft kept, and types the backtick", async () => {
    const { ui } = await openDesk({ planning: planningView() });
    await ui.press("tab");
    await ui.press("h");
    await ui.press("i");
    await ui.waitFor("> hi");
    // A backtick in the dock is text, and Tab gives the keyboard back without full screen.
    await ui.press("`");
    await ui.waitFor("> hi`_");
    await ui.press("tab");
    expect(ui.frame()).toContain("NEEDS YOU");
    await ui.press("`");
    expect(ui.frame()).toContain("NEEDS YOU");
    await ui.press("5");
    const full = await ui.waitFor("what changed since round 1?");
    expect(full).toContain("> hi`");
    expect(full).not.toContain("NEEDS YOU");
    // With text in the input the room digits are text; on an empty input they leave Chat.
    await ui.press("1");
    await ui.waitFor("> hi`1_");
    for (let i = 0; i < 4; i++) await ui.press("backspace");
    await ui.press("`");
    await ui.waitFor("> `_");
    await ui.press("backspace");
    await ui.press("1");
    await ui.waitFor("NEEDS YOU");
    await ui.press("5");
    const again = await ui.waitFor("what changed since round 1?");
    expect(again).not.toContain("NEEDS YOU");
  });

  it("remembers the hide key and the draft over a restart", async () => {
    const viewer = memoryViewerStore({ ...DEFAULT_VIEWER, chat: true });
    const first = await openDesk({ viewer });
    await first.ui.press("tab");
    await first.ui.press("h");
    await first.ui.press("i");
    await first.ui.waitFor("> hi");
    await first.ui.press("tab");
    await first.ui.press("\\");
    await first.ui.waitFor("show chat");
    expect(viewer.load().chat).toBe(false);
    await first.ui.unmount();
    // The draft is written when the TUI closes (DIPO-560).
    expect(Object.values(viewer.load().drafts)).toEqual(["hi"]);
    // The room is kept too (focus.test.tsx); this test opens the Floor, as its helper expects.
    viewer.save({ ...viewer.load(), room: null });
    const second = await openDesk({ viewer });
    expect(second.ui.frame()).toContain("show chat");
    await second.ui.press("\\");
    await second.ui.waitFor("hide chat");
    await second.ui.press("tab");
    await second.ui.waitFor("> hi");
  });
});

describe("the context of the chat (DIPO-526)", () => {
  it("follows the room's focus and sends a question only when one is picked", async () => {
    const { ui, session } = await openDesk();
    expect(ui.frame()).toContain("in Desk · on DIPO-446 · MERGE");
    await ui.press("j");
    await ui.waitFor("◆ CLI verbs for planning");
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("on DIPO-446");
    await ui.press("k");
    await ui.waitFor("in Desk · on DIPO-446 · MERGE");
    await ui.press("tab");
    // Down goes into the questions; Up from the input is the earlier messages (DIPO-546).
    await ui.press("down");
    await ui.press("down");
    await ui.press("down");
    await ui.waitFor("▌ · is the advisory worth a story?");
    expect(session.commands.some((c) => c.name === "chat.message")).toBe(false);
    await ui.press("enter");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "chat.message"); i++)
      await Bun.sleep(5);
    expect(session.commands.find((c) => c.name === "chat.message")?.args).toMatchObject({
      text: "is the advisory worth a story?",
      context: { room: "desk", item: "DIPO-446" },
    });
  });
});

const Q512 = "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0Q12";
const question512 = DeskItem.parse({
  kind: "QUESTION",
  story: "DIPO-512",
  key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C12",
  question: Q512,
  detail: "Should acquire delete a stale pid file?",
  since: ago(3),
  blocks: [],
  actions: [{ command: "work.answer", cli: `dipo answer ${Q512} --text "<answer>"` }],
});

/** A room at 112 columns with the chat hidden, so the chat line is the row above the ticker. */
async function openLine(options: {
  readonly room: "1" | "2";
  readonly desk?: DeskItem[];
  readonly story?: string;
  readonly planning?: PlanningView;
  readonly columns?: number;
  readonly wait: string;
  readonly now?: number;
  readonly waiting?: number;
  readonly cost?: number;
  readonly background?: readonly (readonly [string, string])[];
}) {
  const base = snapshot(options.planning);
  const runStory = options.story ?? "DIPO-446";
  const view = await mount({
    queueView: memoryQueueView("plan"),
    columns: options.columns ?? 113,
    rows: 30,
    now: options.now ?? NOON,
    chat: false,
    snapshots: new Map([
      [
        OFFICES.dipsaus,
        {
          ...base,
          stories: base.stories.map((entry) =>
            entry.story === "DIPO-446" ? { ...entry, story: runStory, column: "running" } : entry,
          ),
          work: base.work.map((work) => ({ ...work, work: { ...work.work, story: runStory } })),
        } as OfficeSnapshot,
      ],
    ]),
  });
  mounted.push(view.ui);
  view.session.desk = options.desk ?? [merge, proposal];
  await view.ui.waitFor("daemon live");
  const software = view.session.active("software");
  for (const event of summaryEvents(options.waiting, options.cost))
    software?.options.onEvent(event);
  const office = view.session.active(STREAM);
  (options.background ?? []).forEach(([ref, state], i) =>
    office?.options.onEvent(backgroundEvent(60 + i, ref, state)),
  );
  await Bun.sleep(80);
  await view.ui.press(options.room);
  await view.ui.waitFor(options.wait);
  await Bun.sleep(150);
  return view;
}

/** The row of the frame that holds `text`, 1-based. */
function rowOf(frame: string, text: string): number {
  return frame.split("\n").findIndex((line) => line.includes(text)) + 1;
}

describe("the chat line (DIPO-526, 07-states.txt C5)", () => {
  it("invites a question about the Queue's focused story while the chat is hidden", async () => {
    const { ui } = await openDock({ columns: 113 });
    await ui.press("\\");
    await ui.press("j");
    await ui.press("j");
    await Bun.sleep(50);
    expectScreen(ui, "07-states.txt", "C5 Chat line, idle", rowOf(ui.frame(), "ask about Queue"));
  });

  it("shows the working line with its seconds and tokens while dipo answers", async () => {
    const planning = planningView({
      state: "working",
      usage: { ...planningView().usage, inputTokens: 2_000, outputTokens: 9_900 },
      startedAt: new Date(NOON - 15_000).toISOString(),
      messages: [
        { run: RUN, text: "what now?", outputOffset: 0, at: new Date(NOON - 15_000).toISOString() },
      ],
    });
    const { ui, session } = await openLine({
      room: "2",
      story: "DIPO-519",
      planning,
      wait: "DIPO-519",
    });
    session.active(STREAM)?.options.onEvent(
      officeEvent(70, "chat.activity", {
        run: RUN,
        thread: RUN,
        activity: { kind: "progress", outputTokens: 9_900, elapsedMs: 15_000 },
      }),
    );
    await Bun.sleep(50);
    expectScreen(ui, "07-states.txt", "C5 Chat line, answering", rowOf(ui.frame(), "Pondering"));
  });

  it("shows an answer you have not seen next to the invitation", async () => {
    const planning = planningView({ turns: 2 });
    const { ui } = await openLine({ room: "1", desk: [question512], planning, wait: "DIPO-512" });
    await Bun.sleep(50);
    expectScreen(
      ui,
      "07-states.txt",
      "C5 Chat line, an answer you haven't seen",
      rowOf(ui.frame(), "1 new answer"),
    );
  });
});

const at = (h: number, m: number) => new Date(2026, 10, 28, h, m).getTime();
const open = (options: Partial<Parameters<typeof openLine>[0]>) =>
  openLine({ room: "1", wait: "DIPO-446", ...options });

describe("the header chips (DIPO-526, 07-states.txt C6)", () => {
  it("shows the background, the failures and what waits for you in the order of the mock", async () => {
    const views = [
      await open({
        now: at(10, 12),
        waiting: 0,
        cost: 4.86,
        background: [
          ["#698", "running"],
          ["#702", "waiting"],
          ["#703", "waiting"],
        ],
      }),
      await open({ now: at(10, 31), waiting: 0, cost: 5.12, background: [["#698", "failed"]] }),
      await open({ now: at(11, 5), waiting: 3, cost: 5.4, background: [["#698", "failed"]] }),
    ];
    const headers = views.map(({ ui }) => ui.rawFrame().split("\n")[0]);
    const rendered = { rawFrame: () => headers.join("\n") };
    expectScreen(rendered, "07-states.txt", "C6 Header chips");
  });
});

/** An answer of `count` short lines, "answer line 01" and on. */
const longAnswer = (count: number) =>
  Array.from({ length: count }, (_, i) => `answer line ${String(i + 1).padStart(2, "0")}`).join(
    "\n",
  ) + "\n";

const ESC = String.fromCharCode(27);
const wheel = (ui: { press(key: string): Promise<void> }, x: number, y: number, down: boolean) =>
  ui.press(`${ESC}[<${down ? 65 : 64};${x};${y}M`);
const lines = (frame: string) =>
  [...frame.matchAll(/answer line (\d\d)/g)].map((m) => Number(m[1]));

async function docked() {
  const view = await openDock({ output: longAnswer(40) });
  await view.ui.press("j");
  await view.ui.press("j");
  await view.ui.press("tab");
  await view.ui.waitFor("answer line 40");
  // The command card asks first; 3 declines it, and the dock holds the conversation and the input.
  await view.ui.press("3");
  await view.ui.waitFor("? for shortcuts");
  return view;
}

describe("scrolling the chat (DIPO-536)", () => {
  it("scrolls the dock a page up and back with PgUp and PgDn", async () => {
    const { ui } = await docked();
    const bottom = lines(ui.frame());
    expect(bottom.at(-1)).toBe(40);
    expect(ui.frame()).not.toContain("paused");
    await ui.press("pageup");
    const frame = await ui.waitFor("paused · PgDn to follow");
    const up = lines(frame);
    expect(up.at(-1)).toBeLessThan(40);
    expect(up.at(-1)).toBeGreaterThanOrEqual(bottom[0]! - 1);
    await ui.press("pagedown");
    await ui.waitFor("answer line 40");
    expect(ui.frame()).not.toContain("paused");
  });

  it("reaches the top of an answer taller than the window", async () => {
    const { ui } = await docked();
    for (let i = 0; i < 12; i++) await ui.press("pageup");
    await ui.waitFor("answer line 01");
    await ui.waitFor("Why can't this one go Ready");
  });

  it("starts a new thread at the bottom after scrolling up", async () => {
    const { ui, session } = await openDesk({
      planning: planningView({
        messages: [{ run: RUN, text: "what changed?", outputOffset: 0, at: ago(3) }],
      }),
      output: longAnswer(60),
    });
    await ui.waitFor("answer line 60");
    await wheel(ui, 150, 8, false);
    await ui.waitFor("paused · PgDn to follow");
    const OTHER = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P09" as RunId;
    session.output.set(`${OTHER}:worker`, longAnswer(60).replaceAll("answer", "fresh"));
    session.active(STREAM)?.options.onEvent({
      cursor: { stream: STREAM, seq: 90 },
      at: new Date(NOON).toISOString(),
      type: "planning.started",
      data: {
        run: OTHER,
        view: planningView({
          run: OTHER,
          session: OTHER,
          messages: [{ run: OTHER, text: "next?", outputOffset: 0, at: ago(1) }],
        }),
      },
    } as Event);
    const frame = await ui.waitFor("fresh line 60");
    expect(frame).not.toContain("paused");
  });

  it("scrolls by the wheel over the dock, and not over the room above it", async () => {
    const { ui } = await docked();
    const y = rowOf(ui.frame(), "answer line 40");
    await wheel(ui, 5, 6, false);
    await Bun.sleep(80);
    expect(ui.frame()).not.toContain("paused");
    await wheel(ui, 5, y, false);
    await ui.waitFor("paused · PgDn to follow");
    await wheel(ui, 5, y, true);
    await ui.waitFor("answer line 40");
    expect(ui.frame()).not.toContain("paused");
  });

  it("scrolls the dock by the wheel with a typed draft, which stays as it is (DIPO-619)", async () => {
    const { ui } = await docked();
    await ui.press("h");
    await ui.press("i");
    const y = rowOf(ui.frame(), "answer line 40");
    await wheel(ui, 5, y, false);
    await ui.waitFor("paused · PgDn to follow");
    expect(ui.frame()).toContain("hi");
    expect(ui.frame()).not.toContain("what changed?");
  });

  it("scrolls the panel by the wheel while the room has the keyboard", async () => {
    const { ui } = await openDesk({
      planning: planningView({
        messages: [{ run: RUN, text: "what changed?", outputOffset: 0, at: ago(3) }],
      }),
      output: longAnswer(60),
    });
    await ui.waitFor("answer line 60");
    await wheel(ui, 5, 8, false);
    await Bun.sleep(80);
    expect(ui.frame()).not.toContain("paused");
    await wheel(ui, 150, 8, false);
    await ui.waitFor("paused · PgDn to follow");
  });

  it("keeps one position for the panel and Chat full screen", async () => {
    const { ui } = await openDesk({
      planning: planningView({
        messages: [{ run: RUN, text: "what changed?", outputOffset: 0, at: ago(3) }],
      }),
      output: longAnswer(60),
    });
    await ui.waitFor("answer line 60");
    await wheel(ui, 150, 8, false);
    await ui.waitFor("paused · PgDn to follow");
    await ui.press("5");
    await ui.waitFor("paused · PgDn to follow");
    expect(ui.frame()).not.toContain("answer line 60");
    await ui.press("pagedown");
    await ui.press("pagedown");
    await ui.press("pagedown");
    await ui.waitFor("answer line 60");
    expect(ui.frame()).not.toContain("paused");
  });

  it("leaves PgDn to the Desk preview while the room has the keyboard", async () => {
    const { ui } = await openDesk({
      planning: planningView({
        messages: [{ run: RUN, text: "what changed?", outputOffset: 0, at: ago(3) }],
      }),
      output: longAnswer(60),
    });
    await ui.waitFor("answer line 60");
    await ui.press("pagedown");
    await Bun.sleep(80);
    expect(ui.frame()).not.toContain("paused");
  });

  it("offers PgUp PgDn scroll in the footer of the dock", async () => {
    const { ui } = await docked();
    expect(ui.frame()).toContain("PgUp PgDn scroll");
  });
});

describe("the Desk of screens/01-desk.txt (DIPO-539)", () => {
  it("matches the mock: a full day, every kind, MERGE in focus, a planning session open", async () => {
    const paused = DeskItem.parse({
      kind: "STARTS PAUSED",
      detail: "plan limit reached",
      since: ago(32),
      blocks: [],
      actions: [{ command: "daemon.resumeStarts", cli: "dipo daemon resume-starts" }],
      hand: "by itself",
    });
    const flagged = DeskItem.parse({
      ...merge,
      fullDetail: "you flagged it test-before-merge",
      blocks: ["DIPO-448", "DIPO-449"],
    });
    const asked = DeskItem.parse({
      kind: "QUESTION",
      story: "DIPO-450",
      key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C50",
      question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0Q50",
      detail: "keep the ordinal?",
      since: ago(12),
      blocks: [],
      actions: [{ command: "work.answer", cli: 'dipo answer qst_7f2c --text "<answer>"' }],
    });
    const parked = DeskItem.parse({
      kind: "PARKED",
      story: "DIPO-447",
      reason: "budget-exceeded",
      detail: "budget reached",
      since: ago(31),
      blocks: ["DIPO-448", "DIPO-449", "DIPO-450"],
      actions: [{ command: "work.resume", cli: "dipo resume DIPO-447 --budget +50%" }],
    });
    const next = DeskItem.parse({
      kind: "NEXT UP",
      story: "DIPO-452",
      detail: "triage drafts",
      since: ago(1),
      blocks: [],
      actions: [{ command: "nextUp.confirm", cli: "dipo next confirm DIPO-452" }],
    });
    // A planning session with a story that stayed Refined: the header's `● plan open`.
    const planOpen = planningView({
      turns: 0,
      proposals: [
        {
          n: 1,
          proposal: { kind: "story", title: "Copy skills" },
          state: "filed",
          stories: ["DIPO-488"],
          gate: ["DIPO-488 is Refined: the story names no criteria"],
        },
      ],
    } as Partial<PlanningView>);
    const { ui, session } = await openLine({
      room: "1",
      desk: [paused, asked, flagged, parked, proposal, next],
      planning: planOpen,
      waiting: 6,
      cost: 22.8,
      wait: "NEEDS YOU",
    });
    // Two runs on the Floor; the focus is on the MERGE, two items down.
    session.active("software")?.options.onEvent({
      ...summaryEvents(6, 22.8)[2]!,
      cursor: { stream: "software", seq: 120 },
      data: { ...(summaryEvents(6, 22.8)[2] as { data: object }).data, running: 2 },
    } as Event);
    // The ticker: a park and the phase before it.
    const office = session.active(STREAM);
    office?.options.onEvent({
      ...officeEvent(70, "work.phase", { work: { story: "DIPO-446" }, phase: "test" }),
      at: new Date(2026, 10, 28, 12, 58).toISOString(),
    });
    office?.options.onEvent({
      ...officeEvent(71, "story.parked", { story: "DIPO-447", reason: "budget-exceeded" }),
      at: new Date(2026, 10, 28, 13, 4).toISOString(),
    });
    await ui.press("down");
    await ui.press("down");
    await Bun.sleep(150);
    expectScreen(ui, "01-desk.txt");
  });
});

const BLOCK557 = {
  id: "q1",
  at: "2026-11-28T12:00:00.000Z",
  questions: [
    {
      header: "Scope",
      question: "Should the export cover archived stories?",
      purpose: "It decides whether the CSV needs a status column.",
      options: [
        { label: "No", description: "Only active stories.", recommended: true },
        { label: "Yes", description: "Archived stories too." },
      ],
    },
  ],
};

describe("a question block outside Chat full screen (DIPO-557)", () => {
  it("leaves every key to the composer in the panel while the block waits", async () => {
    const { ui, session } = await openDesk({ planning: planningView({ questions: [BLOCK557] }) });
    await ui.waitFor("ctrl-q answer");
    await ui.press("tab");
    await ui.press("2");
    await ui.press("a");
    await ui.waitFor("> 2a");
    await ui.press("enter");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "chat.message"); i++)
      await Bun.sleep(5);
    expect(session.commands.find((c) => c.name === "chat.message")?.args).toMatchObject({
      text: "2a",
    });
    expect(session.commands.some((c) => c.name === "planning.answer")).toBe(false);
  });

  it("leaves Esc, Tab and the backtick to the chat, and lists no dialog keys", async () => {
    const { ui } = await openDesk({ planning: planningView({ questions: [BLOCK557] }) });
    await ui.waitFor("ctrl-q answer");
    await ui.press("tab");
    await ui.press("escape");
    await ui.waitFor("tab ask");
    expect(ui.frame()).not.toContain("esc write a message instead");
    expect(ui.frame()).not.toContain("send the answers");
    await ui.press("tab");
    await ui.press("tab");
    await ui.waitFor("tab ask");
    await ui.press("tab");
    const again = await ui.waitFor("ctrl-q answer");
    expect(again).not.toContain("esc write a message instead");
  });

  it("draws the question line in the panel, and ctrl-q opens Chat full screen with the dialog", async () => {
    const { ui, session } = await openDesk({ planning: planningView({ questions: [BLOCK557] }) });
    const panel = await ui.waitFor("? dipo asks 1 question · ctrl-q answer");
    expect(panel).not.toContain("Should the export cover archived stories?");
    await ui.press("ctrl-q");
    const full = await ui.waitFor("question 1 of 1");
    expect(full).toContain("Should the export cover archived stories?");
    expect(full).toContain("▌ 1. No (recommended)");
    await ui.press("enter");
    await ui.waitFor("Submit");
    await ui.press("enter");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "planning.answer"); i++)
      await Bun.sleep(5);
    expect(session.commands.find((c) => c.name === "planning.answer")?.args).toMatchObject({
      block: "q1",
      answers: [{ option: 0 }],
    });
  });
});

const CARD557 = {
  n: 1,
  proposal: {
    kind: "story",
    title: "Export as CSV",
    type: "feature",
    milestone: "m-3",
    tier: "M",
    role: "developer",
    storyLine:
      "As maintainer I want to export the stories as a CSV file so that I can share the backlog with people outside dipo.",
    criteria: ["The export writes one CSV row per active story"],
    references: ["packages/cli/src/export-command.ts"],
    testPlan: { entries: [{ kind: "automated", check: "(unit) one CSV row per story" }] },
    summary: { notDoing: [], adrLines: [], risks: [] },
    why: "Why Export as CSV: the maintainer asked for it.",
  },
  state: "open",
  at: "2026-11-28T12:00:00.000Z",
};

describe("a question block beside a card outside Chat full screen (DIPO-557)", () => {
  it("keeps the card and its keys in the panel while the block waits", async () => {
    const planning = planningView({
      questions: [BLOCK557],
      // Its summary has no brief, as a stored proposal has (DIPO-615): the panel stays small.
      proposals: [CARD557 as never],
    } as Partial<PlanningView>);
    const { ui, session } = await openDesk({ planning });
    await ui.waitFor("ctrl-q answer");
    await ui.press("tab");
    const card = await ui.waitFor("Do you want to file it?");
    expect(card).toContain("Export as CSV");
    await ui.press("3");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "planning.decline"); i++)
      await Bun.sleep(5);
    expect(session.commands.find((c) => c.name === "planning.decline")?.args).toEqual({
      proposal: 1,
    });
    expect(session.commands.some((c) => c.name === "planning.answer")).toBe(false);
  });
});

describe("Tab gives the chat the keyboard and back, and the backtick is text (DIPO-563)", () => {
  it("takes the keyboard in the Desk, Floor, Queue and Retro, and gives it back to the same room", async () => {
    for (const room of ["1", "2", "3", "4"]) {
      const { ui } = await openDesk();
      await ui.press(room);
      await Bun.sleep(100);
      await ui.press("tab");
      await ui.press("x");
      const typed = await ui.waitFor("> x");
      expect(typed).not.toContain("tab to type");
      await ui.press("tab");
      await ui.press("x");
      await Bun.sleep(50);
      expect(ui.frame()).not.toContain("> xx");
      expect(ui.frame()).toContain("tab ask");
      await ui.unmount();
      mounted.pop();
    }
  });

  it("shows the hidden chat and focuses it, and below the strip width opens Chat full screen", async () => {
    const wide = await openLine({ room: "1", wait: "DIPO-446" });
    expect(wide.ui.frame()).toContain("tab chat");
    await wide.ui.press("tab");
    await wide.ui.press("x");
    await wide.ui.waitFor("> x");
    await wide.ui.unmount();
    mounted.pop();
    const narrow = await openLine({ room: "1", wait: "DIPO-446", columns: 90 });
    await narrow.ui.press("tab");
    const full = await narrow.ui.waitFor("no thread yet");
    expect(full).not.toContain("NEEDS YOU");
  });

  it("asks dipo first on a QUESTION with Tab, the question as the place", async () => {
    const { ui } = await openLine({ room: "1", desk: [question512], wait: "DIPO-512" });
    expect(ui.frame()).toContain("tab Ask dipo first");
    await ui.press("tab");
    const focused = await ui.waitFor("in Desk · on DIPO-512");
    expect(focused).toContain("QUESTION");
  });

  it("does nothing on a backtick in a room, and types it in the dock", async () => {
    const { ui } = await openDesk();
    const before = ui.frame();
    await ui.press("`");
    await Bun.sleep(50);
    expect(ui.frame()).toBe(before);
    await ui.press("tab");
    await ui.press("`");
    await ui.waitFor("> `_");
  });
});

describe("Esc twice clears a typed draft in the dock (DIPO-614)", () => {
  it("keeps the keyboard on a typed draft, clears on the second Esc and leaves on an empty input", async () => {
    const { ui } = await docked();
    for (const key of ["h", "i"]) await ui.press(key);
    await ui.waitFor("hi_");
    await ui.press("escape");
    await ui.waitFor("esc again to clear");
    expect(ui.frame()).toContain("hi_");
    await ui.press("escape");
    await ui.waitFor("? for shortcuts");
    expect(ui.frame()).not.toContain("hi_");
    // Empty: Esc gives the keyboard back to the room.
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("_");
  });

  it("gives the keyboard back on Tab and keeps the draft", async () => {
    const { ui } = await docked();
    await ui.press("h");
    await ui.press("i");
    await ui.waitFor("hi_");
    await ui.press("tab");
    await Bun.sleep(100);
    expect(ui.frame()).toContain("hi");
    expect(ui.frame()).not.toContain("hi_");
  });
});
