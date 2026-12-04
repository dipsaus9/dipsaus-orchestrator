// `chat.cardDecline` (DIPO-579, 0024): the maintainer's No on a card is kept in the thread's record
// with its kind and target, and the thread's next message carries one line that names it, once. On
// the planning world of chat.test.ts.

import { describe, expect, it } from "bun:test";

import { type ChatContext, RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import {
  pendingDeclines,
  planningRecordText,
  readPlanningRecord,
  type PlanningEntry,
} from "../../src/records/planning-record";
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

const chat = async (w: PlanningWorld, text: string, thread?: RunId) => {
  const outcome = await w.sessions.chat(commandContext(w), {
    text,
    context: DESK,
    ...(thread === undefined ? {} : { thread }),
  });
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

const decline = (w: PlanningWorld, args: { card: number; thread?: RunId }) =>
  w.sessions.cardDecline(commandContext(w), {
    card: args.card,
    kind: "steer",
    target: "DIPO-512",
    ...(args.thread === undefined ? {} : { thread: args.thread }),
  });

describe("chat.cardDecline (DIPO-579)", () => {
  it("keeps the decline with its kind and target once, and refuses an unknown thread", () =>
    withWorld(async (w) => {
      const thread = (await chat(w, "Why does DIPO-512 loop?")).result.thread as RunId;
      await waiting(w);
      const first = decline(w, { card: 1 });
      expect(first.result).toEqual({ thread, card: 1 });
      expect(first.changed).toBe(true);
      expect(decline(w, { card: 1 }).changed).toBe(false);
      const kept = readPlanningRecord(w.office, thread).filter((e) => e.kind === "declined");
      expect(kept.map((e) => [e.proposal, e.subject, e.text])).toEqual([[1, "steer", "DIPO-512"]]);
      expect(() =>
        decline(w, { card: 1, thread: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P99" as RunId }),
      ).toThrow();
    }));

  it("is carried by the next message once, also when the place did not change", () =>
    withWorld(async (w) => {
      const thread = (await chat(w, "Why does DIPO-512 loop?")).result.thread as RunId;
      await waiting(w);
      decline(w, { card: 2 });
      await chat(w, "No, steer it differently");
      await waiting(w);
      const lines = written(w).filter((m) => m.includes("declined card 2"));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("steer: DIPO-512");
      expect(lines[0]).not.toContain("<context>");
      await chat(w, "And now?");
      await waiting(w);
      expect(written(w).filter((m) => m.includes("declined card 2"))).toHaveLength(1);
      // The record keeps it after the messages.
      expect(readPlanningRecord(w.office, thread).some((e) => e.kind === "declined")).toBe(true);
    }));

  it("is not carried by a message of another thread", () =>
    withWorld(async (w) => {
      const first = (await chat(w, "Why does DIPO-512 loop?")).result.thread as RunId;
      await waiting(w);
      decline(w, { card: 2 });
      const other = (await chat(w, "/new Another topic")).result.thread as RunId;
      expect(other).not.toBe(first);
      await until(() => {
        w.t.clock.advance(1_000);
        return w.sessions.view(officeOf(w))?.session === other;
      });
      await waiting(w);
      await chat(w, "A message of the other thread", other);
      await waiting(w);
      const sent = [...written(w), ...w.plans.flatMap((plan) => plan.stdin)];
      expect(sent.some((text) => text.includes("A message of the other thread"))).toBe(true);
      expect(sent.some((text) => text.includes("declined card"))).toBe(false);
    }));
});

const entry = (seq: number, kind: PlanningEntry["kind"], text: string, extra = {}) =>
  ({
    seq,
    kind,
    run: null,
    subject: null,
    proposal: null,
    outputOffset: null,
    text,
    at: 1_000 * seq,
    ...extra,
  }) as PlanningEntry;

describe("the decline in the record (DIPO-579)", () => {
  const record = [
    entry(1, "goal", "goal"),
    entry(2, "started", "start"),
    entry(3, "message", "first"),
    entry(4, "answer", "an answer"),
    entry(5, "declined", "DIPO-512", { subject: "steer", proposal: 3 }),
    entry(6, "started", "idle"),
    entry(7, "message", "second"),
  ];

  it("is pending until a message follows it, and a handover says it before the unread message", () => {
    expect(pendingDeclines(record.slice(0, 5)).map((d) => d.n)).toEqual([3]);
    expect(pendingDeclines(record)).toEqual([]);
    const text = planningRecordText(record);
    expect(text).toContain("declined card 3 (steer: DIPO-512)");
    expect(text.indexOf("declined card 3")).toBeLessThan(text.indexOf("second"));
  });

  it("is not repeated by a handover once a model session read a message after it", () => {
    const later = [...record, entry(8, "answer", "ok"), entry(9, "message", "third")];
    expect(planningRecordText(later)).not.toContain("declined card 3");
  });
});
