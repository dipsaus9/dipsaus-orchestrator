// The chat's conversation as rows (0009, DIPO-546, chat-cli), pure. The answers are stored worker
// output: each tool call is one `⏺ Name(input)` line with the result `chat.activity` told of it,
// thinking blocks are not shown (DIPO-105), and the rest is the agent's markdown (`markdown.ts`).
// The proposal, question and card blocks the engine reads (0022, DIPO-525) never show as text: the proposals and
// the question view are their rendered form.

import {
  CHAT_CARD_FENCE,
  ChatCard,
  PLANNING_PROPOSAL_FENCE,
  PlanningProposal,
  PLANNING_QUESTIONS_FENCE,
  PlanningQuestions,
  type PlanningMessageView,
  type PlanningView,
} from "@dipsaus-orchestrator/contract";

import type { ToolCall } from "./chat-activity";
import { cardText, copyText } from "./chat-cards";
import { type Link, linkSpans } from "./links";
import { markdownRows, wrapSpans } from "./markdown";
import { splitLines } from "./output";
import type { Span } from "./spans";
import { proposalForm, subjectOf } from "./proposal-form";
import { isFoldLine, type StreamEntry, streamEntries } from "./stream";
import { clockTime } from "./views";

const BLOCK_FENCES = [PLANNING_PROPOSAL_FENCE, PLANNING_QUESTIONS_FENCE, CHAT_CARD_FENCE];
const OPEN = new RegExp(`^\\s*\`\`\`(?:${BLOCK_FENCES.join("|")})\\s*$`);
const OPEN_FENCE = new RegExp(`^\\s*\`\`\`(${BLOCK_FENCES.join("|")})\\s*$`);
const CLOSE = /^\s*```\s*$/;

/**
 * One part of the conversation (DIPO-490): the model's stored output, a message the maintainer
 * sent (from the engine's record) or a dim note the view adds, such as a handover. A part's kind,
 * not its text, says who wrote it: a model line that starts with `you>` is the model's text.
 */
export type TranscriptPart =
  | { readonly kind: "model"; readonly text: string }
  | { readonly kind: "you"; readonly text: string; readonly pending?: PendingMessage }
  | { readonly kind: "note"; readonly text: string }
  | { readonly kind: "place"; readonly text: string };

/**
 * A message of the maintainer the engine's view does not list yet (DIPO-558): drawn as a you line
 * with its state under it, `sending` until the engine holds it, `queued` while it waits for its
 * session, or `failed` with the reason.
 */
export interface PendingMessage {
  readonly state: "sending" | "queued" | "failed";
  readonly reason?: string;
}

/** A transcript as parts; plain text is the model's. */
export type Transcript = string | readonly TranscriptPart[];

/** What `conversationParts` keeps between calls: each run's output as bytes and the text decoded from it. */
export class ConversationCache {
  readonly #runs = new Map<
    string,
    {
      text: string;
      bytes: Uint8Array;
      length: number;
      ranges: Map<number, { to: number; text: string }>;
    }
  >();
  /** The bytes encoded and decoded so far, for tests. */
  encoded = 0;
  decoded = 0;

  /** The run's output as bytes; only what was added to the text since the last call is encoded. */
  bytes(run: string, text: string): Uint8Array {
    let entry = this.#runs.get(run);
    if (entry !== undefined && entry.text === text) return entry.bytes.subarray(0, entry.length);
    if (entry === undefined || !text.startsWith(entry.text)) {
      entry = { text: "", bytes: new Uint8Array(0), length: 0, ranges: new Map() };
      this.#runs.set(run, entry);
    }
    const added = new TextEncoder().encode(text.slice(entry.text.length));
    this.encoded += added.length;
    if (entry.length + added.length > entry.bytes.length) {
      const grown = new Uint8Array(Math.max(entry.length + added.length, entry.bytes.length * 2));
      grown.set(entry.bytes.subarray(0, entry.length));
      entry.bytes = grown;
    }
    entry.bytes.set(added, entry.length);
    entry.length += added.length;
    entry.text = text;
    return entry.bytes.subarray(0, entry.length);
  }

  /** The text of bytes `from` to `to` of the run's output; only bytes past the last call's end are decoded. */
  range(run: string, from: number, to: number): string {
    const entry = this.#runs.get(run);
    if (entry === undefined) return "";
    const kept = entry.ranges.get(from);
    if (kept?.to === to) return kept.text;
    const decoder = new TextDecoder();
    let text: string;
    if (kept !== undefined && kept.to < to) {
      this.decoded += to - kept.to;
      text = kept.text + decoder.decode(entry.bytes.subarray(kept.to, to));
    } else {
      this.decoded += to - from;
      text = decoder.decode(entry.bytes.subarray(from, to));
    }
    entry.ranges.set(from, { to, text });
    return text;
  }
}

/**
 * Pure: the planning session's whole conversation as parts (DIPO-490): each model session's stored
 * output in order (`outputs`, by run), each of the maintainer's messages from the record at its
 * run and output offset, and one dim line where a fresh model session took over, with the reason
 * the one before ended.
 */
export function conversationParts(
  view: PlanningView | null,
  outputs: Readonly<Record<string, string>>,
  pending: readonly { readonly text: string; readonly pending?: PendingMessage }[] = [],
  cache: ConversationCache = new ConversationCache(),
): TranscriptPart[] {
  // A pending message without a state is the first message of the thread the view shows.
  const parts: TranscriptPart[] = pending
    .filter((message) => message.pending === undefined)
    .map((message) => ({ kind: "you", text: message.text }));
  const runs =
    view === null ? [] : (view.sessions ?? [{ run: view.run, startedAt: view.startedAt }]);
  let lastPlace = "";
  runs.forEach((model, i) => {
    const before = runs[i - 1];
    if (before !== undefined) {
      const why = before.ended === undefined ? "" : ` (${before.ended})`;
      parts.push({
        kind: "note",
        text: `continued in a fresh model session at ${clockTime(Date.parse(model.startedAt))}${why}`,
      });
    }
    const bytes = cache.bytes(model.run, outputs[model.run] ?? "");
    let at = 0;
    const messages = (view?.messages ?? [])
      .filter((message) => message.run === model.run)
      .toSorted((a, b) => a.outputOffset - b.outputOffset);
    for (const message of messages) {
      const to = Math.min(Math.max(at, message.outputOffset), bytes.length);
      if (to > at) parts.push({ kind: "model", text: cache.range(model.run, at, to) });
      at = to;
      const place = placeText(message.context);
      if (place !== lastPlace) parts.push({ kind: "place", text: place });
      lastPlace = place;
      parts.push({ kind: "you", text: message.text });
    }
    if (bytes.length > at) {
      parts.push({ kind: "model", text: cache.range(model.run, at, bytes.length) });
    }
  });
  for (const message of pending) {
    if (message.pending !== undefined) {
      parts.push({ kind: "you", text: message.text, pending: message.pending });
    }
  }
  return parts;
}

/** A message's place as the divider words: `in Queue · on DIPO-116`; empty without a place. */
function placeText(context: PlanningMessageView["context"]): string {
  if (context === undefined) return "";
  const room = context.room.charAt(0).toUpperCase() + context.room.slice(1);
  return context.item === undefined ? `in ${room}` : `in ${room} · on ${context.item}`;
}

const partsOf = (transcript: Transcript): readonly TranscriptPart[] =>
  typeof transcript === "string" ? [{ kind: "model", text: transcript }] : transcript;

/** One row of the conversation. */
export interface TranscriptRow {
  readonly spans: readonly Span[];
}

export interface TranscriptOptions {
  readonly dot: string;
  readonly ellipsis: string;
  readonly rule: string;
  /** The glyph of an answer and of a tool call, and the one that starts a tool's result. */
  readonly tool: string;
  readonly result: string;
  /** The link of the latest answer that `tab` is on (DIPO-529), or null. */
  readonly link?: number | null;
  /** The thread's tool calls from `chat.activity`, oldest first (DIPO-546). */
  readonly tools?: readonly ToolCall[];
  /** An answer is in progress: the last call without a result is still running. */
  readonly working?: boolean;
  /** Where the maintainer interrupted, as the number of their messages the thread had then. */
  readonly interrupts?: readonly number[];
  /** The words of an interrupted answer. */
  readonly interrupted?: string;
  /** False in the panel and the dock, whose context line says where the chat is (default true). */
  readonly places?: boolean;
}

/** True when `partial`, a last line still being written, can only become a block's opening fence. */
function startsBlock(partial: string): boolean {
  const text = partial.trim();
  return text.length >= 3 && BLOCK_FENCES.some((fence) => `\`\`\`${fence}`.startsWith(text));
}

