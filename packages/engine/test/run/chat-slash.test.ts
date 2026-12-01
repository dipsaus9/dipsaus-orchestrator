// The chat's slash commands that reach the engine (DIPO-547, chat-cli, 0024): `chat.settings`
// (a thread's own model and effort), `chat.compact`, `chat.resume`, `chat.threads`, and what the
// view carries for `/context`. On the planning world of chat.test.ts.

import { describe, expect, it } from "bun:test";

import { type ChatContext, type RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { OFFICE_DEFAULTS } from "../../src/config";
import { readPlanningRecord, threadSettings } from "../../src/records/planning-record";
import { openTestState } from "../commands/helpers";
import { entriesAfter } from "../stories/helpers";
import {
  BASE_COMMIT,
  commandContext,
  planningWorld,
  type PlanningWorld,
  ROSTER_FILES,
  until,
} from "./planning-world";

const withWorld = (fn: (w: PlanningWorld) => Promise<void>) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(planningWorld(t, dir, { roleFiles: () => ROSTER_FILES }));
    } finally {
      t.state.close();
    }
  });

const DESK: ChatContext = { room: "desk" };
const officeOf = (w: PlanningWorld) => w.office.officeId as never;
const viewOf = (w: PlanningWorld) => w.sessions.view(officeOf(w));
const chat = async (
  w: PlanningWorld,
  text: string,
  context: ChatContext = DESK,
  thread?: RunId,
) => {
  const outcome = await w.sessions.chat(commandContext(w), {
    text,
    context,
    ...(thread === undefined ? {} : { thread }),
  });
  // The reply comes once the message is held (DIPO-558): wait for what it sets going.
  await w.sessions.settled(officeOf(w));
  return outcome;
};
const waiting = (w: PlanningWorld) =>
  until(() => {
    w.t.clock.advance(1_000);
    return viewOf(w)?.state === "waiting";
  });
const gone = (w: PlanningWorld) =>
  until(() => {
    w.t.clock.advance(1_000);
    return viewOf(w) === null;
  });
/** The thread `thread` has a model session that waits: its stop and fresh start are awaited. */
const freshOn = (
  w: PlanningWorld,
  thread: RunId,
  run?: (view: NonNullable<ReturnType<typeof viewOf>>) => boolean,
) =>
  until(() => {
    w.t.clock.advance(1_000);
    const view = viewOf(w);
    return view?.session === thread && view.state === "waiting" && (run?.(view) ?? true);
  });
/** The error code a synchronous command throws, or `none`. */
const code = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return (error as { error: { code: string } }).error.code;
  }
  return "none";
};
const settings = (w: PlanningWorld, args: { model?: string | null; effort?: string | null }) =>
  w.sessions.settings(commandContext(w), args);
const argvOf = (w: PlanningWorld, n: number) => w.plans[n]?.argv ?? [];
const flag = (argv: readonly string[], name: string) => argv[argv.indexOf(name) + 1];
const firstMessage = (w: PlanningWorld, n: number) =>
  (JSON.parse(w.plans[n]?.stdin[0] ?? "{}") as { message: { content: string } }).message.content;
const endReasons = (w: PlanningWorld) =>
  entriesAfter(w.office)
    .filter((entry) => entry.type === "planning.ended")
    .map((entry) => (entry.delta as { reason: string }).reason);

