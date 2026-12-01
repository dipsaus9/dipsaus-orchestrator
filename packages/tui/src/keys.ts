// The one key table of the TUI's actions (0009, DIPO-308, DIPO-458): which key sends which
// command, in which view, as `docs/design/tui-v2/keymap.json` binds it. Lowercase acts on the
// focused item, capitals spend or destroy (`R` run, `X` drop, `D` discard). The desk binds every
// action `office.desk` can list; the live agent detail adds `s` steer and `p` park, the queue `p`
// park and `X` drop, the test checklist `y` pass and `n` fail, and an overview row whose run asks
// offers `a` answer.
//
// On a desk row a key is offered only when the row's `actions` lists its command; a view's row
// binding wins over a global key (`n` rejects a merge, dismisses a proposed story or a decision
// note and declines a next up story; `y` approves a merge, accepts a proposed story and starts a
// next up story). The Desk's preview shows a row's bound actions as buttons with their `button`
// label, the first one primary (DIPO-459). An action no entry binds on its row, or
// whose key an earlier action of the row took, shows its `cli` line in the footer. An answer is
// always a text (0020). The desk's `i` hands the maintainer's quick idea to the audit (0022,
// DIPO-454) on any row. Client and daemon are one binary (0005), so every command in the table
// exists.
//
// The command palette (`palette.tsx`) and the keys overlay (`help.tsx`) read the same table,
// `NAV_KEYS` and `GLOBAL_KEYS` (DIPO-463). Stopping a run has no key: it is a palette row.

import type { DeskAction, DeskItem } from "@dipsaus-orchestrator/contract";

import type { ChatPlacement } from "./chat-layout";

/** Where a key works. */
export type ActionView = "desk" | "detail" | "queue" | "overview" | "checklist";

export type ActionId =
  | "answer"
  | "approve"
  | "reject"
  | "resume"
  | "discard"
  | "drop"
  | "ready"
  | "park"
  | "test"
  | "accept"
  | "dismiss"
  | "dismissNote"
  | "idea"
  | "steer"
  | "pass"
  | "fail"
  | "stop"
  | "nextConfirm"
  | "nextDecline";

/** What the focused item offers: the commands its row, run or story can take. */
export interface RowContext {
  readonly commands: ReadonlySet<string>;
}

const offered =
  (command: string) =>
  (ctx: RowContext): boolean =>
    ctx.commands.has(command);

export interface KeyBinding {
  readonly id: ActionId;
  readonly command: string;
  /** The input the key sends; `D` is Shift-D. */
  readonly key: string;
  /** The word for the action in help and the palette. */
  readonly label: string;
  /** Footer drop order when the width is short: the lowest goes first. */
  readonly priority: number;
  /** True when the focused item offers the action. */
  readonly when: (ctx: RowContext) => boolean;
  readonly views: readonly ActionView[];
  /** Why the palette and the keys overlay list the action as off when `when` is false. */
  readonly why?: string;
  /** Its label on a Desk preview button, `…` when it asks for more (`Reject…`). */
  readonly button?: string;
}

/** A key and its label as the footer and a wide desk row print them: `y approve`. */
export function hintText(entry: { readonly key: string; readonly label: string }): string {
  return entry.key === "" ? entry.label : `${entry.key} ${entry.label}`;
}

