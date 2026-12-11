// A planning session goes on by itself once the maintainer's decisions have landed (DIPO-622, 0022):
// the `[dipo]` lines and the filing note go to the session as its next turn, with no maintainer
// message, once every proposal and question of its last answer is decided and every filing landed;
// a turn that showed a card waits; one counter of turns dipo sends by itself, reset by the
// maintainer's input, stops a chain at `AUTO_TURNS_MAX`.

import { appendFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { OfficeId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { FILE_KIND } from "../../src/backlog/lane";
import { addPlanningEntry } from "../../src/records/planning-record";
import { AUTO_TURNS_MAX } from "../../src/run/planning-proposals";
import type { PlanningLane } from "../../src/story-store/planning";
import { openTestState } from "../commands/helpers";
import {
  blocksOf,
  commandContext,
  exitLine,
  planningWorld,
  type PlanningWorld,
  until,
} from "./planning-world";

const ADD = {
  kind: "memory",
  action: "add",
  text: "The code wins.",
  why: "Decided today.",
} as const;
const ADD_TWO = { ...ADD, text: "Tests stay fast." } as const;
const QUESTION = {
  header: "Scope",
  question: "Should the export cover archived stories?",
  purpose: "It decides whether the CSV needs a status column.",
  options: [
    { label: "No", description: "Only active stories.", recommended: true },
    { label: "Yes", description: "Archived stories too." },
  ],
};
const ASK = `\`\`\`dipo-questions\n${JSON.stringify({ questions: [QUESTION] })}\n\`\`\``;
const INVALID = { kind: "memory", action: "add", why: "no text" };
const FILES = new Map<string, string | undefined>([[".dipo/memory.md", ""]]);

type Outcome = "applied" | "waiting" | "closed";

/** A lane that journals memory changes, whose outcome the test sets. */
function fakeLane(state: { outcome: Outcome }): PlanningLane {
  let ops = 0;
  return {
    changeMemory: async () => ({ opId: (ops += 1) }),
    outcomeOf: () => ({ outcome: state.outcome, notice: state.outcome === "closed" ? "no" : null }),
    flush: async () => null,
    filingsOf: () => [],
  } as unknown as PlanningLane;
}

const withWorld = (
  state: { outcome: Outcome },
  fn: (w: PlanningWorld, officeId: OfficeId) => Promise<void>,
  options: { contextTokens?: number } = {},
) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const w = planningWorld(t, dir, {
        lane: () => fakeLane(state),
        roleFiles: () => FILES,
        ...options,
      });
      await fn(w, OfficeId.parse(w.office.officeId));
    } finally {
      t.state.close();
    }
  });

/** The texts the session got on stdin after its start, in order. */
const messagesOf = (w: PlanningWorld): string[] =>
  w.sent.flatMap((ops) =>
    ops.flatMap((op) =>
      "write" in op && typeof op.write === "string"
        ? [(JSON.parse(op.write) as { message: { content: string } }).message.content]
        : [],
    ),
  );

const viewOf = (w: PlanningWorld) => w.sessions.view(OfficeId.parse(w.office.officeId));

/** Advances the clock until the session waits with `turns` answers ended. */
const settled = (w: PlanningWorld, turns: number) =>
  until(() => {
    w.t.clock.advance(1_000);
    const view = viewOf(w);
    return view?.state === "waiting" && view.turns >= turns;
  });

const begin = async (w: PlanningWorld) => {
  await w.sessions.start(commandContext(w), { kind: "plan", goal: "Remember" });
  await settled(w, 1);
};

/** Waits until `done` holds, moving the clock on so that the scripted answers end. */
const ticking = (w: PlanningWorld, done: () => boolean) =>
  until(() => {
    w.t.clock.advance(1_000);
    return done();
  });

/** Gives the engine's pending work a moment to send, when it would. */
const quiet = () => Bun.sleep(30);

/** Runs the refusal chain to its cap: every delivery of a refusal counts, none resets. */
const toCap = async (w: PlanningWorld, first: string) => {
  w.answerText = (n) => (n === 1 ? first : blocksOf(INVALID));
  await w.sessions.start(commandContext(w), { kind: "plan", goal: "Remember" });
  for (let i = 1; i <= AUTO_TURNS_MAX; i++) {
    await ticking(w, () => messagesOf(w).length >= i);
    await settled(w, i + 1);
  }
  await quiet();
  expect(messagesOf(w)).toHaveLength(AUTO_TURNS_MAX);
  expect(viewOf(w)?.waitsFor).toBe("maintainer");
};

