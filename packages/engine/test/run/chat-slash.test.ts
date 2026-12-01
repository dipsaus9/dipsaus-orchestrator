// The chat's slash commands that the engine answers (DIPO-547): `chat.settings` (a thread's own
// model and effort, the office's `chat` block as the default), `chat.context` (the facts exactly
// as sent), `chat.compact`, `chat.threads` and `chat.resume`. On the planning world of chat.test.ts.

import { describe, expect, it } from "bun:test";

import { type ChatContext, type RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { OFFICE_DEFAULTS } from "../../src/config";
import { readPlanningRecord } from "../../src/records/planning-record";
import { openTestState } from "../commands/helpers";
import { pass, task } from "../stories/helpers";
import {
  commandContext,
  PLANNING_MODEL,
  planningWorld,
  type PlanningWorld,
  until,
} from "./planning-world";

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
const DESK: ChatContext = { room: "desk" };
const QUEUE: ChatContext = { room: "queue", item: "TASK-1" };

const chat = (w: PlanningWorld, text: string, context: ChatContext = DESK) =>
  w.sessions.chat(commandContext(w), { text, context });

const waiting = (w: PlanningWorld) =>
  until(() => {
    w.t.clock.advance(1_000);
    return viewOf(w)?.state === "waiting";
  });

const flag = (argv: readonly string[], name: string) => argv[argv.indexOf(name) + 1];

describe("/model and /effort (DIPO-547)", () => {
  it("store the thread's choice; the next model session uses it, and the office's chat block is the default", () =>
    withWorld(async (w) => {
      const thread = (await chat(w, "Plan the export")).result.thread as RunId;
      await waiting(w);
      expect(flag(w.plans[0]?.argv ?? [], "--model")).toBe(OFFICE_DEFAULTS.chat.model);
      expect(viewOf(w)?.defaults).toEqual(OFFICE_DEFAULTS.chat);
      expect(viewOf(w)?.chosen).toBeUndefined();
      // The models `/model` offers are the adapter's.
      expect(viewOf(w)?.models?.map((model) => model.value)).toEqual(["opus", "sonnet", "haiku"]);

      const set = w.sessions.settings(commandContext(w), { model: PLANNING_MODEL, effort: "low" });
      expect(set.result).toEqual({ thread, model: PLANNING_MODEL, effort: "low" });
      expect(viewOf(w)?.chosen).toEqual({ model: PLANNING_MODEL, effort: "low" });
      // The model session that waits keeps what it started with until the next message.
      expect(viewOf(w)?.model).toBe(OFFICE_DEFAULTS.chat.model);
      expect(w.plans).toHaveLength(1);

      await chat(w, "Go on");
      await until(() => {
        w.t.clock.advance(1_000);
        return w.plans.length === 2;
      });
      expect(flag(w.plans[1]?.argv ?? [], "--model")).toBe(PLANNING_MODEL);
      expect(flag(w.plans[1]?.argv ?? [], "--effort")).toBe("low");
      expect(JSON.stringify(w.plans[1]?.stdin)).toContain("Go on");
      await waiting(w);
      expect(viewOf(w)).toMatchObject({ session: thread, model: PLANNING_MODEL, effort: "low" });
    }));

  it("keep the model session when a setting is chosen again with the value it runs with", () =>
    withWorld(async (w) => {
      await chat(w, "Plan the export");
      await waiting(w);
      w.sessions.settings(commandContext(w), { model: OFFICE_DEFAULTS.chat.model });
      await chat(w, "Go on");
      await waiting(w);
      expect(w.plans).toHaveLength(1);
    }));

  it("are refused before a thread exists", () =>
    withWorld(async (w) => {
      expect(() => w.sessions.settings(commandContext(w), { model: "haiku" })).toThrow(
        "no open planning session",
      );
    }));
});

describe("/context (DIPO-547)", () => {
  it("returns the facts block of the last message that carried one, byte for byte as sent", () =>
    withWorld(async (w) => {
      pass(w.t, w.office, [task("TASK-1", { title: "Add the CSV export" })]);
      await chat(w, "Why is this not Ready?", QUEUE);
      await waiting(w);
      const first = (JSON.parse(w.plans[0]?.stdin[0] ?? "{}") as { message: { content: string } })
        .message.content;
      const { result } = { result: w.sessions.contextOf(w.office, {}) };
      expect(result.facts?.message).toBe("Why is this not Ready?");
      expect(result.facts?.block.startsWith('<context room="queue" item="TASK-1">')).toBe(true);
      expect(result.facts?.block.endsWith("</context>")).toBe(true);
      expect(first).toContain(result.facts?.block ?? "never");

      // A message from the same place sends no facts: the block stays the last one sent.
      await chat(w, "And now?", QUEUE);
      await waiting(w);
      expect(w.sessions.contextOf(w.office, {}).facts?.block).toBe(result.facts?.block);
      // A message from another place sends new ones.
      await chat(w, "Back to the desk", DESK);
      await waiting(w);
      const desk = w.sessions.contextOf(w.office, {}).facts;
      expect(desk?.block.startsWith('<context room="desk">')).toBe(true);
      expect(desk?.message).toBe("Back to the desk");
    }));

  it("names the model and the base copy, and has no facts for the chat room", () =>
    withWorld(async (w) => {
      await chat(w, "Hello", { room: "chat" });
      await waiting(w);
      const context = w.sessions.contextOf(w.office, {});
      expect(context.model).toBe(OFFICE_DEFAULTS.chat.model);
      expect(context.facts).toBeNull();
      expect(context.base).toBe("b".repeat(40));
      expect(context.limit).toBe(200_000);
    }));
});

describe("/compact (DIPO-547)", () => {
  it("ends the model session and starts a fresh one with the record's summary, keeping the thread", () =>
    withWorld(async (w) => {
      const thread = (await chat(w, "Plan the export")).result.thread as RunId;
      await waiting(w);
      await chat(w, "Look at the CLI");
      await waiting(w);
      const before = viewOf(w)?.run;
      const compacting = w.sessions.compact(commandContext(w));
      await until(() => {
        w.t.clock.advance(1_000);
        return w.plans.length === 2;
      });
      const done = await compacting;
      expect(done.result).toMatchObject({ thread, messages: 2 });
      expect(done.result.run).not.toBe(before);
      expect(JSON.stringify(w.plans[1]?.stdin)).toContain("This continues the planning session");
      await waiting(w);
      expect(viewOf(w)?.session).toBe(thread);
      const ended = readPlanningRecord(w.office, thread).filter((entry) => entry.kind === "ended");
      expect(ended.map((entry) => entry.text)).toEqual(["compact"]);
    }));

  it("is refused while an answer runs", () =>
    withWorld(async (w) => {
      await chat(w, "Plan the export");
      await waiting(w);
      w.holdAnswers = true;
      await chat(w, "Look at the CLI");
      expect(viewOf(w)?.state).toBe("working");
      await expect(w.sessions.compact(commandContext(w))).rejects.toThrow("interrupt it first");
    }));
});

describe("/clear and /resume (DIPO-547)", () => {
  it("lists the open threads, and resuming one continues it in a fresh model session", () =>
    withWorld(async (w) => {
      const first = (await chat(w, "First topic")).result.thread as RunId;
      await waiting(w);
      // `/clear` is a bare `/new`: the next message opens a thread, and the old one stays open.
      expect((await chat(w, "/new")).result.outcome).toBe("new");
      const second = (await chat(w, "Second topic")).result.thread as RunId;
      await until(() => {
        w.t.clock.advance(1_000);
        return viewOf(w)?.session === second && viewOf(w)?.state === "waiting";
      });
      const listed = w.sessions.threads(w.office).threads;
      expect(listed.map((thread) => thread.thread)).toEqual([second, first]);
      expect(listed.map((thread) => thread.current)).toEqual([true, false]);
      expect(listed.map((thread) => thread.title)).toEqual(["Second topic", "First topic"]);

      const resuming = w.sessions.resume(commandContext(w), { thread: first });
      await until(() => {
        w.t.clock.advance(1_000);
        return w.plans.length === 3;
      });
      expect((await resuming).result.thread).toBe(first);
      await waiting(w);
      expect(viewOf(w)?.session).toBe(first);
      // The resumed thread is the newest now.
      expect(w.sessions.threads(w.office).threads.map((thread) => thread.thread)).toEqual([
        first,
        second,
      ]);
      expect(w.sessions.threads(w.office).threads[0]?.current).toBe(true);
    }));

  it("refuses a thread that is not open", () =>
    withWorld(async (w) => {
      await chat(w, "First topic");
      await waiting(w);
      await expect(
        w.sessions.resume(commandContext(w), {
          thread: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P99" as RunId,
        }),
      ).rejects.toThrow("no open thread");
    }));
});
