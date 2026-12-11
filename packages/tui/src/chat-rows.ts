// The chat's rows in the panel and the dock (DIPO-526, DIPO-546, 0024, chat-cli 05), pure: the
// context line, the conversation as the CLI draws its chat (tool lines, the working line, answers
// behind `⏺`), what asks in the place of the input, `ask about this`, and the input between two
// rules. The Screen draws the rows; nothing here sends anything.

import type { LaneProgress } from "@dipsaus-orchestrator/contract";

import { type ChatPlace, contextLine } from "./chat-context";
import { localRows, pickerSpans } from "./chat-slash";
import { askSpans, inputSpans } from "./chat-talk";
import type { Display } from "./options";
import { cardLines, conversationRows, filingRows, type Planning, proposalWords } from "./planning";
import { inlineSpans } from "./markdown";
import { type Span } from "./spans";
import { isFoldLine } from "./stream";
import { visibleLines } from "./transcript";
import { clockTime, glyphs } from "./views";

/** The rows a message of the input may take: the input grows up to this many. */
const INPUT_ROWS = 4;

export interface ChatRowsInput {
  readonly planning: Planning;
  readonly place: ChatPlace;
  readonly display: Display;
  /** The cells a row has, after the panel's rule or the dock's margin. */
  readonly width: number;
  /** The rows to fill; null gives the rows the content needs, no more. */
  readonly height: number | null;
  /** The chat has the keyboard: its input shows the cursor. */
  readonly focused: boolean;
  /** The dock's context line also says what `/general` does. */
  readonly dock: boolean;
  readonly lane: LaneProgress | null;
  /** The question of `ask about this` that has focus, or null. */
  readonly pick: number | null;
  /** The clock's now, for the working line's seconds. */
  readonly now: number;
}

const BLANK: Span[] = [];

/** `ask about this` and the questions under it; the picked one has the bar. */
function askRows(input: ChatRowsInput): Span[][] {
  const { place, pick, display, planning } = input;
  // Nothing to pick while dipo works or something asks.
  if (place.questions.length === 0 || planning.answering || planning.asking !== null) return [];
  const { dot, bar } = glyphs(display.ascii);
  return [
    [{ text: "ask about this", role: "subtle" }],
    ...place.questions.map((question, i): Span[] =>
      i === pick
        ? [
            { text: bar, role: "suggest", sel: true },
            { text: ` ${dot} ${question}`, role: "suggest", sel: true },
          ]
        : [{ text: `${dot} ${question}`, role: "subtle" }],
    ),
  ];
}

/**
 * The line above the input while a question block waits (DIPO-557): the panel and the dock do not
 * draw the dialog, so ctrl-q opens Chat full screen with it.
 */
function waitingRow(input: ChatRowsInput): Span[] | null {
  const { planning, display } = input;
  if (planning.waiting === null) return null;
  const { dot } = glyphs(display.ascii);
  const count = planning.waiting === 1 ? "1 question" : `${planning.waiting} questions`;
  return [{ text: ` ? dipo asks ${count} ${dot} ctrl-q answer`, role: "subtle" }];
}

/** The context line: where the chat is written from, subtle, with what `/general` does in the dock. */
function contextRow(input: ChatRowsInput): Span[] {
  const { place, display, width, dock } = input;
  const { dot } = glyphs(display.ascii);
  const left: Span[] = [{ text: ` ${contextLine(place, dot)}`, role: "subtle" }];
  if (!dock || place.item === null) return left;
  const right: Span[] = [{ text: "/general asks without it ", role: "subtle" }];
  const gap = width - left[0]!.text.length - right[0]!.text.length;
  return gap < 1 ? left : [...left, { text: " ".repeat(gap) }, ...right];
}

/**
 * The chat's rows for the panel (`dock` false) or the dock: the context line, the conversation
 * windowed to the last rows that fit, what asks or else the input between its rules. The input is
 * pinned to the bottom; what asks follows the conversation.
 */
export function chatRows(input: ChatRowsInput): Span[][] {
  const { planning, display, width, height, focused, lane } = input;
  const view = planning.view;
  const ascii = display.ascii;
  const head = [contextRow(input)];
  const asking =
    view === null ? [] : askSpans({ planning, width, ascii, proposalLines: proposalWords });
  const filed = [
    ...(view === null ? [] : filingRows(view, lane, width, display)),
    ...cardLines(planning, ascii, 0),
  ];
  const asks = asking.length > 0 ? [] : askRows(input);
  const waiting = waitingRow(input);
  const foot = [
    ...(waiting === null ? [] : [waiting]),
    ...(asking.length > 0
      ? []
      : planning.choosing !== null
        ? pickerSpans(planning.choosing, width, ascii)
        : inputSpans({
            draft: planning.draft,
            width,
            rows: INPUT_ROWS,
            focused,
            recalling: planning.recalling,
            clearing: planning.clearing,
            ascii,
            idle: "tab to type here",
            panel: true,
            menu: planning.menu ?? undefined,
            shortcuts: planning.shortcuts,
          })),
  ];
  const local =
    planning.local === null
      ? []
      : localRows({
          local: planning.local,
          view,
          width,
          ascii,
          now: input.now,
          time: (at) => clockTime(Date.parse(at)),
        }).slice(0, height === null ? undefined : Math.max(3, height - foot.length - 2));
  const below = [...filed, ...asking, ...(asks.length === 0 ? [] : [BLANK, ...asks]), ...local];
  const fixed = head.length + below.length + foot.length;
  const room = height === null ? Infinity : Math.max(0, height - fixed);
  const talk =
    view === null && planning.transcript.length === 0
      ? []
      : conversationRows(planning, width, display, Number.isFinite(room) ? room : 10_000, {
          now: input.now,
          short: true,
          draw: height !== null,
        }).map((row) => [...row.spans]);
  const body = [...head, ...talk, ...below];
  if (height === null) return [...body, ...foot];
  // The foot sits at the bottom, unless something asks and follows the conversation.
  const filler = Math.max(0, height - body.length - foot.length);
  return [...body, ...Array.from({ length: filler }, () => BLANK), ...foot].slice(0, height);
}

/** The first line of the latest answer's prose as spans, for the strip; null without an answer. */
export function latestAnswerLine(planning: Planning): Span[] | null {
  const parts = typeof planning.transcript === "string" ? [] : planning.transcript;
  for (const part of parts.toReversed()) {
    if (part.kind !== "model") continue;
    const line = visibleLines(part.text).find(
      (candidate) => candidate.trim() !== "" && !isFoldLine(candidate),
    );
    if (line !== undefined) return inlineSpans(line.trim());
  }
  return null;
}
