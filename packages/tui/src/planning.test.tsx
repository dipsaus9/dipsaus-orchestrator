// The planning view (DIPO-449): start a session with a kind and a goal, write a multi-line message
// (Shift+Enter adds a line, Enter sends), read the streamed answer with the live spend, end the session;
// and reopening the TUI shows the open session again, with its stored answers and the notice of a
// fresh Claude session. Frames are asserted with ANSI stripped.

import { afterEach, describe, expect, it } from "bun:test";

import type { Event, LaneProgress, PlanningView, RunId } from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { mount } from "../test/support/setup";
import { NO_ACTIVITY } from "./chat-activity";
import { conversationRows, endLine, type Planning, proposalWords } from "./planning";
import { clearKeptRows, wrapped } from "./transcript";

const BRIEF = {
  change: "bug",
  problem: "The probe fails on a short file",
  cause: "src/probe.ts:12 reads one line past the end",
  seen: "2026-12-11, the maintainer, in the office chat",
  origin: "DIPO-100 wrote the loop without a bound",
  fix: "Stop the probe at the last line",
  how: "Bound the loop by the line count.\nAdd a test for a short file.",
  effort: "One loop and one test, so tier S fits",
  architecture: "none",
};

const mounted: { unmount(): Promise<void> }[] = [];
const STREAM = `office:${OFFICES.dipsaus}`;
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as RunId;
const RUN2 = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P02" as RunId;
const AT = "2026-10-14T10:00:00.000Z";
const AT_MESSAGE = "2026-10-14T10:06:00.000Z";

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

function planningView(extra: Partial<PlanningView> = {}): PlanningView {
  return {
    run: RUN,
    kind: "plan",
    goal: "Plan the export feature",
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
    startedAt: "2026-10-14T10:00:00.000Z",
    ...extra,
  } as PlanningView;
}

/** The card of a proposal from an engine before the summary: the mock shows none (DIPO-505). */
function withoutSummary<T extends { proposal: object }>(card: T): T {
  const { summary: _summary, ...rest } = card.proposal as { summary?: unknown };
  return { ...card, proposal: rest };
}

/** An open story proposal with a summary of every part (DIPO-505). */
function withSummary(n: number, title: string) {
  const card = proposal(n, title, "M");
  return {
    ...card,
    proposal: {
      ...card.proposal,
      summary: {
        brief: BRIEF,
        notDoing: ["It does not export Done stories", "It does not write XML"],
        adrLines: [
          {
            file: "docs/decisions/0012-story-standard.md",
            section: "1. Story fields",
            quote: "Short name",
            becomes: "Short name, at most 80 characters",
          },
          {
            file: "docs/decisions/0022-planning-sessions.md",
            section: "1. The session",
            quote: null,
            becomes: "A new Summary line",
          },
        ],
        risks: [{ kind: "spend", text: "Each session reads one more file" }],
      },
    },
  };
}

/** A filed story proposal of the planning view (DIPO-451). */
const filed = (n: number, title: string, story: string) => ({
  ...withoutSummary(proposal(n, title, "M")),
  state: "filed",
  stories: [story],
});

/** An open story proposal of the planning view (DIPO-450). */
const proposal = (n: number, title: string, tier: "S" | "M") => ({
  n,
  proposal: {
    kind: "story",
    title,
    type: "feature",
    milestone: "m-3",
    tier,
    role: "developer",
    storyLine:
      "As maintainer I want to export the stories as a CSV file so that I can share the backlog with people outside dipo.",
    criteria: ["The export writes one CSV row per active story"],
    references: ["packages/cli/src/export-command.ts"],
    testPlan: { entries: [{ kind: "automated", check: "(unit) one CSV row per story" }] },
    summary: { brief: BRIEF, notDoing: [], adrLines: [], risks: [] },
    why: `Why ${title}: the maintainer asked for it.`,
  },
  state: "open",
  at: "2026-10-14T10:04:00.000Z",
});

/** A block of one question, as the engine's view lists it (DIPO-559). */
const questionBlock = (id: string, question: string) => ({
  id,
  at: "2026-10-14T10:04:00.000Z",
  questions: [
    {
      header: "Scope",
      question,
      purpose: "It decides the columns.",
      options: [
        { label: "No", description: "Only active stories.", recommended: true },
        { label: "Yes", description: "Archived stories too." },
      ],
    },
  ],
});

function officeEvent(seq: number, type: string, data: unknown): Event {
  return { cursor: { stream: STREAM, seq }, at: "2026-10-14T10:05:00.000Z", type, data } as Event;
}

function golden() {
  const snapshot = goldenSnapshots.get(OFFICES.dipsaus);
  if (snapshot === undefined) throw new Error("no dipsaus snapshot in the golden log");
  return snapshot;
}

async function open(options: Parameters<typeof mount>[0] = { columns: 120, rows: 30 }) {
  const view = await mount(options);
  mounted.push(view.ui);
  await view.ui.waitFor("dipsaus-orchestrator");
  return view;
}