describe("chat.settings (DIPO-547)", () => {
  it("stores the thread's own model and effort; the thread's next answer starts a fresh model session that uses them", () =>
    withWorld(async (w) => {
      w.config = { ...OFFICE_DEFAULTS, chat: { model: "opus", effort: "high" } };
      const thread = (await chat(w, "Why does DIPO-15 wait?")).result.thread as RunId;
      await waiting(w);
      expect(flag(argvOf(w, 0), "--model")).toBe("opus");
      expect(viewOf(w)?.settings).toBeUndefined();

      const set = await settings(w, { model: "claude-opus-5-5" });
      expect(set.result).toEqual({ thread, model: "claude-opus-5-5" });
      expect(viewOf(w)?.settings).toEqual({ model: "claude-opus-5-5" });
      // Nothing restarts until the next answer.
      expect(w.plans).toHaveLength(1);
      expect(endReasons(w)).toEqual([]);

      await settings(w, { effort: "low" });
      expect(threadSettings(readPlanningRecord(w.office, thread))).toEqual({
        model: "claude-opus-5-5",
        effort: "low",
      });

      await chat(w, "And DIPO-16?");
      await freshOn(w, thread, (view) => view.model === "claude-opus-5-5");
      expect(endReasons(w)).toEqual(["settings"]);
      expect(flag(argvOf(w, 1), "--model")).toBe("claude-opus-5-5");
      expect(flag(argvOf(w, 1), "--effort")).toBe("low");
      expect(viewOf(w)?.model).toBe("claude-opus-5-5");
      expect(firstMessage(w, 1)).toContain("And DIPO-16?");

      // The same choice again changes nothing: no fresh model session.
      await settings(w, { model: "claude-opus-5-5" });
      await chat(w, "Once more");
      await waiting(w);
      expect(w.plans).toHaveLength(2);
    }));

  it("takes a key back to the office's default with null, and a thread keeps its own choice across a continue", () =>
    withWorld(async (w) => {
      w.config = { ...OFFICE_DEFAULTS, chat: { model: "opus", effort: "medium" } };
      const thread = (await chat(w, "Start")).result.thread as RunId;
      await waiting(w);
      await settings(w, { model: "claude-opus-5-5", effort: "high" });
      expect((await settings(w, { model: null })).result).toEqual({ thread, effort: "high" });
      await chat(w, "Next");
      await freshOn(w, thread, (view) => view.model === "opus");
      expect(flag(argvOf(w, 1), "--model")).toBe("opus");
      expect(flag(argvOf(w, 1), "--effort")).toBe("high");
    }));

  it("refuses an unknown thread and a call with nothing to set", () =>
    withWorld(async (w) => {
      await chat(w, "Start");
      await waiting(w);
      expect(
        code(() =>
          w.sessions.settings(commandContext(w), {
            thread: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0P99" as RunId,
            model: "claude-opus-5-5",
          }),
        ),
      ).toBe("chat.threadUnknown");
    }));
});

describe("chat.compact (DIPO-547)", () => {
  it("ends the waiting model session compacted, keeps the thread, and the next message starts a fresh one from the handover", () =>
    withWorld(async (w) => {
      const thread = (await chat(w, "Why does DIPO-15 wait?")).result.thread as RunId;
      await waiting(w);
      await chat(w, "Can we fix 116 already?");
      await waiting(w);
      w.sessions.record(officeOf(w), {
        kind: "choice",
        subject: "Which story first?",
        text: "DIPO-116 first",
      });

      const done = await w.sessions.compact(commandContext(w), {});
      expect(done.result).toEqual({ thread, messages: 2 });
      await gone(w);
      expect(endReasons(w)).toEqual(["compacted"]);
      expect(w.sessions.threads(officeOf(w), w.office).map((row) => row.thread)).toEqual([thread]);

      expect((await chat(w, "Go on.")).result.thread).toBe(thread);
      expect(w.plans).toHaveLength(2);
      const fresh = firstMessage(w, 1);
      expect(fresh).toContain("DIPO-116 first");
      expect(fresh).toContain("Go on.");
      // The record keeps everything.
      expect(
        readPlanningRecord(w.office, thread).filter((entry) => entry.kind === "message"),
      ).toHaveLength(2);
    }));

  it("refuses while an answer runs", () =>
    withWorld(async (w) => {
      await chat(w, "Start");
      await waiting(w);
      w.holdAnswers = true;
      await chat(w, "One more.");
      expect(viewOf(w)?.state).toBe("working");
      const refused = (await w.sessions
        .compact(commandContext(w), {})
        .catch((error: { error: { code: string } }) => error.error)) as { code: string };
      expect(refused.code).toBe("chat.answering");
      w.holdAnswers = false;
    }));
});

