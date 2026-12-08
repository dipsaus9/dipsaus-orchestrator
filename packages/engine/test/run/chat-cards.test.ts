// The action cards of a chat answer (DIPO-525): the five kinds are read against the contract's
// schema and the office's state, an invalid block is refused to the session with its problems, and a
// card that would drop or discard can only be a command card.

import { describe, expect, it } from "bun:test";

import { ChatCard, PlanningView } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { AUTO_REFUSALS_MAX } from "../../src/run/planning-proposals";
import {
  cardRefusalMessage,
  checkCard,
  CARD_BLOCK_MAX_CHARS,
  type CardFacts,
  readCards,
  resolveLine,
} from "../../src/run/chat-cards";
import { openTestState } from "../commands/helpers";
import { commandContext, planningWorld, type PlanningWorld, until } from "./planning-world";

const QUESTION = "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0P01";

const STORIES: Record<string, string> = {
  "DIPO-512": "In Progress",
  "DIPO-300": "Parked",
  "DIPO-116": "Refined",
  "DIPO-9": "Done",
};

const facts: CardFacts = {
  story: (id) => {
    const lifecycle = STORIES[id.toUpperCase()];
    return lifecycle === undefined ? null : { id: id.toUpperCase(), lifecycle };
  },
  question: (id) => (id === QUESTION ? { story: "DIPO-300" } : null),
};

const block = (value: unknown) => `\`\`\`dipo-card\n${JSON.stringify(value)}\n\`\`\``;

const problemsOf = (value: unknown): string =>
  JSON.stringify((checkCard(value, facts) as { problems?: string[] }).problems ?? []);

const run = (line: string) => (resolveLine(line, facts) as { run?: unknown } | null)?.run;

describe("a command card's line resolved to a command (DIPO-578)", () => {
  const IDEA = "0123456789abcdef";

  it("resolves each form of the table to its contract command and args", () => {
    expect(run("dipo park DIPO-512 --note x")).toEqual({
      command: "story.park",
      args: { story: "DIPO-512", note: "x" },
    });
    expect(run('dipo park DIPO-512 --note "two words"')).toEqual({
      command: "story.park",
      args: { story: "DIPO-512", note: "two words" },
    });
    expect(run("dipo resume DIPO-300 --note x")).toEqual({
      command: "work.resume",
      args: { story: "DIPO-300", note: "x" },
    });
    expect(run("dipo resume DIPO-300")).toEqual({
      command: "work.resume",
      args: { story: "DIPO-300" },
    });
    expect(run("dipo ready DIPO-116 DIPO-512")).toEqual({
      command: "story.ready",
      args: { stories: ["DIPO-116", "DIPO-512"] },
    });
    expect(run("dipo next confirm DIPO-116")).toEqual({
      command: "nextUp.confirm",
      args: { story: "DIPO-116" },
    });
    expect(run("dipo next decline DIPO-116")?.valueOf()).toMatchObject({
      command: "nextUp.decline",
    });
    expect(run(`dipo idea accept ${IDEA}`)).toEqual({
      command: "idea.accept",
      args: { idea: IDEA },
    });
    expect(run(`dipo idea dismiss ${IDEA}`)?.valueOf()).toMatchObject({ command: "idea.dismiss" });
    expect(run(`dipo note dismiss ${IDEA}`)).toEqual({
      command: "note.dismiss",
      args: { note: IDEA },
    });
  });

  it("resolves the watch list's add, seen, drop and file with exactly their flags (DIPO-600)", () => {
    expect(
      run('dipo watchlist add "Slow scan" --evidence "packages/engine/src/scan/index.ts:1 slow"'),
    ).toEqual({
      command: "watchlist.add",
      args: { title: "Slow scan", evidence: "packages/engine/src/scan/index.ts:1 slow" },
    });
    for (const action of ["seen", "drop", "file"]) {
      expect(run(`dipo watchlist ${action} ${IDEA}`)).toEqual({
        command: `watchlist.${action}`,
        args: { idea: IDEA },
      });
    }
    expect(run(`dipo watchlist seen ${IDEA.slice(0, 8)}`)).toMatchObject({
      command: "watchlist.seen",
    });
    for (const line of [
      'dipo watchlist add "Slow scan"',
      'dipo watchlist add "Slow scan" --evidence "slow"',
      'dipo watchlist add "Slow scan" --evidence "a.ts:0 slow"',
      'dipo watchlist add "Slow scan" --evidence "a.ts:1 slow" --force',
      'dipo watchlist add "Slow scan" --why "a.ts:1 slow"',
      `dipo watchlist seen ${IDEA} --force`,
      `dipo watchlist drop ${IDEA} --yes`,
      `dipo watchlist file ${IDEA} --story DIPO-1`,
      "dipo watchlist seen",
      "dipo watchlist seen DIPO-116",
      "dipo watchlist list",
      `dipo watchlist remove ${IDEA}`,
      "dipo watchlist",
      `dipo watch seen ${IDEA}`,
    ]) {
      expect(resolveLine(line, facts)).toBeNull();
    }
  });

  it("leaves verdicts, drop, discard, other commands and unknown flags copy-only", () => {
    for (const line of [
      "dipo approve DIPO-116",
      "dipo reject DIPO-116 --note x",
      "dipo test pass DIPO-116",
      "dipo test fail DIPO-116 --note x",
      "dipo drop DIPO-116",
      "dipo discard DIPO-116 --note x",
      "dipo office rescan",
      "dipo park DIPO-512 --note x --force",
      "dipo park DIPO-512 --reason x",
      "dipo park DIPO-512",
      "dipo resume DIPO-300 --budget 50%",
      "dipo resume DIPO-300 --budget +0%",
      "dipo resume DIPO-300 --budget +50% --note x",
      "dipo resume DIPO-300 --budget +50% --force",
      "dipo run DIPO-116 DIPO-512",
      "dipo run DIPO-116 --box",
      "dipo run",
      "dipo test DIPO-116",
      "dipo daemon stop",
      "dipo daemon restart",
      "dipo config migrate",
      "dipo login",
      "dipo office remove x",
      "dipo next confirm DIPO-116 now",
      'dipo park DIPO-512 --note "open',
    ]) {
      expect(resolveLine(line, facts)).toBeNull();
    }
  });

  it("refuses a card whose resolved line names a story the office does not know, and attaches run to the view", () => {
    expect(
      checkCard({ kind: "command", line: "dipo park DIPO-77 --note x", effect: "x" }, facts),
    ).toMatchObject({ ok: false });
    expect(
      checkCard({ kind: "command", line: "dipo resume DIPO-300", effect: "x" }, facts),
    ).toMatchObject({ ok: true, run: { command: "work.resume" } });
    expect(
      checkCard({ kind: "command", line: "dipo office rescan", effect: "x" }, facts),
    ).not.toHaveProperty("run");
  });
});

