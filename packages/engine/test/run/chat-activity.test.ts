// What the chat does while it answers (DIPO-545, chat-cli): `chat.activity` for each tool call, a
// thinking marker and the answer's progress; `chat.interrupt`, which stops the answer and keeps the
// thread; and `chat.history`, the office's earlier messages. On the planning world of chat.test.ts.

import { appendFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { type ChatContext, RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import { readPlanningRecord } from "../../src/records/planning-record";
import { openTestState } from "../commands/helpers";
import { entriesAfter } from "../stories/helpers";
import {
  commandContext,
  PLANNING_MODEL,
  planningWorld,
  type PlanningWorld,
  type PlanningWorldOptions,
  until,
} from "./planning-world";

const DESK: ChatContext = { room: "desk" };

const withWorld = (fn: (w: PlanningWorld) => Promise<void>, options: PlanningWorldOptions = {}) =>
  withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      await fn(planningWorld(t, dir, options));
    } finally {
      t.state.close();
    }
  });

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

const stream = (data: unknown) =>
  `${JSON.stringify({ t: 0, ch: "stdout", data: JSON.stringify(data) })}\n`;

const usage = { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };

const assistant = (id: string, content: unknown[]) =>
  stream({
    type: "assistant",
    message: {
      model: PLANNING_MODEL,
      id,
      type: "message",
      role: "assistant",
      content,
      usage: { ...usage, output_tokens: 5 },
    },
    parent_tool_use_id: null,
    session_id: "session-p",
  });

const toolCall = (id: string, name: string, input: unknown) =>
  assistant(`msg-${id}`, [{ type: "tool_use", id, name, input }]);

const toolResult = (id: string, content: unknown, isError = false) =>
  stream({
    type: "user",
    message: {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: id, content, is_error: isError }],
    },
    parent_tool_use_id: null,
    session_id: "session-p",
  });

const activities = (w: PlanningWorld) =>
  entriesAfter(w.office)
    .filter((entry) => entry.type === "chat.activity")
    .map(
      (entry) => (entry.delta as { activity: { kind: string } & Record<string, unknown> }).activity,
    );

describe("chat.activity (DIPO-545)", () => {
  it("tells each tool call's start and end in order, with a summary built by code", () =>
    withWorld(async (w) => {
      const numbered = Array.from({ length: 92 }, (_, i) => `${i + 1}\tline`).join("\n");
      w.before = (n) =>
        n === 1
          ? toolCall("toolu_1", "Read", { file_path: "docs/vision.md" }) +
            toolResult("toolu_1", numbered) +
            toolCall("toolu_2", "Grep", { pattern: "chat\\.activity" }) +
            toolResult("toolu_2", [{ type: "text", text: "Found 4 files\na\nb\nc\nd" }]) +
            toolCall("toolu_3", "Read", { file_path: "missing.md" }) +
            toolResult("toolu_3", "File does not exist.\nMore.", true)
          : "";
      await chat(w, "Read the vision");
      await waiting(w);
      const tools = activities(w).filter((a) => a.kind !== "progress");
      expect(tools).toEqual([
        { kind: "tool-start", id: "toolu_1", tool: "Read", input: "docs/vision.md" },
        { kind: "tool-end", id: "toolu_1", tool: "Read", summary: "Read 92 lines", ok: true },
        { kind: "tool-start", id: "toolu_2", tool: "Grep", input: "chat\\.activity" },
        { kind: "tool-end", id: "toolu_2", tool: "Grep", summary: "Found 4 files", ok: true },
        { kind: "tool-start", id: "toolu_3", tool: "Read", input: "missing.md" },
        {
          kind: "tool-end",
          id: "toolu_3",
          tool: "Read",
          summary: "File does not exist.",
          ok: false,
        },
      ]);
      // The output tokens and the elapsed time ride along.
      const progress = activities(w).find((a) => a.kind === "progress");
      expect(progress).toMatchObject({
        outputTokens: expect.any(Number),
        elapsedMs: expect.any(Number),
      });
    }));

  it("marks thinking with no text anywhere", () =>
    withWorld(async (w) => {
      w.before = (n) =>
        n === 1
          ? stream({
              type: "assistant",
              message: {
                model: PLANNING_MODEL,
                id: "msg-think",
                type: "message",
                role: "assistant",
                content: [
                  { type: "thinking", thinking: "SECRET-THOUGHT", signature: "SECRET-SIG" },
                ],
                usage: { ...usage, output_tokens: 5 },
              },
              thinking_duration_ms: 1200,
              parent_tool_use_id: null,
              session_id: "session-p",
            })
          : "";
      await chat(w, "Think about it");
      await waiting(w);
      expect(activities(w).find((a) => a.kind === "thinking")).toEqual({
        kind: "thinking",
        ms: 1200,
      });
      const everything = JSON.stringify(entriesAfter(w.office));
      expect(everything).not.toContain("SECRET-THOUGHT");
      expect(everything).not.toContain("SECRET-SIG");
    }));
});