describe("the planning view", () => {
  it("opens a thread with a multi-line message, streams the answer with its spend and ends it", async () => {
    const { ui, session } = await open();
    await ui.press("5");
    const form = await ui.waitFor("no thread yet");
    // There is no kind to choose and nothing to start: the first message opens a thread (0024).
    expect(form).not.toContain("kind");
    expect(form).toContain("? for shortcuts");

    await ui.press("Plan the export");
    await ui.press("\u001b[13;2u");
    await ui.press("and its tests");
    await ui.waitFor("> Plan the export");
    session.commandReply = (name) =>
      name === "chat.message"
        ? { ok: true, result: { thread: RUN, outcome: "opened" }, changed: true }
        : undefined;
    await ui.press("enter");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "chat.message"); i++) {
      await Bun.sleep(5);
    }
    const start = session.commands.find((c) => c.name === "chat.message");
    expect(start?.args).toEqual({
      text: "Plan the export\nand its tests",
      context: { room: "chat" },
    });

    // The engine's events: the session starts, an answer streams in, the turn ends with its spend.
    const stream = session.active(STREAM);
    stream?.options.onEvent(
      officeEvent(8, "planning.started", {
        run: RUN,
        view: planningView({ state: "working", turns: 0, goal: "Plan the export\nand its tests" }),
      }),
    );
    const working = await ui.waitFor("esc to interrupt");
    expect(working).toContain("Plan the export and its tests · opus");
    session.output.set(`${RUN}:worker`, "First idea: split it in two.\n");
    stream?.options.onEvent(
      officeEvent(9, "planning.output", {
        run: RUN,
        from: 0,
        to: 29,
        text: "First idea: split it in two.\n",
        view: planningView({ state: "working", turns: 0 }),
      }),
    );
    await ui.waitFor("First idea: split it in two.");
    stream?.options.onEvent(
      officeEvent(10, "planning.updated", { run: RUN, view: planningView() }),
    );
    await ui.waitFor("⏺ First idea: split it in two.");
    await Bun.sleep(150);
    const done = ui.frame();
    expect(done).not.toContain("esc to interrupt");
    expect(done).toContain("? for shortcuts");

    // A message of two lines: Option+Enter adds a line, Enter sends; Ctrl-S sends nothing.
    await ui.press("Why two?");
    await ui.press("\u001b\r");
    await ui.press("And the order?");
    await ui.press("ctrl-s");
    await Bun.sleep(50);
    expect(session.commands.filter((c) => c.name === "chat.message")).toHaveLength(1);
    await ui.press("enter");
    for (
      let i = 0;
      i < 100 && session.commands.filter((c) => c.name === "chat.message").length < 2;
      i++
    ) {
      await Bun.sleep(5);
    }
    const message = session.commands.filter((c) => c.name === "chat.message")[1];
    expect(message?.args).toEqual({
      text: "Why two?\nAnd the order?",
      context: { room: "chat" },
    });
    // The message shows once the engine's view lists it, never as a line of the TUI's own.
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("> Why two?");
    stream?.options.onEvent(
      officeEvent(11, "planning.updated", {
        run: RUN,
        view: planningView({
          messages: [
            { run: RUN, text: "Why two?\nAnd the order?", outputOffset: 29, at: AT_MESSAGE },
          ],
        }),
      }),
    );
    const asked = await ui.waitFor("  And the order?");
    expect(asked).toContain("> Why two?");

    // Ending asks first; Ctrl-E does nothing, /end then Enter asks.
    await ui.press("ctrl-e");
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("End the planning session?");
    await ui.press("/end");
    await ui.press("enter");
    await ui.waitFor("End the planning session? [y/N]");
    await ui.press("n");
    await ui.waitFor("the session stays open");
    await ui.press("/end");
    await ui.press("enter");
    await ui.press("y");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "planning.end"); i++) {
      await Bun.sleep(5);
    }
    expect(session.commands.some((c) => c.name === "planning.end")).toBe(true);
    stream?.options.onEvent(
      officeEvent(12, "planning.ended", {
        run: RUN,
        reason: "maintainer",
        view: planningView({ state: "ended", ended: "maintainer" }),
      }),
    );
    await ui.waitFor("no thread yet");
  });

  it("shows the open session again when the TUI opens, with its answers, and says it continued in a fresh session", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            turns: 2,
            continuedAt: "2026-10-14T09:30:00.000Z",
            sessions: [{ run: RUN, startedAt: "2026-10-14T09:30:00.000Z" }],
          }),
        },
      ],
    ]);
    const output = new Map([[`${RUN}:worker`, "Earlier answer one.\nEarlier answer two.\n"]]);
    const { ui, session } = await open({ columns: 120, rows: 30, snapshots, output });
    await ui.press("5");
    const frame = await ui.waitFor("Earlier answer two.");
    expect(frame).toContain("? for shortcuts");
    expect(frame).toContain("Plan the export feature · opus");
    expect(frame).toContain("Earlier answer one.");

    // Continue it: a message goes to the chat, which sends it to the open thread.
    await ui.press("And a third?");
    await ui.press("enter");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "chat.message"); i++) {
      await Bun.sleep(5);
    }
    expect(session.commands.some((c) => c.name === "planning.start")).toBe(false);
    expect(session.commands.find((c) => c.name === "chat.message")?.args).toEqual({
      text: "And a third?",
      context: { room: "chat" },
    });
  });

  it("asks about an open proposal as numbered choices: 1 files it, 2 edits it, 3 declines it (DIPO-487, DIPO-546)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [proposal(1, "Export as CSV", "M"), proposal(2, "Export as XML", "S")],
            refusals: [{ at: "2026-10-14T10:03:00.000Z", problems: ["tier: Invalid option"] }],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 34, snapshots });
    await ui.press("5");
    // The first proposal asks in the place of the input; the second waits behind it.
    const frame = await ui.waitFor("Export as CSV");
    expect(frame).toContain("Do you want to file it?");
    expect(frame).toContain("❯ 1. Yes");
    expect(frame).toContain("PROBLEM   The probe fails on a short file");
    expect(frame).toContain("refused a proposal at");
    expect(frame).not.toContain("Export as XML");
    expect(frame).not.toContain("> _");

    const sent = async (name: string) => {
      for (let i = 0; i < 100 && !session.commands.some((c) => c.name === name); i++) {
        await Bun.sleep(5);
      }
      return session.commands.find((c) => c.name === name);
    };

    // The modifier keys and other keys do nothing while it asks.
    for (const key of ["ctrl-y", "ctrl-d", "ctrl-r", "ctrl-g", "z"]) await ui.press(key);
    await Bun.sleep(50);
    expect(session.commands.filter((c) => c.name.startsWith("planning."))).toEqual([]);
    expect(ui.frame()).not.toContain("> z");

    // 3 declines: the engine's view drops it, and the next proposal asks.
    const declined = planningView({
      proposals: [
        { ...proposal(1, "Export as CSV", "M"), state: "declined" },
        proposal(2, "Export as XML", "S"),
      ],
    } as Partial<PlanningView>);
    session.nextSnapshots.set(OFFICES.dipsaus, { ...golden(), planning: declined });
    await ui.press("3");
    expect((await sent("planning.decline"))?.args).toEqual({ proposal: 1 });
    session
      .active(STREAM)
      ?.options.onEvent(officeEvent(120, "planning.updated", { run: RUN, view: declined }));
    await ui.waitFor("Export as XML");

    // 1 files it.
    session.commandReply = (name) =>
      name === "planning.confirm"
        ? {
            ok: true,
            result: { run: RUN, proposal: 2, state: "filed", stories: ["DIPO-31"] },
            changed: true,
          }
        : undefined;
    await ui.press("1");
    expect((await sent("planning.confirm"))?.args).toEqual({ proposal: 2 });
    await ui.waitFor("proposal 2 confirmed: DIPO-31");
  });

  it("edits the proposal that asks with 2: its form goes into the input and Enter sends it as planning.edit (DIPO-450)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [proposal(2, "Export as XML", "S")],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 34, snapshots });
    await ui.press("5");
    await ui.waitFor("Export as XML");
    await ui.press("2");
    const editing = await ui.waitFor("editing proposal 2:");
    expect(editing).toContain("briefArchitecture: none");
    expect(editing).toContain("⏎ save proposal 2");
    const why = "why: Why Export as XML: the maintainer asked for it.";
    for (let i = 0; i < why.length; i++) await ui.press("backspace");
    await ui.press("why: Shorter why.");
    await ui.press("enter");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "planning.edit"); i++) {
      await Bun.sleep(5);
    }
    const edit = session.commands.find((c) => c.name === "planning.edit");
    expect(edit?.args).toMatchObject({
      proposal: 2,
      edited: { kind: "story", title: "Export as XML", tier: "S", why: "Shorter why." },
    });
    await ui.waitFor("proposal 2 edited");
    expect(session.commands.some((c) => c.name === "chat.message")).toBe(false);
  });

  it("leaves the form with Esc, unsent, and the proposal asks again", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [proposal(2, "Export as XML", "S")],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 34, snapshots });
    await ui.press("5");
    await ui.waitFor("Export as XML");
    await ui.press("2");
    await ui.waitFor("editing proposal 2:");
    await ui.press("escape");
    await ui.waitFor("the edit was not sent");
    await ui.waitFor("Do you want to file it?");
    expect(session.commands.some((c) => c.name.startsWith("planning."))).toBe(false);
  });

  it("shows the summary in full in the proposal that asks (DIPO-505)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [withSummary(1, "Export as CSV"), withSummary(2, "Export as XML")],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui } = await open({ columns: 140, rows: 50, snapshots });
    await ui.press("5");
    await ui.waitFor("Export as CSV");
    await ui.press("d");
    const frame = await ui.waitFor("d hides");
    expect(frame).toContain("As maintainer I want to export the stories as a CSV file");
    expect(frame).toContain("- It does not export Done stories");
    expect(frame).toContain("- docs/decisions/0012-story-standard.md, section 1. Story fields");
    expect(frame).toContain("was: Short name");
    expect(frame).toContain("becomes: Short name, at most 80 characters");
    expect(frame).toContain("was: (new line)");
    expect(frame).toContain("- spend: Each session reads one more file");
    // The next proposal waits behind it.
    expect(frame).not.toContain("Export as XML");
  });

  it("opens and closes the rest of the card with d and leaves the ask's keys as they were (DIPO-621)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [withSummary(1, "Export as CSV"), withSummary(2, "Export as XML")],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 50, snapshots });
    await ui.press("5");
    const closed = await ui.waitFor("d shows more");
    expect(closed).not.toContain("origin: DIPO-100");
    await ui.press("d");
    const opened = await ui.waitFor("d hides");
    expect(opened).toContain("origin: DIPO-100");
    expect(opened).toContain("- It does not export Done stories");
    await ui.press("d");
    await ui.waitFor("d shows more");
    expect(ui.frame()).not.toContain("origin: DIPO-100");
    // The ask still moves with Down and files with its digit.
    await ui.press("down");
    await ui.waitFor("❯ 2. Edit it first");
    await ui.press("1");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "planning.confirm"); i++) {
      await Bun.sleep(5);
    }
    expect(session.commands.find((c) => c.name === "planning.confirm")?.args).toEqual({
      proposal: 1,
    });
  });

  it("shows a confirmed proposal as one line and a declined one not at all, and asks about the open ones in turn (DIPO-487)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [
              filed(1, "Export as CSV", "DIPO-31"),
              { ...proposal(2, "Export as XML", "S"), state: "filing" },
              { ...proposal(3, "Export as JSON", "S"), state: "declined" },
              { ...proposal(4, "Export as YAML", "S"), state: "failed", detail: "lane closed it" },
              proposal(5, "Export as TOML", "M"),
            ],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 40, snapshots });
    await ui.press("5");
    const frame = await ui.waitFor("filed as DIPO-31");
    expect(frame.match(/filed as DIPO-31/g)).toHaveLength(1);
    expect(frame).toContain("filing… · Export as XML");
    expect(frame).not.toContain("Export as JSON");
    // The failed one asks first, as the older of the two that need a decision.
    expect(frame).toContain("Export as YAML");
    expect(frame).toContain("failed: lane closed it");
    expect(frame).toContain("Do you want to file it again?");
    expect(frame).not.toContain("Export as TOML");
    // The engine's view after the decline: the office reads it again as well as hearing of it.
    const declined = planningView({
      proposals: [
        { ...proposal(1, "Export as CSV", "M"), state: "filed", stories: ["DIPO-31"] },
        { ...proposal(4, "Export as YAML", "S"), state: "declined" },
        proposal(5, "Export as TOML", "M"),
      ],
    } as Partial<PlanningView>);
    session.nextSnapshots.set(OFFICES.dipsaus, { ...golden(), planning: declined });
    await ui.press("3");
    session
      .active(STREAM)
      ?.options.onEvent(officeEvent(120, "planning.updated", { run: RUN, view: declined }));
    const next = await ui.waitFor("Export as TOML");
    expect(next).not.toContain("Export as YAML");
  });

  it("opens and closes the stories fold-out on Tab, under what asks (DIPO-487)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [filed(1, "Export as CSV", "DIPO-31"), proposal(2, "Export as XML", "S")],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui } = await open({ columns: 112, rows: 44, snapshots });
    await ui.press("5");
    const closed = await ui.waitFor("Export as XML");
    expect(closed).not.toContain("IN THIS PLAN");
    expect(closed).not.toContain("│");
    await ui.press("tab");
    const unfolded = await ui.waitFor("IN THIS PLAN");
    expect(unfolded).toContain("DIPO-31 Export as CSV · filed");
    expect(unfolded).toContain("nothing stayed Refined; /end ends the session");
    await ui.press("tab");
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("IN THIS PLAN");
  });

  it("shows a question block as a dialog, picks options and a free answer with keys, and sends the answers as one command (DIPO-455)", async () => {
    const block = {
      id: "q1",
      at: "2026-10-14T10:04:00.000Z",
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
        {
          header: "Format",
          question: "Which separator does the CSV use?",
          purpose: "Spreadsheets in some locales expect a semicolon.",
          options: [
            { label: "Comma", description: "The standard." },
            { label: "Semicolon", description: "For locales with a decimal comma." },
          ],
        },
      ],
    };
    const snapshots = new Map([
      [OFFICES.dipsaus, { ...golden(), planning: planningView({ questions: [block] }) }],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 34, snapshots });
    await ui.press("5");
    const frame = await ui.waitFor("question 1 of 2");
    expect(frame).toContain("Should the export cover archived stories?");
    expect(frame).toContain("why I ask: It decides whether the CSV needs a status column.");
    expect(frame).toContain("▌ 1. No (recommended)");
    expect(frame).toContain("     Only active stories.");
    expect(frame).toContain("3. Something else: write your own answer");
    expect(frame).toContain("esc write a message instead");
    expect(frame).not.toContain("ctrl-");

    // Ctrl-S and Ctrl-N do nothing in the dialog.
    await ui.press("ctrl-s");
    await ui.press("ctrl-n");
    await Bun.sleep(50);
    expect(session.commands.some((c) => c.name === "planning.answer")).toBe(false);

    // Enter takes the recommended option; the next question takes a free answer.
    await ui.press("enter");
    await ui.waitFor("question 2 of 2");
    await ui.press("down");
    await ui.press("down");
    await ui.press("enter");
    const typing = await ui.waitFor("your answer: _");
    expect(typing).toContain("esc back to the options");
    await ui.press("A tab.");
    await ui.press("enter");
    // The last answer moves to the Submit row, which lists both answers.
    const done = await ui.waitFor("Submit");
    expect(done).toContain("Scope: No ✓");
    expect(done).toContain("Format: free: A tab. ✓");
    expect(done).toContain("⏎ send the answers");
    // Left goes back; a changed answer shows on Submit.
    await ui.press("left");
    await ui.waitFor("question 2 of 2");
    await ui.press("up");
    await ui.press("enter");
    const changed = await ui.waitFor("Submit");
    expect(changed).toContain("Format: Semicolon ✓");
    expect(changed).not.toContain("free: A tab.");

    session.commandReply = (name) =>
      name === "planning.answer"
        ? { ok: true, result: { run: RUN, block: "q1", delivered: "next-turn" }, changed: true }
        : undefined;
    await ui.press("enter");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "planning.answer"); i++) {
      await Bun.sleep(5);
    }
    const sent = session.commands.filter((c) => c.name === "planning.answer");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.args).toEqual({
      thread: RUN,
      block: "q1",
      answers: [{ option: 0 }, { option: 1 }],
    });
    expect(session.commands.some((c) => c.name === "chat.message")).toBe(false);
  });

  it("keys its dialog and its dismissed blocks by thread and block id (DIPO-559)", async () => {
    const other = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P02" as RunId;
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({ session: RUN, questions: [questionBlock("q1", "First?")] }),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 34, snapshots });
    await ui.press("5");
    await ui.waitFor("First?");
    // Esc hides the block on this screen only; the engine's view still lists it.
    await ui.press("escape");
    await waitUntil(() => !ui.frame().includes("question 1 of 1"));
    const push = (seq: number, view: PlanningView) =>
      session
        .active(STREAM)
        ?.options.onEvent(officeEvent(seq, "planning.updated", { run: view.run, view }));
    // The same id of another thread is another block: its dialog opens.
    push(
      20,
      planningView({ run: other, session: other, questions: [questionBlock("q1", "Elsewhere?")] }),
    );
    await ui.waitFor("Elsewhere?");
    // A new block of the thread opens a fresh dialog, with its first question.
    push(
      21,
      planningView({ session: other, run: other, questions: [questionBlock("q4", "Newer?")] }),
    );
    const fresh = await ui.waitFor("Newer?");
    expect(fresh).toContain("question 1 of 1");
    // Back in the first thread, its dismissed block stays dismissed and a block answered leaves.
    push(22, planningView({ session: RUN, questions: [questionBlock("q1", "First?")] }));
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("First?");
    push(
      23,
      planningView({
        session: RUN,
        questions: [questionBlock("q1", "First?"), questionBlock("q5", "Second?")],
      }),
    );
    await ui.waitFor("Second?");
  });

  it("asks to end on /end then Enter; y ends the session and lists each story that stayed Refined (DIPO-497)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [
              {
                ...filed(1, "Export as CSV", "DIPO-31"),
                gate: ["DIPO-31 is Ready: the Ready gate passed it"],
              },
              {
                ...filed(2, "Export as XML", "DIPO-32"),
                gate: [
                  "DIPO-32 is Refined: R08: no acceptance criteria; set it Ready from the Queue once it is on the base",
                ],
              },
            ],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 40, snapshots });
    await ui.press("5");
    await ui.waitFor("filed as DIPO-32");
    await ui.press("/end");
    await ui.press("enter");
    await ui.waitFor("End the planning session? [y/N]");
    expect(session.commands.some((c) => c.name.startsWith("planning."))).toBe(false);
    await ui.press("y");
    const listed = await ui.waitFor("DIPO-32 stays Refined: R08: no acceptance criteria");
    expect(listed).toContain("1 story stayed Refined");
    expect(listed).toContain("set it Ready later: space and Y in the Queue, or dipo ready DIPO-32");
    expect(listed).not.toContain("DIPO-31 stays Refined");
    expect(
      session.commands.filter((c) => c.name.startsWith("planning.")).map((c) => c.name),
    ).toEqual(["planning.end"]);
    await ui.press("escape");
    await ui.waitFor("filed as DIPO-32");
    expect(ui.frame()).not.toContain("stays Refined");
  });

  it("only ends the session on y when no story stayed Refined (DIPO-497)", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        {
          ...golden(),
          planning: planningView({
            proposals: [
              {
                ...filed(1, "Export as CSV", "DIPO-31"),
                gate: ["DIPO-31 is Ready: the Ready gate passed it"],
              },
            ],
          } as Partial<PlanningView>),
        },
      ],
    ]);
    const { ui, session } = await open({ columns: 140, rows: 40, snapshots });
    await ui.press("5");
    await ui.waitFor("filed as DIPO-31");
    await ui.press("/end");
    await ui.press("enter");
    await ui.waitFor("End the planning session? [y/N]");
    await ui.press("y");
    await ui.waitFor("planning session ended");
    expect(ui.frame()).not.toContain("stays Refined");
    expect(
      session.commands.filter((c) => c.name.startsWith("planning.")).map((c) => c.name),
    ).toEqual(["planning.end"]);
  });

  it("keeps the session open on any other key than y (DIPO-497)", async () => {
    const { ui, session } = await openSession();
    await ui.press("5");
    await ui.waitFor("? for shortcuts");
    await ui.press("/end");
    await ui.press("enter");
    await ui.waitFor("End the planning session? [y/N]");
    await ui.press("n");
    await ui.waitFor("the session stays open");
    expect(session.commands.some((c) => c.name.startsWith("planning."))).toBe(false);
  });

  it("leaves the other views and keys as they were: the backtick returns to the overview, Esc does not", async () => {
    const { ui } = await open();
    await ui.press("5");
    await ui.waitFor("no thread yet");
    // q is text in the planning view, not quit; Esc leaves Chat open (DIPO-546).
    await ui.press("q");
    await ui.waitFor("> q");
    await ui.press("escape");
    await Bun.sleep(100);
    expect(ui.frame()).toContain("> q");
    await ui.press("backspace");
    await ui.press("2");
    const home = await ui.waitFor("RUNNING");
    expect(home).not.toContain("P plan");
    await ui.press("3");
    await ui.waitFor("r run");
  });
});

