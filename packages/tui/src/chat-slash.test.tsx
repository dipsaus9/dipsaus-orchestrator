// The chat's slash commands (DIPO-547, chat-cli 03 and 04): the `/` list, `?` for the shortcuts, the
// pickers of `/model`, `/effort` and `/resume`, `/context`, `/cost`, `/compact`, `/clear` and
// `/help`, with the screens of `docs/design/chat-cli/screens/` cell for cell.

import { MEMORY } from "../test/support/memory-fixture";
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
import {
  compactNumber,
  durationText,
  parseSlash,
  slashMatches,
  slashMenu,
  slashQuery,
  SLASH_COMMANDS,
} from "./chat-slash";

const mounted: { unmount(): Promise<void> }[] = [];
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as RunId;
const OTHER = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P02" as RunId;
/** 10:14 on 2026-11-30 in the local time zone, the clock of the chat mocks. */
const NOON = new Date(2026, 10, 30, 10, 14).getTime();
const ago = (seconds: number) => new Date(NOON - seconds * 1000).toISOString();
const at = (hour: number, minute: number) => new Date(2026, 10, 30, hour, minute).toISOString();
const OUTPUT = "[tool] Read docs/decisions/0023-skills-and-plugins.md\n";

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

/** The block `/context` shows: what `chatFacts` builds for the Queue on DIPO-116 with nothing else around. */
const BLOCK = [
  '<context room="queue" item="DIPO-116">',
  "The maintainer writes from the queue room, on DIPO-116. dipo counted these facts; answer from them and the repository.",
  "DIPO-116: Decide how the engine gives a worker the skills and plugins its story needs",
  "state: Refined, tier M, column refined",
  'Ready gate: fails: R15: unknowns list is missing; R18: branch ""',
  "chain: waits on nothing; unblocks DIPO-519",
  "Ready:",
  "No story is Ready.",
  "waiting:",
  "No story waits.",
  "files of the stories that run:",
  "No story runs.",
  "</context>",
].join("\n");

function planningView(patch: Partial<PlanningView> = {}): PlanningView {
  return {
    run: RUN,
    session: RUN,
    kind: "plan",
    goal: "Unblock the skills-and-plugins decision",
    title: "Unblock the skills-and-plugins decision",
    thread: { n: 2, of: 3 },
    model: "claude-opus-5-5",
    effort: "high",
    state: "waiting",
    turns: 1,
    usage: {
      inputTokens: 56_000,
      outputTokens: 15_000,
      cacheCreateTokens: 92_000,
      cacheReadTokens: 1_700_000,
      turns: 1,
      elapsedMs: 5_000,
      estimatedCost: 0.91,
    },
    startedAt: ago(1360),
    sessions: [{ run: RUN, startedAt: ago(1360) }],
    defaults: { model: "opus", effort: "high" },
    choices: {
      models: [
        { value: "opus", label: "Opus" },
        { value: "sonnet", label: "Sonnet", note: "faster, for quick questions" },
        { value: "haiku", label: "Haiku", note: "fastest" },
      ],
      efforts: [
        { value: "low", label: "Low" },
        { value: "medium", label: "Medium" },
        { value: "high", label: "High" },
      ],
    },
    context: {
      base: "65c5122d (main)",
      block: BLOCK,
      sentAt: at(10, 12),
      tokens: 61_000,
      window: 200_000,
      parts: { instructions: 9_100, facts: 3_400, messages: 48_500 },
    },
    threadUsage: [
      {
        model: "opus",
        usage: {
          inputTokens: 56_000,
          outputTokens: 15_000,
          cacheCreateTokens: 92_000,
          cacheReadTokens: 1_700_000,
          turns: 3,
          elapsedMs: 252_000,
          estimatedCost: 0.91,
        },
      },
    ],
    ...patch,
  } as PlanningView;
}