/** `text` as lines without the proposal and question blocks, closed or still open. */
export function visibleLines(text: string): string[] {
  const lines = splitLines(text);
  if (!text.endsWith("\n") && startsBlock(lines.at(-1) ?? "")) lines.pop();
  const shown: string[] = [];
  let hidden = false;
  for (const line of lines) {
    if (hidden) hidden = !CLOSE.test(line);
    else if (OPEN.test(line)) hidden = true;
    else shown.push(line);
  }
  return shown;
}

type Group = { readonly fold: boolean; readonly lines: string[] };

/** The lines in runs of folding lines and runs of text; blank lines between two folds are dropped. */
function groups(lines: readonly string[]): Group[] {
  const folds = lines.map(isFoldLine);
  // Whether the last / next non-blank line around each line is a fold.
  const after: boolean[] = [];
  let next = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    after[i] = next;
    if ((lines[i] ?? "").trim() !== "") next = folds[i] === true;
  }
  const found: Group[] = [];
  let before = false;
  lines.forEach((line, i) => {
    const fold = folds[i] === true;
    const blank = line.trim() === "";
    const between = blank && before && after[i] === true;
    if (!blank) before = fold;
    if (between) return;
    const last = found.at(-1);
    if (last?.fold === fold) last.lines.push(line);
    else found.push({ fold, lines: [line] });
  });
  return found;
}

