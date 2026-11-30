// The chat in every room (DIPO-526, 0024): its state (shown or hidden with `\`, the keyboard in the
// room or in the chat with `` ` ``), and the four ways it shows: the panel at the right of the room,
// the strip of two rows above the ticker, the dock the strip grows to while the chat has the
// keyboard, and the one-row line. The rows are `chat-rows.ts`; the viewer keeps the choice
// between runs (`viewer.ts`).

import { Box, type Key } from "ink";
import { useEffect, useRef, useState } from "react";

import type { ChatPlace } from "./chat-context";
import { type ChatPlacement, type ChatRoom, PANEL_WIDTH } from "./chat-layout";
import { latestAnswerLine } from "./chat-rows";
import { Colored } from "./colour";
import type { Display } from "./options";
import type { Planning } from "./planning";
import { tokensText } from "./stream";
import { type Span, SpanLine, spread } from "./spans";
import type { ViewerStore } from "./viewer";
import { glyphs } from "./views";

export interface Chat {
  /** The chat shows as a panel, a strip or a line; off leaves only the line. */
  readonly shown: boolean;
  /** The chat has the keyboard: its input takes every key. */
  readonly focused: boolean;
  /** The question of `ask about this` that has focus, or null. */
  readonly pick: number | null;
  /** Answers the maintainer has seen: the turns of the thread the chat showed. */
  readonly seen: number;
  /** `\`: shows or hides the chat. */
  toggle(): void;
  /** `` ` ``: gives the chat the keyboard, showing it first when it is hidden. */
  focus(): void;
  /** Esc: gives the keyboard back to the room. */
  blur(): void;
  setPick(pick: number | null): void;
  /** Marks the answers up to `turns` as seen. */
  see(turns: number): void;
}

/** The chat's state; `shown` is the viewer's own and survives a restart. */
export function useChat(viewer: ViewerStore): Chat {
  const [shown, setShown] = useState(() => viewer.load().chat);
  // The keyboard in the chat comes back after a restart, with the draft (DIPO-529).
  const [focused, setFocused] = useState(() => viewer.load().dock);
  const keepFocus = (next: boolean) => {
    setFocused(next);
    viewer.save({ ...viewer.load(), dock: next });
  };
  const [pick, setPick] = useState<number | null>(null);
  const [seen, setSeen] = useState(0);
  const remember = (next: boolean) => {
    setShown(next);
    viewer.save({ ...viewer.load(), chat: next });
  };
  return {
    shown,
    focused,
    pick,
    seen,
    toggle: () => {
      remember(!shown);
      if (shown) keepFocus(false);
    },
    focus: () => {
      if (!shown) remember(true);
      keepFocus(true);
    },
    blur: () => {
      keepFocus(false);
      setPick(null);
    },
    setPick,
    see: (turns) => setSeen((held) => Math.max(held, turns)),
  };
}

/** Marks the answers seen while the panel, the dock or the full screen shows them. */
export function useSeen(chat: Chat, visible: boolean, turns: number): void {
  const held = useRef(chat);
  held.current = chat;
  useEffect(() => {
    if (visible) held.current.see(turns);
  }, [visible, turns]);
}

/** The panel: `PANEL_WIDTH` columns of rows, a faint rule and two spaces before each. */
export function ChatPanel(props: {
  readonly rows: readonly (readonly Span[])[];
  readonly display: Display;
}) {
  const { rows, display } = props;
  return (
    <Box flexDirection="column" width={PANEL_WIDTH} flexShrink={0}>
      {rows.map((row, i) => (
        <SpanLine
          key={i}
          display={display}
          spans={[{ text: "│", role: "faint" }, { text: "  " }, ...row]}
        />
      ))}
    </Box>
  );
}

/** The dock and the strip's rows under a full-width rule. */
export function ChatBlock(props: {
  readonly rows: readonly (readonly Span[])[];
  readonly display: Display;
  readonly width: number;
}) {
  const { rows, display, width } = props;
  const rule = display.ascii ? "-" : "─";
  return (
    <Box flexDirection="column">
      <Colored display={display} role="faint" wrap="truncate-end">
        {rule.repeat(Math.max(0, width))}
      </Colored>
      {rows.map((row, i) => (
        // A selected row (a focused card) has its shade start at the margin.
        <SpanLine
          key={i}
          display={display}
          spans={[{ text: " ", ...(row[0]?.sel === true ? { sel: true } : {}) }, ...row]}
        />
      ))}
    </Box>
  );
}

/** The strip's two rows: the latest answer's first line and the input (`09-queue-chat-strip.txt`). */
export function stripRows(
  planning: Planning,
  place: ChatPlace,
  display: Display,
  width: number,
): Span[][] {
  const { dot, ellipsis } = glyphs(display.ascii);
  const answer = latestAnswerLine(planning);
  const hint = `\` to ask about ${place.label}${place.item === null ? "" : ` ${dot} ${place.item}`}`;
  const room = width - 1;
  const first: Span[] =
    answer === null
      ? []
      : spread(
          [
            { text: "●", role: "acc" },
            { text: " " },
            ...fit(answer, room - "● ".length - " ⏎ more ".length, ellipsis),
          ],
          [{ text: "⏎ more ", role: "dim" }],
          room,
        );
  const draft = planning.draft.split("\n").join(" ");
  const second = spread(
    [
      { text: ">", role: "dim" },
      { text: " " },
      draft === "" ? { text: hint, role: "dim" } : { text: draft, role: "dim" },
    ],
    [{ text: "\\ hide ", role: "dim" }],
    room,
  );
  return [first, second];
}