function snapshot(planning: PlanningView): OfficeSnapshot {
  return { ...goldenSnapshots.get(OFFICES.dipsaus)!, planning } as OfficeSnapshot;
}

/** Chat full screen at 113 columns, the width of the mocks. */
async function openChat(planning: PlanningView, rows = 30, output = OUTPUT) {
  const view = await mount({
    columns: 113,
    rows,
    now: NOON,
    snapshots: new Map([[OFFICES.dipsaus, snapshot(planning)]]),
    output: new Map([[`${RUN}:worker`, output]]),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  view.session.active("software")?.options.onEvent({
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
      monthUsage: { tokens: 40_000_000, alert: false, estimatedCost: 314.65 },
    },
  } as Event);
  await view.ui.press("5");
  await view.ui.waitFor("? for shortcuts");
  // The summary above is drawn: the footer counts one run, the golden office had three.
  await view.ui.waitFor("1 run");
  return view;
}

/** The 1-based row where the first line that holds `text` is. */
const rowOf = (ui: { frame(): string }, text: string) =>
  ui
    .frame()
    .split("\n")
    .findIndex((line) => line.includes(text)) + 1;

const sent = (session: { commands: { name: string; args?: unknown }[] }, name: string) =>
  session.commands.filter((command) => command.name === name);

describe("the list of slash commands, pure (DIPO-547)", () => {
  it("is exactly the commands of the spec, in its order", () => {
    expect(SLASH_COMMANDS.map((command) => command.name)).toEqual([
      "model",
      "effort",
      "context",
      "clear",
      "resume",
      "compact",
      "cost",
      "memory",
      "copy",
      "new",
      "end",
      "help",
    ]);
  });

  it("narrows by the typed name, and a word with a space is no query", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/co")).toBe("co");
    expect(slashQuery("/model sonnet")).toBeNull();
    expect(slashQuery("model")).toBeNull();
    expect(slashMatches("co").map((command) => command.name)).toEqual([
      "context",
      "compact",
      "cost",
      "copy",
    ]);
    expect(slashMatches("zzz")).toEqual([]);
    expect(slashMenu("zzz", 0)).toBeNull();
    expect(slashMenu("co", 7)?.focus).toBe(3);
    expect(slashMenu("", 0)?.hint).toContain("tab complete");
    expect(slashMenu("co", 0)?.hint).toBeNull();
  });

  it("names a command typed in full, with the words after it", () => {
    expect(parseSlash("/model sonnet")).toEqual({ name: "model", rest: "sonnet" });
    expect(parseSlash("  /context general ")).toEqual({ name: "context", rest: "general" });
    expect(parseSlash("/new Second topic")).toEqual({ name: "new", rest: "Second topic" });
    expect(parseSlash("/nope")).toBeNull();
    expect(parseSlash("hello /model")).toBeNull();
  });

  it("writes numbers and durations as the CLI does", () => {
    expect(compactNumber(61_000)).toBe("61k");
    expect(compactNumber(9_100)).toBe("9.1k");
    expect(compactNumber(1_700_000)).toBe("1.7M");
    expect(compactNumber(139_000)).toBe("139k");
    expect(compactNumber(42)).toBe("42");
    expect(durationText(252_000)).toBe("4m 12s");
    expect(durationText(45_000)).toBe("45s");
    expect(durationText(3_725_000)).toBe("1h 2m 5s");
  });
});