describe("chat.resume and chat.threads (DIPO-547)", () => {
  it("lists the open threads, a bare /new keeps the old one, and resume makes the next message go to the thread picked", () =>
    withWorld(async (w) => {
      const first = (await chat(w, "First thread")).result.thread as RunId;
      await waiting(w);
      await chat(w, "/new");
      const second = (await chat(w, "Second thread")).result.thread as RunId;
      await freshOn(w, second);
      expect(second).not.toBe(first);

      const rows = w.sessions.threads(officeOf(w), w.office);
      expect(rows.map((row) => [row.thread, row.title, row.n, row.current])).toEqual([
        [second, "Second thread", 2, true],
        [first, "First thread", 1, false],
      ]);

      const resumed = await w.sessions.resume(commandContext(w), { thread: first });
      expect(resumed.result).toEqual({ thread: first, title: "First thread" });
      await gone(w);
      expect(endReasons(w)).toContain("switched");
      expect(w.sessions.threads(officeOf(w), w.office).find((row) => row.current)?.thread).toBe(
        first,
      );

      expect((await chat(w, "Back here")).result.thread).toBe(first);
      await freshOn(w, first);
      expect(firstMessage(w, 2)).toContain("Back here");
      expect(viewOf(w)?.session).toBe(first);
    }));

  it("refuses an unknown thread, and while an answer runs", () =>
    withWorld(async (w) => {
      const first = (await chat(w, "First")).result.thread as RunId;
      await waiting(w);
      await chat(w, "/new");
      const second = (await chat(w, "Second")).result.thread as RunId;
      await freshOn(w, second);
      const resumeCode = async (thread: RunId) =>
        (
          (await w.sessions
            .resume(commandContext(w), { thread })
            .catch((error: { error: { code: string } }) => error.error)) as { code: string }
        ).code;
      expect(await resumeCode("run_01J9ZK5Q8W3V4X6Y7Z8A9B0P99" as RunId)).toBe(
        "chat.threadUnknown",
      );
      w.holdAnswers = true;
      await chat(w, "Busy");
      expect(await resumeCode(first)).toBe("chat.answering");
      w.holdAnswers = false;
    }));
});

describe("what /context shows (DIPO-547)", () => {
  it("is the last context block exactly as sent, when it was sent, the model session's own token count and the window", () =>
    withWorld(async (w) => {
      await chat(w, "Why does DIPO-15 wait?", { room: "desk" });
      await waiting(w);
      const first = firstMessage(w, 0);
      const block = /<context[\s\S]*<\/context>/.exec(first)?.[0];
      expect(block).toBeDefined();
      const context = viewOf(w)?.context;
      expect(context?.block).toBe(block);
      expect(context?.sentAt).toBeDefined();
      expect(context?.window).toBe(200_000);
      expect(context?.parts.facts).toBeGreaterThan(0);
      expect(context?.parts.instructions).toBeGreaterThan(0);
      expect(context?.base).toBe(`${BASE_COMMIT.slice(0, 8)}`);
      expect(viewOf(w)?.defaults).toEqual({ model: "opus", effort: "high" });
      // What `/cost` adds up: the thread's model sessions by the model each ran with.
      expect(viewOf(w)?.threadUsage).toEqual([
        { model: "opus", usage: expect.objectContaining({ inputTokens: expect.any(Number) }) },
      ]);

      // A message from the same place sends no block: the last one sent stays.
      await chat(w, "Again", { room: "desk" });
      await waiting(w);
      expect(viewOf(w)?.context?.block).toBe(block);

      // A change of place sends a new block, and the view shows that one as sent.
      await chat(w, "Now the floor", { room: "floor" });
      await waiting(w);
      const sent = w.sent.flatMap((ops) => ops.flatMap((op) => ("write" in op ? [op.write] : [])));
      const last = (JSON.parse(sent.at(-1) ?? "{}") as { message: { content: string } }).message
        .content;
      const newest = /<context[\s\S]*<\/context>/.exec(last)?.[0];
      expect(newest).toContain('room="floor"');
      expect(viewOf(w)?.context?.block).toBe(newest);
    }));
});
