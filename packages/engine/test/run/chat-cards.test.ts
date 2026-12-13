// The action cards of a chat answer (DIPO-525): the five kinds are read against the contract's
// schema and the office's state, an invalid block is refused to the session with its problems, and a
// card that would drop or discard can only be a command card.

import { describe, expect, it } from "bun:test";
import { join } from "node:path";

import { ChatCard, PlanningView } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { AUTO_TURNS_MAX } from "../../src/run/planning-proposals";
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

/** The idea and note the office holds open. */
const OPEN_ITEM = "0123456789abcdef";
/** The stories a NEXT UP item is offered for. */
const OFFERED = ["DIPO-116"];

/** What the card asked its prechecks, in order. */
const asks: string[] = [];

/**
 * Stand-ins for the prechecks of the steer, answer, park, ready, next, idea and note commands,
 * which refuse as their commands do; the real ones run against the real handlers in the tests of
 * each command (DIPO-605).
 */
const STATE_CHECKS = {
  steer: (story: string) => {
    asks.push(`steer ${story}`);
    return STORIES[story] === "In Progress"
      ? { ok: true as const, target: story, consequence: "arrives at its next turn" }
      : { ok: false as const, refusal: `${story} is ${STORIES[story]}, not running` };
  },
  answer: (question: string) => {
    asks.push(`answer ${question}`);
    return question === QUESTION
      ? { ok: true as const, target: "DIPO-300", consequence: "answers it and resumes the story" }
      : { ok: false as const, refusal: `${question} is not open` };
  },
  park: (story: string) => {
    asks.push(`park ${story}`);
    return ["Refined", "Ready", "In Progress", "In Review", "Parked"].includes(STORIES[story] ?? "")
      ? { ok: true as const, target: story, consequence: "parks it" }
      : {
          ok: false as const,
          refusal: `${story} is ${STORIES[story]}; only a Refined story parks`,
        };
  },
  ready: (story: string) => {
    asks.push(`ready ${story}`);
    return STORIES[story] === "Refined"
      ? {
          ok: true as const,
          target: story,
          consequence: "goes through the Ready gate; the gate decides",
        }
      : {
          ok: false as const,
          refusal: `${story} is ${STORIES[story]}; only a Refined story is set Ready`,
        };
  },
  next: (answer: string, story: string) => {
    asks.push(`next ${answer} ${story}`);
    return OFFERED.includes(story)
      ? { ok: true as const, target: story, consequence: "starts it" }
      : { ok: false as const, refusal: `${story} is not offered as next up now` };
  },
  idea: (answer: string, idea: string) => {
    asks.push(`idea ${answer} ${idea}`);
    return idea === OPEN_ITEM
      ? { ok: true as const, consequence: "files it" }
      : { ok: false as const, refusal: `The idea ${idea} was dismissed already.` };
  },
  note: (note: string) => {
    asks.push(`note ${note}`);
    return note === OPEN_ITEM
      ? { ok: true as const, consequence: "closes the note" }
      : { ok: false as const, refusal: `The decision note ${note} is dismissed.` };
  },
};

/** What the stubbed drop and discard prechecks refuse (DIPO-625). */
const DROP_REFUSALS: Record<string, string> = {
  "DIPO-901": "DIPO-901 is dropped already",
  "DIPO-902": "DIPO-902 is being dropped already",
  "DIPO-903": "DIPO-903 is Done; there is nothing to drop.",
  "DIPO-904": "this office has no story DIPO-904",
};
const DISCARD_REFUSALS: Record<string, string> = {
  "DIPO-905": "The PR #4 of DIPO-905 merged, so there is nothing to discard.",
  "DIPO-906": "DIPO-906 has no claim and no leftovers to discard",
};