describe("the / list and ? (chat-cli 03)", () => {
  it("opens under the input at /, as 03-input-menus.txt draws it, cell for cell", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/");
    await ui.waitFor("↑↓ more");
    await Bun.sleep(100);
    expectScreen(ui, "03-input-menus.txt", "K3 Slash commands: / opens", 15);
  });

  it("narrows as the maintainer types, cell for cell", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/co");
    await ui.waitFor("/cost");
    await Bun.sleep(100);
    expectScreen(ui, "03-input-menus.txt", "K3 Slash commands narrowed", 24);
    expect(ui.frame()).not.toContain("/model");
  });

  it("moves with the arrows, completes with tab and closes with esc, keeping what was typed", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/co");
    await ui.waitFor("/cost");
    await ui.press("down");
    await ui.press("tab");
    await ui.waitFor("> /compact _");
    expect(ui.frame()).not.toContain("/cost  ");
    await ui.press("backspace");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("Summarise this thread");
    expect(ui.frame()).toContain("> /compact_");
  });

  it("lists the shortcuts on ? and closes them on any key, as 03-input-menus.txt draws them", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("?");
    await ui.waitFor("double tap esc to rewind");
    await Bun.sleep(100);
    expectScreen(ui, "03-input-menus.txt", "K3 ? for shortcuts", 25);
    await ui.press("a");
    await ui.waitFor("> a_");
    expect(ui.frame()).not.toContain("double tap esc to rewind");
    expect(ui.frame()).toContain("? for shortcuts");
  });

  it("types ? as text once the input holds something", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("w");
    await ui.press("?");
    await ui.waitFor("> w?_");
    expect(ui.frame()).not.toContain("double tap esc");
  });

  it("says an unknown command and sends nothing, and passes /general and /here on as before", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/nope now");
    await ui.press("enter");
    await ui.waitFor("Unknown command");
    expect(sent(session, "chat.message")).toHaveLength(0);
    await ui.press("/general");
    await ui.press("escape");
    await ui.press("enter");
    await Bun.sleep(100);
    expect(sent(session, "chat.message")[0]?.args).toMatchObject({ text: "/general" });
  });
});

describe("/model and /effort (chat-cli 04)", () => {
  it("opens the model picker in the place of the input, as 04-pickers.txt draws it, cell for cell", async () => {
    const { ui } = await openChat(planningView({ settings: { model: "opus" } }));
    await ui.press("/model");
    await ui.press("escape");
    await ui.press("enter");
    await ui.waitFor("Select model");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /model", rowOf(ui, "Select model") - 1);
    expect(ui.frame()).not.toContain("? for shortcuts");
  });

  it("opens the effort picker, as 04-pickers.txt draws it, cell for cell", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/effort");
    await ui.press("enter");
    await ui.waitFor("Select effort");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /effort", rowOf(ui, "Select effort") - 1);
  });

  it("marks the default when the thread has no choice of its own", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/model");
    await ui.press("enter");
    await ui.waitFor("Select model");
    expect(ui.frame()).toMatch(/❯ 1\. Default \(recommended\)\s+opus · the office's chat model ✔/);
  });

  it("sends chat.settings for the row Enter confirms, says what it set and keeps the input", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/model");
    await ui.press("enter");
    await ui.waitFor("Select model");
    await ui.press("down");
    await ui.press("down");
    await ui.press("enter");
    await ui.waitFor("Set model to Sonnet");
    expect(sent(session, "chat.settings")).toEqual([
      expect.objectContaining({ args: { thread: RUN, model: "sonnet" } }),
    ]);
    expect(ui.frame()).toContain("applies from this thread's next answer");
    expect(ui.frame()).toContain("? for shortcuts");
  });

  it("takes the model back to the default with row 1, and a row number picks at once", async () => {
    const { ui, session } = await openChat(planningView({ settings: { model: "sonnet" } }));
    await ui.press("/model");
    await ui.press("enter");
    await ui.waitFor("Select model");
    await ui.press("1");
    await ui.waitFor("Set model to the office's default");
    expect(sent(session, "chat.settings")[0]?.args).toEqual({ thread: RUN, model: null });
  });

  it("closes on esc and changes nothing", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/effort");
    await ui.press("enter");
    await ui.waitFor("Select effort");
    await ui.press("escape");
    await ui.waitFor("? for shortcuts");
    expect(sent(session, "chat.settings")).toHaveLength(0);
  });

  it("takes the choice after the command: /model haiku and /effort low", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/model haiku");
    await ui.press("enter");
    await ui.waitFor("Set model to Haiku");
    await ui.press("/effort low");
    await ui.press("enter");
    await ui.waitFor("Set effort to Low");
    expect(sent(session, "chat.settings").map((command) => command.args)).toEqual([
      { thread: RUN, model: "haiku" },
      { thread: RUN, effort: "low" },
    ]);
    await ui.press("/model gpt");
    await ui.press("enter");
    await ui.waitFor("Unknown model gpt");
    expect(sent(session, "chat.settings")).toHaveLength(2);
  });

  it("shows an engine refusal as the command's result", async () => {
    const { ui, session } = await openChat(planningView());
    session.commandReply = (name) =>
      name === "chat.settings"
        ? { ok: false, error: { code: "chat.threadUnknown", message: "gone", retryable: false } }
        : undefined;
    await ui.press("/effort high");
    await ui.press("enter");
    await ui.waitFor("chat.threadUnknown: gone");
  });
});

