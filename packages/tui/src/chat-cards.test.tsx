// The chat's action cards in the TUI (DIPO-525, DIPO-546): a card asks as numbered choices; 1 sends
// the matching command as the maintainer's own with origin `chat`, the card turns into its pending,
// sent or failed line in place with ^R to retry, 2 copies, 3 declines, and a command card's drop and
// discard open the existing prompts.

import { afterEach, describe, expect, it } from "bun:test";

import type {
  ChatCardView,
  OfficeId,
  PlanningView,
  RequestId,
} from "@dipsaus-orchestrator/contract";

import { Box } from "ink";
import { createElement } from "react";

import {
  cardRequest,
  copyText,
  dropTarget,
  retryKind,
  sendLine,
  type CardSend,
} from "./chat-cards";
import { SpanLine } from "./spans";
import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { render } from "../test/support/harness";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];
afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const RUN = "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P01";
const AT = "2026-10-14T10:04:00.000Z";
const REQUEST = "01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as RequestId;

const steer: ChatCardView = {
  n: 1,
  card: {
    kind: "steer",
    story: "DIPO-512",
    text: "Stop changing the wait. Clear the pid file on acquire.",
  },
  target: "DIPO-512",
  consequence: "arrives at its next turn",
  at: AT,
};
const drop: ChatCardView = {
  n: 2,
  card: {
    kind: "command",
    line: "dipo drop DIPO-116",
    effect: "Archives DIPO-116 and releases its claim.",
  },
  target: "dipo drop DIPO-116",
  consequence: "",
  at: AT,
};

/** A command card for `text`. */
const lineCard = (text: string) => ({ kind: "command", line: text, effect: "x" }) as const;