const sentMessage = async (session: Awaited<ReturnType<typeof open>>["session"]) => {
  for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "chat.message"); i++) {
    await Bun.sleep(5);
  }
  return session.commands.find((c) => c.name === "chat.message");
};
const openSession = async () => {
  const snapshots = new Map([[OFFICES.dipsaus, { ...golden(), planning: planningView() }]]);
  return open({ columns: 120, rows: 30, snapshots });
};

describe("the keys of the planning view (DIPO-479)", () => {
  it("makes a new line on Shift+Enter, Option+Enter and a trailing backslash, and Enter sends", async () => {
    const { ui, session } = await openSession();
    await ui.press("5");
    await ui.waitFor("? for shortcuts");
    await ui.press("one");
    await ui.press("\u001b\r");
    await ui.press("two");
    await ui.press("\u001b[13;2u");
    await ui.press("three\\");
    await ui.press("enter");
    await ui.press("four");
    await ui.waitFor("four");
    await ui.press("enter");
    expect((await sentMessage(session))?.args).toEqual({
      text: "one\ntwo\nthree\nfour",
      context: { room: "chat" },
    });
  });

  it("asks to end on /end then Enter only, and Ctrl-E does nothing", async () => {
    const { ui, session } = await openSession();
    await ui.press("5");
    await ui.waitFor("? for shortcuts");
    await ui.press("ctrl-e");
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("End the planning session?");
    await ui.press("/end");
    await ui.press("enter");
    await ui.waitFor("End the planning session? [y/N]");
    await ui.press("y");
    for (let i = 0; i < 100 && !session.commands.some((c) => c.name === "planning.end"); i++) {
      await Bun.sleep(5);
    }
    expect(session.commands.some((c) => c.name === "planning.end")).toBe(true);
    expect(session.commands.some((c) => c.name === "chat.message")).toBe(false);
  });

  it("opens on 5 from every room, the card and the settings, and P opens nothing", async () => {
    const { ui } = await open();
    await ui.press("P");
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("no thread yet");
    for (const room of ["1", "2", "3", "4"]) {
      await ui.press(room);
      await ui.press("5");
      await ui.waitFor("no thread yet");
      await ui.press("1");
      await Bun.sleep(50);
      expect(ui.frame()).not.toContain("no thread yet");
    }
  });

  it("shows each tool call as one line, no thinking and no block text (DIPO-546)", async () => {
    const snapshots = new Map([[OFFICES.dipsaus, { ...golden(), planning: planningView() }]]);
    const target = `packages/engine/src/${"deep/".repeat(12)}export-command.ts`;
    const text = [
      "[thinking] 1.0s ~300 tokens",
      "[thinking] 2.0s ~500 tokens",
      `[tool] Read ${target}`,
      "I read the code. **Two** options, see `export.ts`.",
      "```dipo-questions",
      '{"questions": []}',
      "```",
      "",
    ].join("\n");
    const output = new Map([[`${RUN}:worker`, text]]);
    const { ui } = await open({ columns: 100, rows: 30, snapshots, output });
    await ui.press("5");
    const frame = await ui.waitFor("I read the code.");
    // The call is one line, its long path cut in the middle; the thinking is not shown (DIPO-105).
    expect(frame).toMatch(/⏺ Read\(packages\/engine\/src\/deep\/.*…\.ts\)/);
    expect(frame).not.toContain("thinking");
    expect(frame).not.toContain("thoughts");
    expect(frame).not.toContain("dipo-questions");
    expect(frame).not.toContain('"questions"');
    expect(frame).not.toContain("**");
  });
});