/** `spans` cut to `width` cells with an ellipsis. */
function fit(spans: readonly Span[], width: number, ellipsis: string): Span[] {
  const total = spans.reduce((n, span) => n + span.text.length, 0);
  if (total <= width) return [...spans];
  const out: Span[] = [];
  let left = Math.max(0, width - ellipsis.length);
  for (const span of spans) {
    if (left <= 0) break;
    out.push(span.text.length <= left ? span : { ...span, text: span.text.slice(0, left) });
    left -= span.text.length;
  }
  out.push({ text: ellipsis });
  return out;
}

/** What the line says while dipo answers: tokens so far and seconds since the message. */
export function answeringWords(planning: Planning, now: number, dot: string): string {
  const view = planning.view;
  if (view === null) return "";
  const sent = (view.messages ?? []).map((message) => Date.parse(message.at));
  const since = Math.max(Date.parse(view.startedAt), ...sent);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  const tokens = view.usage.inputTokens + view.usage.outputTokens;
  return ` ${dot} ${tokensText(tokens)} tokens ${dot} ${seconds}s`;
}

/**
 * The chat line (`07-states.txt`, C5), the row above the ticker while the chat is hidden or the
 * terminal is below 100 cells: the invitation, the answer in progress, or an answer not seen yet.
 */
export function lineRow(options: {
  readonly planning: Planning;
  readonly place: ChatPlace;
  readonly display: Display;
  readonly width: number;
  readonly now: number;
  readonly unseen: boolean;
}): Span[] {
  const { planning, place, display, width, now, unseen } = options;
  const { dot } = glyphs(display.ascii);
  // A worker's question reads as the story's: `DIPO-512's question`.
  const item =
    place.item !== null && place.state === "QUESTION" ? `${place.item}'s question` : place.item;
  const where = `${place.label}${item === null ? "" : ` ${dot} ${item}`}`;
  const answering = planning.view?.state === "working";
  const key: Span = { text: "`", role: "acc" };
  if (answering) {
    return spread(
      [
        { text: " " },
        { text: "●", role: "acc" },
        { text: ` dipo is answering about ${where}` },
        { text: answeringWords(planning, now, dot), role: "dim" },
      ],
      [key, { text: " watch", role: "dim" }],
      width,
    );
  }
  const ask: Span[] = [
    { text: " " },
    { text: ">", role: "acc" },
    { text: " " },
    {
      text: planning.draft === "" ? `ask about ${where}` : planning.draft.split("\n").join(" "),
      role: "dim",
    },
  ];
  const right: Span[] = [
    ...(unseen ? [{ text: "◆", role: "acc" } as Span, { text: " 1 new answer in Chat   " }] : []),
    key,
    { text: " chat", role: "dim" },
  ];
  return spread(ask, right, width);
}

/** What the Screen needs to draw the chat: its state, the place and where it shows. */
export interface ChatView {
  readonly chat: Chat;
  readonly place: ChatPlace;
  /** The room the chat is in, or null where there is no chat: the full-screen view, Offices. */
  readonly room: ChatRoom | null;
  readonly placement: ChatPlacement;
}

/** True while no card, form, dialog or end question has the keys: Esc and Tab are the chat's own. */
function idle(planning: Planning): boolean {
  return (
    planning.asking === null &&
    planning.editing === null &&
    planning.dialog === null &&
    planning.ending === null
  );
}

/**
 * The arrows and Enter that pick one of the questions under `ask about this`; true when a key was
 * taken. Down goes into the questions and Up back out of them; Up from the input recalls the
 * earlier messages (DIPO-546).
 */
function pickKey(chat: Chat, planning: Planning, asks: readonly string[], key: Key): boolean {
  if (planning.draft !== "" || planning.answering || asks.length === 0) return false;
  const pick = chat.pick;
  if (key.downArrow) {
    chat.setPick(pick === null ? 0 : Math.min(asks.length - 1, pick + 1));
    return true;
  }
  if (key.upArrow && pick !== null) {
    chat.setPick(pick === 0 ? null : pick - 1);
    return true;
  }
  if (key.return && pick !== null) {
    const question = asks[pick];
    chat.setPick(null);
    if (question !== undefined) planning.ask(question);
    return true;
  }
  return false;
}

/**
 * A key while the chat has the keyboard (DIPO-526): `` ` `` again opens Chat full screen, Esc and
 * Tab give the keyboard back to the room, and with an empty input and no card the arrows pick one
 * of the questions under `ask about this`; Enter on a picked one sends it. Everything else is the
 * chat's input, cards and dialogs, as in the full-screen view.
 */
export function chatKey(options: {
  readonly chat: Chat;
  readonly planning: Planning;
  readonly place: ChatPlace;
  readonly input: string;
  readonly key: Key;
  readonly fullScreen: () => void;
}): void {
  const { chat, planning, place, input, key } = options;
  const free = idle(planning);
  if (free && input === "`") {
    chat.blur();
    options.fullScreen();
    return;
  }
  if (free && key.escape) {
    // Esc stops an answer in progress and clears a recalled message; with neither it gives the
    // keys back to the room.
    if (chat.pick !== null) chat.setPick(null);
    else if (planning.answering || planning.recalling) planning.onKey(input, key);
    else chat.blur();
    return;
  }
  if (free && key.tab) {
    chat.blur();
    return;
  }
  if (free && pickKey(chat, planning, place.questions, key)) return;
  if (chat.pick !== null) chat.setPick(null);
  planning.onKey(input, key);
}