describe("the cards of an answer (DIPO-525)", () => {
  it("reads each of the five kinds with its target and consequence", () => {
    const steer = checkCard(
      { kind: "steer", story: "DIPO-512", text: "Clear the pid file." },
      facts,
    );
    expect(steer).toMatchObject({
      ok: true,
      target: "DIPO-512",
      consequence: "arrives at its next turn",
    });
    expect(checkCard({ kind: "answer", question: QUESTION, text: "Yes." }, facts)).toMatchObject({
      ok: true,
      target: "DIPO-300",
    });
    expect(checkCard({ kind: "resume", story: "DIPO-300" }, facts)).toMatchObject({
      ok: true,
      consequence: "resumes it",
    });
    expect(checkCard({ kind: "ready", stories: ["DIPO-116"] }, facts)).toMatchObject({
      ok: true,
      target: "DIPO-116",
    });
    expect(
      checkCard({ kind: "command", line: "dipo drop DIPO-116", effect: "Archives it." }, facts),
    ).toMatchObject({ ok: true, target: "dipo drop DIPO-116", consequence: "" });
  });

  it("refuses a steer card for a story that is not running, with a message to the session", () => {
    expect(problemsOf({ kind: "steer", story: "DIPO-300", text: "Go on." })).toContain(
      "DIPO-300 is Parked, not running",
    );
    expect(problemsOf({ kind: "steer", story: "DIPO-9", text: "Go on." })).toContain("not running");
    expect(problemsOf({ kind: "steer", story: "DIPO-77", text: "Go on." })).toContain("no story");
    const read = readCards(block({ kind: "steer", story: "DIPO-300", text: "Go on." }), facts);
    const message = cardRefusalMessage(read.flatMap((item) => (item.ok ? [] : [item.problems])));
    expect(message).toStartWith("[dipo] dipo refused a card block of your last answer");
    expect(message).toContain("DIPO-300 is Parked");
  });

  it("refuses an answer, a resume and a ready card the office's state does not fit", () => {
    expect(
      problemsOf({ kind: "answer", question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0P02", text: "x" }),
    ).toContain("is not open");
    expect(problemsOf({ kind: "resume", story: "DIPO-512" })).toContain("not parked");
    expect(problemsOf({ kind: "ready", stories: ["DIPO-116", "DIPO-9"] })).toContain(
      "only a Refined story goes Ready",
    );
  });

  it("lets a card that would drop or discard be a command card only", () => {
    for (const kind of ["drop", "discard"]) {
      const problems = problemsOf({ kind, story: "DIPO-116" });
      expect(problems).toContain(`a \`${kind}\` card does not exist`);
      expect(problems).toContain("command");
    }
    // No other kind takes a drop or discard: the schema holds no field for it.
    expect(
      ChatCard.safeParse({ kind: "steer", story: "DIPO-512", text: "x", drop: true }).success,
    ).toBe(false);
    for (const line of ["dipo drop DIPO-116", "dipo discard DIPO-116"]) {
      expect(checkCard({ kind: "command", line, effect: "Removes it." }, facts).ok).toBe(true);
    }
  });

  it("holds a command line to one plain `dipo` command", () => {
    for (const line of [
      "rm -rf /",
      "dipo drop DIPO-1; rm -rf /",
      "dipo drop DIPO-1 && echo",
      "dipo drop $(whoami)",
      "dipo drop `x`",
      "dipo drop DIPO-1 > /tmp/x",
      "dipo drop DIPO-1 | cat",
      "dipodrop DIPO-1",
    ]) {
      expect(checkCard({ kind: "command", line, effect: "x" }, facts).ok).toBe(false);
    }
    expect(
      checkCard({ kind: "command", line: "dipo drop DIPO-1\nrm x", effect: "x" }, facts).ok,
    ).toBe(false);
  });

  it("refuses JSON that does not parse, an unclosed block, a long block and an unknown key", () => {
    expect(readCards("```dipo-card\nnot json\n```", facts)[0]?.ok).toBe(false);
    expect(readCards("```dipo-card\n{}", facts)[0]).toMatchObject({ ok: false });
    expect(
      readCards(`\`\`\`dipo-card\n${"x".repeat(CARD_BLOCK_MAX_CHARS + 1)}\n\`\`\``, facts)[0]?.ok,
    ).toBe(false);
    expect(problemsOf({ kind: "resume", story: "DIPO-300", extra: 1 })).toContain("extra");
  });
});

const withWorld = (fn: (w: PlanningWorld) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(planningWorld(t, dir, { contextTokens: 100_000 }));
    } finally {
      t.state.close();
    }
  });

