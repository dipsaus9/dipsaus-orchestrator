// What the chat does while it answers, as the TUI keeps it (DIPO-546, chat-cli): the tool calls of
// the thread with their state and one-line result, the thinking marker, the answer's progress and
// where the maintainer interrupted. It comes from `chat.activity` events of the office stream
// (`ChatActivity`, DIPO-545); the thread's stored output holds the calls too, so a TUI that opens
// later shows them without a result. Pure: the hook is in `planning.tsx`.

import type { ChatActivity } from "@dipsaus-orchestrator/contract";

/** One tool call of the thread, from its `tool-start` and `tool-end`. */
export interface ToolCall {
  readonly id: string;
  readonly tool: string;
  readonly input?: string;
  /** What the engine's one-line result says; absent while the call runs. */
  readonly summary?: string;
  readonly state: "running" | "done" | "failed";
}

/** What the thread's activity amounts to. */
export interface ActivityState {
  /** The tool calls in the order they started. */
  readonly tools: readonly ToolCall[];
  /** The last thing seen was a thinking block: the working line says `Thinking`. */
  readonly thinking: boolean;
  /** The output tokens of the answer in progress, and when the engine last said so. */
  readonly outputTokens: number;
  /** For each interrupt, how many messages of the maintainer the thread had then. */
  readonly interrupts: readonly number[];
}

export const NO_ACTIVITY: ActivityState = {
  tools: [],
  thinking: false,
  outputTokens: 0,
  interrupts: [],
};

/**
 * The state after one activity. `messages` is the number of the maintainer's messages the thread
 * holds now, which an interrupt remembers as its place in the conversation.
 */
export function applyActivity(
  state: ActivityState,
  activity: ChatActivity,
  messages: number,
): ActivityState {
  switch (activity.kind) {
    case "tool-start": {
      if (state.tools.some((call) => call.id === activity.id)) return state;
      const call: ToolCall = {
        id: activity.id,
        tool: activity.tool,
        ...(activity.input === undefined ? {} : { input: activity.input }),
        state: "running",
      };
      return { ...state, thinking: false, tools: [...state.tools, call] };
    }
    case "tool-end": {
      const ended: Pick<ToolCall, "summary" | "state"> = {
        summary: activity.summary,
        state: activity.ok ? "done" : "failed",
      };
      const known = state.tools.some((call) => call.id === activity.id);
      const tools = known
        ? state.tools.map((call) => (call.id === activity.id ? { ...call, ...ended } : call))
        : [...state.tools, { id: activity.id, tool: activity.tool, ...ended }];
      return { ...state, thinking: false, tools };
    }
    case "thinking":
      return { ...state, thinking: true };
    case "progress":
      return { ...state, outputTokens: activity.outputTokens };
    case "interrupted":
      return {
        ...state,
        thinking: false,
        // A call that ran when the answer stopped is over.
        tools: state.tools.map((call) =>
          call.state === "running" ? { ...call, state: "done" as const } : call,
        ),
        interrupts: [...state.interrupts, messages],
      };
  }
}