describe("/context (chat-cli 04)", () => {
  it("shows what the thread knows, the block exactly as sent and what it can look up, cell for cell", async () => {
    const { ui } = await openChat(planningView(), 46);
    await ui.press("/context");
    await ui.press("enter");
    await ui.waitFor("What it can look up");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /context", rowOf(ui, "> /context"));
    expect(ui.frame()).toContain("? for shortcuts");
  });

  it("says the thread knows nothing yet without a context", async () => {
    const { ui } = await openChat(planningView({ context: undefined }));
    await ui.press("/context");
    await ui.press("enter");
    await ui.waitFor("no context yet");
  });

  it("says the block is none when no place had facts", async () => {
    const view = planningView();
    const { block: _block, ...rest } = view.context!;
    const { ui } = await openChat({ ...view, context: rest });
    await ui.press("/context");
    await ui.press("enter");
    await ui.waitFor("had no facts to send");
  });

  it("sends /general and /here as messages for general and here, and says what they do", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/context general");
    await ui.press("enter");
    await ui.waitFor("without the focused item");
    await ui.press("/context here");
    await ui.press("enter");
    await ui.waitFor("with the focused item again");
    expect(
      sent(session, "chat.message").map((command) => (command.args as { text: string }).text),
    ).toEqual(["/general", "/here"]);
  });
});

describe("/cost (chat-cli 04)", () => {
  it("shows the thread's spend and the office's day and month, cell for cell", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/cost");
    await ui.press("enter");
    await ui.waitFor("This office today");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /cost", rowOf(ui, "> /cost"));
  });

  it("says nothing was spent when the thread spent nothing", async () => {
    const { ui } = await openChat(planningView({ threadUsage: [] }));
    await ui.press("/cost");
    await ui.press("enter");
    await ui.waitFor("spent nothing yet");
  });
});

describe("/compact (chat-cli 04)", () => {
  it("sends chat.compact and shows the working line and what it did, cell for cell", async () => {
    const { ui, session, clock } = await openChat(planningView());
    session.commandReply = (name) => {
      if (name !== "chat.compact") return undefined;
      clock.advance(8_000);
      return { ok: true, result: { thread: RUN, messages: 14 }, changed: true };
    };
    await ui.press("/compact");
    await ui.press("enter");
    await ui.waitFor("Compacted");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /compact", rowOf(ui, "> /compact"));
    expect(sent(session, "chat.compact")).toEqual([
      expect.objectContaining({ args: { thread: RUN } }),
    ]);
  });

  it("shows an engine refusal in danger", async () => {
    const { ui, session } = await openChat(planningView());
    session.commandReply = (name) =>
      name === "chat.compact"
        ? {
            ok: false,
            error: { code: "chat.answering", message: "interrupt it", retryable: false },
          }
        : undefined;
    await ui.press("/compact");
    await ui.press("enter");
    await ui.waitFor("chat.answering: interrupt it");
  });
});