const viewOf = (w: PlanningWorld): PlanningView | null =>
  w.sessions.view(w.office.officeId as never);
const messagesOf = (w: PlanningWorld): string[] =>
  w.sent.flatMap((ops) =>
    ops.flatMap((op) => ("write" in op && typeof op.write === "string" ? [op.write] : [])),
  );

describe("a chat session's cards (DIPO-525)", () => {
  it("shows a valid card in the view", () =>
    withWorld(async (w) => {
      w.answerText = () =>
        `Copy this.\n\n${block({ kind: "command", line: "dipo drop DIPO-116", effect: "Archives it." })}`;
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Drafts" });
      await until(() => viewOf(w)?.state === "waiting");
      const view = PlanningView.parse(viewOf(w));
      expect(view.cards).toHaveLength(1);
      expect(view.cards?.[0]).toMatchObject({ n: 1, target: "dipo drop DIPO-116" });
    }));

  it("refuses a card for a story the office does not have, to the session", () =>
    withWorld(async (w) => {
      w.answerText = () => block({ kind: "steer", story: "DIPO-512", text: "Go on." });
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Drafts" });
      await until(() => messagesOf(w).length === 1);
      expect(messagesOf(w)[0]).toContain("[dipo] dipo refused a card block of your last answer");
      expect(messagesOf(w)[0]).toContain("this office has no story DIPO-512");
      w.t.clock.advance(1_000);
      await until(() => viewOf(w)?.turns === 2 && viewOf(w)?.state === "waiting");
      expect(viewOf(w)?.cards).toBeUndefined();
      expect(AUTO_REFUSALS_MAX).toBeGreaterThan(0);
    }));
});

