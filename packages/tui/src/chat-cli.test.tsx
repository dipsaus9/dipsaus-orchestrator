// The chat as the CLI's chat (DIPO-546, chat-cli): tool lines and the working line from
// `chat.activity`, Esc that stops an answer, Up that recalls, cards that ask as numbered choices,
// and the screens of `docs/design/chat-cli/screens/` cell for cell.

import { afterEach, describe, expect, it } from "bun:test";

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

function officeEvent(seq: number, type: string, data: unknown): Event {
  return { cursor: { stream: STREAM, seq }, at: ago(0), type, data } as Event;
}

const activity = (seq: number, body: unknown) =>
  officeEvent(seq, "chat.activity", { run: RUN, thread: RUN, activity: body });

/** The Queue's ten words, as `01-chat-working.txt` reads them. */
const FIRST = "I'll check the story and what the Ready gate says about it first.\n";
const READ_116 =
  "backlog/tasks/dipo-116 - Decide-how-the-engine-gives-a-worker-the-skills-and-plugins-its-st….md";
const READ_519 =
  "backlog/tasks/dipo-519 - Write-proposed-decision-0023-on-granting-skills-and-plugins.md";
const WORKING_OUTPUT = [
  FIRST,
  `[tool] Read ${READ_116}\n`,
  "[tool] Grep backlog DIPO-116\n",
  `[tool] Read ${READ_519}\n`,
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
async function openChat(planning: PlanningView, output: string, at = NOON) {
  const view = await mount({
    columns: 113,
    rows: 30,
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
    office?.options.onEvent(
      officeEvent(seq, "background.changed", {
        item: { kind: "pr", ref, subject: `PR ${ref}`, state, since: ago(60) },
        line: `${ref} ${state}`,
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
      ["toolu_1", "Read", "Read 92 lines"],
      ["toolu_2", "Grep", "Found 4 files"],
      ["toolu_3", "Read", "Read 61 lines"],
    ] as const;
    let seq = 60;
    for (const [id, tool, summary] of calls) {
      office?.options.onEvent(activity(seq++, { kind: "tool-start", id, tool }));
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

/** The chat of 02-chat-card.txt at 10:16, with the drop card asking. */
async function openAsking(cards: readonly ChatCardView[] = [DROP_CARD]) {
  const planning = planningView({
    state: "waiting",
    usage: { ...planningView().usage, estimatedCost: 0.91 },
    messages: [
      {
        run: RUN,
        text: "How about now?",
        outputOffset: 0,
        at: ago(60),
        context: { room: "floor", item: "DIPO-519" },
      },
    ],
    cards: [...cards],
  });
  const view = await openChat(planning, CARD_OUTPUT, new Date(2026, 10, 30, 10, 16).getTime());
  const office = view.session.active(STREAM);
  office?.options.onEvent(activity(60, { kind: "tool-start", id: "toolu_1", tool: "Grep" }));
  office?.options.onEvent(
    activity(61, {
      kind: "tool-end",
      id: "toolu_1",
      tool: "Grep",
      summary: "Found 3 files",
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
    expectScreen(view.ui, "05-panel.txt", undefined, 4, 154 - 56 + 3);
  });
});
