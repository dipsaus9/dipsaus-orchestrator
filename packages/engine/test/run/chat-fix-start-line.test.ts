// The thread's next `[dipo]` line names why a confirmed fix was not started (0026, DIPO-598): the
// refusal is kept in the thread's record as a `fix-start` entry and carried by the next message,
// once. On the planning world of chat-card-decline.test.ts.

import { describe, expect, it } from "bun:test";

import { type ChatContext, RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { addPlanningEntry } from "../../src/records/planning-record";
import { openTestState } from "../commands/helpers";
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

const chat = async (w: PlanningWorld, text: string) => {
  const outcome = await w.sessions.chat(commandContext(w), { text, context: DESK });
  await w.sessions.settled(officeOf(w));
  return outcome;
};

const waiting = (w: PlanningWorld) =>
  until(() => {
    w.t.clock.advance(1_000);
    return w.sessions.view(officeOf(w))?.state === "waiting";
  });

const written = (w: PlanningWorld): string[] =>
  w.sent.flatMap((ops) => {
    const text = ops.flatMap((op) => ("write" in op ? [op.write] : [])).join("");
    return text === ""
      ? []
      : [(JSON.parse(text) as { message: { content: string } }).message.content];
  });

describe("the line of a fix that was not started (0026)", () => {
  it("names why in the thread's next message, once", () =>
    withWorld(async (w) => {
      const thread = (await chat(w, "The probe reads past its file.")).result.thread as RunId;
      await waiting(w);
      w.office.immediate(() =>
        addPlanningEntry(w.office, thread, {
          kind: "fix-start",
          subject: "DIPO-12",
          text: "work.run skipped it: pickupCheckFailed",
          at: w.t.clock.now(),
        }),
      );
      await chat(w, "Did it start?");
      await waiting(w);
      const lines = written(w).filter((m) => m.includes("did not start it"));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("[dipo] The fix DIPO-12 you proposed was filed Ready");
      expect(lines[0]).toContain("work.run skipped it: pickupCheckFailed");
      expect(lines[0]).toContain("dipo run DIPO-12");
      await chat(w, "And now?");
      await waiting(w);
      expect(written(w).filter((m) => m.includes("did not start it"))).toHaveLength(1);
    }));
});