describe("/clear, /resume, /new, /end and /help (DIPO-547)", () => {
  it("/clear starts a new thread: a bare /new goes to the engine and the old one stays for /resume", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/clear");
    await ui.press("enter");
    await ui.waitFor("the open one stays in /resume");
    expect(sent(session, "chat.message")[0]?.args).toMatchObject({ text: "/new" });
  });

  it("/resume lists the open threads, marks the current one, and switches with chat.resume", async () => {
    const { ui, session } = await openChat(planningView());
    session.threads = [
      {
        thread: RUN,
        title: "Unblock the skills-and-plugins decision",
        n: 2,
        messages: 14,
        at: at(10, 12),
        current: true,
      },
      {
        thread: OTHER,
        title: "Sharpen the M3 drafts",
        n: 1,
        messages: 3,
        at: at(9, 40),
        current: false,
      },
    ];
    await ui.press("/resume");
    await ui.press("enter");
    await ui.waitFor("Resume a thread");
    expect(ui.frame()).toMatch(
      /❯ 1\. Unblock the skills-and-plugins decision\s+thread 2 · 14 messages · 10:12 ✔/,
    );
    await ui.press("down");
    await ui.press("enter");
    await ui.waitFor('Resumed "Sharpen the M3 drafts"');
    expect(sent(session, "chat.resume")).toEqual([
      expect.objectContaining({ args: { thread: OTHER } }),
    ]);
  });

  it("/resume says so when no other thread is open", async () => {
    const { ui, session } = await openChat(planningView());
    session.threads = [
      { thread: RUN, title: "Only", n: 1, messages: 1, at: at(10, 12), current: true },
    ];
    await ui.press("/resume");
    await ui.press("enter");
    await ui.waitFor("no other open thread");
  });

  it("/new with a goal and /end keep their behaviour", async () => {
    const { ui, session } = await openChat(planningView());
    await ui.press("/new Second topic");
    await ui.press("enter");
    await ui.waitFor("? for shortcuts");
    await Bun.sleep(100);
    expect(sent(session, "chat.message")[0]?.args).toMatchObject({ text: "/new Second topic" });
    await ui.press("/end");
    await ui.press("enter");
    await ui.waitFor("End the planning session? [y/N]");
    expect(ui.frame()).not.toContain("Unknown command");
    expect(sent(session, "chat.message")).toHaveLength(1);
  });

  it("/help lists every command and every shortcut", async () => {
    const { ui } = await openChat(planningView(), 40);
    await ui.press("/help");
    await ui.press("enter");
    await ui.waitFor("Shortcuts");
    const frame = ui.frame();
    for (const command of SLASH_COMMANDS) {
      expect(frame).toContain(`/${command.name}`);
      expect(frame).toContain(command.text);
    }
    for (const shortcut of [
      "/ for commands",
      "@ for file paths",
      "↑ for earlier messages",
      "double tap esc to rewind",
      "esc to interrupt",
      "⏎ to send",
      "shift + ⏎ for a new line",
      "1-4 to a room",
    ]) {
      expect(frame).toContain(shortcut);
    }
  });

  it("a command with no thread says so instead of sending", async () => {
    const view = await mount({ columns: 113, rows: 30, now: NOON });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("5");
    await view.ui.press("/model");
    await view.ui.press("enter");
    await view.ui.waitFor("No thread is open");
    expect(sent(view.session, "chat.settings")).toHaveLength(0);
  });

  it("esc dismisses what a command left in the conversation", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/help");
    await ui.press("enter");
    await ui.waitFor("Shortcuts");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).not.toContain("Shortcuts");
  });
});

/** Types `text` and sends it. */
const ask = async (ui: { press(key: string): Promise<void> }, text: string) => {
  await ui.press(text);
  await ui.press("enter");
};