/** The table, in the order a row's keys are shown and taken. */
export const KEY_TABLE: readonly KeyBinding[] = [
  {
    id: "answer",
    button: "Answer…",
    label: "answer",
    priority: 85,
    command: "work.answer",
    when: offered("work.answer"),
    key: "a",
    views: ["desk", "detail", "overview"],
  },
  {
    id: "approve",
    button: "Approve",
    why: "no merge waits",
    label: "approve",
    priority: 85,
    command: "gate.approve",
    when: offered("gate.approve"),
    key: "y",
    views: ["desk"],
  },
  {
    id: "reject",
    button: "Reject…",
    why: "no merge waits",
    label: "reject",
    priority: 85,
    command: "gate.reject",
    when: offered("gate.reject"),
    key: "n",
    views: ["desk"],
  },
  {
    id: "accept",
    button: "Accept",
    label: "accept",
    priority: 85,
    command: "idea.accept",
    when: offered("idea.accept"),
    key: "y",
    views: ["desk"],
  },
  {
    id: "dismiss",
    button: "Dismiss",
    label: "dismiss",
    priority: 85,
    command: "idea.dismiss",
    when: offered("idea.dismiss"),
    key: "n",
    views: ["desk"],
  },
  {
    id: "dismissNote",
    button: "Dismiss",
    label: "dismiss",
    priority: 85,
    command: "note.dismiss",
    when: offered("note.dismiss"),
    key: "n",
    views: ["desk"],
  },
  {
    id: "nextConfirm",
    why: "no story is offered as next up",
    label: "start it",
    button: "Start it",
    priority: 85,
    command: "nextUp.confirm",
    when: offered("nextUp.confirm"),
    key: "y",
    views: ["desk"],
  },
  {
    id: "nextDecline",
    why: "no story is offered as next up",
    label: "offer the next one",
    button: "Offer the next one",
    priority: 84,
    command: "nextUp.decline",
    when: offered("nextUp.decline"),
    key: "n",
    views: ["desk"],
  },
  {
    id: "idea",
    label: "idea…",
    priority: 30,
    command: "idea.add",
    when: () => true,
    key: "i",
    views: ["desk"],
  },
  {
    id: "resume",
    button: "Start again",
    why: "not parked",
    label: "start again",
    priority: 85,
    command: "work.resume",
    when: offered("work.resume"),
    key: "r",
    views: ["desk"],
  },
  {
    id: "test",
    button: "Test first",
    why: "no merge to test",
    label: "test",
    priority: 85,
    command: "test.start",
    when: offered("test.start"),
    key: "t",
    views: ["desk"],
  },
  {
    id: "steer",
    label: "steer",
    priority: 72,
    command: "work.steer",
    when: offered("work.steer"),
    key: "s",
    views: ["detail", "overview"],
  },
  {
    id: "park",
    button: "Park…",
    why: "nothing to park",
    label: "park",
    priority: 85,
    command: "story.park",
    when: offered("story.park"),
    key: "p",
    views: ["desk", "detail", "overview", "queue"],
  },
  {
    id: "drop",
    button: "Drop…",
    why: "nothing to drop",
    label: "drop",
    priority: 85,
    command: "story.drop",
    when: offered("story.drop"),
    key: "X",
    views: ["desk", "queue"],
  },
  {
    id: "ready",
    why: "nothing to set Ready",
    label: "set Ready",
    priority: 85,
    command: "story.ready",
    when: offered("story.ready"),
    key: "Y",
    views: ["queue"],
  },
  {
    id: "discard",
    button: "Discard…",
    why: "nothing to discard",
    label: "discard",
    priority: 85,
    command: "work.discard",
    when: offered("work.discard"),
    key: "D",
    views: ["desk"],
  },
  // Stopping a run has no key (0009): it is a palette row, which asks first (`actions.ts`).
  {
    id: "stop",
    label: "stop run",
    priority: 0,
    command: "story.park",
    when: offered("story.park"),
    key: "",
    views: [],
    why: "no run is going",
  },
  {
    id: "pass",
    label: "pass",
    priority: 75,
    command: "test.record",
    when: offered("test.record"),
    key: "y",
    views: ["checklist"],
  },
  {
    id: "fail",
    label: "fail…",
    priority: 75,
    command: "test.record",
    when: offered("test.record"),
    key: "n",
    views: ["checklist"],
  },
];