/** What the CLI calls each tool of the model. */
const TOOL_NAMES: Readonly<Record<string, string>> = {
  grep: "Search",
  glob: "Search",
  websearch: "Web Search",
  webfetch: "Fetch",
};

/** A tool of dipo's own MCP server as the session's CLI names it (0025): `mcp__dipo__<tool>`. */
const DIPO_TOOL = /^mcp__dipo__(.+)$/i;

/** A tool's name as the chat shows it; dipo's own tools read `dipo - <tool> (MCP)`. */
export function toolName(tool: string): string {
  const own = DIPO_TOOL.exec(tool)?.[1];
  if (own !== undefined) return `dipo - ${own.toLowerCase()} (MCP)`;
  return TOOL_NAMES[tool.toLowerCase()] ?? `${tool.charAt(0).toUpperCase()}${tool.slice(1)}`;
}

/** `text` cut in the middle to `width` cells, its extension kept: `docs/very-lo….md`. */
export function cutMiddle(text: string, width: number, ellipsis: string): string {
  const chars = Array.from(text);
  if (chars.length <= width) return text;
  const dot = text.lastIndexOf(".");
  const tail = dot >= 0 && text.length - dot <= 6 ? text.slice(dot) : text.slice(-6);
  const head = Math.max(1, width - tail.length - ellipsis.length);
  return `${chars.slice(0, head).join("")}${ellipsis}${tail}`;
}

/** A tool call as the chat draws it, before it is cut into rows. */
interface ToolView {
  readonly name: string;
  readonly input: string;
  readonly state: ToolCall["state"];
  readonly summary: string | undefined;
}

/** The input of a search, as the CLI words it: `pattern: "x", path: "y"`. */
function searchInput(pattern: string, path: string): string {
  return `pattern: "${pattern}"${path === "" ? "" : `, path: "${path}"`}`;
}

/** The input of a search with its pattern and path, else the call's own text. */
function searchOr(verb: string, pattern: string, path: string): string {
  if (verb === "grep") return searchInput(pattern, path);
  return verb === "glob" ? searchInput(path, "") : path;
}

/** The stored line's call (name and input), with the state and result of the call `made` it. */
function toolView(
  entry: Extract<StreamEntry, { kind: "tool" }>,
  made: ToolCall | undefined,
  running: boolean,
): ToolView {
  // A call of dipo's tools shows the input the event told of (the stored line holds none).
  const own = DIPO_TOOL.test(entry.verb) ? made?.input : undefined;
  return {
    name: toolName(entry.verb),
    input: own ?? searchOr(entry.verb, entry.input, entry.target),
    state: made?.state ?? (running ? "running" : "done"),
    summary: made?.summary,
  };
}

