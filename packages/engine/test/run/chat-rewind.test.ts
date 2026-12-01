// `chat.rewind` (DIPO-549, chat-cli, 0024): a thread goes back to before one of the maintainer's
// messages and continues in a fresh model session from what is left; the later messages and answers
// stay in the record as rewound, and what the maintainer confirmed stays done. On the planning world
// of chat.test.ts.

import { describe, expect, it } from "bun:test";

import { type ChatContext, RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { readPlanningRecord, rewoundSeqs } from "../../src/records/planning-record";
import { openTestState } from "../commands/helpers";
import { entriesAfter } from "../stories/helpers";
import { commandContext, planningWorld, type PlanningWorld, until } from "./planning-world";

const DESK: ChatContext = { room: "desk" };

const withWorld = (fn: (w: PlanningWorld) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(planningWorld(t, dir));
    } finally {
      t.state.close();
    }
  });

const officeOf = (w: PlanningWorld) => w.office.officeId as never;
const viewOf = (w: PlanningWorld) => w.sessions.view(officeOf(w));

const chat = async (w: PlanningWorld, text: string) => {
  const outcome = await w.sessions.chat(commandContext(w), { text, context: DESK });
  // The reply comes once the message is held (DIPO-558): wait for what it sets going.
  await w.sessions.settled(officeOf(w));
  return outcome;
};

const waiting = (w: PlanningWorld) =>
  until(() => {
    w.t.clock.advance(1_000);
    return viewOf(w)?.state === "waiting";
  });

const rewind = (w: PlanningWorld, message: number, thread?: RunId) =>
  w.sessions.rewind(commandContext(w), {
    message,
    ...(thread === undefined ? {} : { thread }),
  });

/** A thread of three messages, a choice and a filed story confirmed after the second. */
async function threeMessages(w: PlanningWorld) {
  const thread = (await chat(w, "Why does DIPO-15 wait?")).result.thread as RunId;
  await waiting(w);
  await chat(w, "Can we fix 116 already?");
  await waiting(w);
  w.sessions.record(officeOf(w), {
    kind: "choice",
    subject: "Which story first?",
    text: "DIPO-116 first",
  });
  w.sessions.record(officeOf(w), {
    kind: "story",
    subject: "DIPO-116",
    text: "filed",
  });
  w.t.clock.advance(1_000);
  await chat(w, "How about now?");
  await waiting(w);
  const messages = readPlanningRecord(w.office, thread).filter((entry) => entry.kind === "message");
  return { thread, messages };
}

describe("chat.rewind (DIPO-549)", () => {
  it("ends the model session and continues the thread in a fresh one from before the message, with the later answers kept as rewound", () =>
    withWorld(async (w) => {
      const { thread, messages } = await threeMessages(w);
      const second = messages.find((entry) => entry.text === "Can we fix 116 already?");
      expect(second).toBeDefined();
      const before = readPlanningRecord(w.office, thread);

      const done = await rewind(w, second!.seq);
      expect(done.result).toEqual({ thread, text: "Can we fix 116 already?" });
      await until(() => {
        w.t.clock.advance(1_000);
        return viewOf(w) === null;
      });
      const ended = entriesAfter(w.office)
        .filter((entry) => entry.type === "planning.ended")
        .map((entry) => (entry.delta as { reason: string }).reason);
      expect(ended).toEqual(["rewound"]);

      // The record keeps every message and answer; the ones from the picked message on are rewound.
      const record = readPlanningRecord(w.office, thread);
      expect(record.slice(0, before.length).map((entry) => entry.text)).toEqual(
        before.map((entry) => entry.text),
      );
      const rewound = rewoundSeqs(record);
      const gone = record.filter((entry) => rewound.has(entry.seq));
      expect(gone.map((entry) => [entry.kind, entry.text])).toEqual([
        ["message", "Can we fix 116 already?"],
        ["message", "How about now?"],
        ["answer", expect.any(String)],
      ]);
      const history = w.sessions.history(w.office, 100);
      expect(history.map((entry) => [entry.text, entry.rewound])).toEqual([
        ["How about now?", true],
        ["Can we fix 116 already?", true],
        ["Why does DIPO-15 wait?", false],
      ]);

      // The next message continues the same thread in a fresh model session from what is left.
      expect((await chat(w, "Can we fix 116 and 117 already?")).result.thread).toBe(thread);
      expect(w.plans).toHaveLength(2);
      const fresh = JSON.stringify(w.plans[1]?.stdin);
      expect(fresh).toContain("Can we fix 116 and 117 already?");
      expect(fresh).not.toContain("How about now?");
      expect(fresh).not.toContain("Answer 3.");
      expect(fresh).not.toContain("Answer 2.");
    }));

  it("leaves what the maintainer confirmed after the message done: decisions and filed stories stay and reach the fresh session", () =>
    withWorld(async (w) => {
      const { thread, messages } = await threeMessages(w);
      await rewind(w, messages[1]!.seq);
      await gone(w);
      const record = readPlanningRecord(w.office, thread);
      const kept = record.filter((entry) => entry.kind === "choice" || entry.kind === "story");
      expect(kept.map((entry) => [entry.kind, entry.subject, entry.text])).toEqual([
        ["choice", "Which story first?", "DIPO-116 first"],
        ["story", "DIPO-116", "filed"],
      ]);
      expect(rewoundSeqs(record).size).toBeGreaterThan(0);
      for (const entry of kept) expect(rewoundSeqs(record).has(entry.seq)).toBe(false);

      await chat(w, "Go on.");
      const fresh = JSON.stringify(w.plans[1]?.stdin);
      expect(fresh).toContain("DIPO-116 first");
      expect(fresh).toContain("DIPO-116");
    }));

  it("refuses the message that opened the thread, an unknown one and one already gone, and an answer in progress", () =>
    withWorld(async (w) => {
      const { thread, messages } = await threeMessages(w);
      const goal = readPlanningRecord(w.office, thread)[0]!;
      const refused = async (message: number) =>
        (await rewind(w, message).catch((error: { error: { code: string } }) => error.error)) as {
          code: string;
        };
      expect((await refused(goal.seq)).code).toBe("chat.messageUnknown");
      expect((await refused(9_999)).code).toBe("chat.messageUnknown");

      w.holdAnswers = true;
      await chat(w, "One more.");
      expect(viewOf(w)?.state).toBe("working");
      expect((await refused(messages[1]!.seq)).code).toBe("chat.answering");
      w.holdAnswers = false;

      expect(
        (
          (await w.sessions
            .rewind(commandContext(w), {
              thread: RunId.parse("run_01J9ZK5Q8W3V4X6Y7Z8A9B0P99"),
              message: 1,
            })
            .catch((error: { error: { code: string } }) => error.error)) as { code: string }
        ).code,
      ).toBe("chat.threadUnknown");
    }));
});

/** The model session ended and its box is gone. */
const gone = (w: PlanningWorld) =>
  until(() => {
    w.t.clock.advance(1_000);
    return viewOf(w) === null;
  });
