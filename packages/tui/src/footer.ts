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
  /** `--ascii`: the keys and labels in ASCII. */
  readonly ascii: boolean;
  /** True while the retro room lists the stories behind a row (DIPO-531). */
  readonly retroList?: boolean;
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
<<<<<<< 74ee78901ae3a919b9ffb7b7a0b530f6a9cc8cbf
  const shown = extras.chat?.focused === true ? "dock" : footerView(mode, view);
=======
  const shown =
    mode.kind === "retro" && extras.retroList === true ? "retroList" : footerView(mode, view);
  const hints: Hint[] = [];
>>>>>>> 5eb68d829a1dc228aa99d44ed9590f931333698d
  const ownKeys: readonly FooterView[] = [
    "dock",
    "path",
    "planning",
    "retro",
    "retroList",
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
<<<<<<< 74ee78901ae3a919b9ffb7b7a0b530f6a9cc8cbf
  hints.push(...registry.filter((hint) => hint.lead !== true));
=======
  hints.push(
    ...footerHints(shown, {
      offline,
      office: state.office !== null,
      hasRow: shown === "desk" ? extras.desk : shown === "queue" ? true : floorHasRow(state),
      planningOpen: state.planning !== null,
      planning: extras.planning,
      narrow: width < 99,
    }),
  );
  if (shown === "overview" && !offline) hints.push(...extras.row);
>>>>>>> 5eb68d829a1dc228aa99d44ed9590f931333698d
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
