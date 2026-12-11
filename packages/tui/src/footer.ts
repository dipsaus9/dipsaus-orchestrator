// The footer's key hints (0009, DIPO-308, DIPO-457, DIPO-458): which keys work now, read from the
// key registry in `keys.ts` by view, fitted to the width so the lowest priority goes first and
// `q q quit` never does. Verbs for the focused item print left, three spaces apart; the global keys
// (`esc back`, `O offices`, `q q quit`) print at the right end. Offline only the reading keys stay,
// followed by `actions off while offline`.

import type { OfficeStoreState } from "@dipsaus-orchestrator/client";

import type { ChatPlacement } from "./chat-layout";
import type { RunAction, View } from "./home";
import { type FooterContext, type FooterView, footerHints, type Hint, hintText } from "./keys";
import type { Mode } from "./mode";
import { floorHasRow } from "./overview";

export type { Hint } from "./keys";

/** The gap between two hints. */
export const HINT_GAP = "   ";

/** The footer's two sides as plain text. */
export interface FooterText {
  readonly left: string;
  readonly right: string;
}

/** The hints of one side as one line. */
export function sideText(hints: readonly Hint[], side: "left" | "right"): string {
  return hints
    .filter((hint) => (hint.side ?? "left") === side)
    .map(hintText)
    .join(HINT_GAP);
}

/** The width the hints take on one line, the gap between the sides included. */
function lineWidth(hints: readonly Hint[]): number {
  const left = sideText(hints, "left");
  const right = sideText(hints, "right");
  return left.length + (left !== "" && right !== "" ? HINT_GAP.length : 0) + right.length;
}

/** The hints in their order, without the lowest-priority ones that do not fit in `width`. */
export function fitHints(hints: readonly Hint[], width: number): Hint[] {
  const kept = [...hints];
  while (lineWidth(kept) > width && kept.length > 1) {
    let lowest = 0;
    for (let i = 1; i < kept.length; i++) {
      if ((kept[i]?.priority ?? 0) < (kept[lowest]?.priority ?? 0)) lowest = i;
    }
    kept.splice(lowest, 1);
  }
  return kept;
}

/** The footer as one line of `width` cells: left hints, then the right ones at the end. */
export function footerLine(hints: readonly Hint[], width: number): string {
  const left = sideText(hints, "left");
  const right = sideText(hints, "right");
  if (right === "") return left;
  const gap = Math.max(HINT_GAP.length, width - left.length - right.length);
  return left === "" ? right.padStart(width) : `${left}${" ".repeat(gap)}${right}`;
}

const NEVER = 100;

/** The footer's parts that depend on what is selected or open (DIPO-308). */
export interface FooterExtras {
  /** The keys of an open action prompt; they replace every other hint. */
  readonly prompt: readonly Hint[] | null;
  /** The keys of the selected row or run. */
  readonly row: readonly Hint[];
  /** True when a failed action offers ctrl-r. */
  readonly retry: boolean;
  /** True when the desk has a row selected. */
  readonly desk: boolean;
  /** The planning view's state (DIPO-449). */
  readonly planning: FooterContext["planning"];
  /**
   * The chat in this room (DIPO-526): where it shows, whether it is shown, whether it has the
   * keyboard and the room's name; null where there is no chat.
   */
  readonly chat: {
    readonly placement: ChatPlacement;
    readonly shown: boolean;
    readonly focused: boolean;
    readonly room: string;
  } | null;
  /** The attention list has an item, and a jump or a link left a place to go back to (DIPO-529). */
  readonly attention?: boolean;
  readonly back?: boolean;
  /** `--ascii`: the keys and labels in ASCII. */
  readonly ascii: boolean;
  /** True while the retro room lists the stories behind a row (DIPO-531). */
  readonly retroList?: boolean;
  /** True while the retro room has its watch list focused (DIPO-602). */
  readonly retroWatch?: boolean;
  /** The retro room has watch items to focus (DIPO-602). */
  readonly watchItems?: boolean;
  /** The Queue's view and whether its focus is a milestone's head (DIPO-532). */
  readonly queue?: { readonly view: "now" | "plan"; readonly head: boolean };
  /** The Floor's focus is a BACKGROUND row, which has verbs of its own (DIPO-543). */
  readonly backgroundRow?: boolean;
}