/** One open lane change waiting on backlog PR #656, whose CI is `ci` (DIPO-481). */
const laneOnPr = (ci: "running" | "failed"): LaneProgress => ({
  ops: [
    {
      op: 4,
      what: "a confirmed story filed",
      subject: "DIPO-489",
      state: "queued",
      since: "2026-10-14T10:00:00.000Z",
    },
  ],
  pr: { number: 656, url: "https://x/pull/656", ci, autoMerge: true, merged: false },
});
const filingView = (state: string, stories?: string[]) =>
  planningView({
    proposals: [
      {
        ...proposal(1, "Export as XML", "S"),
        state,
        ...(stories === undefined ? {} : { stories }),
      },
    ],
  } as Partial<PlanningView>);

describe("the filing line with the backlog PR (DIPO-481)", () => {
  it("names the backlog PR and its CI while filing, then says filed as DIPO-n", async () => {
    const waiting = await open({
      columns: 112,
      rows: 30,
      snapshots: new Map([
        [
          OFFICES.dipsaus,
          { ...golden(), planning: filingView("filing"), lane: laneOnPr("running") },
        ],
      ]),
    });
    await waiting.ui.press("5");
    await waiting.ui.waitFor("filing… waiting for backlog PR #656, CI running · Export as XML");
    // The PR's CI moves on with the engine's next read.
    const failed = await open({
      columns: 112,
      rows: 30,
      snapshots: new Map([
        [
          OFFICES.dipsaus,
          { ...golden(), planning: filingView("filing"), lane: laneOnPr("failed") },
        ],
      ]),
    });
    await failed.ui.press("5");
    await failed.ui.waitFor("filing… waiting for backlog PR #656, CI failed · Export as XML");
    // Filed: the lane is empty and the line says where the story went.
    const done = await open({
      columns: 112,
      rows: 30,
      snapshots: new Map([
        [OFFICES.dipsaus, { ...golden(), planning: filingView("filed", ["DIPO-489"]) }],
      ]),
    });
    await done.ui.press("5");
    const frame = await done.ui.waitFor("filed as DIPO-489 · Export as XML");
    expect(frame).not.toContain("backlog PR");
  });
});