describe("an automatic planning turn (DIPO-622)", () => {
  it("sends the confirm line by itself once the filing landed, as no maintainer message", () => {
    const state = { outcome: "waiting" as Outcome };
    return withWorld(state, async (w, office) => {
      w.answerText = (n) => (n === 1 ? blocksOf(ADD) : "Next step.");
      await begin(w);
      const before = viewOf(w)?.messages?.length;
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      await quiet();
      // The filing has not landed: nothing goes, and the chat says what it waits for.
      expect(messagesOf(w)).toEqual([]);
      expect(viewOf(w)?.waitsFor).toBe("filing");
      state.outcome = "applied";
      w.sessions.refreshFilings(office);
      await until(() => messagesOf(w).length === 1);
      expect(messagesOf(w)[0]).toContain("[dipo] The maintainer confirmed proposal 1");
      await settled(w, 2);
      expect(viewOf(w)?.messages?.length).toBe(before);
      expect(viewOf(w)?.waitsFor).toBeUndefined();
    });
  });

  it("waits for the filed story's backlog PR to merge, shows it on the base, and sends the filing note (DIPO-622)", () => {
    const filing = {
      kind: FILE_KIND,
      merged: false,
      outcome: "applied",
      notice: null,
      target: {
        title: "Export",
        type: "feature",
        milestone: "m-1",
        tier: "M",
        description: "Story.",
        criteria: ["c"],
        references: [],
        dependencies: [],
      },
    };
    return withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const lane = {
          ...fakeLane({ outcome: "applied" }),
          filingsOf: () => [filing],
        } as unknown as PlanningLane;
        const w = planningWorld(t, dir, { lane: () => lane, roleFiles: () => FILES });
        const office = OfficeId.parse(w.office.officeId);
        w.answerText = (n) => (n === 1 ? blocksOf(ADD) : "Next step.");
        const { run } = (await w.sessions.start(commandContext(w), { kind: "plan", goal: "G" }))
          .result;
        await settled(w, 1);
        w.office.immediate(() =>
          addPlanningEntry(w.office, run, {
            kind: "story",
            run,
            subject: "DIPO-9",
            proposal: 1,
            text: "filed",
            at: w.t.clock.now(),
          }),
        );
        await w.sessions.confirm(commandContext(w), { proposal: 1 });
        await quiet();
        expect(messagesOf(w)).toEqual([]);
        expect(viewOf(w)?.waitsFor).toBe("filing");
        expect(viewOf(w)?.proposals?.[0]?.onBase).toBeUndefined();
        filing.merged = true;
        w.sessions.refreshFilings(office);
        await until(() => messagesOf(w).length === 1);
        expect(messagesOf(w)[0]).toContain("DIPO-9");
        expect(messagesOf(w)[0]).toContain("merged");
        expect(viewOf(w)?.proposals?.[0]?.onBase).toBe(true);
      } finally {
        t.state.close();
      }
    });
  });

  it("counts a failed filing, and a memory confirm with no story, as landed", async () => {
    for (const outcome of ["closed", "applied"] as const) {
      await withWorld({ outcome }, async (w) => {
        w.answerText = (n) => (n === 1 ? blocksOf(ADD) : "Next step.");
        await begin(w);
        await w.sessions.confirm(commandContext(w), { proposal: 1 });
        await until(() => messagesOf(w).length === 1);
        expect(messagesOf(w)[0]).toContain(
          outcome === "closed" ? "could not be filed" : "the memory change (add)",
        );
      });
    }
  });

  it("waits while a proposal still waits, and goes once the last is decided", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      w.answerText = (n) => (n === 1 ? blocksOf(ADD, ADD_TWO) : "Next step.");
      await begin(w);
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      await quiet();
      expect(messagesOf(w)).toEqual([]);
      expect(viewOf(w)?.waitsFor).toBe("maintainer");
      await w.sessions.decline(commandContext(w), { proposal: 2 });
      await until(() => messagesOf(w).length === 1);
      expect(messagesOf(w)[0]).toContain("confirmed proposal 1");
      expect(messagesOf(w)[0]).toContain("declined proposal 2");
    }));

  it("never goes on by itself after a turn that showed a card", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      const card = {
        kind: "command",
        line: "dipo drop DIPO-116",
        effect: "Archives it.",
      };
      w.answerText = (n) =>
        n === 1 ? `${blocksOf(ADD)}\n\n\`\`\`dipo-card\n${JSON.stringify(card)}\n\`\`\`` : "Next.";
      await begin(w);
      expect(viewOf(w)?.cards).toHaveLength(1);
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      await quiet();
      expect(messagesOf(w)).toEqual([]);
      expect(viewOf(w)?.waitsFor).toBe("maintainer");
      // The maintainer's next message carries the line.
      await w.sessions.message(commandContext(w), { text: "Go on." });
      expect(messagesOf(w)[0]).toContain("confirmed proposal 1");
      expect(messagesOf(w)[0]).toContain("Go on.");
    }));

  it("counts every automatic turn in one chain and stops it at the cap, until the maintainer's input", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      // The first answer proposes; every later one is refused: the confirm's turn and the refusals
      // are one chain.
      w.answerText = (n) => (n === 1 ? blocksOf(ADD) : blocksOf(INVALID));
      await begin(w);
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      for (let i = 1; i <= AUTO_TURNS_MAX; i++) {
        await ticking(w, () => messagesOf(w).length >= i);
        await settled(w, i + 1);
      }
      await quiet();
      expect(messagesOf(w)).toHaveLength(AUTO_TURNS_MAX);
      expect(messagesOf(w)[0]).toContain("confirmed proposal 1");
      expect(messagesOf(w)[1]).toContain("refused a proposal block");
      expect(viewOf(w)?.waitsFor).toBe("maintainer");
      // A message of the maintainer starts the count again and carries the refusal that waited.
      w.answerText = () => "Understood.";
      await w.sessions.message(commandContext(w), { text: "Use text." });
      expect(messagesOf(w).at(-1)).toContain("refused a proposal block");
      expect(messagesOf(w).at(-1)).toContain("Use text.");
    }));

  it("starts the count again at a confirm, so the held refusal goes by itself", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      w.answerText = (n) => (n === 1 ? blocksOf(ADD, INVALID) : blocksOf(INVALID));
      await w.sessions.start(commandContext(w), { kind: "plan", goal: "Remember" });
      for (let i = 1; i <= AUTO_TURNS_MAX; i++) {
        await ticking(w, () => messagesOf(w).length >= i);
        await settled(w, i + 1);
      }
      await quiet();
      expect(messagesOf(w)).toHaveLength(AUTO_TURNS_MAX);
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      await ticking(w, () => messagesOf(w).length >= AUTO_TURNS_MAX + 1);
      expect(messagesOf(w)[AUTO_TURNS_MAX]).toContain("confirmed proposal 1");
    }));

  it("waits for a working session, and sends at the end of its answer", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      w.answerText = (n) => (n === 1 ? blocksOf(ADD) : "Next step.");
      await begin(w);
      w.holdAnswers = true;
      await w.sessions.message(commandContext(w), { text: "Think." });
      expect(viewOf(w)?.state).toBe("working");
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      await quiet();
      expect(messagesOf(w)).toEqual(["Think."]);
      w.holdAnswers = false;
      w.release();
      await ticking(w, () => messagesOf(w).length === 2);
      expect(messagesOf(w)[1]).toContain("confirmed proposal 1");
    }));

  it("starts no turn once the session ended, though its filing lands later", () => {
    const state = { outcome: "waiting" as Outcome };
    return withWorld(state, async (w, office) => {
      w.answerText = (n) => (n === 1 ? blocksOf(ADD) : "Next step.");
      await begin(w);
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      await w.sessions.end(commandContext(w));
      state.outcome = "applied";
      w.sessions.refreshFilings(office);
      await quiet();
      expect(messagesOf(w)).toEqual([]);
      expect(w.plans).toHaveLength(1);
    });
  });

  it("starts no turn when its model session exited", () => {
    const state = { outcome: "waiting" as Outcome };
    return withWorld(state, async (w, office) => {
      w.answerText = (n) => (n === 1 ? blocksOf(ADD) : "Next step.");
      await begin(w);
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      appendFileSync(w.eventFile, exitLine(0));
      await ticking(w, () => viewOf(w)?.state !== "waiting");
      state.outcome = "applied";
      w.sessions.refreshFilings(office);
      await quiet();
      expect(messagesOf(w)).toEqual([]);
      expect(w.plans).toHaveLength(1);
    });
  });

  it("starts the count again at a decline, and a delivery alone does not", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      await toCap(w, blocksOf(ADD, INVALID));
      await w.sessions.decline(commandContext(w), { proposal: 1 });
      await ticking(w, () => messagesOf(w).length > AUTO_TURNS_MAX);
    }));

  it("starts the count again at a card's No, and a delivery alone does not", () =>
    withWorld({ outcome: "applied" }, async (w, office) => {
      await toCap(w, blocksOf(INVALID));
      // A neutral trigger changes nothing at the cap.
      w.sessions.refreshFilings(office);
      await quiet();
      expect(messagesOf(w)).toHaveLength(AUTO_TURNS_MAX);
      w.sessions.cardDecline(commandContext(w), { card: 1, kind: "steer", target: "DIPO-512" });
      w.sessions.refreshFilings(office);
      await ticking(w, () => messagesOf(w).length > AUTO_TURNS_MAX);
    }));

  it("starts the count again at an edit of a proposal of an earlier turn", () =>
    withWorld({ outcome: "applied" }, async (w, office) => {
      w.answerText = (n) => (n === 1 ? blocksOf(ADD) : blocksOf(INVALID));
      await begin(w);
      // The maintainer's message starts a chain of refusals that reaches the cap.
      await w.sessions.message(commandContext(w), { text: "Go on." });
      for (let i = 1; i <= AUTO_TURNS_MAX; i++) {
        await ticking(w, () => messagesOf(w).length >= i + 1);
        await settled(w, i + 2);
      }
      await quiet();
      expect(messagesOf(w)).toHaveLength(AUTO_TURNS_MAX + 1);
      w.sessions.refreshFilings(office);
      await quiet();
      expect(messagesOf(w)).toHaveLength(AUTO_TURNS_MAX + 1);
      await w.sessions.edit(commandContext(w), { proposal: 1, edited: ADD_TWO });
      w.sessions.refreshFilings(office);
      await ticking(w, () => messagesOf(w).length > AUTO_TURNS_MAX + 1);
      expect(messagesOf(w).at(AUTO_TURNS_MAX + 1)).toContain("refused a proposal block");
    }));

  it("holds the turn while a question waits", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      w.answerText = (n) => (n === 1 ? `${blocksOf(ADD)}\n\n${ASK}` : "Next.");
      await begin(w);
      await w.sessions.confirm(commandContext(w), { proposal: 1 });
      await quiet();
      expect(messagesOf(w)).toEqual([]);
      expect(viewOf(w)?.waitsFor).toBe("maintainer");
    }));

  it("starts the count again at an answer to questions", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      await toCap(w, `${blocksOf(INVALID)}\n\n${ASK}`);
      const view = viewOf(w);
      await w.sessions.answer(commandContext(w), {
        thread: (view?.session ?? view?.run) as never,
        block: view?.questions?.[0]?.id ?? "",
        answers: [{ option: 0 }],
      });
      // The answer is the maintainer's turn; the refusal that follows it goes by itself again.
      await ticking(w, () => messagesOf(w).length >= AUTO_TURNS_MAX + 2);
    }));

  it("starts the count again at a message, with a delivery that follows", () =>
    withWorld({ outcome: "applied" }, async (w) => {
      await toCap(w, blocksOf(INVALID));
      await w.sessions.message(commandContext(w), { text: "x" });
      expect(messagesOf(w).length).toBeGreaterThan(AUTO_TURNS_MAX);
    }));

  it("goes to the fresh model session after a hand over, and never stops the open one as switched", () => {
    const LIMIT = 100_000;
    return withWorld(
      { outcome: "applied" },
      async (w) => {
        w.answerUsage = (n) =>
          n === 2
            ? { input: 10, output: 100, cacheCreate: 1_000, cacheRead: LIMIT - 1_110 }
            : undefined;
        w.answerText = (n) => (n === 1 ? blocksOf(ADD) : `Answer ${n}.`);
        await begin(w);
        w.holdAnswers = true;
        await w.sessions.message(commandContext(w), { text: "Think." });
        await w.sessions.confirm(commandContext(w), { proposal: 1 });
        w.holdAnswers = false;
        w.release();
        await until(() => {
          w.t.clock.advance(1_000);
          return w.plans.length === 2;
        });
        await ticking(w, () => messagesOf(w).some((text) => text.includes("confirmed proposal 1")));
        const ended = w.office.all<{ text: string }>(
          "select text from planning_records where office_id = $office_id and kind = 'ended'",
        );
        expect(ended.map((row) => row.text)).toEqual(["context-full"]);
      },
      { contextTokens: LIMIT },
    );
  });
});
