// The chat's rows in the panel, the dock, the strip and the line (DIPO-526, 0024), pure: the
// context line, the conversation as the Plan view draws it (07-plan.txt, DIPO-487), the cards,
// `ask about this`, and the input. The Screen draws the rows; nothing here sends anything.

import type { LaneProgress } from "@dipsaus-orchestrator/contract";

import { type ChatPlace, contextLine } from "./chat-context";
import { composerRows } from "./composer";
import type { Display } from "./options";
import {
  chatBlocksOf,
  conversationRows,
  type Planning,
  proposalBlocks,
  type Row,
} from "./planning";
import { inlineSpans } from "./markdown";
import { type Span, spread } from "./spans";
import { isFoldLine } from "./stream";
import { visibleLines } from "./transcript";
import { glyphs } from "./views";

/** The rows a message of the input may take: the input grows up to this many. */
const INPUT_ROWS = 4;
/** The blank rows between the last block of the conversation and the focused input. */
const INPUT_GAP = 2;

export interface ChatRowsInput {
  readonly planning: Planning;
  readonly place: ChatPlace;
  readonly display: Display;
  /** The cells a row has, after the panel's rule or the dock's one-cell margin. */
  readonly width: number;
  /** The rows to fill; null gives the rows the content needs, no more. */
  readonly height: number | null;
  /** The chat has the keyboard: its input is acc with a cursor. */
  readonly focused: boolean;
  /** The dock's context line also says what `/general` does. */
  readonly dock: boolean;
  readonly lane: LaneProgress | null;
  /** The question of `ask about this` that has focus, or null. */
  readonly pick: number | null;
}

const BLANK: Span[] = [];

/** A card's rows as spans: the bar in acc, the rest in the row's role; a focused card is on sel. */
function rowSpans(row: Row, focused: boolean, bar: string): Span[] {
  const sel = focused ? { sel: true } : {};
  const role = row.role;
  const style = {
    ...(role === undefined ? {} : { role }),
    ...(row.bold === true ? { bold: true } : {}),
    ...sel,
  };
  if (row.text.startsWith(`${bar} `)) {
    return [
      { text: bar, role: "acc", ...sel },
      { text: row.text.slice(bar.length), ...style },
    ];
  }
  return [{ text: row.text, ...style }];
}

/** The input as rows: the prompt, the draft and, with the keyboard, the cursor. */
function inputSpans(input: ChatRowsInput): Span[][] {
  const { planning, focused, width } = input;
  const draft = planning.draft;
  if (!focused && draft === "") {
    return [[{ text: ">", role: "dim" }, { text: " " }, { text: "` to type", role: "dim" }]];
  }
  const rows = composerRows(draft, width + 2, INPUT_ROWS, "> ");
  if (!focused) {
    return rows
      .map((row) => row.replace(/_$/, ""))
      .map((row, i) => [
        { text: i === 0 ? ">" : " ", role: "dim" },
        { text: row.slice(1), role: "dim" },
      ]);
  }
  return rows.map((row, i) => [
    ...(i === 0 ? [{ text: ">", role: "acc" } as Span] : [{ text: " " }]),
    { text: row.slice(1) },
  ]);
}

/** `ask about this` and the questions under it; the picked one has the bar. */
function askRows(input: ChatRowsInput): Span[][] {
  const { place, pick, display } = input;
  if (place.questions.length === 0) return [];
  const { dot, bar } = glyphs(display.ascii);
  return [
    [{ text: "ask about this", role: "dim" }],
    ...place.questions.map((question, i): Span[] =>
      i === pick
        ? [
            { text: bar, role: "acc", sel: true },
            { text: ` ${dot} ${question}`, role: "hi", sel: true },
          ]
        : [{ text: `${dot} ${question}`, role: "dim" }],
    ),
  ];
}

/** The context line, with `/general asks without it` at the right in the dock. */
function contextRow(input: ChatRowsInput): Span[] {
  const { place, display, width, dock } = input;
  const { dot } = glyphs(display.ascii);
  const left: Span[] = [{ text: contextLine(place, dot), role: "dim" }];
  if (!dock || place.item === null) return left;
  return spread(left, [{ text: "/general asks without it ", role: "dim" }], width);
}

/**
 * The chat's rows for the panel (`dock` false) or the dock: the context line, the conversation
 * windowed to the last rows that fit, the cards, `ask about this`, and the input, which is pinned
 * to the bottom while the room has the keyboard and follows the content with the keyboard.
 */
export function chatRows(input: ChatRowsInput): Span[][] {
  const { planning, display, width, height, focused, lane } = input;
  const { bar } = glyphs(display.ascii);
  const view = planning.view;
  const cards =
    view === null
      ? []
      : [
          ...proposalBlocks(view, planning.focused, width + 4, display, lane).flatMap((block) =>
            block.rows.map((row) => rowSpans(row, block.focused === true, bar)),
          ),
          ...chatBlocksOf(planning, width + 2, display, 0).flatMap((block) => block.rows),
        ];
  // While a card waits, its keys are what the footer offers: no questions beside it.
  const asks = planning.chatCards.open.length > 0 ? [] : askRows(input);
  const entry = inputSpans(input);
  const head = [contextRow(input)];
  const fixed =
    head.length + cards.length + (asks.length === 0 ? 0 : asks.length + 1) + entry.length;
  const gap = focused ? INPUT_GAP : 0;
  const room = height === null ? Infinity : Math.max(0, height - fixed - gap);
  const talk =
    view === null
      ? []
      : conversationRows(
          planning,
          width + 2,
          display,
          Number.isFinite(room) ? room : 10_000,
          height !== null,
        ).map((row) => [...row.spans]);
  const body = [...head, ...talk, ...cards, ...(asks.length === 0 ? [] : [BLANK, ...asks])];
  if (height === null)
    return [...body, ...(focused ? Array.from({ length: gap }, () => BLANK) : []), ...entry];
  const filler = Math.max(0, height - body.length - entry.length - gap);
  const middle = focused
    ? [
        ...Array.from({ length: gap }, () => BLANK),
        ...entry,
        ...Array.from({ length: filler }, () => BLANK),
      ]
    : [...Array.from({ length: filler }, () => BLANK), ...entry];
  return [...body, ...middle].slice(0, height);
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