/** The rows of a conversation whose thread waits for `waitsFor` (DIPO-622). */
const rowsOf = (waitsFor: string | undefined) =>
  texts(
    conversationRows(
      {
        ...planning(2, null),
        view: waitsFor === undefined ? null : { waitsFor },
      } as unknown as Planning,
      60,
      display,
      20,
    ),
  );

describe("what a filed story and a waiting thread show (DIPO-622)", () => {
  it("shows a filed story as on the base once its backlog PR merged, and as filed before", async () => {
    const unmerged = await open({
      columns: 112,
      rows: 30,
      snapshots: new Map([
        [OFFICES.dipsaus, { ...golden(), planning: filingView("filed", ["DIPO-489"]) }],
      ]),
    });
    await unmerged.ui.press("5");
    const before = await unmerged.ui.waitFor("filed as DIPO-489 · Export as XML");
    expect(before).not.toContain("on the base");
    const merged = planningView({
      proposals: [
        {
          ...proposal(1, "Export as XML", "S"),
          state: "filed",
          stories: ["DIPO-489"],
          onBase: true,
        },
      ],
    } as Partial<PlanningView>);
    const done = await open({
      columns: 112,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, { ...golden(), planning: merged }]]),
    });
    await done.ui.press("5");
    await done.ui.waitFor("on the base as DIPO-489 · Export as XML");
  });

  it("says what the thread waits for under the conversation: the maintainer, or a filing", () => {
    expect(rowsOf("maintainer").at(-1)).toBe("· waiting for you");
    expect(rowsOf("filing").at(-1)).toBe("· waiting for filing");
    expect(rowsOf("something new").at(-1)).toBe("· waiting for something new");
    expect(rowsOf(undefined).join("")).not.toContain("waiting for");
  });
});

