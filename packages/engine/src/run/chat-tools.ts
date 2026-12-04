// dipo's tools for the chat (0025): the read tools the chat's box calls through `/mcp`
// (`box/mcp.ts`), each bound to the office, run and thread the box-address registry names.
//
// A write is impossible by construction (0025): a handler gets only a `ReadContext`, an office
// handle on the second, read-only connection of the state database (0007), whose SQLite refuses
// any write, and the read views the rooms use. This module imports no command, no Backlog CLI, no
// process runner, no code host and no git writer: an oxlint rule holds that line
// (`.oxlintrc.json`, proven in `test/lint-boundaries/`).
//
// Every result ends in one `emit`: a first line that says what it is and as of when, text from a
// story or a review fenced as data with its source, cut to `CHAT_RESULT_MAX_CHARS` at a line and
// then scrubbed (`scrubResultText`). A limit or a failed read is a tool error the model reads.
//
// The tools built so far: `story`. Each wave of 0025 adds its own here and to the adapter's list.

import type { Clock, OfficeId } from "@dipsaus-orchestrator/contract";

import type { McpCallOutcome, McpToolListing, McpTools } from "../box/mcp";
import type { ProxyOwner } from "../box/model-proxy";
import { isSecretPath, scrubResultText } from "../context/secrets";
import type { OfficeHandle } from "../db/office";
import { storedFeedbackOf } from "../records/open-feedback";
import { storyFilesOf } from "../records/verify-records";

import { storyFactsOf } from "./chat-facts";

/** The most characters of one result, counted before the scrub (0025). */
export const CHAT_RESULT_MAX_CHARS = 8000;
/** The most calls of one session in a minute (0025). */
export const CHAT_CALLS_PER_MINUTE = 30;
/** The most calls of one answer-turn of the session (0025). */
export const CHAT_CALLS_PER_TURN = 12;
/** The most calls of one session that run at once (0025). */
export const CHAT_CALLS_IN_FLIGHT = 2;
/** How long one call may take before it returns `timed out` (0025). */
export const CHAT_CALL_TIMEOUT_MS = 5000;
/** The window `CHAT_CALLS_PER_MINUTE` counts over. */
const MINUTE_MS = 60_000;
/** The findings of a story's latest run the `story` tool shows, newest last. */
export const CHAT_STORY_FINDINGS = 3;

/** What a handler reads through: nothing that writes (0025). */
export interface ReadContext {
  /** The office's handle on the read-only connection; a write through it fails in SQLite. */
  readonly office: OfficeHandle;
  /** When the call is answered, for the result's first line. */
  readonly now: number;
}

/** A handler's answer before `emit`: its first line and its other lines. */
export interface ToolText {
  readonly first: string;
  readonly lines: readonly string[];
  /** Which end a cut keeps: the head of a list (the default), or the tail of a log. */
  readonly keep?: "head" | "tail";
}

/** One property of a tool's strict input: a string that matches `pattern`. */
interface StringInput {
  readonly type: "string";
  readonly pattern: string;
  readonly description: string;
}

/** One of dipo's tools: its listing, its strict input and its handler. */
export interface ChatTool {
  readonly name: string;
  /** At most 200 characters (0025). */
  readonly description: string;
  readonly properties: Readonly<Record<string, StringInput>>;
  readonly required: readonly string[];
  readonly run: (
    context: ReadContext,
    input: Readonly<Record<string, string>>,
  ) => ToolText | Promise<ToolText>;
}

/** Pure: when a result is as of, for its first line. */
export const asOf = (now: number): string => `as of ${new Date(now).toISOString()}`;

/**
 * Pure: `text` quoted as data from `source` (0025): in a fence longer than any run of backticks in
 * it, so the text cannot close the fence, with the source named on the line before.
 */
export function fenced(source: string, text: string): string[] {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return [`data from ${source}, quoted:`, fence, ...text.split("\n"), fence];
}

/** Pure: a path as a result lists it; one `isSecretPath` names is marked, never shown (0025). */
export const pathLine = (path: string): string =>
  isSecretPath(path) ? `- ${path} (secret path: content not shown)` : `- ${path}`;

/** The line that says how many lines a cut left out. */
const cutMarker = (n: number): string => `[cut: ${n} more lines]`;