export function binding(id: ActionId): KeyBinding {
  const found = KEY_TABLE.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no key binding ${id}`);
  return found;
}

/** Whether a desk row carries the target the binding's command needs. */
function hasTarget(entry: KeyBinding, item: DeskItem): boolean {
  switch (entry.command) {
    case "work.answer":
      return item.question !== undefined;
    case "gate.approve":
    case "gate.reject":
      return item.gate !== undefined;
    case "idea.accept":
      return item.idea !== undefined;
    // A rejected idea in IDEAS is dismissed as a proposed story is (DIPO-538).
    case "idea.dismiss":
      return item.idea !== undefined || item.ideaAudit !== undefined;
    case "note.dismiss":
      return item.note !== undefined;
    default:
      return item.story !== undefined;
  }
}

/** One action of a desk row with the key that sends it. */
export interface BoundAction {
  readonly binding: KeyBinding;
  readonly action: DeskAction;
}

/** A desk row's keys, and the actions no key sends, whose command lines the footer shows. */
export interface RowKeys {
  readonly bound: readonly BoundAction[];
  readonly unbound: readonly DeskAction[];
}

/** The keys a desk row offers: only for the commands its `actions` lists. */
export function rowKeys(item: DeskItem): RowKeys {
  const bound: BoundAction[] = [];
  const unbound: DeskAction[] = [];
  for (const action of item.actions) {
    const entry = KEY_TABLE.find(
      (candidate) =>
        candidate.command === action.command &&
        candidate.views.includes("desk") &&
        hasTarget(candidate, item),
    );
    const taken = entry !== undefined && bound.some((other) => other.binding.key === entry.key);
    if (entry === undefined || taken) unbound.push(action);
    else bound.push({ binding: entry, action });
  }
  return { bound, unbound };
}

/**
 * `Ask dipo first` (DIPO-529, P6): a QUESTION's own key, `` ` ``, which opens the dock with the
 * question. It sends no command, so the key table has no entry for it; it stands after `a answer`.
 * The index in `bound` to insert it at, or -1 where the item is no question the maintainer can answer.
 */
export const ASK_FIRST = { key: "`", label: "ask dipo", button: "Ask dipo first" } as const;
export function askFirstAt(item: DeskItem, bound: readonly BoundAction[]): number {
  if (item.kind !== "QUESTION") return -1;
  const answer = bound.findIndex((entry) => entry.binding.id === "answer");
  return answer < 0 ? -1 : answer + 1;
}

/**
 * The keys a view offers without a row's `actions` (the detail's steer and park, the queue's, the
 * desk's quick idea).
 */
export function viewKeys(view: ActionView, ctx?: RowContext): KeyBinding[] {
  return KEY_TABLE.filter(
    (entry) =>
      entry.views.includes(view) &&
      (ctx === undefined || entry.when(ctx)) &&
      ((view !== "detail" && view !== "overview") || entry.id === "steer" || entry.id === "park") &&
      (view !== "queue" || entry.id === "park" || entry.id === "drop" || entry.id === "ready") &&
      (view !== "desk" || entry.id === "idea"),
  );
}

/** The screens a footer key belongs to; `ended` and `detail` share the live agent detail's keys. */
export type FooterView =
  | "path"
  | "privacy"
  | "switcher"
  | "planning"
  | "retro"
  | "retroList"
  | "roles"
  | "palette"
  | "help"
  | "overview"
  | "desk"
  | "queue"
  | "settings"
  | "checklist"
  | "detail"
  | "card"
  | "dock";

/** What the footer's `when` reads about the screen. */
export interface FooterContext {
  readonly offline: boolean;
  /** An office is open. */
  readonly office: boolean;
  /** The view has a row to open: a desk row or a board entry. */
  readonly hasRow: boolean;
  /** The Queue's view, `now` or `plan` (DIPO-532); `plan` when absent. */
  readonly queueView?: "now" | "plan";
  /** The Floor's focus is a BACKGROUND row: its verbs come with the row, not the run's (DIPO-543). */
  readonly backgroundRow?: boolean;
  /** The Queue's focus is a milestone's head: ⏎ folds it (DIPO-532). */
  readonly queueHead?: boolean;
  /** The attention list is not empty: `!` visits it (DIPO-529). */
  readonly attention?: boolean;
  /** A jump or a link left a place: `'` goes back to it (DIPO-529). */
  readonly back?: boolean;
  /** Below 100 columns: the Desk is one list, and ⏎ reads the focused item (DIPO-459). */
  readonly narrow: boolean;
  /** A planning session is open (the `P` key shows). */
  readonly planningOpen: boolean;
  /**
   * The chat in this view (DIPO-526): where it shows, whether it is shown at all and the room's
   * name; null where there is no chat.
   */
  readonly chat: {
    readonly placement: ChatPlacement;
    readonly shown: boolean;
    readonly room: string;
  } | null;
  /** The planning view: whether a session is open, a message is on its way, an end is asked. */
  readonly planning: {
    readonly session: boolean;
    readonly sending: boolean;
    /** The end question is open (`ask`), or the stories that stayed Refined are listed (DIPO-497). */
    readonly ending: "ask" | "listed" | null;
    /** A card has focus (DIPO-487). */
    readonly card: boolean;
    /** The number of the proposal whose form the input holds (DIPO-450). */
    readonly editing: number | null;
    /** The number of the chat card whose text the input holds (DIPO-525). */
    readonly editingCard?: number | null;
    /**
     * The focused card is one of the chat's action cards (DIPO-525): its kind, and for a command
     * card that names a story, the prompt `X` or `D` opens.
     */
    readonly chatCard?: {
      readonly kind: string;
      readonly prompt: "drop" | "discard" | null;
    } | null;
    /** The session has cards: proposals that still need a decision. */
    readonly cards: boolean;
    /**
     * The question dialog is open (DIPO-455): whether a free answer is being typed and whether
     * the Submit row is shown; null without a dialog.
     */
    readonly dialog: { readonly typing: boolean; readonly submit: boolean } | null;
  };
}

/** A key the footer can show: the registry the footer reads, with no per-view lists elsewhere. */
export interface FooterKey {
  readonly id: string;
  /** The key as the footer prints it. */
  readonly key: string;
  /** The word for it in the footer, help and the palette. */
  readonly label: string;
  /** The footer label when it depends on the screen, such as `save proposal 2`. */
  readonly text?: (ctx: FooterContext) => string;
  readonly views: readonly FooterView[];
  readonly when?: (ctx: FooterContext) => boolean;
  /** Footer drop order when the width is short: the lowest goes first, 100 never. */
  readonly priority: number;
  /** `right` for the global keys (esc back, q q quit); the verbs print left. */
  readonly side?: "left" | "right";
  /** Prints before the focused item's own verbs: the moves and `r run now`. */
  readonly lead?: boolean;
  /** The palette's row for the key on the focused item, such as `Expand stream to full screen`. */
  readonly palette?: string;
  /** True when the key works but the screen's mock leaves it out of the footer. */
  readonly hidden?: boolean;
}

/** The views that show a room, with the chat beside, under or below it (DIPO-526). */
const CHAT_VIEWS: readonly FooterView[] = [
  "overview",
  "desk",
  "queue",
  "card",
  "detail",
  "retro",
  "roles",
];
const NEVER = 100;
const asking = (ctx: FooterContext) => ctx.planning.ending === "ask";
const listed = (ctx: FooterContext) => ctx.planning.ending === "listed";
const ended = (ctx: FooterContext) => ctx.planning.ending !== null;
/** The question dialog has the keys (DIPO-455); the input's keys wait under it. */
const inDialog = (ctx: FooterContext) => !ended(ctx) && ctx.planning.dialog !== null;
const typingAnswer = (ctx: FooterContext) => inDialog(ctx) && ctx.planning.dialog?.typing === true;
const choosing = (ctx: FooterContext) => inDialog(ctx) && ctx.planning.dialog?.typing === false;
/** The input has the keys: no end question, no dialog, no card in focus. */
const inInput = (ctx: FooterContext) =>
  !ended(ctx) && ctx.planning.dialog === null && !ctx.planning.card;
const free = (ctx: FooterContext) => inInput(ctx) && ctx.planning.editing === null;
const saving = (ctx: FooterContext) =>
  inInput(ctx) && (ctx.planning.editing !== null || (ctx.planning.editingCard ?? null) !== null);
const chatCard = (ctx: FooterContext) => ctx.planning.chatCard ?? null;
const carding = (ctx: FooterContext) =>
  !ended(ctx) && ctx.planning.dialog === null && ctx.planning.card;
const proposing = (ctx: FooterContext) => free(ctx) && ctx.planning.cards;

/** A footer key for an action of the key table, so the action's key is defined once. */
function fromTable(id: ActionId, footerId: string, views: readonly FooterView[]): FooterKey {
  const { key, label, priority } = binding(id);
  return { id: footerId, key, label, views, priority };
}

/** The footer's keys in the order they print. */
export const FOOTER_KEYS: readonly FooterKey[] = [
  {
    id: "pathOpen",
    key: "⏎",
    label: "open",
    views: ["path"],
    priority: NEVER,
  },
  {
    id: "pathCancel",
    key: "esc",
    label: "cancel",
    views: ["path"],
    priority: NEVER,
  },
  {
    id: "privacyYes",
    key: "y",
    label: "change it",
    views: ["privacy"],
    priority: NEVER,
  },
  {
    id: "privacyKeep",
    key: "any other key",
    label: "keep it",
    views: ["privacy"],
    priority: 50,
  },
  {
    id: "planningEndYes",
    key: "y",
    label: "end the session",
    views: ["planning", "dock"],
    when: asking,
    priority: NEVER,
  },
  {
    id: "planningEndKeep",
    key: "any other key",
    label: "keep it",
    views: ["planning", "dock"],
    when: asking,
    priority: 50,
  },
  {
    id: "planningSend",
    key: "⏎",
    label: "send",
    views: ["planning", "dock"],
    when: free,
    priority: NEVER,
  },
  {
    id: "planningSave",
    key: "⏎",
    label: "save proposal",
    text: (ctx) =>
      ctx.planning.editingCard == null
        ? `save proposal ${ctx.planning.editing}`
        : `save card ${ctx.planning.editingCard}`,
    views: ["planning", "dock"],
    when: saving,
    priority: NEVER,
  },
  {
    id: "planningNewLine",
    key: "shift-⏎",
    label: "new line",
    views: ["planning", "dock"],
    when: inInput,
    priority: 90,
  },
  {
    id: "planningScroll",
    key: "PgUp PgDn",
    label: "scroll",
    views: ["planning", "dock"],
    when: inInput,
    priority: 80,
  },
  {
    id: "planningEnd",
    key: "/end",
    label: "close thread",
    views: ["planning", "dock"],
    when: (ctx) => free(ctx) && ctx.planning.session,
    priority: 70,
  },
  {
    id: "planningCards",
    key: "↑",
    label: "cards",
    views: ["planning", "dock"],
    when: proposing,
    priority: 78,
  },
  {
    id: "planningRail",
    key: "tab",
    label: "stories",
    views: ["planning", "dock"],
    when: (ctx) => free(ctx) && ctx.planning.session,
    priority: 60,
  },
  {
    id: "planningCancelEdit",
    key: "esc",
    label: "cancel the edit",
    views: ["planning", "dock"],
    when: saving,
    priority: 85,
  },
  {
    id: "cardConfirm",
    key: "c",
    label: "confirm",
    text: (ctx) => {
      const card = chatCard(ctx);
      return card === null ? "confirm" : card.kind === "command" ? "copy" : "send";
    },
    views: ["planning", "dock"],
    when: carding,
    priority: NEVER,
  },
  {
    id: "cardCopyText",
    key: "y",
    label: "copy text",
    views: ["planning", "dock"],
    when: (ctx) => {
      const card = chatCard(ctx);
      return carding(ctx) && card !== null && card.kind !== "command";
    },
    priority: 91,
  },
  {
    id: "cardEdit",
    key: "e",
    label: "edit",
    views: ["planning", "dock"],
    when: (ctx) => carding(ctx) && chatCard(ctx)?.kind !== "command",
    priority: 90,
  },
  {
    id: "cardDecline",
    key: "x",
    label: "decline",
    text: (ctx) => (chatCard(ctx) === null ? "decline" : "drop"),
    views: ["planning", "dock"],
    when: (ctx) =>
      carding(ctx) && !(chatCard(ctx)?.kind === "command" && chatCard(ctx)?.prompt !== null),
    priority: 88,
  },
  {
    id: "cardDropStory",
    key: "X",
    label: "drop",
    views: ["planning", "dock"],
    when: (ctx) => carding(ctx) && chatCard(ctx)?.prompt === "drop",
    priority: 88,
  },
  {
    id: "cardDiscardStory",
    key: "D",
    label: "discard",
    views: ["planning", "dock"],
    when: (ctx) => carding(ctx) && chatCard(ctx)?.prompt === "discard",
    priority: 88,
  },
  {
    id: "cardMove",
    key: "↑↓",
    label: "card",
    views: ["planning", "dock"],
    when: carding,
    priority: 80,
  },
  {
    id: "cardInput",
    key: "esc",
    label: "to the input",
    views: ["planning", "dock"],
    when: carding,
    priority: 85,
  },
  {
    id: "listedClose",
    key: "any key",
    label: "close the list",
    views: ["planning", "dock"],
    when: listed,
    priority: 85,
  },
  {
    id: "dialogTake",
    key: "⏎",
    label: "take the answer",
    views: ["planning", "dock"],
    when: typingAnswer,
    priority: NEVER,
  },
  {
    id: "dialogOptions",
    key: "esc",
    label: "back to the options",
    views: ["planning", "dock"],
    when: typingAnswer,
    priority: 85,
  },
  {
    id: "dialogPick",
    key: "⏎",
    label: "pick",
    text: (ctx) => (ctx.planning.dialog?.submit === true ? "send the answers" : "pick"),
    views: ["planning", "dock"],
    when: choosing,
    priority: 90,
  },
  {
    id: "dialogOption",
    key: "↑↓",
    label: "option",
    views: ["planning", "dock"],
    when: choosing,
    priority: 80,
  },
  {
    id: "dialogQuestion",
    key: "←→",
    label: "question",
    views: ["planning", "dock"],
    when: choosing,
    priority: 78,
  },
  {
    id: "dialogLeave",
    key: "esc",
    label: "write a message instead",
    views: ["planning", "dock"],
    when: choosing,
    priority: 70,
  },
  {
    id: "planningSending",
    key: "",
    label: "sending",
    views: ["planning", "dock"],
    when: (ctx) => ctx.planning.sending,
    priority: 60,
  },
  {
    id: "planningBack",
    key: "esc",
    label: "back",
    views: ["planning", "dock"],
    when: free,
    priority: 85,
    side: "right",
  },
  { id: "paletteRun", key: "⏎", label: "run", views: ["palette"], priority: NEVER },
  { id: "paletteChoose", key: "↑↓", label: "choose", views: ["palette"], priority: 70 },
  { id: "helpPalette", key: "⏎", label: "in the palette", views: ["help"], priority: 60 },
  { id: "paletteClose", key: "esc", label: "close", views: ["palette", "help"], priority: 90 },
  { id: "retroPeriod", key: "←→", label: "period", views: ["retro"], priority: 60 },
  { id: "retroTable", key: "tab", label: "tier · type", views: ["retro"], priority: 40 },
  {
    id: "retroOpen",
    key: "⏎",
    label: "stories behind a row",
    views: ["retro"],
    priority: 50,
  },
  {
    id: "retroDiscuss",
    key: "d",
    label: "discuss in a plan",
    views: ["retro", "retroList"],
    priority: 45,
  },
  { id: "retroMove", key: "↑↓", label: "move", views: ["retroList"], priority: 30 },
  { id: "retroStory", key: "⏎", label: "open the story", views: ["retroList"], priority: 60 },
  { id: "rolesMove", key: "↑↓", label: "move", views: ["roles"], priority: 30 },
  { id: "rolesScroll", key: "PgUp PgDn", label: "scroll", views: ["roles"], priority: 25 },
  { id: "rolesChat", key: "c", label: "chat", views: ["roles"], priority: 50 },
  {
    id: "switcherMove",
    key: "↑↓",
    label: "move",
    views: ["switcher"],
    priority: 30,
  },
  {
    id: "switcherOpen",
    key: "⏎",
    label: "open",
    views: ["switcher"],
    priority: 70,
  },
  {
    id: "switcherNew",
    key: "a",
    label: "new path",
    views: ["switcher"],
    priority: 40,
  },

  { id: "cardSection", key: "←→", label: "section", views: ["card"], priority: 60 },
  { id: "cardScroll", key: "↑↓", label: "scroll", views: ["card"], priority: 30 },
  { id: "cardExpand", key: "⏎", label: "expand round", views: ["card"], priority: 50 },
  { id: "cardOpen", key: "o", label: "open on GitHub", views: ["card"], priority: 40 },

  { id: "detailStreams", key: "v", label: "stream", views: ["detail"], priority: 75 },
  { id: "detailScroll", key: "↑↓", label: "scroll", views: ["detail"], priority: 35 },
  { id: "detailFollow", key: "G", label: "follow", views: ["detail"], priority: 45 },
  {
    id: "detailExpand",
    key: "z",
    label: "expand",
    views: ["detail"],
    priority: 25,
    palette: "Expand stream to full screen",
    hidden: true,
  },
  {
    id: "detailCopy",
    key: "c",
    label: "copy id",
    views: ["detail"],
    priority: 20,
    palette: "Copy id",
  },

  { id: "settingsMove", key: "↑↓", label: "move", views: ["settings"], priority: 30 },
  { id: "settingsToggle", key: "⏎", label: "toggle", views: ["settings"], priority: 70 },

  { id: "queueMove", key: "↑↓", label: "move", views: ["queue"], priority: 30, lead: true },
  {
    id: "queueStory",
    key: "⏎",
    label: "story",
    views: ["queue"],
    when: (ctx) => ctx.queueHead !== true,
    priority: 60,
  },
  {
    id: "milestoneFold",
    key: "⏎",
    label: "fold",
    views: ["queue"],
    when: (ctx) => ctx.queueHead === true,
    priority: 60,
  },
  { id: "queueView", key: "←→", label: "view", views: ["queue"], priority: 50 },
  { id: "queueRun", key: "r", label: "run now", views: ["queue"], priority: 70, lead: true },
  {
    id: "queueMark",
    key: "space",
    label: "mark",
    views: ["queue"],
    when: (ctx) => ctx.queueView !== "now",
    priority: 65,
  },
  {
    id: "queueDone",
    key: ".",
    label: "show done",
    views: ["queue"],
    when: (ctx) => ctx.queueView !== "now",
    priority: 20,
  },
  {
    id: "queueCopy",
    key: "c",
    label: "copy id",
    views: ["queue"],
    when: (ctx) => ctx.hasRow,
    priority: 15,
  },

  { id: "checklistStep", key: "↑↓", label: "step", views: ["checklist"], priority: 30 },
  { id: "checklistTick", key: "space", label: "tick", views: ["checklist"], priority: 70 },
  fromTable("pass", "checklistPass", ["checklist"]),
  fromTable("fail", "checklistFail", ["checklist"]),

  {
    id: "deskMove",
    key: "↑↓",
    label: "move",
    views: ["desk", "overview"],
    when: (ctx) => ctx.hasRow,
    priority: 30,
    lead: true,
  },
  {
    id: "deskOpen",
    key: "⏎",
    label: "watch run",
    views: ["overview"],
    when: (ctx) => ctx.hasRow && ctx.backgroundRow !== true,
    priority: 60,
  },
  {
    id: "deskStory",
    key: "⏎",
    label: "open story",
    text: (ctx) => (ctx.narrow ? "read" : "open story"),
    views: ["desk"],
    when: (ctx) => ctx.hasRow,
    priority: 60,
  },

  // The global keys, at the right end of the footer.
  {
    id: "back",
    key: "esc",
    label: "back",
    views: ["switcher", "card", "detail", "settings", "checklist", "retroList", "roles"],
    when: (ctx) => ctx.office,
    priority: 90,
    side: "right",
  },
  // The chat (DIPO-526): `` ` `` gives it the keyboard, `\` shows or hides it. The strip says so itself.
  {
    id: "chat",
    key: "`",
    label: "ask",
    views: CHAT_VIEWS,
    when: (ctx) => ctx.chat !== null,
    priority: 4,
    side: "right",
  },
  {
    id: "toggleChat",
    key: "\\",
    label: "hide chat",
    text: (ctx) => (ctx.chat?.shown === true ? "hide chat" : "show chat"),
    views: CHAT_VIEWS,
    when: (ctx) => ctx.chat !== null && (ctx.chat.placement === "panel" || !ctx.chat.shown),
    priority: 5,
    side: "right",
  },
  {
    id: "attentionNext",
    key: "!",
    label: "next",
    views: CHAT_VIEWS,
    when: (ctx) => ctx.attention === true,
    priority: 4,
    side: "right",
  },
  {
    id: "jumpBack",
    key: "'",
    label: "back to where you were",
    views: CHAT_VIEWS,
    when: (ctx) => ctx.back === true,
    priority: 9,
  },
  {
    id: "dockToRoom",
    key: "tab",
    label: "to the room",
    text: (ctx) => `to the ${ctx.chat?.room.toLowerCase() ?? "room"}`,
    views: ["dock"],
    when: (ctx) => ctx.chat?.placement === "panel",
    priority: 2,
    side: "right",
  },
  {
    id: "chatFullScreen",
    key: "`",
    label: "full screen",
    views: ["dock"],
    priority: 4,
    side: "right",
  },
  { id: "dockHelp", key: "?", label: "keys", views: ["dock"], priority: 32, side: "right" },
  {
    id: "palette",
    key: ":",
    label: "commands",
    views: ["overview", "desk", "queue", "retro", "roles"],
    priority: 35,
    side: "right",
  },
  {
    id: "help",
    key: "?",
    label: "keys",
    views: ["overview", "desk", "queue", "retro", "roles", "detail", "card"],
    priority: 95,
    side: "right",
  },
  // The mocks of the Floor, the Run and the story reader end in `? keys`; offline `q q quit` stays.
  {
    id: "quitOffline",
    key: "q q",
    label: "quit",
    views: ["overview", "desk", "queue", "detail", "card"],
    when: (ctx) => ctx.offline,
    priority: NEVER,
    side: "right",
  },
  {
    id: "quit",
    key: "q q",
    label: "quit",
    views: ["switcher", "retroList", "roles", "settings", "checklist"],
    priority: NEVER,
    side: "right",
  },
];

/** The keys the footer keeps while offline: reading still works, actions are off (0009). */
const OFFLINE_KEYS: ReadonlySet<string> = new Set([
  "deskMove",
  "deskOpen",
  "deskStory",
  "queueMove",
  "queueStory",
  "milestoneFold",
  "queueView",
  "switcherMove",
  "cardSection",
  "cardScroll",
  "detailScroll",
  "detailFollow",
  "detailStreams",
  "settingsMove",
  "checklistStep",
  "retroPeriod",
  "retroTable",
  "retroOpen",
  "retroMove",
  "retroStory",
  "rolesMove",
  "rolesScroll",
  "back",
  "quit",
  "quitOffline",
]);

/** A footer hint: the key in acc, its label, and the side it prints on (DIPO-458). */
export interface Hint {
  readonly key: string;
  readonly label: string;
  /** Footer drop order when the width is short: the lowest goes first, 100 never. */
  readonly priority: number;
  /** Verbs for the focused item print left, the global keys right. */
  readonly side?: "left" | "right";
  /** A hint that is a warning, such as `actions off while offline`, prints in err. */
  readonly warning?: boolean;
  /** Prints before the focused item's own verbs. */
  readonly lead?: boolean;
}

/** The footer hints of `view` in print order; offline only the reading keys stay (keymap.json). */
export function footerHints(view: FooterView, ctx: FooterContext): Hint[] {
  return FOOTER_KEYS.filter(
    (entry) =>
      entry.views.includes(view) &&
      entry.hidden !== true &&
      (entry.when?.(ctx) ?? true) &&
      (!ctx.offline || OFFLINE_KEYS.has(entry.id)),
  ).map((entry) => ({
    key: entry.key,
    label: typeof entry.text === "function" ? entry.text(ctx) : entry.label,
    priority: entry.priority,
    ...(entry.side === undefined ? {} : { side: entry.side }),
    ...(entry.lead === true ? { lead: true } : {}),
  }));
}

/** Where a navigation key goes: the rooms of the Frame, the Plan view and the offices. */
export type NavTo = "desk" | "overview" | "queue" | "retro" | "planning" | "roles" | "offices";

export interface NavKey {
  readonly id: NavTo;
  readonly key: string;
  readonly label: string;
}

/** The keys that go to a room or view from anywhere; the palette's GO TO and the keys overlay read them. */
export const NAV_KEYS: readonly NavKey[] = [
  { id: "desk", key: "1", label: "Desk" },
  { id: "overview", key: "2", label: "Floor" },
  { id: "queue", key: "3", label: "Queue" },
  { id: "retro", key: "4", label: "Retro" },
  { id: "planning", key: "5", label: "Chat" },
  { id: "roles", key: "6", label: "Roles" },
  { id: "offices", key: "O", label: "Open offices…" },
];

/** A key that moves, and the global keys the keys overlay prints next to the focused item's. */
export interface PlainKey {
  readonly key: string;
  readonly label: string;
}

export const MOVE_KEYS: readonly PlainKey[] = [
  { key: "↑↓ jk", label: "move" },
  { key: "⏎", label: "open" },
  { key: "esc", label: "back" },
];

const ROOMS: readonly NavTo[] = ["desk", "overview", "queue", "retro"];
const roomKeys = NAV_KEYS.filter((nav) => ROOMS.includes(nav.id)).map((nav) => nav.key);

/** The keys that work anywhere: the rooms as one range, then the other NAV_KEYS and the tools. */
export const GLOBAL_KEYS: readonly PlainKey[] = [
  { key: `${roomKeys[0]}–${roomKeys.at(-1)}`, label: "rooms" },
  ...NAV_KEYS.filter((nav) => !ROOMS.includes(nav.id)).map((nav) => ({
    key: nav.key,
    label: nav.label.replace("Open ", "").replace("…", "").toLowerCase(),
  })),
  { key: ": ctrl-k", label: "all commands" },
  { key: "?", label: "keys" },
  { key: "q q", label: "quit (daemon keeps working)" },
];