/** The rows of one tool call: `⏺ Tool(input)` and, once it has one, its `⎿` result. */
function toolRows(view: ToolView, width: number, options: TranscriptOptions): TranscriptRow[] {
  const role = view.state === "running" ? "brand" : view.state === "failed" ? "danger" : "success";
  const room = Math.max(4, width - options.tool.length - view.name.length - 3);
  const input = cutMiddle(view.input, room, options.ellipsis);
  const spans: Span[] = [
    { text: options.tool, role },
    { text: " " },
    { text: view.name, bold: true },
    ...(input === "" ? [] : [{ text: `(${input})` }]),
  ];
  const rows: TranscriptRow[] = [{ spans }];
  if (view.summary !== undefined && view.summary !== "") {
    rows.push({
      spans: [
        {
          text: `  ${options.result}  ${view.summary}`,
          role: view.state === "failed" ? "danger" : "subtle",
        },
      ],
    });
  }
  return rows;
}

/**
 * The rows of a message the maintainer sent (DIPO-491, DIPO-546): `>` in subtle and the text, each
 * line on the shade background; the lines after the first sit under the text.
 */
function youRows(
  text: string,
  width: number,
  pending: PendingMessage | undefined,
  options: TranscriptOptions,
): TranscriptRow[] {
  const rows = splitLines(text)
    .flatMap((line, at) =>
      wrapSpans([{ text: line }], width, { prefix: [{ text: at === 0 ? "> " : "  " }] }),
    )
    .map((spans, row) => ({
      spans: spans.flatMap((span, i): Span[] =>
        i === 0 && row === 0 && span.text === "> "
          ? [
              { text: ">", role: "subtle", shade: true },
              { text: " ", shade: true },
            ]
          : [{ ...span, shade: true }],
      ),
    }));
  if (pending === undefined) return rows;
  const words =
    pending.state === "sending"
      ? `sending${options.ellipsis}`
      : pending.state === "queued"
        ? `queued ${options.dot} sends when the answer ends`
        : `failed: ${pending.reason ?? "it was not sent"}`;
  return [
    ...rows,
    ...wrapSpans(
      [{ text: `  ${words}`, role: pending.state === "failed" ? "danger" : "subtle" }],
      width,
    ).map((spans) => ({ spans })),
  ];
}

/** The links of the latest answer, in reading order: what `tab` moves over (DIPO-529). */
export function latestLinks(transcript: Transcript): Link[] {
  const part = partsOf(transcript).findLast((candidate) => candidate.kind === "model");
  const found: Link[] = [];
  if (part === undefined) return found;
  for (const group of groups(visibleLines(part.text))) {
    if (group.fold) continue;
    for (const row of markdownRows(group.lines, 10_000, { bullet: "-" })) {
      linkSpans(row, found, null);
    }
  }
  return found;
}

type ToolEntry = Extract<StreamEntry, { kind: "tool" }>;

/** The tool entries of the stored output of each part, in order; none for a part that is not the model's. */
function storedTools(parts: readonly TranscriptPart[], dot: string): ToolEntry[][] {
  return parts.map((part) =>
    part.kind !== "model"
      ? []
      : streamEntries(visibleLines(part.text).filter(isFoldLine), dot).filter(
          (entry): entry is ToolEntry => entry.kind === "tool",
        ),
  );
}

type Block = { readonly rows: readonly TranscriptRow[]; readonly model: boolean };

/**
 * The blocks of each part, kept by everything they depend on (the part's text, the width, the
 * options that shape the rows and, for an answer, the tool calls it shows and the link in focus), so
 * a render wraps only the parts that changed.
 */
const BLOCKS = new Map<string, readonly Block[]>();
const BLOCKS_MAX = 4000;

/** How many parts were wrapped since the start, for tests. */
export const wrapped = { parts: 0 };

/** Forgets every kept part, for tests. */
export const clearKeptRows = (): void => BLOCKS.clear();

function cached(key: string, make: () => Block[]): readonly Block[] {
  const found = BLOCKS.get(key);
  if (found !== undefined) return found;
  wrapped.parts += 1;
  const made = make();
  if (BLOCKS.size >= BLOCKS_MAX) {
    for (const old of [...BLOCKS.keys()].slice(0, BLOCKS_MAX / 2)) BLOCKS.delete(old);
  }
  BLOCKS.set(key, made);
  return made;
}