describe("the Ready gate's answer under a filed proposal (DIPO-495)", () => {
  it("shows whether each story was filed Ready, or Refined with the gate's messages", async () => {
    const planning = planningView({
      proposals: [
        {
          ...proposal(1, "Export as XML", "S"),
          state: "filed",
          stories: ["DIPO-489", "DIPO-490"],
          gate: [
            "DIPO-489 is Ready: the Ready gate passed it",
            'DIPO-490 is Refined: ready DIPO-490 failed R10: criterion #1 contains vague phrase "properly"',
          ],
        },
      ],
    } as Partial<PlanningView>);
    const { ui } = await open({
      columns: 140,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, { ...golden(), planning }]]),
    });
    await ui.press("5");
    const frame = await ui.waitFor("DIPO-490 is Refined: ready DIPO-490 failed R10");
    expect(frame).toContain("filed as DIPO-489, DIPO-490 · Export as XML");
    expect(frame).toContain("DIPO-489 is Ready: the Ready gate passed it");
  });
});

/** A planning session that continued once: two model sessions and the maintainer's messages. */
const continuedView = (extra: Partial<PlanningView> = {}) =>
  planningView({
    run: RUN2,
    session: RUN,
    continuedAt: "2026-10-14T11:30:00.000Z",
    sessions: [
      {
        run: RUN,
        startedAt: "2026-10-14T10:00:00.000Z",
        endedAt: "2026-10-14T11:29:00.000Z",
        ended: "context-full",
      },
      { run: RUN2, startedAt: "2026-10-14T11:30:00.000Z" },
    ],
    messages: [
      { run: RUN, text: "Why two stories?", outputOffset: 22, at: AT_MESSAGE },
      { run: RUN2, text: "Go on with the second.", outputOffset: 0, at: AT_MESSAGE },
    ],
    ...extra,
  });

const FIRST_OUTPUT = "First idea: split it.\nIt is two stories.\n";
const SECOND_OUTPUT = "Picking up: the second story.\n";

describe("one conversation per planning session (DIPO-490)", () => {
  it("keeps the first model session's conversation through a handover and adds the fresh one's", async () => {
    const snapshots = new Map([
      [
        OFFICES.dipsaus,
        { ...golden(), planning: planningView({ sessions: [{ run: RUN, startedAt: AT }] }) },
      ],
    ]);
    const output = new Map([[`${RUN}:worker`, FIRST_OUTPUT]]);
    const { ui, session } = await open({ columns: 120, rows: 30, snapshots, output });
    await ui.press("5");
    await ui.waitFor("It is two stories.");
    const stream = session.active(STREAM);
    // The model session ended on a full context: the view stays, never the new-session form.
    stream?.options.onEvent(
      officeEvent(9, "planning.ended", {
        run: RUN,
        reason: "context-full",
        view: planningView({
          state: "ended",
          ended: "context-full",
          sessions: [{ run: RUN, startedAt: AT, ended: "context-full" }],
        }),
      }),
    );
    await Bun.sleep(50);
    const between = ui.frame();
    expect(between).toContain("It is two stories.");
    expect(between).not.toContain("no thread yet");

    session.output.set(`${RUN2}:worker`, SECOND_OUTPUT);
    stream?.options.onEvent(
      officeEvent(10, "planning.continued", {
        run: RUN2,
        previous: RUN,
        reason: "context-full",
        view: continuedView(),
      }),
    );
    const frame = await ui.waitFor("Picking up: the second story.");
    expect(frame).not.toContain("no thread yet");
    const order = [
      "First idea: split it.",
      "> Why two stories?",
      "It is two stories.",
      "continued in a fresh model session at",
      "(context-full)",
      "> Go on with the second.",
      "Picking up: the second story.",
    ].map((text) => frame.indexOf(text));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(frame.match(/continued in a fresh model session/g)).toHaveLength(1);
  });

  it("shows the whole conversation to a TUI opened after the handover, and starts empty for a new session", async () => {
    const snapshots = new Map([[OFFICES.dipsaus, { ...golden(), planning: continuedView() }]]);
    const output = new Map([
      [`${RUN}:worker`, FIRST_OUTPUT],
      [`${RUN2}:worker`, SECOND_OUTPUT],
    ]);
    const { ui, session } = await open({ columns: 120, rows: 30, snapshots, output });
    await ui.press("5");
    const frame = await ui.waitFor("Picking up: the second story.");
    expect(frame).toContain("First idea: split it.");
    expect(frame).toContain("> Why two stories?");
    expect(frame).toContain("> Go on with the second.");
    expect(frame).toContain("continued in a fresh model session at");

    // Another planning session in the office starts an empty transcript.
    const OTHER = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P09" as RunId;
    const stream = session.active(STREAM);
    stream?.options.onEvent(
      officeEvent(9, "planning.ended", {
        run: RUN2,
        reason: "maintainer",
        view: continuedView({ state: "ended", ended: "maintainer" }),
      }),
    );
    await ui.waitFor("no thread yet");
    session.output.set(`${OTHER}:worker`, "A new session's first answer.\n");
    stream?.options.onEvent(
      officeEvent(10, "planning.started", {
        run: OTHER,
        view: planningView({ run: OTHER, session: OTHER, goal: "Another goal" }),
      }),
    );
    const fresh = await ui.waitFor("A new session's first answer.");
    expect(fresh).not.toContain("First idea: split it.");
    expect(fresh).not.toContain("> Why two");
  });
});