/** The prechecks of the commands DIPO-604 adds, which say yes to everything. */
const OTHER_CHECKS = {
  ...STATE_CHECKS,
  drop: (story: string) =>
    DROP_REFUSALS[story] === undefined
      ? { ok: true as const }
      : { ok: false as const, refusal: DROP_REFUSALS[story] as string },
  discard: (story: string) =>
    DISCARD_REFUSALS[story] === undefined
      ? { ok: true as const }
      : { ok: false as const, refusal: DISCARD_REFUSALS[story] as string },
  approve: () => ({ ok: true as const }),
  reject: () => ({ ok: true as const }),
  update: () => ({ ok: true as const }),
  resumeStarts: () => ({ ok: true as const }),
};

const facts: CardFacts = {
  story: (id) => {
    const lifecycle = STORIES[id.toUpperCase()];
    return lifecycle === undefined ? null : { id: id.toUpperCase(), lifecycle };
  },
  prechecks: {
    ...OTHER_CHECKS,
    resume: () => ({ ok: true }),
    run: () => ({ ok: true }),
  },
};

const throwing = (): never => {
  throw new Error("the base is unreadable");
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
      "only a Refined story is set Ready",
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
      expect(AUTO_TURNS_MAX).toBeGreaterThan(0);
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
        ...OTHER_CHECKS,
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

  it("holds a drop or discard card to its precheck and gives it no run (DIPO-625)", () => {
    for (const story of ["DIPO-901", "DIPO-902", "DIPO-903", "DIPO-904"]) {
      expect(
        checkCard({ kind: "command", line: `dipo drop ${story}`, effect: "Archives it." }, facts),
      ).toMatchObject({
        ok: false,
        problems: [expect.stringContaining(DROP_REFUSALS[story] as string)],
      });
    }

    for (const story of ["DIPO-905", "DIPO-906"]) {
      expect(
        checkCard(
          { kind: "command", line: `dipo discard ${story} --note x`, effect: "Throws it away." },

          facts,
        ),
      ).toMatchObject({
        ok: false,
        problems: [expect.stringContaining(DISCARD_REFUSALS[story] as string)],
      });
    }

    for (const line of ["dipo drop DIPO-116", "dipo discard DIPO-116 --note x"]) {
      const checked = checkCard({ kind: "command", line, effect: "e" }, facts);

      expect(checked).toMatchObject({ ok: true, target: line });

      expect(checked).not.toHaveProperty("run");
    }
  });

  it("refuses a card whose precheck throws, and sends no run", () => {
    const broken: CardFacts = {
      ...facts,
      prechecks: {
        ...OTHER_CHECKS,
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

describe("approve, reject, update and resume-starts cards (DIPO-604, 0026)", () => {
  const GATE = "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0P01";
  const HEAD = "abcdef012345";
  const asked: string[] = [];
  const checks: CardFacts = {
    ...facts,
    prechecks: {
      ...OTHER_CHECKS,
      resume: () => ({ ok: true }),
      run: () => ({ ok: true }),
      approve: (story, args) => {
        asked.push(`approve ${story} ${JSON.stringify(args)}`);
        return story === "DIPO-512"
          ? { ok: true, args: { gate: GATE, head: HEAD }, consequence: "approves it" }
          : { ok: false, refusal: "the gate waits for no maintainer" };
      },
      reject: (story, args) => {
        asked.push(`reject ${story} ${JSON.stringify(args)}`);
        return { ok: true, args: { gate: GATE, head: HEAD } };
      },
      update: () => {
        asked.push("update");
        return { ok: true, args: { office: "off_1" } };
      },
      resumeStarts: () => {
        asked.push("resume-starts");
        return { ok: true };
      },
    },
  };
  const card = (line: string, over: CardFacts = checks) =>
    checkCard({ kind: "command", line, effect: "x" }, over);

  it("resolves each line to its command with exactly its flags", () => {
    expect(run("dipo approve DIPO-512")).toEqual({
      command: "gate.approve",
      args: { story: "DIPO-512" },
    });
    expect(run('dipo approve DIPO-512 --note "tested by hand"')).toEqual({
      command: "gate.approve",
      args: { story: "DIPO-512", note: "tested by hand" },
    });
    expect(run("dipo reject DIPO-512 --note x")).toEqual({
      command: "gate.reject",
      args: { story: "DIPO-512", note: "x" },
    });
    expect(run("dipo update")).toEqual({ command: "daemon.update", args: {} });
    expect(run("dipo daemon resume-starts")).toEqual({
      command: "daemon.resumeStarts",
      args: {},
    });
  });

  it("binds an approve and a reject to the gate and the head its precheck read, and asks at read", () => {
    asked.length = 0;
    expect(card("dipo approve DIPO-512 --note ok")).toMatchObject({
      ok: true,
      consequence: "approves it",
      run: { command: "gate.approve", args: { gate: GATE, head: HEAD, note: "ok" } },
    });
    expect(card("dipo reject DIPO-512 --note redo")).toMatchObject({
      ok: true,
      run: { command: "gate.reject", args: { gate: GATE, head: HEAD, note: "redo" } },
    });
    expect(card("dipo update")).toMatchObject({
      ok: true,
      run: { command: "daemon.update", args: { office: "off_1" } },
    });
    expect(card("dipo daemon resume-starts")).toMatchObject({
      ok: true,
      run: { command: "daemon.resumeStarts", args: {} },
    });
    expect(asked).toEqual([
      'approve DIPO-512 {"note":"ok"}',
      'reject DIPO-512 {"note":"redo"}',
      "update",
      "resume-starts",
    ]);
  });

  it("refuses a card its command's precheck refuses, or one with no precheck to ask", () => {
    expect(card("dipo approve DIPO-116")).toMatchObject({
      ok: false,
      problems: [expect.stringContaining("waits for no maintainer")],
    });
    const refusing: CardFacts = {
      ...checks,
      prechecks: {
        ...(checks.prechecks as NonNullable<CardFacts["prechecks"]>),
        update: () => ({ ok: false, refusal: "not while anything runs: 1 story run" }),
        resumeStarts: () => ({ ok: false, refusal: "The office's starts are not paused." }),
      },
    };
    expect(card("dipo update", refusing)).toMatchObject({
      ok: false,
      problems: [expect.stringContaining("1 story run")],
    });
    expect(card("dipo daemon resume-starts", refusing)).toMatchObject({ ok: false });
    for (const line of ["dipo approve DIPO-512", "dipo reject DIPO-512 --note x", "dipo update"]) {
      expect(card(line, { story: facts.story })).toMatchObject({ ok: false });
    }
  });

  it("leaves test pass and test fail copy-only", () => {
    for (const line of ["dipo test pass DIPO-512", "dipo test fail DIPO-512 --note x"]) {
      expect(resolveLine(line, checks)).toBeNull();
      expect(card(line)).not.toHaveProperty("run");
    }
  });

  it("refuses the bypass forms: an extra flag, chaining, a quoted command, a wrapper and a variable", () => {
    for (const line of [
      "dipo approve DIPO-512 --force",
      "dipo approve DIPO-512 --note ok --yes",
      "dipo approve DIPO-512 DIPO-116",
      "dipo reject DIPO-512",
      "dipo reject DIPO-512 --note x --admin",
      "dipo update --yes",
      "dipo update --office x",
      "dipo daemon resume-starts --all",
      "dipo daemon stop",
    ]) {
      expect(resolveLine(line, checks)).toBeNull();
      expect(card(line)).not.toHaveProperty("run");
    }
    for (const line of [
      "dipo update; dipo daemon stop",
      "dipo approve DIPO-512 && dipo approve DIPO-116",
      "dipo daemon resume-starts | sh",
      'dipo approve DIPO-512 --note "x; dipo reject DIPO-512 --note y"',
      'dipo approve DIPO-512 --note "$(dipo update)"',
      "sh -c 'dipo update'",
      "env dipo update",
      "bash -c dipo update",
      "VAR=update; dipo $VAR",
      "dipo $CMD",
      "dipo update `dipo daemon stop`",
    ]) {
      const checked = card(line);
      expect(checked.ok).toBe(false);
      expect(checked).not.toHaveProperty("run");
    }
    // A quoted command with no shell character stays the note's text.
    expect(run('dipo approve DIPO-512 --note "dipo reject DIPO-512"')).toEqual({
      command: "gate.approve",
      args: { story: "DIPO-512", note: "dipo reject DIPO-512" },
    });
  });
});

describe("the steer, answer, park, ready, next, idea and note cards are held to their command's precheck (DIPO-605, 0026)", () => {
  const CARDS: [string, unknown][] = [
    ["steer", { kind: "steer", story: "DIPO-512", text: "Go on." }],
    ["answer", { kind: "answer", question: QUESTION, text: "Yes." }],
    ["park", { kind: "command", line: "dipo park DIPO-512 --note x", effect: "x" }],
    ["ready", { kind: "ready", stories: ["DIPO-116"] }],
    ["ready line", { kind: "command", line: "dipo ready DIPO-116", effect: "x" }],
    ["next confirm", { kind: "command", line: "dipo next confirm DIPO-116", effect: "x" }],
    ["next decline", { kind: "command", line: "dipo next decline DIPO-116", effect: "x" }],
    ["idea accept", { kind: "command", line: `dipo idea accept ${OPEN_ITEM}`, effect: "x" }],
    ["idea dismiss", { kind: "command", line: `dipo idea dismiss ${OPEN_ITEM}`, effect: "x" }],
    ["note dismiss", { kind: "command", line: `dipo note dismiss ${OPEN_ITEM}`, effect: "x" }],
  ];

  it("asks each card's precheck at read, with what its line or fields name, and sends the command it resolved", () => {
    asks.length = 0;
    for (const [, card] of CARDS) expect(checkCard(card, facts).ok).toBe(true);
    expect(asks).toEqual([
      "steer DIPO-512",
      `answer ${QUESTION}`,
      "park DIPO-512",
      "ready DIPO-116",
      "ready DIPO-116",
      "next confirm DIPO-116",
      "next decline DIPO-116",
      `idea accept ${OPEN_ITEM}`,
      `idea dismiss ${OPEN_ITEM}`,
      `note ${OPEN_ITEM}`,
    ]);
    expect(run("dipo park DIPO-512 --note x")).toEqual({
      command: "story.park",
      args: { story: "DIPO-512", note: "x" },
    });
  });

  it("takes the target and the words of a card from its precheck", () => {
    expect(checkCard(CARDS[1]?.[1], facts)).toMatchObject({
      ok: true,
      target: "DIPO-300",
      consequence: "answers it and resumes the story",
    });
    expect(checkCard(CARDS[3]?.[1], facts)).toMatchObject({
      ok: true,
      consequence: "goes through the Ready gate; the gate decides",
    });
  });

  it("still refuses what its old state checks refused, with the precheck's refusal in place of the card", () => {
    const refused: [unknown, string][] = [
      [{ kind: "steer", story: "DIPO-300", text: "x" }, "DIPO-300 is Parked, not running"],
      [{ kind: "steer", story: "DIPO-9", text: "x" }, "DIPO-9 is Done, not running"],
      [{ kind: "answer", question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0P02", text: "x" }, "is not open"],
      [{ kind: "ready", stories: ["DIPO-512"] }, "DIPO-512 is In Progress"],
      [{ kind: "command", line: "dipo park DIPO-9 --note x", effect: "x" }, "DIPO-9 is Done"],
      [{ kind: "command", line: "dipo ready DIPO-9", effect: "x" }, "DIPO-9 is Done"],
      [{ kind: "command", line: "dipo next confirm DIPO-512", effect: "x" }, "is not offered"],
      [{ kind: "command", line: "dipo next decline DIPO-512", effect: "x" }, "is not offered"],
      [
        { kind: "command", line: "dipo idea accept 0123456789abcde0", effect: "x" },
        "dismissed already",
      ],
      [
        { kind: "command", line: "dipo note dismiss 0123456789abcde0", effect: "x" },
        "is dismissed",
      ],
    ];
    for (const [card, words] of refused) {
      const read = checkCard(card, facts);
      expect(read.ok).toBe(false);
      expect(JSON.stringify(read)).toContain(words);
      expect(read).not.toHaveProperty("run");
    }
  });

  it("reads the state again when the Yes asks: a state change between the read and the Yes refuses it", () => {
    const state = { ...STORIES };
    const moving: CardFacts = {
      ...facts,
      prechecks: {
        ...(facts.prechecks as NonNullable<CardFacts["prechecks"]>),
        steer: (story) =>
          state[story] === "In Progress"
            ? { ok: true, target: story }
            : { ok: false, refusal: `${story} is ${state[story]}, not running` },
      },
    };
    const card = { kind: "steer", story: "DIPO-512", text: "x" };
    expect(checkCard(card, moving).ok).toBe(true);
    state["DIPO-512"] = "Done";
    expect(checkCard(card, moving)).toMatchObject({
      ok: false,
      problems: [expect.stringContaining("DIPO-512 is Done")],
    });
  });

  it("refuses a card whose precheck throws, and a card with no prechecks to ask, and sends no run", () => {
    const broken: CardFacts = {
      ...facts,
      prechecks: {
        ...OTHER_CHECKS,
        resume: () => ({ ok: true }),
        run: () => ({ ok: true }),
        steer: throwing,
        answer: throwing,
        park: throwing,
        ready: throwing,
        next: throwing,
        idea: throwing,
        note: throwing,
        drop: throwing,
        discard: throwing,
      },
    };
    for (const [, card] of CARDS) {
      for (const over of [broken, { story: facts.story }]) {
        const read = checkCard(card, over);
        expect(read.ok).toBe(false);
        expect(JSON.stringify(read)).toContain("could not check it first");
        expect(read).not.toHaveProperty("run");
      }
    }
  });

  it("holds a line to the story it names: not the card's effect, not a second command, not a quoted one", () => {
    asks.length = 0;
    expect(
      checkCard(
        { kind: "command", line: "dipo park DIPO-9 --note x", effect: "Parks DIPO-512." },
        facts,
      ),
    ).toMatchObject({ ok: false });
    expect(asks).toEqual(["park DIPO-9"]);
    for (const line of [
      "dipo park DIPO-512 --note x; dipo drop DIPO-512",
      "dipo park DIPO-512 --note x && dipo drop DIPO-512",
      "dipo park DIPO-512 --note x | dipo drop DIPO-512",
      'dipo park DIPO-512 --note "$(dipo drop DIPO-512)"',
      "dipo park DIPO-512 --note `dipo drop DIPO-512`",
      "dipo ready DIPO-116; dipo drop DIPO-116",
      "dipo next confirm DIPO-116 && dipo drop DIPO-116",
      `dipo note dismiss ${OPEN_ITEM}; dipo drop DIPO-116`,
    ]) {
      asks.length = 0;
      const read = checkCard({ kind: "command", line, effect: "x" }, facts);
      expect(read.ok).toBe(false);
      expect(read).not.toHaveProperty("run");
      expect(asks).toEqual([]);
    }
    // A quoted command inside the note is only the note's words: the line stays a park of DIPO-512.
    expect(run('dipo park DIPO-512 --note "then dipo drop DIPO-116"')).toEqual({
      command: "story.park",
      args: { story: "DIPO-512", note: "then dipo drop DIPO-116" },
    });
    // Another word after the table's form is not in the table: copy-only, never run.
    expect(run("dipo park DIPO-512 --note x --budget +10%")).toBeUndefined();
    expect(run("dipo next confirm DIPO-116 DIPO-512")).toBeUndefined();
  });

  it("keeps no state check of its own for these kinds", async () => {
    const source = await Bun.file(join(import.meta.dir, "../../src/run/chat-cards.ts")).text();
    for (const old of [
      'lifecycle !== "In Progress"',
      'lifecycle !== "Refined"',
      "facts.question(",
      "only a Refined story goes Ready",
    ]) {
      expect(source).not.toContain(old);
    }
  });
});