describe("run and resume with a top-up as command cards (DIPO-595)", () => {
  it("resolves dipo run and dipo resume --budget to their commands with exactly their flags", () => {
    expect(run("dipo run DIPO-116")).toEqual({
      command: "work.run",
      args: { stories: ["DIPO-116"] },
    });
    expect(run("dipo resume DIPO-300 --budget +20%")).toEqual({
      command: "work.resume",
      args: { story: "DIPO-300", budget: { share: 20 } },
    });
    expect(run("dipo resume DIPO-300 --budget +200000")).toEqual({
      command: "work.resume",
      args: { story: "DIPO-300", budget: { tokens: 200_000 } },
    });
    expect(run('dipo resume DIPO-300 --note "more room" --budget +50%')).toEqual({
      command: "work.resume",
      args: { story: "DIPO-300", note: "more room", budget: { share: 50 } },
    });
  });

  it("keeps drop, discard, test and every line outside the table copy-only", () => {
    for (const line of [
      "dipo drop DIPO-116",
      "dipo discard DIPO-116 --note x",
      "dipo test DIPO-116",
      "dipo test pass DIPO-116",
      "dipo test fail DIPO-116 --note x",
      "dipo office rescan",
      "dipo daemon stop",
      "dipo update",
    ]) {
      expect(run(line)).toBeUndefined();
      const checked = checkCard({ kind: "command", line, effect: "x" }, facts);
      expect(checked).toMatchObject({ ok: true });
      expect(checked).not.toHaveProperty("run");
    }
  });

  it("refuses the bypass forms: an extra flag, a chained command, a wrapper and a variable", () => {
    for (const line of [
      "dipo run DIPO-116 --force",
      "dipo run DIPO-116; dipo drop DIPO-116",
      "dipo run DIPO-116 && dipo drop DIPO-116",
      "dipo run DIPO-116 | sh",
      'sh -c "dipo run DIPO-116"',
      "env dipo run DIPO-116",
      "sudo dipo run DIPO-116",
      "dipo run $STORY",
      "dipo run ${STORY}",
      "dipo run $(echo DIPO-116)",
      "dipo resume DIPO-300 --budget +20% --yes",
      "dipo resume DIPO-300 --budget $AMOUNT",
      "dipo resume DIPO-300 --budget +20%; dipo drop DIPO-300",
    ]) {
      const checked = checkCard({ kind: "command", line, effect: "x" }, facts);
      expect(checked.ok && "run" in checked ? checked.run : undefined).toBeUndefined();
    }
    for (const line of [
      "dipo run DIPO-116; dipo drop DIPO-116",
      'sh -c "dipo run DIPO-116"',
      "env dipo run DIPO-116",
      "dipo run $STORY",
    ]) {
      expect(checkCard({ kind: "command", line, effect: "x" }, facts).ok).toBe(false);
    }
  });

  it("holds a command quoted inside a note to being the note's text", () => {
    expect(run('dipo resume DIPO-300 --note "dipo drop DIPO-116" --budget +20%')).toEqual({
      command: "work.resume",
      args: { story: "DIPO-300", note: "dipo drop DIPO-116", budget: { share: 20 } },
    });
    for (const line of [
      'dipo resume DIPO-300 --note "x; dipo drop DIPO-116"',
      'dipo resume DIPO-300 --note "x && dipo drop DIPO-116"',
      'dipo resume DIPO-300 --note "$(dipo drop DIPO-116)"',
    ]) {
      expect(checkCard({ kind: "command", line, effect: "x" }, facts).ok).toBe(false);
    }
  });

  it("refuses a card its command's precheck refuses, and offers the caps of a top-up", () => {
    const caps = {
      before: { budgetTokens: 300_000, maxTurns: 60, maxMinutes: 30 },
      after: { budgetTokens: 450_000, maxTurns: 90, maxMinutes: 45 },
    };
    const asked: string[] = [];
    const withChecks: CardFacts = {
      ...facts,
      prechecks: {
        resume: (story, args) => {
          asked.push(`resume ${story} ${JSON.stringify(args)}`);
          return args.budget === undefined
            ? { ok: false, refusal: "DIPO-300 parked as budget-exceeded. Resume with a top-up." }
            : { ok: true, caps };
        },
        run: (story) =>
          story === "DIPO-116"
            ? { ok: true }
            : { ok: false, refusal: "it would be skipped (capacity): no run slot is free" },
      },
    };
    const card = (line: string) => checkCard({ kind: "command", line, effect: "x" }, withChecks);
    expect(card("dipo resume DIPO-300 --budget +50%")).toMatchObject({ ok: true, caps });
    expect(card("dipo resume DIPO-300")).toMatchObject({
      ok: false,
      problems: [expect.stringContaining("budget-exceeded")],
    });
    expect(card("dipo run DIPO-116")).toMatchObject({ ok: true, run: { command: "work.run" } });
    expect(card("dipo run DIPO-512")).toMatchObject({
      ok: false,
      problems: [expect.stringContaining("no run slot is free")],
    });
    expect(asked).toEqual(['resume DIPO-300 {"budget":{"share":50}}', "resume DIPO-300 {}"]);
    // The typed resume card is held to the same precheck.
    expect(checkCard({ kind: "resume", story: "DIPO-300" }, withChecks)).toMatchObject({
      ok: false,
    });
  });

  it("refuses a card whose precheck throws, and sends no run", () => {
    const broken: CardFacts = {
      ...facts,
      prechecks: {
        resume: () => {
          throw new Error("the park table is unreadable");
        },
        run: () => {
          throw new Error("the base is unreadable");
        },
      },
    };
    for (const line of ["dipo resume DIPO-300 --budget +50%", "dipo run DIPO-116"]) {
      const checked = checkCard({ kind: "command", line, effect: "x" }, broken);
      expect(checked).toMatchObject({ ok: false });
      expect(JSON.stringify(checked)).toContain("could not check it first");
      expect(checked).not.toHaveProperty("run");
    }
  });
});