/** The blocks of an answer: its text and the tool calls `views` hold, in the order the text has them. */
function modelBlocks(
  part: TranscriptPart,
  width: number,
  options: TranscriptOptions,
  focus: number | null,
  views: readonly ToolView[],
): Block[] {
  const blocks: Block[] = [];
  const links = { found: [] as Link[], focus };
  let tool = 0;
  for (const group of groups(visibleLines(part.text))) {
    if (!group.fold) {
      const rows = textRows(group.lines, width, options, links);
      if (rows.length > 0) blocks.push({ rows, model: true });
      continue;
    }
    for (const entry of streamEntries(group.lines, options.dot)) {
      if (entry.kind !== "tool") continue;
      const view = views[tool++];
      if (view === undefined) continue;
      blocks.push({ rows: toolRows(view, width, options), model: true });
    }
  }
  return blocks;
}

/** The blocks of a message, a divider or a note, cached by what they depend on. */
function plainBlocks(
  part: Exclude<TranscriptPart, { kind: "model" }>,
  width: number,
  options: TranscriptOptions,
  shape: readonly (string | number)[],
): readonly Block[] {
  if (part.kind === "you") {
    const key = JSON.stringify(["you", part.text, part.pending ?? null, shape]);
    return cached(key, () => [
      { rows: youRows(part.text, width, part.pending, options), model: false },
    ]);
  }
  if (part.kind === "place") {
    if (part.text === "" || options.places === false) return [];
    return cached(JSON.stringify(["place", part.text, shape]), () => [
      {
        rows: [
          {
            spans: [
              {
                text: ` ${options.rule}${options.rule} ${part.text} ${options.rule}${options.rule}`,
                role: "subtle",
              },
            ],
          },
        ],
        model: false,
      },
    ]);
  }
  return cached(JSON.stringify(["note", part.text, shape]), () => [
    {
      rows: wrapSpans([{ text: part.text, role: "subtle" }], width).map((spans) => ({ spans })),
      model: false,
    },
  ]);
}

/**
 * The conversation `transcript` as rows `width` cells wide (DIPO-546): blocks, each behind a blank
 * row. The maintainer's message is `> text`, an answer's words start behind `⏺`, each tool call
 * is its own `⏺ Name(input)` with its `⎿` result, and a divider names a new place. Thinking lines
 * and the proposal, question and card blocks never show: the tool lines come from the stored
 * output, with the state and result `chat.activity` told of them (`options.tools`, the last
 * stored call matched with the last event).
 */
export function transcriptRows(
  transcript: Transcript,
  width: number,
  options: TranscriptOptions,
): TranscriptRow[] {
  const parts = partsOf(transcript);
  const tools = options.tools ?? [];
  const entries = storedTools(parts, options.dot);
  const total = entries.reduce((sum, own) => sum + own.length, 0);
  // The events are the thread's last calls: those before the TUI opened have no event.
  const first = Math.max(0, total - tools.length);
  const latest = parts.findLastIndex((part) => part.kind === "model");
  const blocks: { rows: TranscriptRow[]; model: boolean }[] = [];
  const add = (found: readonly Block[]) => {
    // Copies: an interruption adds a row to the last block, and the cached rows stay as they were.
    for (const one of found) blocks.push({ rows: [...one.rows], model: one.model });
  };
  const block = (rows: TranscriptRow[], model = false) => {
    if (rows.length > 0) blocks.push({ rows, model });
  };
  const shape = [width, options.dot, options.ellipsis, options.rule, options.tool, options.result];
  let tool = 0;
  let said = 0;
  const interrupt = () => {
    if (options.interrupted === undefined) return;
    for (const _ of (options.interrupts ?? []).filter((n) => n === said)) {
      const row: TranscriptRow = {
        spans: [{ text: `  ${options.result}  ${options.interrupted}`, role: "danger" }],
      };
      const last = blocks.at(-1);
      if (last?.model === true) last.rows.push(row);
      else block([row], true);
    }
  };
  for (const [at, part] of parts.entries()) {
    if (part.kind !== "model") {
      if (part.kind === "you") {
        interrupt();
        if (part.pending === undefined) said += 1;
      }
      add(plainBlocks(part, width, options, shape));
    } else {
      const own = entries[at] ?? [];
      const views = own.map((entry) => {
        const index = tool++;
        const made = index < first ? undefined : tools[index - first];
        return toolView(entry, made, options.working === true && index === total - 1);
      });
      const focus = at === latest ? (options.link ?? null) : null;
      const key = JSON.stringify(["model", part.text, shape, focus, views]);
      add(cached(key, () => modelBlocks(part, width, options, focus, views)));
    }
  }
  interrupt();
  // The calls the events told of before their lines came: they close the conversation.
  for (const call of tools.slice(Math.max(0, total - first))) {
    block(
      toolRows(
        {
          name: toolName(call.tool),
          input: DIPO_TOOL.test(call.tool)
            ? (call.input ?? "")
            : searchOr(call.tool.toLowerCase(), call.input ?? "", ""),
          state: call.state,
          summary: call.summary,
        },
        width,
        options,
      ),
      true,
    );
  }
  return blocks.flatMap((one) => [{ spans: [] }, ...one.rows]);
}

