// The chat as the CLI's chat (DIPO-546, chat-cli): tool lines and the working line from
// `chat.activity`, Esc that stops an answer, Up that recalls, cards that ask as numbered choices,
// and the screens of `docs/design/chat-cli/screens/` cell for cell.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import {
  type ChatCardView,
  DeskItem,
  type Event,
  type OfficeSnapshot,
  type PlanningView,
  type RunId,
} from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];
const STREAM = `office:${OFFICES.dipsaus}`;
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as RunId;
/** 10:14 on 2026-11-30 in the local time zone, the clock of 01-chat-working.txt. */
const NOON = new Date(2026, 10, 30, 10, 14).getTime();

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const ago = (seconds: number) => new Date(NOON - seconds * 1000).toISOString();

/** The list a `background.changed` event carries: every item sent so far, the new one in place. */
let listed: { kind: string; ref: string }[] = [];
beforeEach(() => {
  listed = [];
});
function listWith<T extends { kind: string; ref: string }>(item: T): T[] {
  listed = [...listed.filter((entry) => entry.ref !== item.ref), item];
  return listed as T[];
}

function officeEvent(seq: number, type: string, data: unknown): Event {
  return { cursor: { stream: STREAM, seq }, at: ago(0), type, data } as Event;
}

const activity = (seq: number, body: unknown) =>
  officeEvent(seq, "chat.activity", { run: RUN, thread: RUN, activity: body });

/** The Queue's ten words, as `01-chat-working.txt` reads them. */
const FIRST = "I'll check the story and what the Ready gate says about it first.\n";
const READ_116 =
  "backlog/tasks/dipo-116 - Decide-how-the-engine-gives-a-worker-the-skills-and-plugins-its-st….md";
const WORKING_OUTPUT = [
  FIRST,
  `[tool] Read ${READ_116}\n`,
  "[tool] Grep backlog DIPO-116\n",
  "[tool] mcp__dipo__desk\n",
  "[tool] mcp__dipo__story\n",
  "[tool] Read docs/decisions/0023-skills-and-plugins.md\n",
].join("");

function planningView(patch: Partial<PlanningView> = {}): PlanningView {
  return {
    run: RUN,
    kind: "plan",
    goal: "Unblock the skills-and-plugins decision",
    title: "Unblock the skills-and-plugins decision",
    thread: { n: 2, of: 3 },
    model: "claude-opus-5-5",
    effort: "high",
    state: "working",
    turns: 1,
    usage: {
      inputTokens: 56_000,
      outputTokens: 15_000,
      cacheCreateTokens: 92_000,
      cacheReadTokens: 1_700_000,
      turns: 1,
      elapsedMs: 5_000,
      estimatedCost: 0.84,
    },
    startedAt: ago(900),
    ...patch,
  } as PlanningView;
}

function snapshot(planning: PlanningView): OfficeSnapshot {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  return { ...base, planning } as OfficeSnapshot;
}

