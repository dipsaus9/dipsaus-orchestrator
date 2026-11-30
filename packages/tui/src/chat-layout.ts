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
