// Where the chat shows (DIPO-526, 0024, spec P7): the right 56 columns where the room keeps its own
// minimum width beside them, a strip of two rows from 100 columns up to that, the one-row line
// below 100 columns or while the chat is hidden. The strip grows to the dock while the chat has the
// keyboard. Widths are the cells the Frame draws (the terminal's columns less the one it leaves
// free), as the mocks count them. Pure: the Frame and the Screen read the answer.

/** The panel's columns: a faint rule, two spaces and 53 of conversation. */
export const PANEL_WIDTH = 56;
/** The narrowest frame that shows the strip or the dock. */
export const STRIP_MIN_WIDTH = 100;
/** The rows of the strip under its rule. */
export const STRIP_ROWS = 2;

/** The rooms the chat lives in, with the minimum width each keeps (spec P7). */
export type ChatRoom = "desk" | "floor" | "run" | "queue" | "story" | "retro" | "roles";

const ROOM_MINIMUM: Readonly<Record<ChatRoom, number>> = {
  desk: 98,
  floor: 98,
  story: 98,
  roles: 98,
  run: 96,
  queue: 112,
  retro: 112,
};

/** The frame width that shows the panel beside `room`. */
export function panelWidth(room: ChatRoom): number {
  return ROOM_MINIMUM[room] + PANEL_WIDTH;
}

export type ChatPlacement = "panel" | "strip" | "dock" | "line";

/**
 * The chat's place for a frame `width` cells wide: the panel where it fits (it holds the
 * conversation and the input, so the keyboard does not grow it), the strip, or the dock while the
 * chat has the keyboard, from 100 cells, else the line.
 */
export function chatPlacement(options: {
  readonly room: ChatRoom;
  readonly width: number;
  readonly shown: boolean;
  readonly focused: boolean;
}): ChatPlacement {
  const { room, width, shown, focused } = options;
  if (!shown) return "line";
  if (width >= panelWidth(room)) return "panel";
  if (width >= STRIP_MIN_WIDTH) return focused ? "dock" : "strip";
  return "line";
}

/** Where the chat is on the screen, in cells counted from 1 (the wheel's hit test, DIPO-536). */
export interface ChatArea {
  readonly left: number;
  readonly top: number;
  /** The last row; Infinity for the full-screen chat. */
  readonly bottom: number;
}

/** True when a report at (`x`, `y`) lies over `area`. */
export function inChatArea(area: ChatArea | null, x: number, y: number): boolean {
  return area !== null && x >= area.left && y >= area.top && y <= area.bottom;
}

/**
 * The chat's screen area: the panel at the right of the body and the ticker, the dock below the
 * body, the whole screen in Chat full screen; null for the strip and the line, which do not scroll.
 * `bodyTop` is the screen row of the body's first row, `height` the body's and `below` the rows the
 * ticker takes.
 */
export function chatArea(options: {
  readonly placement: ChatPlacement | "full";
  readonly width: number;
  readonly bodyTop: number;
  readonly height: number;
  readonly ticker: number;
  readonly dockRows: number;
}): ChatArea | null {
  const { placement, width, bodyTop, height, ticker, dockRows } = options;
  if (placement === "full") return { left: 1, top: 1, bottom: Infinity };
  if (placement === "panel") {
    return { left: width - PANEL_WIDTH + 1, top: bodyTop, bottom: bodyTop + height + ticker - 1 };
  }
  if (placement === "dock") {
    return { left: 1, top: bodyTop + height, bottom: bodyTop + height + dockRows };
  }
  return null;
}