describe("/copy (DIPO-561)", () => {
  const FIRST = "[tool] Read a.md\n[thinking] 2s ~300 tokens\n**First** answer\n\n- one\n- two\n";
  const SECOND = "[tool] Grep x\nSecond answer\n```dipo-proposal\nhidden\n```\nlast line";
  const withTwoAnswers = () =>
    planningView({
      messages: [
        {
          run: RUN,
          text: "And then?",
          outputOffset: Buffer.byteLength(FIRST),
          at: ago(30),
        },
      ],
    });

  it("copies the last answer's visible text, then the Nth from the end", async () => {
    const { ui, copied } = await openChat(withTwoAnswers(), 30, FIRST + SECOND);
    await ask(ui, "/copy");
    await ui.waitFor("copied the last answer");
    expect(copied).toEqual(["Second answer\nlast line"]);
    expect(ui.frame()).toContain("23 characters");
    await Bun.sleep(100);
    expectScreen(ui, "04-pickers.txt", "K4 /copy", rowOf(ui, "> /copy"));
    await ask(ui, "/copy 2");
    await ui.waitFor("copied answer 2 from the end");
    expect(copied.at(-1)).toBe("**First** answer\n\n- one\n- two");
  });

  it("says why nothing was copied", async () => {
    const { ui, copied } = await openChat(withTwoAnswers(), 30, FIRST + SECOND);
    await ask(ui, "/copy 0");
    await ui.waitFor("Give the number of an answer");
    await ask(ui, "/copy abc");
    await ui.waitFor("Give the number of an answer");
    await ask(ui, "/copy 3");
    await ui.waitFor("This thread has 2 answers: /copy 3 is past them.");
    expect(copied).toEqual([]);
  });

  it("says a thread with only tool lines has no answer", async () => {
    const { ui, copied } = await openChat(planningView());
    await ask(ui, "/copy");
    await ui.waitFor("no answer to copy yet");
    expect(copied).toEqual([]);
  });

  it("copies an answer still streaming as far as it has come", async () => {
    const { ui, copied } = await openChat(planningView({ state: "working" }), 30, "Half an answ");
    await ask(ui, "/copy");
    await ui.waitFor("copied the last answer");
    expect(copied).toEqual(["Half an answ"]);
  });

  it("is in the narrowed list and /help", () => {
    expect(slashMatches("co").map((command) => command.name)).toContain("copy");
    expect(parseSlash("/copy 2")).toEqual({ name: "copy", rest: "2" });
  });
});

describe("/memory (DIPO-602)", () => {
  it("lists the rules with their check marks and the watch list with sightings, age and stale or due marks, and sends nothing to the model", async () => {
    const { ui, session } = await openChat(planningView());
    session.memory = MEMORY;
    const before = session.commands.length;
    await ui.press("/memory");
    await ui.press("enter");
    const frame = await ui.waitFor("Watch list (2)");
    expect(frame).toContain("Rules (2)");
    expect(frame).toContain(
      "The code wins over a stale mock (2026-12-07, docs/design/tui-v2/spec.md)",
    );
    expect(frame).toContain("check: decided 220 days ago, more than 180");
    expect(frame).toContain("failed to load: .dipo/memory.md:5: a rule needs a date");
    expect(frame).toContain("Retro rows never wrap");
    expect(frame).toContain("seen 3 times");
    expect(frame).toContain("10 days old");
    expect(frame).toContain("due");
    expect(frame).toContain("seen 1 time");
    expect(frame).toContain("71 days old");
    expect(frame).toContain("stale");
    expect(session.reads.some((read) => read.name === "office.memory")).toBe(true);
    expect(session.commands.length).toBe(before);
  });

  it("says an engine refusal in the output", async () => {
    const { ui } = await openChat(planningView());
    await ui.press("/memory");
    await ui.press("enter");
    await ui.waitFor("capability.missing");
  });

  it("is in the list of commands", () => {
    expect(slashMatches("mem").map((command) => command.name)).toEqual(["memory"]);
  });
});