/** The fence a line opens or closes, or null. */
const fenceOf = (line: string): string | null => /^`{3,}$/.exec(line)?.[0] ?? null;

/** Pure: `lines` kept from one end until `budget` characters, with what is left out. */
function within(lines: readonly string[], budget: number, keep: "head" | "tail"): string[] {
  const ordered = keep === "head" ? lines : lines.toReversed();
  const kept: string[] = [];
  let used = 0;
  for (const line of ordered) {
    if (used + line.length + 1 > budget) break;
    kept.push(line);
    used += line.length + 1;
  }
  return keep === "head" ? kept : kept.toReversed();
}

/**
 * Pure: `text` cut to `CHAT_RESULT_MAX_CHARS` at a line (0025): the first line always stays, a list
 * keeps its head and a log its tail, with `[cut: N more lines]` where lines were left out, and a
 * fence the cut opened is closed again.
 */
export function cutResult(text: ToolText): string {
  const whole = [text.first, ...text.lines].join("\n");
  if (whole.length <= CHAT_RESULT_MAX_CHARS) return whole;
  const keep = text.keep ?? "head";
  // Room for the first line, the marker and a closing fence.
  const budget =
    CHAT_RESULT_MAX_CHARS - text.first.length - cutMarker(text.lines.length).length - 16;
  let kept = within(text.lines, Math.max(0, budget), keep);
  if (kept.length === 0 && text.lines.length > 0) {
    // One line longer than the result: its own characters are cut.
    const line = (keep === "head" ? text.lines[0] : text.lines.at(-1)) ?? "";
    kept = [keep === "head" ? line.slice(0, budget) : line.slice(-budget)];
  }
  let open: string | null = null;
  for (const line of keep === "head" ? kept : []) {
    const fence = fenceOf(line);
    if (fence !== null) open = open === fence ? null : (open ?? fence);
  }
  const left = text.lines.length - kept.length;
  const body =
    keep === "head"
      ? [...kept, ...(open === null ? [] : [open]), cutMarker(left)]
      : [cutMarker(left), ...kept];
  return [text.first, ...body].join("\n");
}

const listOrNone = (lines: readonly string[]): string[] =>
  lines.length === 0 ? ["none"] : [...lines];

/** A result that left `emit`, with the kinds of secret its scrub found. */
export interface Emitted {
  readonly text: string;
  readonly kinds: readonly string[];
}

/** The one end of every handler (0025): cut, then scrub. */
export function emit(text: ToolText): Emitted {
  const scrubbed = scrubResultText(cutResult(text));
  return { text: scrubbed.text, kinds: scrubbed.kinds };
}

/** The pattern of a story id in a tool input: the contract's `StoryId`, as a JSON schema names it. */
const STORY_PATTERN = "^[A-Za-z][A-Za-z0-9]*-[0-9]+(\\.[0-9]+)*$";

/** The `story` tool (0025): one story's facts, as the Story room's. */
export const STORY_TOOL: ChatTool = {
  name: "story",
  description:
    "One story of this office as dipo holds it: state, tier, the Ready gate's last result, its chain, its park, its PR, review rounds and the latest findings.",
  properties: {
    story: { type: "string", pattern: STORY_PATTERN, description: "A story id, such as DIPO-12." },
  },
  required: ["story"],
  run: (context, input) => {
    const story = input["story"] ?? "";
    const first = `story ${story} ${asOf(context.now)}`;
    const facts = storyFactsOf(context.office, story);
    if (facts === null) return { first, lines: ["no such story in this office"] };
    const findings =
      facts.latestRun === null
        ? []
        : storedFeedbackOf(context.office, facts.latestRun).slice(-CHAT_STORY_FINDINGS);
    return {
      first,
      lines: [
        ...fenced(`the title of ${facts.view.story} in the backlog`, facts.view.title),
        ...facts.lines,
        "files the story's runs recorded:",
        ...listOrNone(storyFilesOf(context.office, facts.view.key).map(pathLine)),
        `latest findings: ${findings.length === 0 ? "none" : findings.length}`,
        ...findings.flatMap((item) =>
          fenced(`a ${item.source} finding of run ${facts.latestRun}`, item.text),
        ),
      ],
    };
  },
};

/** The tools built so far (0025), in the order `tools/list` names them. */
export const CHAT_TOOLS: readonly ChatTool[] = [STORY_TOOL];

/** Pure: a tool as `tools/list` names it, with its strict schema. */
export const listingOf = (tool: ChatTool): McpToolListing => ({
  name: tool.name,
  description: tool.description,
  inputSchema: {
    type: "object",
    properties: tool.properties,
    required: [...tool.required],
    additionalProperties: false,
  },
});

/** Pure: the input as the tool's strict schema takes it, or why not. */
export function checkInput(
  tool: ChatTool,
  input: Readonly<Record<string, unknown>>,
): Readonly<Record<string, string>> | string {
  const extra = Object.keys(input).filter((key) => !Object.hasOwn(tool.properties, key));
  if (extra.length > 0)
    return `unknown input ${extra.map((key) => JSON.stringify(key.slice(0, 40))).join(", ")}`;
  const taken: Record<string, string> = {};
  for (const [key, property] of Object.entries(tool.properties)) {
    const value = input[key];
    if (value === undefined) {
      if (tool.required.includes(key)) return `${key} is required`;
      continue;
    }
    if (typeof value !== "string" || !new RegExp(property.pattern).test(value)) {
      return `${key} must match ${property.pattern}`;
    }
    taken[key] = value;
  }
  return taken;
}

/**
 * The calls of each session against the limits (0025): `CHAT_CALLS_PER_MINUTE` over the last
 * minute, `CHAT_CALLS_PER_TURN` in one answer-turn and `CHAT_CALLS_IN_FLIGHT` at once. Only an
 * admitted call counts. In memory: a daemon restart starts each count again.
 */
export class ChatCallLimits {
  readonly #calls = new Map<
    string,
    { times: number[]; turn: number; inTurn: number; inFlight: number }
  >();

  /** Admits one call of `run` in answer-turn `turn` at `now`, or says which limit refused it. */
  admit(run: string, turn: number, now: number): string | null {
    const entry = this.#calls.get(run) ?? { times: [], turn, inTurn: 0, inFlight: 0 };
    this.#calls.set(run, entry);
    entry.times = entry.times.filter((at) => at > now - MINUTE_MS);
    if (entry.turn !== turn) {
      entry.turn = turn;
      entry.inTurn = 0;
    }
    if (entry.inFlight >= CHAT_CALLS_IN_FLIGHT) {
      return `in flight: ${CHAT_CALLS_IN_FLIGHT} calls already run; wait for their results`;
    }
    if (entry.times.length >= CHAT_CALLS_PER_MINUTE) {
      return `rate limit: ${CHAT_CALLS_PER_MINUTE} calls per minute`;
    }
    if (entry.inTurn >= CHAT_CALLS_PER_TURN) {
      return `rate limit: ${CHAT_CALLS_PER_TURN} calls per answer`;
    }
    entry.times.push(now);
    entry.inTurn += 1;
    entry.inFlight += 1;
    return null;
  }

  /** One admitted call of `run` ended. */
  done(run: string): void {
    const entry = this.#calls.get(run);
    if (entry !== undefined) entry.inFlight = Math.max(0, entry.inFlight - 1);
  }
}

/**
 * The answer-turn a chat session is in: the maintainer's messages its thread's record holds, so a
 * new message starts a new turn (0024). Read through the read-only handle.
 */
export function answerTurn(office: OfficeHandle, thread: string | undefined): number {
  if (thread === undefined) return 0;
  return (
    office.get<{ n: number }>(
      `select count(*) as n from planning_records
        where office_id = $office_id and session_id = $thread and kind in ('goal', 'message')`,
      { thread },
    )?.n ?? 0
  );
}

/** The result of `work`, or `timed out` once `CHAT_CALL_TIMEOUT_MS` passed; its work is dropped. */
function withinTime<T>(work: Promise<T>, clock: Clock): Promise<T | "timed out"> {
  return new Promise((resolve, reject) => {
    const timer = clock.setTimeout(() => resolve("timed out"), CHAT_CALL_TIMEOUT_MS);
    work.then(
      (value) => {
        clock.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clock.clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

export interface ChatToolsDeps {
  /** The office's handle on the read-only connection; null while the database is not open. */
  readonly read: (office: OfficeId) => OfficeHandle | null;
  readonly clock: Clock;
  /** `CHAT_TOOLS` unless a test names its own. */
  readonly tools?: readonly ChatTool[];
  /** One line per failed handler, without its input. */
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

const toolError = (text: string): McpCallOutcome => ({ kind: "result", text, isError: true });

/** dipo's tools behind `/mcp`, with their limits, for every chat session of the daemon. */
export function createChatTools(deps: ChatToolsDeps): McpTools {
  const tools = deps.tools ?? CHAT_TOOLS;
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const limits = new ChatCallLimits();
  const listing = Object.freeze(tools.map(listingOf));
  return {
    list: () => listing,
    call: async (owner: ProxyOwner, name, input) => {
      const tool = byName.get(name);
      if (tool === undefined) return { kind: "unknown-tool" };
      const taken = checkInput(tool, input);
      if (typeof taken === "string") return { kind: "bad-input", message: taken };
      const office = deps.read(owner.office as OfficeId);
      if (office === null) return toolError("dipo's state cannot be read now");
      const refused = limits.admit(owner.run, answerTurn(office, owner.thread), deps.clock.now());
      if (refused !== null) return toolError(refused);
      try {
        const context: ReadContext = { office, now: deps.clock.now() };
        const answered = await withinTime(
          Promise.resolve().then(() => tool.run(context, taken)),
          deps.clock,
        );
        if (answered === "timed out") return toolError("timed out");
        return { kind: "result", text: emit(answered).text, isError: false };
      } catch (error) {
        deps.warn?.("a chat tool failed", {
          tool: name,
          run: owner.run,
          reason: error instanceof Error ? error.message : String(error),
        });
        return toolError(`${name}: the read failed`);
      } finally {
        limits.done(owner.run);
      }
    },
  };
}
