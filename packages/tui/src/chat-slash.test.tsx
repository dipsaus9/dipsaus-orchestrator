// The chat's slash commands (DIPO-547, chat-cli 03 and 04): the `/` list and its keys, the `?`
// shortcuts, the pickers of `/model`, `/effort` and `/resume`, and the output of `/context`, `/cost`
// and `/compact`, held cell for cell to the mocks of `docs/design/chat-cli/screens/`.

import { afterEach, describe, expect, it } from "bun:test";

import {
  type Event,
  type OfficeSnapshot,
  type PlanningView,
  type RunId,
} from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";
import { parseSlash } from "./chat-commands";
import { shortCount, SLASH_COMMANDS, slashItems } from "./chat-menus";

const mounted: { unmount(): Promise<void> }[] = [];
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as RunId;
/** 10:14 on 2026-11-30 in the local time zone, the clock of 01-chat-working.txt. */
const NOON = new Date(2026, 10, 30, 10, 14).getTime();

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const ago = (seconds: number) => new Date(NOON - seconds * 1000).toISOString();

const OUTPUT = "[tool] Read docs/decisions/0023-skills-and-plugins.md\n";

/** A thread of 02-chat-room: Opus, high effort, waiting for the maintainer, with a chosen model. */
function planningView(patch: Partial<PlanningView> = {}): PlanningView {
  return {
    run: RUN,
    kind: "plan",
    goal: "Unblock the skills-and-plugins decision",
    title: "Unblock the skills-and-plugins decision",
    thread: { n: 2, of: 3 },
    model: "claude-opus-5-5",
    effort: "high",
    chosen: { model: "opus", effort: "high" },
    defaults: { model: "opus", effort: "high" },
    models: [
      { value: "opus", label: "Opus" },
      { value: "sonnet", label: "Sonnet", about: "faster, for quick questions" },
      { value: "haiku", label: "Haiku", about: "fastest" },
    ],
    state: "waiting",
    turns: 1,
    usage: {
      inputTokens: 56_000,
      outputTokens: 15_000,
      cacheCreateTokens: 92_000,
      cacheReadTokens: 1_700_000,
      turns: 1,
      elapsedMs: 252_000,
      estimatedCost: 0.91,
    },
    startedAt: new Date(NOON - (22 * 60 + 40) * 1000).toISOString(),
    messages: [{ run: RUN, text: "one", outputOffset: 0, at: ago(900) }],
    ...patch,
  } as PlanningView;
}

/** Chat full screen at 113 columns, the width of the mocks. */
async function openChat(planning: PlanningView, rows = 30) {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const view = await mount({
    columns: 113,
    rows,
    now: NOON,
    snapshots: new Map([[OFFICES.dipsaus, { ...base, planning } as OfficeSnapshot]]),
    output: new Map([[`${RUN}:worker`, OUTPUT]]),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  await view.ui.press("5");
  await view.ui.waitFor("thread 2 of 3");
  return view;
}

/** The 1-based row of the frame where the rule above the line that holds `text` is. */
const ruleAbove = (ui: { frame(): string }, text: string) =>
  ui
    .frame()
    .split("\n")
    .findIndex((line) => line.includes(text));

/** The texts of the messages the chat was sent, in order. */
const messages = (session: { commands: readonly { name: string; args: unknown }[] }): string[] =>
  session.commands
    .filter((command) => command.name === "chat.message")
    .map((command) => (command.args as { text: string }).text);

const commands = (
  session: { commands: readonly { name: string; args: unknown }[] },
  name: string,
) => session.commands.filter((command) => command.name === name);

describe("the / list (03-input-menus.txt)", () => {
  it("opens under the input on /, with every command and the hint row, cell for cell", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/");
    await ui.waitFor("tab complete");
    await Bun.sleep(100);
    expectScreen(
      ui,
      "03-input-menus.txt",
      "K3 Slash commands: / opens the list",
      ruleAbove(ui, "> /_"),
    );
  });

  it("narrows by typing: /co leaves context, compact and cost, cell for cell", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/co");
    await ui.waitFor("/cost");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("/model  ");
    expectScreen(ui, "03-input-menus.txt", "K3 Slash commands narrowed", ruleAbove(ui, "> /co_"));
  });

  it("shows ? for shortcuts as three columns in place of the hint row, cell for cell", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("?");
    await ui.waitFor("double tap esc to rewind");
    await Bun.sleep(100);
    expectScreen(ui, "03-input-menus.txt", "K3 ? for shortcuts", ruleAbove(ui, "> _"));
    // Any key closes it; the `?` is not typed.
    await ui.press("escape");
    await ui.waitFor("? for shortcuts");
    expect(ui.frame()).not.toContain("double tap esc");
    expect(ui.frame()).toContain("> _");
  });

  it("takes keys: down moves the focus, tab completes it, esc closes the list and keeps the text", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/");
    await ui.press("down");
    await ui.press("down");
    await ui.press("tab");
    await ui.waitFor("> /context_");
    // Tab completes; it did not open the stories fold-out or send anything.
    expect(ui.frame()).not.toContain("tab complete");
    await ui.press("backspace");
    await ui.waitFor("/contex_");
    await ui.waitFor("/context ");
    await ui.press("escape");
    await ui.waitFor("? for shortcuts");
    expect(ui.frame()).toContain("> /contex_");
    expect(ui.frame()).not.toContain("Set the model");
  });

  it("is exactly the commands of the spec, narrowed by prefix and only for / and letters", () => {
    expect(SLASH_COMMANDS.map((command) => command.name)).toEqual([
      "/model",
      "/effort",
      "/context",
      "/clear",
      "/resume",
      "/compact",
      "/cost",
      "/new",
      "/end",
      "/help",
    ]);
    expect(slashItems("/co").map((command) => command.name)).toEqual([
      "/context",
      "/compact",
      "/cost",
    ]);
    expect(slashItems("/context general")).toEqual([]);
    expect(slashItems("hello /")).toEqual([]);
    expect(slashItems("/zzz")).toEqual([]);
    expect(parseSlash("/context here")).toEqual({ name: "/context", rest: "here" });
    expect(parseSlash("/etc/hosts is full")).toBeNull();
  });
});