/** Chat full screen at 113 columns, the width of the mocks, with two things in the background. */
async function openChat(planning: PlanningView, output: string, at = NOON, rows = 30) {
  const view = await mount({
    columns: 113,
    rows,
    now: at,
    snapshots: new Map([[OFFICES.dipsaus, snapshot(planning)]]),
    output: new Map([[`${RUN}:worker`, output]]),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  const software = view.session.active("software");
  software?.options.onEvent({
    cursor: { stream: "software", seq: 99 },
    at: ago(0),
    type: "office.summary",
    data: {
      office: OFFICES.dipsaus,
      name: "dipsaus-orchestrator",
      path: "/work/dipsaus",
      running: 1,
      parked: 0,
      waitingOnMaintainer: 0,
      ready: 1,
    },
  } as Event);
  const office = view.session.active(STREAM);
  for (const [seq, ref, state] of [
    [50, "#698", "running"],
    [51, "#702", "waiting"],
  ] as const) {
    const item = { kind: "pr", ref, subject: `PR ${ref}`, state, since: ago(60) };
    office?.options.onEvent(
      officeEvent(seq, "background.changed", {
        item,
        line: `${ref} ${state}`,
        list: listWith(item),
      }),
    );
  }
  await view.ui.waitFor("2 in background");
  await view.ui.press("5");
  return view;
}

describe("the chat's full screen draws 01-chat-working.txt", () => {
  it("shows the tool lines, the working line and the input between its rules, cell for cell", async () => {
    const planning = planningView({
      messages: [
        {
          run: RUN,
          text: "Can we fix 116 already?",
          outputOffset: 0,
          at: ago(15),
          context: { room: "queue", item: "DIPO-116" },
        },
      ],
    });
    const { ui, session } = await openChat(planning, WORKING_OUTPUT);
    await ui.waitFor("Read(docs/decisions/0023");
    const office = session.active(STREAM);
    const calls = [
      ["toolu_1", "Read", "Read 92 lines", undefined],
      ["toolu_2", "Grep", "Found 4 files", undefined],
      ["toolu_3", "mcp__dipo__desk", "Received 14 lines, 1,206 characters", undefined],
      ["toolu_5", "mcp__dipo__story", "Received 31 lines, 2,740 characters", 'story: "DIPO-116"'],
    ] as const;
    let seq = 60;
    for (const [id, tool, summary, input] of calls) {
      office?.options.onEvent(
        activity(seq++, {
          kind: "tool-start",
          id,
          tool,
          ...(input === undefined ? {} : { input }),
        }),
      );
      office?.options.onEvent(activity(seq++, { kind: "tool-end", id, tool, summary, ok: true }));
    }
    office?.options.onEvent(activity(seq++, { kind: "tool-start", id: "toolu_4", tool: "Read" }));
    office?.options.onEvent(
      activity(seq++, { kind: "progress", outputTokens: 9_900, elapsedMs: 15_000 }),
    );
    await ui.waitFor("↑ 9.9k tokens");
    await Bun.sleep(150);
    expectScreen(ui, "01-chat-working.txt");
  });
});

/** The command card of 02-chat-card.txt: drop DIPO-116, which nothing needs any more. */
const DROP_CARD: ChatCardView = {
  n: 1,
  card: {
    kind: "command",
    line: "dipo drop DIPO-116",
    effect: "Archives DIPO-116 and releases its claim. It has no branch or PR, so nothing is lost.",
  },
  target: "dipo drop DIPO-116",
  consequence: "",
  at: ago(30),
};

const CARD_OUTPUT = [
  "[tool] Grep backlog DIPO-519\n",
  "DIPO-519 merged at 10:11. DIPO-518 waits on it and starts by itself once a slot frees. One thing is\n",
  "left: DIPO-116 will never run, because its work moved to 519 and 518.\n",
].join("");

/** What one chat of a card screen holds: the maintainer's message, the story, the answer and the tool's summary. */
interface CardScene {
  readonly message: string;
  readonly item: string;
  readonly output: string;
  readonly found: string;
}

const DROP_SCENE: CardScene = {
  message: "How about now?",
  item: "DIPO-519",
  output: CARD_OUTPUT,
  found: "Found 3 files",
};

/** The chat of 02-chat-card.txt at 10:16, with the drop card asking. */
async function openAsking(
  cards: readonly ChatCardView[] = [DROP_CARD],
  scene: CardScene = DROP_SCENE,
) {
  const planning = planningView({
    state: "waiting",
    usage: { ...planningView().usage, estimatedCost: 0.91 },
    messages: [
      {
        run: RUN,
        text: scene.message,
        outputOffset: 0,
        at: ago(60),
        context: { room: "floor", item: scene.item },
      },
    ],
    cards: [...cards],
  });
  const view = await openChat(planning, scene.output, new Date(2026, 10, 30, 10, 16).getTime());
  const office = view.session.active(STREAM);
  office?.options.onEvent(activity(60, { kind: "tool-start", id: "toolu_1", tool: "Grep" }));
  office?.options.onEvent(
    activity(61, {
      kind: "tool-end",
      id: "toolu_1",
      tool: "Grep",
      summary: scene.found,
      ok: true,
    }),
  );
  await view.ui.waitFor("Do you want to");
  await Bun.sleep(150);
  return view;
}

describe("a card asks as 02-chat-card.txt draws it", () => {
  it("shows the command card with its numbered choices in the place of the input, cell for cell", async () => {
    const { ui } = await openAsking();
    expectScreen(ui, "02-chat-card.txt");
  });
});

describe("a resume card with a top-up asks as 06-chat-card-top-up.txt draws it (DIPO-595)", () => {
  it("shows the caps before and after under the command, cell for cell", async () => {
    const topUp: ChatCardView = {
      n: 1,
      card: {
        kind: "command",
        line: 'dipo resume DIPO-300 --note "more room" --budget +50%',
        effect: "Resumes DIPO-300 with 50% more room on every cap. The box and branch are kept.",
      },
      target: 'dipo resume DIPO-300 --note "more room" --budget +50%',
      consequence: "",
      run: {
        command: "work.resume",
        args: { story: "DIPO-300", note: "more room", budget: { share: 50 } },
      },
      caps: {
        before: { budgetTokens: 300_000, maxTurns: 60, maxMinutes: 30 },
        after: { budgetTokens: 450_000, maxTurns: 90, maxMinutes: 45 },
      },
      at: ago(30),
    };
    const { ui } = await openAsking([topUp], {
      message: "Can DIPO-300 go on?",
      item: "DIPO-300",
      output: [
        "[tool] Grep backlog DIPO-300\n",
        "DIPO-300 parked on its token budget at 10:02 and resumes only with a top-up. With +50% it has 450,000\n",
        "tokens, 90 turns and 45 minutes, which clears the cap it hit. DIPO-301 is Ready and a slot is free.\n",
      ].join(""),
      found: "Found 2 files",
    });
    expectScreen(ui, "06-chat-card-top-up.txt");
  });
});

const Q512 = "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0Q12";

const question512 = DeskItem.parse({
  kind: "QUESTION",
  story: "DIPO-512",
  key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C12",
  question: Q512,
  detail: "Should acquire delete a stale pid file?",
  since: ago(180),
  blocks: [],
  actions: [{ command: "work.answer", cli: `dipo answer ${Q512} --text "<answer>"` }],
});

const PANEL_OUTPUT = [
  "[tool] Grep backlog DIPO-512\n",
  "[tool] Read packages/daemon/src/lock.ts\n",
  "It asks whether a restart may take over the lock\n",
  "of a daemon whose pid is gone. Yes is safe: the\n",
  "lock file names the pid, and the check at\n",
  "lock.ts:142 already reads it.\n",
  "[tool] Read packages/daemon/test/lock.test.ts\n",
].join("");

describe("the chat panel draws 05-panel.txt", () => {
  it("shows the tool lines and the short working line beside the Desk, cell for cell", async () => {
    const planning = planningView({
      title: "What does it need from me?",
      messages: [
        {
          run: RUN,
          text: "What does it need from me?",
          outputOffset: 0,
          at: ago(6),
          context: { room: "desk", item: "DIPO-512" },
        },
      ],
    });
    const view = await mount({
      columns: 155,
      rows: 35,
      now: NOON,
      chat: true,
      snapshots: new Map([[OFFICES.dipsaus, snapshot(planning)]]),
      output: new Map([[`${RUN}:worker`, PANEL_OUTPUT]]),
    });
    mounted.push(view.ui);
    view.session.desk = [question512];
    await view.ui.waitFor("daemon live");
    await view.ui.press("1");
    await view.ui.waitFor("DIPO-512");
    const office = view.session.active(STREAM);
    const calls = [
      ["toolu_1", "Grep", "Found 2 files"],
      ["toolu_2", "Read", "Read 188 lines"],
    ] as const;
    let seq = 60;
    for (const [id, tool, summary] of calls) {
      office?.options.onEvent(activity(seq++, { kind: "tool-start", id, tool }));
      office?.options.onEvent(activity(seq++, { kind: "tool-end", id, tool, summary, ok: true }));
    }
    office?.options.onEvent(activity(seq++, { kind: "tool-start", id: "toolu_3", tool: "Read" }));
    office?.options.onEvent(
      activity(seq++, { kind: "progress", outputTokens: 2_100, elapsedMs: 6_000 }),
    );
    await view.ui.waitFor("↑ 2.1k · esc");
    await Bun.sleep(150);
    // The panel starts after the room's 98 columns; the mock starts after its rule and two spaces.
    expectScreen(view.ui, "05-panel.txt", undefined, 4, 154 - 56 + 4);
  });
});

/** The answer of 04-pickers.txt's interrupt: one tool call that finished, then the maintainer's Esc. */
const INTERRUPT_OUTPUT = "[tool] Read docs/decisions/0023-skills-and-plugins.md\n";

/** A thread that works on an answer, with a three-line message so the foot sits under the calls. */
function interruptible(state: "working" | "waiting" = "working") {
  return planningView({
    state,
    messages: [{ run: RUN, text: "one\ntwo\nthree", outputOffset: 0, at: ago(12) }],
  });
}

const interrupted = (view: PlanningView) =>
  officeEvent(90, "planning.updated", { run: RUN, view: { ...view, state: "waiting" } });

describe("Esc stops an answer (DIPO-545, chat.interrupt)", () => {
  it("sends chat.interrupt and stays in Chat, and the messages it held come back to the input", async () => {
    const { ui, session } = await openChat(interruptible(), INTERRUPT_OUTPUT);
    await ui.waitFor("esc to interrupt");
    session.commandReply = (name) =>
      name === "chat.interrupt"
        ? {
            ok: true,
            result: { interrupted: true, thread: RUN, returned: ["and DIPO-288?"] },
            changed: true,
          }
        : undefined;
    await ui.press("escape");
    await ui.waitFor("and DIPO-288?");
    expect(session.commands.filter((command) => command.name === "chat.interrupt")).toHaveLength(1);
    // Chat stays open: Esc does not leave it.
    expect(ui.frame()).toContain("? for shortcuts");
  });

  it("marks the answer Interrupted in danger with the cursor in the input, cell for cell", async () => {
    const view = interruptible();
    // 16 rows: the foot sits right under the three lines of the mock.
    const { ui, session } = await openChat(view, INTERRUPT_OUTPUT, NOON, 16);
    await ui.waitFor("esc to interrupt");
    const office = session.active(STREAM);
    office?.options.onEvent(activity(60, { kind: "tool-start", id: "toolu_1", tool: "Read" }));
    office?.options.onEvent(
      activity(61, {
        kind: "tool-end",
        id: "toolu_1",
        tool: "Read",
        summary: "Read 214 lines",
        ok: true,
      }),
    );
    await ui.press("escape");
    office?.options.onEvent(activity(62, { kind: "interrupted" }));
    office?.options.onEvent(interrupted(view));
    await ui.waitFor("Interrupted");
    await Bun.sleep(150);
    expectScreen(ui, "04-pickers.txt", "K4 Interrupted with esc", 9);
  });

  it("does nothing while no answer runs, and does not leave Chat", async () => {
    const { ui, session } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    await ui.waitFor("? for shortcuts");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(session.commands.filter((command) => command.name === "chat.interrupt")).toHaveLength(0);
    expect(ui.frame()).toContain("? for shortcuts");
    expect(ui.frame()).toContain("thread 2 of 3");
  });
});

describe("@ mentions (DIPO-548, chat-cli 03)", () => {
  const FILES = [
    "docs/vision.md",
    "packages/engine/src/run/resume-caps.ts",
    "packages/engine/src/run/resume.ts",
    "packages/engine/src/run/resumption.ts",
    "packages/engine/src/run/ready-stories.ts",
  ];

  it("lists the base copy paths the query matches, cell for cell", async () => {
    const { ui } = await openChat(
      planningView({ state: "waiting", files: FILES }),
      INTERRUPT_OUTPUT,
    );
    await ui.waitFor("? for shortcuts");
    await ui.press("Why does @packages/engine/src/run/res");
    await ui.waitFor("resume-caps.ts");
    await Bun.sleep(100);
    expectScreen(
      ui,
      "03-input-menus.txt",
      "K3 @ file mentions: @ lists the files of the base copy",
      23,
    );
  });

  it("completes the cursor's path with tab, and the message names it with its @", async () => {
    const { ui, session } = await openChat(
      planningView({ state: "waiting", files: FILES }),
      INTERRUPT_OUTPUT,
    );
    await ui.waitFor("? for shortcuts");
    await ui.press("Why does @packages/engine/src/run/res");
    await ui.waitFor("resume-caps.ts");
    await ui.press("tab");
    await ui.waitFor("packages/engine/src/run/resume-caps.ts ");
    await ui.press("enter");
    await ui.waitFor("? for shortcuts");
    const sent = session.commands.find((command) => command.name === "chat.message");
    expect(sent?.args).toMatchObject({
      text: "Why does @packages/engine/src/run/resume-caps.ts",
      mentions: ["packages/engine/src/run/resume-caps.ts"],
    });
  });
});

describe("Up recalls an earlier message (DIPO-545, chat.history)", () => {
  it("fills the input with the newest message, then the one before, and Down comes back, cell for cell", async () => {
    const { ui, session } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    session.history = ["Can we fix 116 already?", "Why is DIPO-518 waiting?"];
    await ui.waitFor("? for shortcuts");
    await ui.press("up");
    await ui.waitFor("Can we fix 116 already?_");
    await Bun.sleep(100);
    expectScreen(ui, "03-input-menus.txt", "K3 Up recalls", 27);
    await ui.press("up");
    await ui.waitFor("Why is DIPO-518 waiting?_");
    await ui.press("down");
    await ui.waitFor("Can we fix 116 already?_");
    await ui.press("down");
    await ui.waitFor("> _");
    expect(ui.frame()).toContain("? for shortcuts");
    expect(session.reads.filter((read) => read.name === "chat.history")).toHaveLength(1);
  });

  it("clears the recalled message with Esc, and typing leaves the recall", async () => {
    const { ui, session } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    session.history = ["Can we fix 116 already?"];
    await ui.waitFor("? for shortcuts");
    await ui.press("up");
    await ui.waitFor("Can we fix 116 already?_");
    await ui.press("escape");
    await ui.waitFor("> _");
    await ui.press("up");
    await ui.waitFor("Can we fix 116 already?_");
    await ui.press("!");
    await ui.waitFor("Can we fix 116 already?!_");
    expect(ui.frame()).toContain("? for shortcuts");
  });

  it("leaves a typed draft alone (DIPO-562: a wheel step may arrive as Up)", async () => {
    const { ui, session } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    session.history = ["Can we fix 116 already?"];
    await ui.waitFor("? for shortcuts");
    await ui.press("h");
    await ui.press("i");
    await ui.waitFor("> hi_");
    await ui.press("up");
    await ui.press("up");
    await Bun.sleep(100);
    expect(ui.frame()).toContain("> hi_");
    expect(session.reads.filter((read) => read.name === "chat.history")).toHaveLength(0);
  });
});

const STEER_CARD: ChatCardView = {
  n: 2,
  card: {
    kind: "steer",
    story: "DIPO-512",
    text: "Stop changing the wait; clear the pid file on acquire.",
  },
  target: "DIPO-512",
  consequence: "arrives at its next turn",
  at: ago(30),
};

describe("a card asks as numbered choices (DIPO-546)", () => {
  it("sends the command with 1 as the maintainer's own, with origin chat", async () => {
    const { ui, session, copied } = await openAsking([STEER_CARD]);
    await ui.waitFor("steer DIPO-512");
    expect(ui.frame()).toContain("1. Yes");
    await ui.press("1");
    await ui.waitFor("sent");
    const sent = session.commands.find((command) => command.name === "work.steer");
    expect(sent?.args).toEqual({
      story: "DIPO-512",
      text: STEER_CARD.card.kind === "steer" ? STEER_CARD.card.text : "",
    });
    expect(sent?.options).toMatchObject({ origin: "chat" });
    expect(copied).toEqual([]);
  });

  it("copies with 2: the text of a card, the line of a command card; the card goes", async () => {
    const steer = await openAsking([STEER_CARD]);
    await steer.ui.press("2");
    await steer.ui.waitFor("? for shortcuts");
    expect(steer.copied).toEqual(["Stop changing the wait; clear the pid file on acquire."]);
    expect(steer.session.commands.some((command) => command.name === "work.steer")).toBe(false);
    const drop = await openAsking();
    await drop.ui.press("2");
    await drop.ui.waitFor("? for shortcuts");
    expect(drop.copied).toEqual(["dipo drop DIPO-116"]);
  });

  it("declines with 3 and with Esc: nothing is sent, nothing is copied, the cursor is in the input", async () => {
    for (const key of ["3", "escape"]) {
      const { ui, session, copied } = await openAsking([STEER_CARD]);
      await ui.press(key);
      await ui.waitFor("? for shortcuts");
      expect(ui.frame()).not.toContain("Do you want");
      expect(session.commands.filter((command) => command.name.startsWith("work."))).toEqual([]);
      expect(copied).toEqual([]);
      // The next message says why.
      await ui.press("no");
      await ui.waitFor("> no_");
    }
  });

  it("moves the cursor with the arrows and confirms with Enter", async () => {
    const { ui, copied } = await openAsking([STEER_CARD]);
    await ui.press("down");
    await ui.waitFor("❯ 2. Copy the text");
    await ui.press("down");
    await ui.press("down");
    await ui.waitFor("❯ 3. No");
    await ui.press("up");
    await ui.press("enter");
    await ui.waitFor("? for shortcuts");
    expect(copied).toEqual(["Stop changing the wait; clear the pid file on acquire."]);
  });

  it("opens the drop prompt, which asks first, with 1 on a drop card: nothing is dropped by the card", async () => {
    const { ui, session } = await openAsking();
    await ui.press("1");
    await ui.waitFor("DIPO-116");
    expect(session.commands.filter((command) => command.name === "story.drop")).toEqual([]);
    expect(ui.frame()).not.toContain("Do you want to run it?");
    // The prompt is the existing drop prompt of the Desk's X: it waits for the maintainer.
    expect(ui.frame().toLowerCase()).toContain("drop");
  });

  it("asks one card after the other, in the order of the answer", async () => {
    const { ui } = await openAsking([DROP_CARD, STEER_CARD]);
    await ui.waitFor("dipo command");
    await ui.press("3");
    await ui.waitFor("steer DIPO-512");
    expect(ui.frame()).not.toContain("dipo command");
  });
});

/** A Desk with the chat's panel shown beside it, the thread in `planning`. */
async function openPanel(planning: PlanningView, output = "") {
  const view = await mount({
    columns: 155,
    rows: 35,
    now: NOON,
    chat: true,
    snapshots: new Map([[OFFICES.dipsaus, snapshot(planning)]]),
    output: new Map([[`${RUN}:worker`, output]]),
  });
  mounted.push(view.ui);
  view.session.desk = [question512];
  await view.ui.waitFor("daemon live");
  await view.ui.press("1");
  await view.ui.waitFor("DIPO-512");
  return view;
}

describe("Esc in the panel and the dock", () => {
  it("gives the keys back to the room when nothing runs", async () => {
    const { ui } = await openPanel(planningView({ state: "waiting" }));
    await ui.press("tab");
    await ui.waitFor("? for shortcuts");
    await ui.press("escape");
    await ui.waitFor("tab to type here");
    expect(ui.frame()).not.toContain("? for shortcuts");
  });

  it("stops the answer first, and keeps the keys while it does", async () => {
    const view = planningView({
      messages: [{ run: RUN, text: "What now?", outputOffset: 0, at: ago(3) }],
    });
    const { ui, session } = await openPanel(view);
    await ui.press("tab");
    await ui.waitFor("? for shortcuts");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(session.commands.filter((command) => command.name === "chat.interrupt")).toHaveLength(1);
    expect(ui.frame()).toContain("? for shortcuts");
  });
});

describe("the keys that leave Chat (DIPO-546)", () => {
  it("leave it for the room on an empty input: the room digits, not the backtick", async () => {
    for (const [key, room] of [
      ["1", "1 Desk"],
      ["4", "30d"],
    ] as const) {
      const { ui } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
      await ui.waitFor("? for shortcuts");
      await ui.press(key);
      await ui.waitFor(room);
      expect(ui.frame()).not.toContain("? for shortcuts");
      await ui.unmount();
      mounted.pop();
    }
  });

  it("are typed with text in the input", async () => {
    const { ui } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    await ui.waitFor("? for shortcuts");
    await ui.press("a");
    await ui.press("`");
    await ui.press("4");
    await ui.press("1");
    await ui.waitFor("> a`41_");
    expect(ui.frame()).toContain("? for shortcuts");
  });

  it("type the backtick on an empty input too, and leave nothing", async () => {
    const { ui } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    await ui.waitFor("? for shortcuts");
    await ui.press("`");
    await ui.waitFor("> `_");
    expect(ui.frame()).toContain("? for shortcuts");
  });
});

const at = (hour: number, minute: number) => new Date(2026, 10, 30, hour, minute).toISOString();

/** The entries of the thread the picker lists, newest first, and one of another thread. */
const REWIND_HISTORY = [
  { text: "How about now?", at: at(10, 15), seq: 8, kind: "message", rewound: false, thread: RUN },
  {
    text: "Elsewhere",
    at: at(10, 14),
    seq: 3,
    kind: "message",
    rewound: false,
    thread: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P02",
  },
  {
    text: "Can we fix 116 already?",
    at: at(10, 12),
    seq: 6,
    kind: "message",
    rewound: false,
    thread: RUN,
  },
  { text: "Gone", at: at(10, 11), seq: 5, kind: "message", rewound: true, thread: RUN },
  {
    text: "Why is DIPO-518 waiting?",
    at: at(9, 58),
    seq: 4,
    kind: "message",
    rewound: false,
    thread: RUN,
  },
  { text: "Open the thread", at: at(9, 50), seq: 1, kind: "goal", rewound: false, thread: RUN },
];

async function openRewind() {
  const opened = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
  opened.session.historyRows = REWIND_HISTORY;
  await opened.ui.waitFor("? for shortcuts");
  await opened.ui.press("escape");
  await opened.ui.press("escape");
  await opened.ui.waitFor("Rewind");
  return opened;
}

/** The row of the frame where the picker's first rule is. */
const pickerRow = (ui: { frame(): string }) =>
  ui
    .frame()
    .split("\n")
    .findIndex((line) => line.includes("Rewind"));

describe("Esc twice rewinds (DIPO-549, chat.rewind)", () => {
  it("opens the picker of this thread's messages, newest first, as 04-pickers.txt draws it, cell for cell", async () => {
    const { ui } = await openRewind();
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 Esc twice", pickerRow(ui));
  });

  it("does not open on one Esc, nor with text in the input, and Esc closes it", async () => {
    const { ui, session } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    session.historyRows = REWIND_HISTORY;
    await ui.waitFor("? for shortcuts");
    await ui.press("escape");
    await ui.press("x");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("Rewind");
    expect(ui.frame()).toContain("esc again to clear");
    await ui.press("backspace");
    await ui.press("escape");
    await ui.press("escape");
    await ui.waitFor("Rewind");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("Rewind");
    expect(session.commands.filter((command) => command.name === "chat.rewind")).toHaveLength(0);
  });

  it("sends chat.rewind for the message under the cursor and puts its text in the input", async () => {
    const { ui, session } = await openRewind();
    session.commandReply = (name) =>
      name === "chat.rewind"
        ? { ok: true, result: { thread: RUN, text: "Can we fix 116 already?" }, changed: true }
        : undefined;
    await ui.press("down");
    await ui.press("enter");
    await ui.waitFor("Can we fix 116 already?_");
    expect(ui.frame()).not.toContain("Rewind");
    expect(session.commands.filter((command) => command.name === "chat.rewind")).toEqual([
      expect.objectContaining({ args: { thread: RUN, message: 6 } }),
    ]);
  });

  it("closes on (current) without sending anything", async () => {
    const { ui, session } = await openRewind();
    await ui.press("up");
    await ui.press("enter");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("Rewind");
    expect(session.commands.filter((command) => command.name === "chat.rewind")).toHaveLength(0);
  });
});

describe("Shift-Tab and Chat full screen (DIPO-572)", () => {
  it("opens Chat full screen from the Desk, and goes back to the Desk", async () => {
    const { ui } = await openPanel(planningView({ state: "waiting" }));
    await ui.press("shift-tab");
    await ui.waitFor("? for shortcuts");
    await ui.press("shift-tab");
    await ui.waitFor("tab to type here");
    expect(ui.frame()).toContain("DIPO-512");
    expect(ui.frame()).not.toContain("? for shortcuts");
  });

  it("opens Chat full screen from the focused panel with the input's text, and goes back whatever the input holds", async () => {
    const { ui } = await openPanel(planningView({ state: "waiting" }));
    await ui.press("tab");
    await ui.waitFor("? for shortcuts");
    await ui.press("h");
    await ui.press("i");
    await ui.press("shift-tab");
    await Bun.sleep(100);
    expect(ui.frame()).toContain("> hi");
    expect(ui.frame()).not.toContain("DIPO-512");
    await ui.press("shift-tab");
    await ui.waitFor("DIPO-512");
  });

  it("keeps Tab stepping and 5 opening Chat full screen", async () => {
    const { ui } = await openPanel(planningView({ state: "waiting" }));
    await ui.press("5");
    await ui.waitFor("? for shortcuts");
    await ui.press("1");
    await ui.waitFor("DIPO-512");
    await ui.press("tab");
    await ui.waitFor("? for shortcuts");
    await ui.press("tab");
    await ui.waitFor("tab to type here");
  });
});

/** The block code builds before a proposal's card (0026, DIPO-596): Tier and Milestone. */
const TIER_BLOCK = {
  id: "q7",
  at: ago(20),
  questions: [
    {
      header: "Tier",
      question: "Which tier is proposal 1 (Export the stories as a CSV file)?",
      purpose: "The tier chooses the model and the caps of the story's run (0008).",
      options: [
        {
          label: "M",
          description: "It touches one command and its tests.",
          recommended: true,
        },
        { label: "S", description: "A small story: few criteria and files" },
        { label: "L", description: "A large story: many criteria and files" },
      ],
    },
    {
      header: "Milestone",
      question: "Which milestone does proposal 1 (Export the stories as a CSV file) belong to?",
      purpose: "The milestone groups the story in the Queue and in the plan.",
      options: [
        { label: "m-7", description: "Assistant", recommended: true },
        { label: "m-8", description: "Onboarding" },
        { label: "m-11", description: "Tech debt" },
      ],
    },
  ],
};

describe("the tier and milestone question draws 06-tier-milestone.txt", () => {
  it("shows the code-built Tier question first, with the proposed tier recommended, cell for cell", async () => {
    const planning = planningView({
      state: "waiting",
      messages: [
        {
          run: RUN,
          text: "Propose the CSV export as a story.",
          outputOffset: 0,
          at: ago(60),
          context: { room: "floor" },
        },
      ],
      questions: [TIER_BLOCK],
    });
    const { ui } = await openChat(planning, "I propose the export as one story of tier M.\n");
    await ui.waitFor("Which tier");
    await Bun.sleep(150);
    expectScreen(ui, "06-tier-milestone.txt", "K6 Tier and milestone");
  });
});

/**
 * A story proposal of the planning view, its summary and review as the card shows them. Its summary
 * has no brief: the screens of the design predate it, and a stored proposal shows this way (DIPO-615).
 */
const REVIEWED = {
  n: 1,
  proposal: {
    kind: "story",
    title: "Export the stories as a CSV file",
    type: "feature",
    milestone: "m-7",
    tier: "M",
    role: "developer",
    storyLine:
      "As maintainer I want to export the stories as a CSV file so that I can share the backlog with people outside dipo.",
    criteria: ["The export writes one CSV row per active story"],
    references: ["packages/cli/src/export-command.ts"],
    testPlan: { entries: [{ kind: "automated", check: "(unit) one CSV row per story" }] },
    summary: {
      notDoing: ["It does not export archived stories."],
      adrLines: [],
      risks: [{ kind: "tier", text: "It touches one command and its tests." }],
    },
    why: "The maintainer shares the backlog every week by hand.",
  },
  state: "open",
  review: {
    round: 2,
    findings: [
      {
        kind: "duplicate",
        evidence: "DIPO-1 exports the stories already (backlog/tasks/dipo-1.md:3).",
        change: "Drop it, or say how it differs from DIPO-1.",
      },
    ],
  },
  at: ago(20),
};

describe("a proposal's card draws 06-tier-milestone.txt with its review line", () => {
  it("shows the open findings of the review under the summary, cell for cell", async () => {
    const planning = planningView({
      state: "waiting",
      messages: [
        {
          run: RUN,
          text: "Propose the CSV export as a story.",
          outputOffset: 0,
          at: ago(60),
          context: { room: "floor" },
        },
      ],
      proposals: [REVIEWED as never],
    });
    const { ui } = await openChat(planning, "I propose the export as one story of tier M.\n");
    await ui.waitFor("Export the stories");
    await Bun.sleep(150);
    expectScreen(ui, "06-tier-milestone.txt", "K6 A proposal's card");
  });
});

/** A fix proposal of the planning view: a story's fields without a tier, and its cause. */
const FIX = {
  n: 1,
  proposal: {
    kind: "fix",
    title: "Stop the probe from reading past its file",
    type: "bug",
    milestone: "m-7",
    role: "developer",
    storyLine:
      "As maintainer I want the probe to stop at the end of its file so that it never fails on a short one.",
    cause: "src/probe.ts:12 reads one line past the end of the file",
    criteria: ["The probe stops at the last line of a short file"],
    references: ["src/probe.ts"],
    testPlan: { entries: [{ kind: "automated", check: "(unit) a short file ends the probe" }] },
    summary: { notDoing: [], adrLines: [], risks: [] },
    why: "One line in one place.",
  },
  state: "open",
  at: ago(20),
};

describe("a fix proposal's card draws 07-fix-card.txt", () => {
  it("asks Fix it now? with Yes, Edit and No, cell for cell", async () => {
    const planning = planningView({
      state: "waiting",
      messages: [
        {
          run: RUN,
          text: "The probe fails on a short file. Fix it.",
          outputOffset: 0,
          at: ago(60),
          context: { room: "floor" },
        },
      ],
      proposals: [FIX as never],
    });
    const { ui } = await openChat(planning, "I propose a fix: the cause is src/probe.ts:12.\n");
    await ui.waitFor("Fix it now?");
    await Bun.sleep(150);
    expectScreen(ui, "07-fix-card.txt", "K7 A fix proposal's card");
  });
});

async function typed() {
  const opened = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
  opened.session.historyRows = REWIND_HISTORY;
  await opened.ui.waitFor("? for shortcuts");
  for (const key of ["o", "n", "e", "\\", "enter", "t", "w", "o"]) await opened.ui.press(key);
  await opened.ui.waitFor("two_");
  return opened;
}

describe("Esc twice clears a typed draft (DIPO-614)", () => {
  it("keeps the draft on one Esc with the hint, and empties every line on the second", async () => {
    const { ui } = await typed();
    await ui.press("escape");
    const frame = await ui.waitFor("esc again to clear");
    expect(frame).toContain("one");
    expect(frame).toContain("two");
    await ui.press("escape");
    await ui.waitFor("? for shortcuts");
    expect(ui.frame()).not.toContain("one");
    expect(ui.frame()).not.toContain("two");
    // A third Esc right after opens no picker.
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("Rewind");
  });

  it("leaves the draft when the Escs are more than a second apart or a key comes between", async () => {
    const { ui, clock } = await typed();
    await ui.press("escape");
    clock.advance(1500);
    await ui.press("escape");
    await ui.waitFor("esc again to clear");
    expect(ui.frame()).toContain("two");
    await ui.press("x");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).toContain("twox");
    expect(ui.frame()).not.toContain("? for shortcuts");
    await ui.press("backspace");
    expect(ui.frame()).not.toContain("esc again to clear");
  });

  it("still clears a recalled message and stops an answer without clearing the input", async () => {
    const { ui, session } = await openChat(planningView({ state: "waiting" }), INTERRUPT_OUTPUT);
    session.historyRows = REWIND_HISTORY;
    await ui.waitFor("? for shortcuts");
    await ui.press("up");
    await ui.waitFor("esc clear");
    await ui.press("escape");
    await ui.waitFor("? for shortcuts");
    expect(ui.frame()).not.toContain("esc again to clear");
  });
});