/** The ASCII twins of the footer's key glyphs. */
const ASCII_KEYS: Readonly<Record<string, string>> = {
  "↑↓": "up/down",
  "←→": "left/right",
  "⏎": "enter",
  "↑↓ PgUp PgDn": "up/down PgUp PgDn",
};

/** A hint in ASCII for `--ascii`. */
export function asciiHint(hint: Hint): Hint {
  return {
    ...hint,
    key: ASCII_KEYS[hint.key] ?? hint.key,
    label: hint.label.replaceAll("…", "..."),
  };
}

/** The registry's view for a mode and home view. */
function footerView(mode: Mode, view: View | "detail" | "ended" | "card"): FooterView {
  switch (mode.kind) {
    case "path":
      return "path";
    case "planning":
      return "planning";
    case "retro":
      return "retro";
    case "roles":
      return "roles";
    case "palette":
      return "palette";
    case "help":
      return "help";
    case "confirm-privacy":
      return "privacy";
    case "switcher":
      return "switcher";
    default:
      return view === "ended" ? "detail" : view;
  }
}

/** The footer's hints for the screen, fitted to `width`. */
export function footerKeys(
  mode: Mode,
  view: View | "detail" | "ended" | "card",
  state: OfficeStoreState,
  offline: boolean,
  run: RunAction | null,
  width: number,
  extras: FooterExtras,
): Hint[] {
  const fit = (hints: readonly Hint[]) =>
    fitHints(extras.ascii ? hints.map(asciiHint) : hints, width);
  if (extras.prompt !== null) return fit(extras.prompt);
  const shown =
    extras.chat?.focused === true
      ? "dock"
      : mode.kind === "retro" && extras.retroList === true
        ? "retroList"
        : mode.kind === "retro" && extras.retroWatch === true
          ? "retroWatch"
          : footerView(mode, view);
  const ownKeys: readonly FooterView[] = [
    "dock",
    "path",
    "planning",
    "retro",
    "retroList",
    "retroWatch",
    "roles",
    "palette",
    "help",
    "privacy",
    "switcher",
  ];
  const registry = footerHints(shown, {
    offline,
    office: state.office !== null,
    hasRow: shown === "desk" ? extras.desk : shown === "queue" ? true : floorHasRow(state),
    ...(extras.queue === undefined
      ? {}
      : { queueView: extras.queue.view, queueHead: extras.queue.head }),
    backgroundRow: extras.backgroundRow === true,
    watchItems: extras.watchItems === true,
    attention: extras.attention === true,
    back: extras.back === true,
    planningOpen: state.planning !== null,
    planning: extras.planning,
    chat: extras.chat === null ? null : { ...extras.chat },
    narrow: width < 99,
  });
  // The moves come first, then the focused item's verbs, then the rest of the view's keys.
  const hints: Hint[] = registry.filter((hint) => hint.lead === true);
  if (!ownKeys.includes(shown) && !offline) {
    if (extras.retry || (run?.status === "failed" && run.error?.retryable === true)) {
      hints.push({ key: "^R", label: "retry", priority: 80 });
    }
    // The Floor reads move and open first, then the focused run's verbs (02-floor.txt).
    if (shown !== "overview") hints.push(...extras.row);
  }
  hints.push(...registry.filter((hint) => hint.lead !== true));
  if (shown === "overview" && !offline) hints.push(...extras.row);
  if (!offline) return fit(hints);
  // Offline the keys read as one line: `↑↓ move   ⏎ read   q q quit   actions off while offline`.
  const reading = hints.map((hint): Hint => ({
    ...hint,
    side: "left",
    ...(hint.key === "⏎" ? { label: "read" } : {}),
  }));
  reading.push({ key: "", label: "actions off while offline", priority: NEVER, warning: true });
  return fit(reading);
}