describe("/model and /effort (04-pickers.txt)", () => {
  it("opens the model picker in the place of the input, cell for cell, and a pick stores the thread's model", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/model");
    await ui.press("enter");
    await ui.waitFor("Select model");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /model", ruleAbove(ui, "Select model"));
    await ui.press("3");
    await ui.waitFor("from its next answer");
    expect(commands(session, "chat.settings").map((command) => command.args)).toEqual([
      { model: "sonnet" },
    ]);
    expect(ui.frame()).not.toContain("Select model");
  });

  it("opens the effort picker, cell for cell, and Enter on the cursor's row stores its effort", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/effort");
    await ui.press("enter");
    await ui.waitFor("Select effort");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /effort", ruleAbove(ui, "Select effort"));
    await ui.press("up");
    await ui.press("enter");
    await ui.waitFor("from its next answer");
    expect(commands(session, "chat.settings").map((command) => command.args)).toEqual([
      { effort: "medium" },
    ]);
  });

  it("closes with esc and changes nothing; choosing what is marked changes nothing either", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/model");
    await ui.press("enter");
    await ui.waitFor("Select model");
    await ui.press("escape");
    await ui.waitFor("? for shortcuts");
    await ui.press("/model");
    await ui.press("enter");
    await ui.waitFor("Select model");
    await ui.press("enter");
    await ui.waitFor("? for shortcuts");
    expect(commands(session, "chat.settings")).toEqual([]);
  });

  it("marks the office's default when the thread chose nothing, and the Default row stores it", async () => {
    const { ui, session } = await openChat(
      planningView({ chosen: undefined, defaults: { model: "sonnet", effort: "low" } }),
    );
    await ui.press("/model");
    await ui.press("enter");
    await ui.waitFor("Default (recommended)");
    expect(ui.frame()).toContain("sonnet · the office's chat model");
    expect(ui.frame()).toMatch(/❯ 1\. Default \(recommended\)\s+sonnet · the office's chat model/);
    await ui.press("3");
    await ui.waitFor("from its next answer");
    expect(commands(session, "chat.settings").map((command) => command.args)).toEqual([
      { model: "sonnet" },
    ]);
  });
});

/** The context of 04-pickers.txt's /context: a Queue message about DIPO-116, as the engine sent it. */
const BLOCK = [
  '<context room="queue" item="DIPO-116">',
  "The maintainer writes from the queue room, on DIPO-116. dipo counted these facts; answer from them and the repository.",
  "DIPO-116: Decide how the engine gives a worker the skills and plugins its story needs",
  "state: Refined, tier M, column refined",
  'Ready gate: fails: R15: unknowns list is missing; R18: branch ""',
  "chain: waits on nothing; unblocks DIPO-518",
  "Ready:",
  "- DIPO-519: Write proposed decision 0023 (Ready, tier S)",
  "waiting:",
  "- DIPO-518: Build the skills grant (Refined, tier M), waits on DIPO-519",
  "files of the stories that run:",
  "- DIPO-529: none recorded yet",
  "</context>",
].join("\n");

const CONTEXT = {
  thread: RUN,
  model: "claude-opus-5-5",
  tokens: 61_000,
  limit: 200_000,
  parts: { instructions: 9_100, facts: 3_400, messages: 48_500 },
  facts: {
    block: BLOCK,
    message: "Can we fix 116 already?",
    at: new Date(2026, 10, 30, 10, 12).toISOString(),
  },
  base: "65c5122d1f6e0a9b8c7d6e5f4a3b2c1d0e9f8a7b",
};