describe("what a card sends", () => {
  it("sends each of the four kinds as the maintainer's own command with origin chat", () => {
    const office = OFFICES.dipsaus as OfficeId;
    expect(cardRequest(steer.card, office, REQUEST)).toEqual({
      office,
      command: "work.steer",
      args: { story: "DIPO-512", text: "Stop changing the wait. Clear the pid file on acquire." },
      requestId: REQUEST,
      confirmed: false,
      origin: "chat",
    });
    expect(
      cardRequest(
        { kind: "answer", question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0P01" as never, text: "Yes" },
        office,
        REQUEST,
      )?.command,
    ).toBe("work.answer");
    expect(cardRequest({ kind: "resume", story: "DIPO-9" }, office, REQUEST)?.args).toEqual({
      story: "DIPO-9",
    });
    expect(cardRequest({ kind: "ready", stories: ["DIPO-9"] }, office, REQUEST)?.command).toBe(
      "story.ready",
    );
  });

  it("copies a card's text, a command card's line, and nothing for a resume with no note", () => {
    expect(copyText(steer.card)).toBe("Stop changing the wait. Clear the pid file on acquire.");
    expect(copyText({ kind: "resume", story: "DIPO-9" })).toBeNull();
    expect(copyText({ kind: "resume", story: "DIPO-9", note: "Go" })).toBe("Go");
    expect(copyText({ kind: "ready", stories: ["A-1", "A-2"] })).toBe("A-1 A-2");
    expect(copyText(drop.card)).toBe("dipo drop DIPO-116");
  });

  it("sends nothing for a command card, which only names a line to copy", () => {
    expect(cardRequest(drop.card, OFFICES.dipsaus as OfficeId, REQUEST)).toBeNull();
    expect(dropTarget(drop.card)).toEqual({ action: "drop", story: "DIPO-116" });
    expect(
      dropTarget({ kind: "command", line: "dipo discard dipo-7 --note x", effect: "x" }),
    ).toEqual({
      action: "discard",
      story: "DIPO-7",
    });
    expect(dropTarget({ kind: "command", line: "dipo ready DIPO-7", effect: "x" })).toBeNull();
  });

  it("retries a failed card: the same request, or a steer as a resume note", () => {
    const request = cardRequest(steer.card, OFFICES.dipsaus as OfficeId, REQUEST)!;
    const failed = (code: string, retryable: boolean): CardSend => ({
      status: "failed",
      request,
      error: { code, message: "no", retryable },
      at: "11:03",
    });
    expect(retryKind(steer.card, failed("story.notRunning", false))).toBe("resume");
    expect(retryKind(steer.card, failed("engine.recovering", true))).toBe("same");
    expect(retryKind(steer.card, failed("args.invalid", false))).toBeNull();
    expect(retryKind(steer.card, { status: "sent", request, at: "11:03", words: "x" })).toBeNull();
  });
});

function view(cards: ChatCardView[]): PlanningView {
  return {
    run: RUN,
    kind: "plan",
    goal: "Why does DIPO-512 loop?",
    model: "claude-opus-5-5",
    state: "waiting",
    turns: 1,
    usage: {
      inputTokens: 1_000,
      outputTokens: 100,
      cacheCreateTokens: 0,
      cacheReadTokens: 0,
      turns: 1,
      elapsedMs: 1_000,
    },
    startedAt: "2026-10-14T10:00:00.000Z",
    cards,
  } as unknown as PlanningView;
}

async function open(cards: ChatCardView[], waitFor = "Do you want to") {
  const snapshot = { ...goldenSnapshots.get(OFFICES.dipsaus)!, planning: view(cards) };
  const ui = await mount({
    columns: 120,
    rows: 30,
    snapshots: new Map([[OFFICES.dipsaus, snapshot]]),
  });
  mounted.push(ui.ui);
  await ui.ui.waitFor("dipsaus-orchestrator");
  await ui.ui.press("5");
  await ui.ui.waitFor(waitFor);
  return ui;
}

const sentOf = async (session: { commands: { name: string; args: unknown }[] }, name: string) => {
  for (let i = 0; i < 100 && !session.commands.some((c) => c.name === name); i++)
    await Bun.sleep(5);
  return session.commands.filter((c) => c.name === name);
};

describe("the cards of the chat view", () => {
  it("sends nothing until 1, then sends work.steer with origin chat and shows it sent in place", async () => {
    const { ui, session } = await open([steer]);
    const asked = ui.frame();
    expect(asked).toContain("steer DIPO-512");
    expect(asked).toContain("arrives at its next turn");
    expect(asked).toContain("❯ 1. Yes");
    await Bun.sleep(50);
    expect(session.commands.filter((c) => c.name === "work.steer")).toEqual([]);

    session.commandReply = (name) =>
      name === "work.steer"
        ? { ok: true, result: { run: RUN, delivered: "next-turn" }, changed: true }
        : undefined;
    await ui.press("1");
    const [steered] = await sentOf(session, "work.steer");
    expect(steered?.args).toEqual({
      story: "DIPO-512",
      text: "Stop changing the wait. Clear the pid file on acquire.",
    });
    expect(
      (steered as { options?: { origin?: string; confirmed?: boolean } }).options,
    ).toMatchObject({
      origin: "chat",
      confirmed: false,
    });
    const frame = await ui.waitFor("✓ sent");
    expect(frame).toContain("steer · DIPO-512 · delivered next turn");
    expect(frame).not.toContain("Do you want to");
  });

  it("shows a failed card with ^R, and ^R sends the same request again", async () => {
    const { ui, session } = await open([steer]);
    session.commandReply = (name) =>
      name === "work.steer"
        ? {
            ok: false,
            error: {
              code: "engine.recovering",
              message: "the daemon is recovering",
              retryable: true,
            },
          }
        : undefined;
    await ui.press("1");
    const failed = await ui.waitFor("steer not sent: the daemon is recovering");
    expect(failed).toContain("^R retry");
    session.commandReply = (name) =>
      name === "work.steer"
        ? { ok: true, result: { run: RUN, delivered: "next-turn" }, changed: true }
        : undefined;
    await ui.press("ctrl-r");
    await ui.waitFor("✓ sent");
    const sent = await sentOf(session, "work.steer");
    expect(sent).toHaveLength(2);
    const ids = sent.map((c) => (c as { options?: { requestId?: string } }).options?.requestId);
    expect(ids[0]).toBe(ids[1]);
  });

  it("offers a steer that found its story parked as a resume note", async () => {
    const { ui, session } = await open([steer]);
    session.commandReply = (name) =>
      name === "work.steer"
        ? {
            ok: false,
            error: {
              code: "story.notRunning",
              message: "DIPO-512 is no longer running",
              retryable: false,
            },
          }
        : undefined;
    await ui.press("1");
    const failed = await ui.waitFor("^R retry as a resume note");
    expect(failed).toContain("steer not sent: DIPO-512 is no longer running");
    session.commandReply = () => undefined;
    await ui.press("ctrl-r");
    const [resumed] = await sentOf(session, "work.resume");
    expect(resumed?.args).toEqual({
      story: "DIPO-512",
      note: "Stop changing the wait. Clear the pid file on acquire.",
    });
    expect((resumed as { options?: { origin?: string } }).options?.origin).toBe("chat");
  });

  it("opens the existing drop prompt with 1 on a drop card, and copies the line with 2, sending nothing itself", async () => {
    const first = await open([drop]);
    expect(first.ui.frame()).toContain("Do you want to open its drop prompt?");
    await first.ui.press("1");
    await first.ui.waitFor("Drop DIPO-116");
    await Bun.sleep(50);
    // The prompt asks first: no drop was sent, and the card does not ask again.
    expect(first.session.commands.filter((c) => c.name === "story.drop")).toEqual([]);
    expect(first.ui.frame()).not.toContain("Do you want to open its drop prompt?");

    const second = await open([drop]);
    await second.ui.press("2");
    await second.ui.waitFor("copied: dipo drop DIPO-116");
    expect(second.copied).toEqual(["dipo drop DIPO-116"]);
    expect(second.session.commands.filter((c) => c.name === "story.drop")).toEqual([]);
  });

  it("sends a command card's resolved command with 1, as the maintainer's own with origin chat (DIPO-578)", async () => {
    const park: ChatCardView = {
      ...drop,
      n: 6,
      card: { kind: "command", line: 'dipo park DIPO-512 --note "two words"', effect: "Parks it." },
      target: 'dipo park DIPO-512 --note "two words"',
      run: { command: "story.park", args: { story: "DIPO-512", note: "two words" } },
    };
    const { ui, session } = await open([park]);
    expect(ui.frame()).toContain("Do you want to run it?");
    session.commandReply = (name) =>
      name === "story.park"
        ? { ok: true, result: { story: "DIPO-512", key: "DIPO-512" }, changed: true }
        : undefined;
    await ui.press("1");
    const [parked] = await sentOf(session, "story.park");
    expect(parked?.args).toEqual({ story: "DIPO-512", note: "two words" });
    expect((parked as { options?: { origin?: string } }).options?.origin).toBe("chat");
    const frame = await ui.waitFor("✓ sent");
    expect(frame).toContain("parked");
    expect(frame).not.toContain("copied");
  });

  it("shows a next card whose confirm started nothing as not started, with its reason (DIPO-613)", async () => {
    const next: ChatCardView = {
      ...drop,
      n: 7,
      card: { kind: "command", line: "dipo next confirm DIPO-612", effect: "Starts it." },
      target: "DIPO-612",
      run: { command: "nextUp.confirm", args: { story: "DIPO-612" } },
    };
    const { ui, session } = await open([next]);
    session.commandReply = (name) =>
      name === "nextUp.confirm"
        ? {
            ok: true,
            result: {
              started: [],
              skipped: [
                {
                  story: "DIPO-612",
                  key: "DIPO-612",
                  reason: "notRunnable",
                  detail: ["it is not on the base dipo read"],
                },
              ],
            },
            changed: true,
          }
        : undefined;
    await ui.press("1");
    const frame = await ui.waitFor("DIPO-612 was not started: it is not on the base dipo read");
    expect(frame).not.toContain("✓ sent");
    expect(frame).not.toContain("started ·");
  });

  it("shows a top-up's caps before and after, and sends it confirmed with 1; a run card sends work.run (DIPO-595)", async () => {
    const topUp: ChatCardView = {
      ...drop,
      n: 8,
      card: {
        kind: "command",
        line: "dipo resume DIPO-300 --note x --budget +50%",
        effect: "Resumes it with more room.",
      },
      target: "dipo resume DIPO-300 --note x --budget +50%",
      run: {
        command: "work.resume",
        args: { story: "DIPO-300", note: "x", budget: { share: 50 } },
      },
      caps: {
        before: { budgetTokens: 300_000, maxTurns: 60, maxMinutes: 30 },
        after: { budgetTokens: 450_000, maxTurns: 90, maxMinutes: 45 },
      },
    };
    const { ui, session } = await open([topUp]);
    const frame = ui.frame();
    expect(frame).toContain("token budget 300,000 → 450,000");
    expect(frame).toContain("turns 60 → 90");
    expect(frame).toContain("minutes 30 → 45");
    expect(frame).toContain("Do you want to run it?");
    await ui.press("1");
    const [resumed] = await sentOf(session, "work.resume");
    expect(resumed?.args).toEqual({ story: "DIPO-300", note: "x", budget: { share: 50 } });
    expect((resumed as { options?: { confirmed?: boolean } }).options?.confirmed).toBe(true);
    const office = OFFICES.dipsaus as OfficeId;
    expect(
      cardRequest(topUp.card, office, REQUEST, {
        command: "work.run",
        args: { stories: ["DIPO-9"] },
      }),
    ).toMatchObject({ command: "work.run", confirmed: false, args: { stories: ["DIPO-9"] } });
  });

  it("sends an approve with its gate and head, a reject and an update confirmed, and resume-starts (DIPO-604)", () => {
    const office = OFFICES.dipsaus as OfficeId;
    const gate = "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0P01";
    expect(
      cardRequest(lineCard("dipo approve DIPO-9"), office, REQUEST, {
        command: "gate.approve",
        args: { gate, head: "abcdef012345" },
      }),
    ).toMatchObject({
      command: "gate.approve",
      confirmed: false,
      origin: "chat",
      args: { gate, head: "abcdef012345" },
    });
    expect(
      cardRequest(lineCard("dipo reject DIPO-9 --note x"), office, REQUEST, {
        command: "gate.reject",
        args: { gate, head: "abcdef012345", note: "x" },
      }),
    ).toMatchObject({ command: "gate.reject", confirmed: true });
    expect(
      cardRequest(lineCard("dipo update"), office, REQUEST, {
        command: "daemon.update",
        args: { office },
      }),
    ).toMatchObject({ command: "daemon.update", confirmed: true, args: { office } });
    expect(
      cardRequest(lineCard("dipo daemon resume-starts"), office, REQUEST, {
        command: "daemon.resumeStarts",
        args: {},
      }),
    ).toMatchObject({ command: "daemon.resumeStarts", confirmed: false, args: {} });
  });

  it("asks to copy a copy-only command card with two choices, and 1 copies (DIPO-578)", async () => {
    const approve: ChatCardView = {
      ...drop,
      n: 7,
      card: { kind: "command", line: "dipo approve DIPO-512", effect: "Approves it." },
      target: "dipo approve DIPO-512",
    };
    const { ui, session, copied } = await open([approve]);
    const frame = ui.frame();
    expect(frame).toContain("Do you want to copy it?");
    expect(frame).toContain("1. Copy the command");
    expect(frame).toContain("2. No, and tell dipo what to do differently");
    expect(frame).not.toContain("3. ");
    await ui.press("1");
    await ui.waitFor("copied: dipo approve DIPO-512");
    expect(copied).toEqual(["dipo approve DIPO-512"]);
    expect(session.commands.filter((c) => c.name.startsWith("gate."))).toEqual([]);
  });

  it("copies a card's text with 2 and sends nothing (DIPO-537); a resume with no note stays and says so", async () => {
    const resume: ChatCardView = {
      ...steer,
      n: 3,
      card: { kind: "resume", story: "DIPO-9", note: "Pick up at the pid file." },
      target: "DIPO-9",
    };
    const ready: ChatCardView = {
      ...steer,
      n: 4,
      card: { kind: "ready", stories: ["DIPO-9", "DIPO-10"] },
      target: "2 stories",
    };
    const bare: ChatCardView = { ...resume, n: 5, card: { kind: "resume", story: "DIPO-9" } };
    const { ui, session, copied } = await open([ready, bare, resume, drop]);
    expect(ui.frame()).toContain("ready 2 stories");
    await ui.press("2");
    await ui.waitFor("copied: DIPO-9 DIPO-10");
    // The resume without a note has nothing to copy: it stays; 3 declines it.
    await ui.waitFor("resume DIPO-9");
    await ui.press("2");
    await ui.waitFor("has no note to copy");
    expect(ui.frame()).toContain("Do you want to resume it?");
    await ui.press("3");
    await ui.waitFor("Pick up at the pid file.");
    await ui.press("2");
    await ui.waitFor("copied: Pick up at the pid file.");
    await ui.waitFor("dipo command");
    expect(copied).toEqual(["DIPO-9 DIPO-10", "Pick up at the pid file."]);
    expect(
      session.commands.filter((c) => c.name.startsWith("work.") || c.name.startsWith("story.")),
    ).toEqual([]);
  });

  it("declines a card with 3, or esc, and tells the engine with chat.cardDecline (DIPO-579)", async () => {
    for (const key of ["3", "escape"] as const) {
      const { ui, session } = await open([steer]);
      await ui.press(key);
      await ui.waitFor("? for shortcuts");
      expect(ui.frame()).not.toContain("Do you want to");
      expect(session.commands.filter((c) => c.name === "work.steer")).toEqual([]);
      const [sent] = await sentOf(session, "chat.cardDecline");
      expect(sent?.args).toEqual({ thread: RUN, card: 1, kind: "steer", target: "DIPO-512" });
    }
  });

  it("declines a copy-only card with 2 and tells the engine (DIPO-579)", async () => {
    const approve: ChatCardView = {
      ...drop,
      n: 7,
      card: { kind: "command", line: "dipo approve DIPO-512", effect: "Approves it." },
      target: "dipo approve DIPO-512",
    };
    const { ui, session } = await open([approve]);
    await ui.press("2");
    const [sent] = await sentOf(session, "chat.cardDecline");
    expect(sent?.args).toEqual({
      thread: RUN,
      card: 7,
      kind: "command",
      target: "dipo approve DIPO-512",
    });
  });
});

describe("the card lines of screens/07-states.txt (DIPO-525)", () => {
  it("matches the mock for a card after 1: pending, sent and failed, in place", async () => {
    const request = cardRequest(steer.card, OFFICES.dipsaus as OfficeId, REQUEST)!;
    const sends: CardSend[] = [
      { status: "sending", request },
      { status: "sent", request, at: "11:03", words: "delivered next turn" },
      {
        status: "failed",
        request,
        error: {
          code: "story.notRunning",
          message: "DIPO-512 is no longer running (parked 11:03)",
          retryable: false,
        },
        at: "11:03",
      },
    ];
    const ui = render(
      createElement(
        Box,
        { flexDirection: "column" },
        ...sends.map((send, i) =>
          createElement(SpanLine, {
            key: i,
            display: { color: true, ascii: false },
            spans: [{ text: " " }, ...sendLine(steer, send, false)],
          }),
        ),
      ),
      { columns: 112, rows: 3 },
    );
    await Bun.sleep(30);
    expectScreen(ui, "07-states.txt", "An action card after c");
    await ui.unmount();
  });
});