/** The rows of a run of the model's text: its first row behind the answer glyph, the rest under it. */
function textRows(
  lines: readonly string[],
  width: number,
  options: TranscriptOptions,
  links: { readonly found: Link[]; readonly focus: number | null },
): TranscriptRow[] {
  // List items take the dot; the glyph marks the answer (DIPO-521).
  const rows = markdownRows(lines, Math.max(10, width - 2), { bullet: options.dot });
  // A blank row between two blocks stays; one at an edge goes.
  while (rows.at(-1)?.length === 0) rows.pop();
  while (rows[0]?.length === 0) rows.shift();
  return rows.map((spans, i) => {
    const linked = linkSpans(spans, links.found, links.focus);
    if (i === 0) return { spans: [{ text: `${options.tool} ` }, ...linked] };
    return { spans: spans.length === 0 ? [] : [{ text: "  " }, ...linked] };
  });
}

/** A closed block's JSON as plain text, or null when it does not parse (DIPO-575). */
function blockText(fence: string, body: string): string | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  if (fence === PLANNING_QUESTIONS_FENCE) {
    const parsed = PlanningQuestions.safeParse(json);
    if (!parsed.success) return null;
    return parsed.data.questions
      .map((q) =>
        [
          `${q.header}: ${q.question}`,
          ...q.options.map(
            (o, i) =>
              `  ${i + 1}. ${o.label}${o.recommended === true ? " (recommended)" : ""}: ${o.description}`,
          ),
        ].join("\n"),
      )
      .join("\n");
  }
  if (fence === PLANNING_PROPOSAL_FENCE) {
    const parsed = PlanningProposal.safeParse(json);
    if (!parsed.success) return null;
    const subject = subjectOf(parsed.data);
    const head = `Proposal: ${parsed.data.kind}${subject === null ? "" : ` ${subject.value}`}`;
    return [head, ...proposalForm(parsed.data).split("\n").slice(1)].join("\n");
  }
  const parsed = ChatCard.safeParse(json);
  if (!parsed.success) return null;
  const card = parsed.data;
  const target =
    card.kind === "steer" || card.kind === "resume"
      ? ` ${card.story}`
      : card.kind === "answer"
        ? ` ${card.question}`
        : "";
  const copy = copyText(card);
  return [`Card: ${card.kind}${target}`, cardText(card), ...(copy === null ? [] : [copy])].join(
    "\n",
  );
}

/** `text` as lines with each closed block that parses kept as plain text; other blocks are left out. */
function answerLines(text: string): string[] {
  const lines = splitLines(text);
  if (!text.endsWith("\n") && startsBlock(lines.at(-1) ?? "")) lines.pop();
  const shown: string[] = [];
  let open: { fence: string; body: string[] } | null = null;
  for (const line of lines) {
    if (open !== null) {
      if (!CLOSE.test(line)) open.body.push(line);
      else {
        const kept = blockText(open.fence, open.body.join("\n"));
        if (kept !== null) shown.push(...kept.split("\n"));
        open = null;
      }
      continue;
    }
    const fence = OPEN_FENCE.exec(line)?.[1];
    if (fence === undefined) shown.push(line);
    else open = { fence, body: [] };
  }
  return shown;
}

/**
 * The answers of a conversation, oldest first (DIPO-561): each model part's visible text as the model
 * wrote it, without tool and thinking lines; the question, proposal and card blocks stay in place as
 * plain text (DIPO-575), one that does not parse or is still open is left out. A part with no text left is no
 * answer; one still streaming counts as far as it has come.
 */
export function answerTexts(parts: readonly TranscriptPart[]): string[] {
  const answers: string[] = [];
  for (const part of parts) {
    if (part.kind !== "model") continue;
    const text = answerLines(part.text)
      .filter((line) => !isFoldLine(line))
      .join("\n")
      .trim();
    if (text !== "") answers.push(text);
  }
  return answers;
}