describe("/context, /cost and /compact (04-pickers.txt)", () => {
  it("shows the context used, the facts exactly as sent and what it can look up, cell for cell", async () => {
    const { ui, session } = await openChat(planningView(), 50);
    session.context = CONTEXT;
    await ui.press("/context");
    await ui.press("enter");
    await ui.waitFor("What it can look up");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /context", ruleAbove(ui, "> /context") + 1);
    // Every line of the block is on the screen as it was sent.
    for (const line of BLOCK.split("\n").filter((text) => text.length < 100)) {
      expect(ui.frame()).toContain(line);
    }
  });

  it("says so when the thread has not been answered, or no message carried facts", async () => {
    const { ui, session } = await openChat(planningView(), 40);
    session.context = { ...CONTEXT, tokens: null, facts: null, base: null };
    await ui.press("/context");
    await ui.press("enter");
    await ui.waitFor("No message of this thread carried facts yet.");
    expect(ui.frame()).toContain("no answer yet");
  });

  it("shows the thread's spend and duration and the office's day, cell for cell", async () => {
    const { ui, session } = await openChat(planningView(), 40);
    session.active("software")?.options.onEvent({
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
        dayUsage: { tokens: 1_100_000, alert: false, estimatedCost: 9.14 },
      },
    } as Event);
    await Bun.sleep(100);
    await ui.press("/cost");
    await ui.press("enter");
    await ui.waitFor("Total duration (wall)");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /cost", ruleAbove(ui, "> /cost") + 1);
  });

  it("compacts: the spinner while it runs, then what became of the thread, cell for cell", async () => {
    const { ui, session, clock } = await openChat(planningView(), 40);
    let finish: (() => void) | undefined;
    session.commandReply = (name) =>
      name === "chat.compact"
        ? new Promise((resolve) => {
            finish = () => resolve({ ok: true, result: { thread: RUN, run: RUN, messages: 14 } });
          })
        : undefined;
    await ui.press("/compact");
    await ui.press("enter");
    await ui.waitFor("Compacting");
    clock.advance(8_000);
    await ui.waitFor("(8s)");
    await Bun.sleep(100);
    expectScreen(
      ui,
      "04-pickers.txt",
      "K4 /compact while it runs",
      ruleAbove(ui, "> /compact") + 1,
    );
    finish?.();
    await ui.waitFor("Compacted");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /compact once done", ruleAbove(ui, "> /compact") + 1);
    expect(commands(session, "chat.compact")).toHaveLength(1);
  });
});

describe("/clear, /resume, /new, /end and /help (DIPO-547)", () => {
  it("/clear sends a bare /new: the old thread stays for /resume", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/clear");
    await ui.press("enter");
    await ui.waitFor("new thread");
    expect(messages(session)).toEqual(["/new"]);
  });

  it("/resume lists the open threads and a pick sends chat.resume for it", async () => {
    const { ui, session } = await openChat(planningView());
    const other = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P02";
    session.threads = [
      {
        thread: RUN,
        title: "Unblock the skills",
        kind: "plan",
        messages: 3,
        lastAt: ago(60),
        current: true,
      },
      {
        thread: other,
        title: "Plan the export",
        kind: "plan",
        messages: 9,
        lastAt: ago(3600),
        current: false,
      },
    ];
    await ui.press("/resume");
    await ui.press("enter");
    await ui.waitFor("Resume a thread");
    expect(ui.frame()).toContain("Plan the export");
    await ui.press("2");
    await ui.waitFor("thread resumed");
    expect(commands(session, "chat.resume").map((command) => command.args)).toEqual([
      { thread: other },
    ]);
  });

  it("/new keeps its way: the text goes to the chat, and /end asks to end", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/new A fresh topic");
    await ui.press("enter");
    await ui.waitFor("? for shortcuts");
    expect(messages(session)).toEqual(["/new A fresh topic"]);
    await ui.press("/end");
    await ui.press("enter");
    await ui.waitFor("end");
    expect(commands(session, "planning.end")).toEqual([]);
    expect(commands(session, "chat.message")).toHaveLength(1);
  });

  it("/context general and here are sent as they were: /general and /here", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/context general");
    await ui.press("enter");
    await ui.waitFor("asks without the focused item");
    await ui.press("/context here");
    await ui.press("enter");
    await ui.waitFor("with the focused item again");
    expect(messages(session)).toEqual(["/general", "/here"]);
  });

  it("/help lists every command and every shortcut", async () => {
    const { ui } = await openChat(planningView(), 40);
    await ui.press("/help");
    await ui.press("enter");
    await ui.waitFor("Shortcuts");
    for (const command of SLASH_COMMANDS) expect(ui.frame()).toContain(command.name);
    for (const words of [
      "double tap esc to rewind",
      "esc to interrupt",
      "@ for file paths",
      "shift + ⏎ for a new line",
    ]) {
      expect(ui.frame()).toContain(words);
    }
  });

  it("refuses an unknown command and sends nothing", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/nope now");
    await ui.press("enter");
    await ui.waitFor("unknown command /nope");
    expect(commands(session, "chat.message")).toEqual([]);
  });

  it("counts tokens as the CLI does", () => {
    expect([56_000, 1_700_000, 9_100, 48_500, 139_000, 480].map(shortCount)).toEqual([
      "56k",
      "1.7M",
      "9.1k",
      "48.5k",
      "139k",
      "480",
    ]);
  });
});