describe("chat.interrupt (DIPO-545)", () => {
  it("stops the answer, keeps it as far as it came, keeps the thread and sends no queued message", () =>
    withWorld(async (w) => {
      const thread = (await chat(w, "Plan the export")).result.thread as RunId;
      await waiting(w);
      w.holdAnswers = true;
      await chat(w, "Look at the CLI first.");
      expect(viewOf(w)?.state).toBe("working");
      appendFileSync(w.eventFile, assistant("msg-part", [{ type: "text", text: "Half an ans" }]));
      await until(() => {
        w.t.clock.advance(1_000);
        return entriesAfter(w.office).some(
          (entry) =>
            entry.type === "planning.output" &&
            (entry.delta as { text: string }).text.includes("Half an ans"),
        );
      });
      const queued = await chat(w, "Then the docs.");
      expect(queued.result.outcome).toBe("queued");
      const writes = w.sent.length;

      const stopped = await w.sessions.interrupt(commandContext(w), {});
      expect(stopped.result).toEqual({
        interrupted: true,
        thread,
        returned: ["Then the docs."],
      });
      expect(w.sent.length).toBe(writes + 1);
      await until(() => {
        w.t.clock.advance(1_000);
        return viewOf(w) === null;
      });
      const ended = entriesAfter(w.office)
        .filter((entry) => entry.type === "planning.ended")
        .map((entry) => (entry.delta as { reason: string }).reason);
      expect(ended).toEqual(["interrupted"]);
      expect(activities(w).at(-1)).toEqual({ kind: "interrupted" });
      // The answer so far is kept in the record and the stored output.
      expect(
        readPlanningRecord(w.office, thread).find((entry) => entry.kind === "answer")?.text,
      ).toContain("Half an ans");

      // The thread is open: the next message continues it, and the queued one was never sent.
      w.holdAnswers = false;
      expect((await chat(w, "Go on.")).result.thread).toBe(thread);
      expect(w.plans).toHaveLength(2);
      const fresh = JSON.stringify(w.plans[1]?.stdin);
      expect(fresh).toContain("Go on.");
      expect(fresh).not.toContain("Then the docs.");
      expect(JSON.stringify(w.sent)).not.toContain("Then the docs.");
    }));

  it("changes nothing when no answer runs", () =>
    withWorld(async (w) => {
      expect((await w.sessions.interrupt(commandContext(w), {})).result).toEqual({
        interrupted: false,
        returned: [],
      });
      await chat(w, "Hello");
      await waiting(w);
      const stopped = await w.sessions.interrupt(commandContext(w), {});
      expect(stopped.result.interrupted).toBe(false);
      expect(viewOf(w)?.state).toBe("waiting");
    }));
});

describe("chat.history (DIPO-545)", () => {
  it("lists the office's earlier messages newest first, across threads and a restart", () =>
    withTempDir(async (dir) => {
      const t = await openTestState(dir);
      try {
        const first = planningWorld(t, dir);
        await chat(first, "First topic");
        await waiting(first);
        first.t.clock.advance(1_000);
        await chat(first, "Second message", { room: "queue", item: "DIPO-9" });
        await waiting(first);
        first.t.clock.advance(1_000);
        await chat(first, "/new Other thread");
        await until(() => {
          first.t.clock.advance(1_000);
          return viewOf(first)?.goal === "Other thread" && viewOf(first)?.state === "waiting";
        });

        // A new daemon: new sessions on the same database.
        const restarted = planningWorld(t, dir, { office: first.office });
        const { messages } = { messages: restarted.sessions.history(restarted.office, 100) };
        expect(messages.map((m) => m.text)).toEqual([
          "Other thread",
          "Second message",
          "First topic",
        ]);
        expect(messages[1]?.context).toEqual({ room: "queue", item: "DIPO-9" });
        expect(restarted.sessions.history(restarted.office, 2)).toHaveLength(2);
      } finally {
        t.state.close();
      }
    }));
});