const thread = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${String(i + 1).padStart(2, "0")}`).join("\n\n");
const texts = (rows: ReturnType<typeof conversationRows>) =>
  rows.map((row) => row.spans.map((span) => span.text).join(""));

const planning = (count: number, scroll: number | null) =>
  ({
    transcript: thread(count),
    activity: NO_ACTIVITY,
    answering: false,
    link: null,
    scroll,
    window: { room: 0, total: 0, area: null },
  }) as unknown as Planning;
const display = { ascii: false } as never;

describe("conversationRows with a scroll position (DIPO-536)", () => {
  it("returns the last rows at the bottom", () => {
    const rows = texts(conversationRows(planning(10, null), 40, display, 4));
    expect(rows).toHaveLength(4);
    expect(rows.at(-1)).toContain("line 10");
    expect(rows.join("")).not.toContain("paused");
  });

  it("returns the earlier rows above the bottom, with the paused line", () => {
    const bottom = texts(conversationRows(planning(10, null), 40, display, 4));
    const total = conversationRows(planning(10, null), 40, display, 100).length;
    const up = texts(conversationRows(planning(10, total - 4), 40, display, 4));
    expect(up).toHaveLength(4);
    expect(up.at(-1)).toBe("paused · PgDn to follow");
    expect(up.slice(0, -1)).not.toEqual(bottom.slice(0, -1));
  });

  it("holds the rows still when the thread grows, and follows once back at the bottom", () => {
    const total = conversationRows(planning(10, null), 40, display, 100).length;
    const before = texts(conversationRows(planning(10, total - 4), 40, display, 4));
    const after = texts(conversationRows(planning(14, total - 4), 40, display, 4));
    expect(after).toEqual(before);
    expect(texts(conversationRows(planning(14, null), 40, display, 4)).join("")).toContain(
      "line 14",
    );
  });
});

const sent = (session: { commands: { name: string }[] }) =>
  session.commands.filter((c) => c.name === "chat.message");
const count = (frame: string, text: string) => frame.split(text).length - 1;
const waitUntil = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await Bun.sleep(5);
  expect(done()).toBe(true);
};

describe("a message on its way (DIPO-558)", () => {
  it("clears the input and draws the message as sending at once, then queued, then as a you line, matched by its id", async () => {
    const { ui, session } = await open();
    await ui.press("5");
    await ui.waitFor("no thread yet");
    const reply = Promise.withResolvers<unknown>();
    session.commandReply = (name) => (name === "chat.message" ? reply.promise : undefined);
    await ui.press("Alpha message");
    await ui.press("enter");
    const frame = await ui.waitFor("sending…");
    // The text shows once, as the message: the input no longer holds it.
    expect(count(frame, "Alpha message")).toBe(1);
    expect(frame).toContain("> Alpha message");

    reply.resolve({
      ok: true,
      result: { thread: RUN, message: "msg_1", outcome: "opened" },
      changed: true,
    });
    await ui.waitFor("queued · sends when the answer ends");
    const stream = session.active(STREAM);
    stream?.options.onEvent(
      officeEvent(8, "planning.updated", {
        run: RUN,
        view: planningView({
          state: "working",
          queued: [{ id: "msg_1", text: "Alpha message", at: AT_MESSAGE }],
        }),
      }),
    );
    await Bun.sleep(50);
    expect(ui.frame()).toContain("queued · sends when the answer ends");

    stream?.options.onEvent(
      officeEvent(9, "planning.updated", {
        run: RUN,
        view: planningView({
          messages: [
            { id: "msg_1", run: RUN, text: "Alpha message", outputOffset: 0, at: AT_MESSAGE },
          ],
        }),
      }),
    );
    await waitUntil(() => !ui.frame().includes("queued · sends"));
    const done = ui.frame();
    expect(done).not.toContain("queued · sends");
    expect(done).not.toContain("sending…");
    expect(count(done, "Alpha message")).toBe(1);
  });

  it("sends a second Enter behind the first, and shows a failed message with its reason that Up recalls", async () => {
    const { ui, session } = await open();
    await ui.press("5");
    await ui.waitFor("no thread yet");
    const reply = Promise.withResolvers<unknown>();
    let first = true;
    session.commandReply = (name) => {
      if (name !== "chat.message") return undefined;
      if (!first) return { ok: true, result: { thread: RUN, message: "msg_2", outcome: "queued" } };
      first = false;
      return reply.promise;
    };
    await ui.press("Alpha message");
    await ui.press("enter");
    await ui.waitFor("sending…");
    await ui.press("Beta message");
    await ui.press("enter");
    const both = await ui.waitFor("> Beta message");
    expect(both).toContain("> Alpha message");
    // The second goes only once the first was replied to: the engine holds them in this order.
    expect(sent(session)).toHaveLength(1);
    reply.resolve({
      ok: true,
      result: { thread: RUN, message: "msg_1", outcome: "opened" },
      changed: true,
    });
    await waitUntil(() => sent(session).length === 2);
    expect(
      sent(session).map((c) => (c as unknown as { args: { text: string } }).args.text),
    ).toEqual(["Alpha message", "Beta message"]);

    // Its session did not start: the message shows failed with the reason, and Up recalls its text.
    const stream = session.active(STREAM);
    stream?.options.onEvent(
      officeEvent(8, "planning.updated", {
        run: RUN,
        view: planningView({
          state: "starting",
          queued: [
            {
              id: "msg_1",
              text: "Alpha message",
              at: AT_MESSAGE,
              failed: "its box could not be made",
            },
          ],
        }),
      }),
    );
    const failed = await ui.waitFor("failed: its box could not be made");
    expect(count(failed, "Alpha message")).toBe(1);
    await ui.press("up");
    await waitUntil(() => count(ui.frame(), "Alpha message") === 2);
  });
});

const failedView = (extra: Partial<PlanningView> = {}) =>
  planningView({
    state: "ended",
    ended: "start-failed",
    detail: "its box could not be made",
    queued: [
      { id: "msg_1", text: "Long goal", at: AT_MESSAGE, failed: "its box could not be made" },
    ],
    ...extra,
  });

const ended = (reason: string, detail?: string) => ({
  planning: null,
  planningEnd: { thread: RUN, reason, ...(detail === undefined ? {} : { detail }) },
});

const failedPart = (reason: string) => [
  { text: "x", pending: { state: "failed" as const, reason } },
];

async function failedOpening() {
  const view = await open();
  const { ui, session } = view;
  await ui.press("5");
  await ui.waitFor("no thread yet");
  session.commandReply = (name) =>
    name === "chat.message"
      ? { ok: true, result: { thread: RUN, message: "msg_1", outcome: "opened" }, changed: true }
      : undefined;
  await ui.press("Long goal");
  await ui.press("enter");
  await waitUntil(() => session.commands.some((c) => c.name === "chat.message"));
  const stream = session.active(STREAM);
  stream?.options.onEvent(
    officeEvent(8, "planning.updated", {
      run: RUN,
      view: planningView({ state: "starting", queued: failedView().queued ?? [] }),
    }),
  );
  stream?.options.onEvent(
    officeEvent(9, "planning.ended", {
      run: RUN,
      reason: "start-failed",
      view: failedView(),
    }),
  );
  return view;
}

describe("a message whose session did not start (DIPO-626)", () => {
  it("keeps the opening message failed after its view ended, and Up recalls it, also after a remount", async () => {
    const { ui } = await failedOpening();
    const frame = await ui.waitFor("failed: its box could not be made");
    expect(count(frame, "Long goal")).toBe(1);
    // The same reason is on the failed message: no second line for the ending.
    expect(frame).not.toContain("the session did not start");
    await ui.press("up");
    await waitUntil(() => count(ui.frame(), "Long goal") === 2);
    await ui.press("escape");
    // Another room and back: the outbox is rebuilt from the store.
    await ui.press("2");
    await ui.waitFor("RUNNING");
    await ui.press("5");
    const again = await ui.waitFor("failed: its box could not be made");
    expect(count(again, "Long goal")).toBe(1);
    await ui.press("up");
    await waitUntil(() => count(ui.frame(), "Long goal") === 2);
  });
});

describe("the line for an ended thread (DIPO-626)", () => {
  it("shows start-failed and exited with their detail", () => {
    expect(endLine(ended("start-failed", "no box"), [])).toBe("the session did not start: no box");
    expect(endLine(ended("exited", "it crashed"), [])).toBe("the session ended: it crashed");
  });

  it("leaves it out when a failed message shows the same reason", () => {
    expect(endLine(ended("start-failed", "no box"), failedPart("no box"))).toBeNull();
    expect(endLine(ended("start-failed", "no box"), failedPart("other"))).not.toBeNull();
  });

  it("shows none for the normal endings, a null ending or an open view", () => {
    for (const reason of [
      "switched",
      "rewound",
      "compacted",
      "settings",
      "interrupted",
      "maintainer",
    ]) {
      expect(endLine(ended(reason), [])).toBeNull();
    }
    expect(endLine({ planning: null, planningEnd: null }, [])).toBeNull();
    expect(
      endLine({ planning: planningView(), planningEnd: ended("exited").planningEnd }, []),
    ).toBeNull();
  });
});

describe("the dock's rows (DIPO-560)", () => {
  it("wraps the transcript once for the size and the rows of one render", () => {
    clearKeptRows();
    const state = planning(40, null);
    const before = wrapped.parts;
    const size = conversationRows(state, 40, display, 10_000, { short: true });
    const rows = conversationRows(state, 40, display, 6, { short: true, draw: true });
    expect(wrapped.parts - before).toBe(1);
    expect(rows).toEqual(size.slice(-6));
  });
});

// 0026, DIPO-596: the card shows the open findings of the separate review under its summary, and a
// review that was not done; a pass shows nothing.
describe("the review line of a card (DIPO-596)", () => {
  const FINDING = {
    kind: "duplicate" as const,
    evidence: "DIPO-1 already covers it (backlog/tasks/dipo-1.md:3).",
    change: "Drop it.",
  };

  it("shows each open finding with its kind, evidence and change, and how many reviews found them", () => {
    const words = proposalWords({
      ...proposal(1, "Export", "M"),
      review: { round: 2, findings: [FINDING] },
    } as never);
    expect(words).toContain("review: 1 open finding after 2 reviews");
    expect(words).toContain(
      "  - duplicate: DIPO-1 already covers it (backlog/tasks/dipo-1.md:3). Change: Drop it.",
    );
  });

  it("shows review: not done with the reason, and nothing for a pass", () => {
    const notDone = proposalWords({
      ...proposal(1, "Export", "M"),
      review: { round: 0, notDone: "its time cap of 10 minutes was reached" },
    } as never);
    expect(notDone).toContain("review: not done (its time cap of 10 minutes was reached)");
    expect(proposalWords(proposal(1, "Export", "M") as never).join("\n")).not.toContain("review:");
  });
});

const memoryCard = (body: Record<string, unknown>) => ({
  n: 1,
  state: "open" as const,
  at: AT,
  proposal: body,
});

describe("the card of a memory proposal (DIPO-599)", () => {
  it("shows the action, the rule's text and the why", () => {
    expect(
      proposalWords(
        memoryCard({
          kind: "memory",
          action: "add",
          text: "The code wins.",
          why: "Decided today.",
        }) as never,
      ),
    ).toEqual(["add rule: The code wins.", "Decided today."]);
    expect(
      proposalWords(
        memoryCard({
          kind: "memory",
          action: "edit",
          rule: "Old.",
          text: "New.",
          why: "Sharper.",
        }) as never,
      ),
    ).toEqual(["edit rule: New.", "Sharper."]);
    expect(
      proposalWords(
        memoryCard({ kind: "memory", action: "remove", rule: "Old.", why: "Stale." }) as never,
      ),
    ).toEqual(["remove rule: Old.", "Stale."]);
  });
});

describe("a proposal's brief (DIPO-615)", () => {
  it("shows the header, the title and the problem, solution and how sections on the focused card, the rest folded", () => {
    const words = proposalWords(withSummary(1, "Export as CSV") as never);
    const at = (text: string) => words.findIndex((line) => line.includes(text));
    const order = [
      "#1 · story",
      "Export as CSV",
      "PROBLEM  ",
      "cause: src/probe.ts:12",
      "SOLUTION  ",
      "HOW       1. Bound the loop",
      "2. Add a test for a short file.",
      "d shows more",
    ].map(at);
    expect(order.every((index) => index >= 0)).toBe(true);
    expect(order.toSorted((a, b) => a - b)).toEqual(order);
    expect(words.join("\n")).not.toContain("origin: DIPO-100");
    expect(words.join("\n")).not.toContain("does not do:");
  });

  it("opens the rest with the fold key: the other brief fields, the lists, criteria, test plan and dependencies", () => {
    const card = withSummary(1, "Export as CSV");
    const full = {
      ...card,
      proposal: { ...card.proposal, dependencies: ["DIPO-9"] },
    };
    const rest = proposalWords(full as never, true, true).join("\n");
    for (const text of [
      "seen: 2026-12-11",
      "origin: DIPO-100",
      "effort (tier M): One loop",
      "architecture: none",
      "does not do:",
      "ADR lines that change:",
      "risks:",
      "criteria:",
      "test plan:",
      "dependencies: DIPO-9",
      "d hides",
    ]) {
      expect(rest).toContain(text);
    }
  });

  it("shows the kind and the problem line, and no count line, on a card that does not ask", () => {
    const words = proposalWords(withSummary(1, "Export as CSV") as never, false);
    expect(words).toContain("bug: The probe fails on a short file");
    expect(words.join("\n")).not.toContain("not doing");
    expect(words.join("\n")).not.toContain("does not do:");
  });

  it("shows the card of a proposal stored without a brief with its lists and no error", () => {
    const card = withSummary(1, "Export as CSV");
    const { brief: _brief, ...lists } = card.proposal.summary;
    const old = { ...card, proposal: { ...card.proposal, summary: lists } };
    const words = proposalWords(old as never);
    expect(words.join("\n")).toContain("does not do:");
    expect(words.join("\n")).toContain("- spend: Each session reads one more file");
    expect(words.join("\n")).not.toContain("problem:");
    expect(() => proposalWords(old as never, false)).not.toThrow();
  });
});
