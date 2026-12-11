// The TUI root (0009): the header with office, daemon state and connection, the mode
// that shows, and the footer with the keys that work now. The wiring only (DIPO-443): the mode
// reducer is `mode.ts`; the modes around home (the office switcher, the typed path, the privacy
// confirmation) are `modes.tsx`; home, with the overview, the queue, the desk, the checklist, the
// privacy settings and the agent detail, is `home.tsx`; the hints are `footer.ts`.
//
// Shift-Tab opens Chat full screen from a room or from the focused chat, and goes back from it (DIPO-572).
// Global keys (keymap.json, DIPO-458): `1` Desk, `2` Floor, `3` Queue, `4` Retro (`retro.tsx`,
// DIPO-453), `5` the planning view (`planning.tsx`, DIPO-449), `6` Roles (`roles.tsx`, DIPO-473), `O` Offices, `q` twice within 2 s
// quits, Ctrl+C quits. `:` and Ctrl-K open the command palette (`palette.tsx`), which also lists
// the settings, and `?` the keys overlay (`help.tsx`, DIPO-463). Action keys are off while offline.
// On the daemon screens only their keys work: `r` restarts a stopped daemon, `l` opens its log,
// `c` copies the backup path. Each view's keys are in the header of its file (`home.tsx` holds the
// handlers; the key table is `keys.ts`).
//
// An action is done only when the office stream passes its reply cursor (read-your-writes). An
// error shows in the footer; a retryable one offers Ctrl-R, which sends the same request again
// with the same request id. The store's state is taken at most 10 times per second.

import { type CopyResult, copyVerb } from "./clipboard";
import type { OfficeStore, OfficeStoreState } from "@dipsaus-orchestrator/client";
import {
  type ChatContext,
  type Clock,
  type Cursor,
  type EngineError,
  type OfficeId,
  type RequestId,
  type RunRecord,
  type StoryKey,
  type StoryRefValue,
  type StoryView,
  type Verdict,
} from "@dipsaus-orchestrator/contract";
import { type Key, useWindowSize } from "ink";
import { useEffect, useReducer, useRef, useState } from "react";

import {
  type ActionTarget,
  type CommandOutcome,
  type CommandRequest,
  type LossesOutcome,
  type LossesRequest,
  useActions,
} from "./actions";
import { useBatchedState } from "./batch";
import { chatKey, type ChatView, useChat } from "./chat";
import { chatContext, chatPlace, type ChatPlace } from "./chat-context";
import { useFocus } from "./focus";
import {
  type ChatRoom,
  chatPlacement,
  PANEL_WIDTH,
  panelWidth,
  STRIP_MIN_WIDTH,
} from "./chat-layout";
import type { ReadChain, ReadGate } from "./chain";
import type { Link } from "./links";
import type { ReadMilestones } from "./milestones";
import type { QueueView } from "./queue";
import { type ReadDesk } from "./desk";
import { type ReadOutput, type ReadPrompt } from "./detail";
import { type Home, leavesOverlay, useHome } from "./home";
import { bodyTop } from "./frame";
import { useKeys, useQuitKey } from "./input";
import { type MouseEvent, useMouse } from "./mouse";
import { type ReadDigest } from "./digest";
import type { ActionId } from "./keys";
import { initialMode, type Mode, type ModeAction, modeReducer, typesText } from "./mode";
import { useOverlays } from "./overlays";
import {
  type Planning,
  type PlanningArgs,
  type ReadHistory,
  type ReadThreads,
  usePlanning,
} from "./planning";
import { type ReadRetro, useRetro } from "./retro";
import type { ReadMemory } from "./memory";
import { type ReadRoles, useRoles } from "./roles";
import { memoryViewerStore, type ViewerRoom, type ViewerStore } from "./viewer";
import {
  type ModeKeys,
  onConfirmPrivacyKey,
  onPathKey,
  onSwitcherKey,
  selectedOfficeIndex,
} from "./modes";
import type { Display } from "./options";
import { Screen } from "./screen";
import { Loading, type Open, useLoading } from "./loading";
import { daemonScreen, databaseHeld } from "./states";
import { glyphs, isOffline } from "./views";
import type { DiffOutcome } from "./story-card";

/** The mode an overlay sits over: the chat is in the room under it. */
function overlaid(mode: Mode): Mode {
  return mode.kind === "palette" || mode.kind === "help" ? { kind: mode.back } : mode;
}

/**
 * The room the chat is in, or null where there is none: the full-screen Chat, Offices, a typed
 * path, the privacy question, the settings and a daemon screen (DIPO-526).
 */
function chatRoomOf(
  mode: Mode,
  home: Home,
  screen: ReturnType<typeof daemonScreen>,
  place: ChatPlace,
): ChatRoom | null {
  const under = overlaid(mode);
  if (screen !== null || under.kind === "planning" || under.kind === "switcher") return null;
  if (under.kind === "path" || under.kind === "confirm-privacy") return null;
  if (under.kind === "home" && home.view === "settings") return null;
  return place.room === "chat" ? null : place.room;
}

/** The keys of every room: `!` and `'` of focus, Tab, Shift-Tab and `\\` of the chat; true when one took the key. */
function onFocusKey(
  input: string,
  key: Key,
  ctx: {
    readonly home: Home;
    readonly focus: ReturnType<typeof useFocus>;
    readonly chat: ReturnType<typeof useChat>;
    readonly room: ChatRoom | null;
    readonly focusChat: () => void;
  },
): boolean {
  const { home, focus, chat, room } = ctx;
  if (input === "!" && !home.filterEditing) focus.next();
  else if (input === "'" && focus.canBack && !home.filterEditing) focus.back();
  else if (room !== null && key.tab) ctx.focusChat();
  else if (room !== null && input === "\\") chat.toggle();
  else return false;
  return true;
}

/** The room a restart opens again, or null while the mode is none of the rooms (Offices, settings). */
function roomKept(mode: Mode, view: Home["view"]): ViewerRoom | null {
  if (mode.kind === "retro" || mode.kind === "roles" || mode.kind === "planning") return mode.kind;
  if (mode.kind !== "home" || view === "settings") return null;
  return view === "checklist" ? "desk" : view;
}

/** The global keys of the planning view, the retro room and the Roles room. */
const ROOM_KEYS = { "4": "retro", "5": "planning", "6": "roles" } as const;

export type ActionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly message: string };

/** What `work.run` answered, as far as the TUI shows it. */
export interface RunResult {
  readonly started: readonly { readonly story: string; readonly run: string }[];
  readonly skipped: readonly { readonly story: string; readonly reason: string }[];
}

/** A command reply; a failure on the client side comes back as an error too. */
export type RunOutcome =
  | { readonly ok: true; readonly result: RunResult; readonly cursor?: Cursor }
  | { readonly ok: false; readonly error: EngineError };

export interface RunRequest {
  readonly office: OfficeId;
  /** Omitted: the engine picks the next Ready story. */
  readonly stories?: readonly StoryRefValue[];
  readonly requestId: RequestId;
}

/** One `office.setPrivacy`: `key` is the setting name, such as `storePrompts`. */
export interface PrivacyRequest {
  readonly office: OfficeId;
  readonly key: string;
  readonly value: boolean;
  readonly requestId: RequestId;
}

/** A story's view and runs, as `story.detail` answers (DIPO-81). */
export type StoryOutcome =
  | {
      readonly ok: true;
      readonly result: {
        readonly view: StoryView;
        readonly runs: readonly RunRecord[];
        /** The story's decided gates with their review rounds (0002). */
        readonly verdicts?: readonly Verdict[];
      };
    }
  | { readonly ok: false; readonly error: EngineError };

/** The commands the TUI sends; `run` builds them on the client session. */
export interface TuiActions {
  /** `work.outputRange` for the live agent detail (0005). */
  readOutput: ReadOutput;
  /** `work.prompt` for the prompt pane of the live agent detail (DIPO-137). */
  readPrompt: ReadPrompt;
  /** `story.detail`: the runs of a story that is not running, to open its latest (DIPO-81). */
  readStory(request: {
    readonly office: OfficeId;
    readonly story: StoryKey;
  }): Promise<StoryOutcome>;
  /** `story.diff`: the diff of a story's branch, for the story reader's Diff section (DIPO-462). */
  readDiff(request: { readonly office: OfficeId; readonly story: StoryKey }): Promise<DiffOutcome>;
  /** `office.open` for a path the maintainer typed. */
  openPath(path: string): Promise<ActionResult<OfficeId>>;
  /** `office.setPrivacy` for the setting the maintainer confirmed (DIPO-136). */
  setPrivacy(request: PrivacyRequest): Promise<ActionResult<null>>;
  /** `work.run` with `origin: "tui"` and the given request id (0009). */
  runStories(request: RunRequest): Promise<RunOutcome>;
  /** One command of the desk, the detail or the queue (`actions.ts`, DIPO-308). */
  sendCommand(request: CommandRequest): Promise<CommandOutcome>;
  /** `story.losses` before a discard, or a drop that deletes the branch. */
  readLosses(request: LossesRequest): Promise<LossesOutcome>;
  /** `office.desk` (DIPO-158). */
  readDesk: ReadDesk;
  /** `office.chain`: the dependency graph for the Floor and the Queue (DIPO-460). */
  readChain: ReadChain;
  /** `office.milestones`: what the Queue's `now` and `plan` show (DIPO-532). */
  readMilestones: ReadMilestones;
  /** The Queue's view the maintainer left it on, kept between runs (DIPO-532). */
  readonly queueView: {
    read(): QueueView;
    write(view: QueueView): void;
  };
  /** `story.gate`: the selected Queue story's gate (DIPO-460). */
  readGate: ReadGate;
  /** `office.digest` from the time this TUI last saw the office (`digest.ts`). */
  readDigest: ReadDigest;
  /** `office.retro` (DIPO-453). */
  readRetro: ReadRetro;
  /** `office.roles` (DIPO-473). */
  readRoles: ReadRoles;
  /** `office.memory`: the rules, their refused lines and the watch list (DIPO-602). */
  readMemory: ReadMemory;
  /** `chat.history`: the maintainer's earlier messages, for Up in the chat (DIPO-546). */
  readHistory: ReadHistory;
  /** `chat.threads`: the office's open threads, for `/resume` (DIPO-547). */
  readThreads: ReadThreads;
  /** A fresh request id for a new action; a retry reuses the old one. */
  newRequestId(): RequestId;
  /** Puts text on the clipboard (`c`, DIPO-458). */
  copy(text: string): Promise<CopyResult>;
  /** Says whether the chat has the keyboard: mouse reporting is off then, for the terminal's drag (DIPO-562). */
  mouse?(chatKeys: boolean): void;
  /** Starts the stopped daemon; resolves to why it did not start, or null (DIPO-458). */
  restartDaemon(): Promise<string | null>;
  /** Opens the daemon's log outside the TUI; resolves to why it did not open, or null. */
  openLog(): Promise<string | null>;
  /** Opens a PR's https URL in the browser (`o` on the Desk); resolves to why it did not, or null. */
  openUrl(url: string): Promise<string | null>;
  /** What this viewer keeps between runs: whether the chat shows, and the chat's drafts (DIPO-526). */
  readonly viewer?: ViewerStore;
}

export interface AppProps {
  readonly store: OfficeStore;
  readonly clock: Clock;
  readonly display: Display;
  readonly actions: TuiActions;
  /** Called once when the maintainer quits. */
  readonly onQuit: () => void;
  /** Start in the switcher, for example when no office could be chosen. */
  readonly startInSwitcher?: boolean;
  /**
   * Opens the office itself once the daemon runs and the store knows its offices (DIPO-555): the
   * one named, else the first registered, else the switcher. Without it the store has an office
   * open, or the App starts in the switcher.
   */
  readonly open?: Open;
  /** The TUI's own version; a daemon that runs another one shows the loading screen (DIPO-556). */
  readonly version?: string;
  /** Bytes an output pane keeps while it follows the tail; `OUTPUT_TAIL_BYTES` by default. */
  readonly outputTailBytes?: number;
}

/** The action prompts of the office, with the two helpers the views start actions with. */
function useAppActions(
  store: OfficeStore,
  actions: TuiActions,
  state: OfficeStoreState,
  ellipsis: string,
  setMessage: (message: string | null) => void,
) {
  const offline = isOffline(state);
  const acts = useActions({
    store,
    sendCommand: actions.sendCommand,
    readLosses: actions.readLosses,
    newRequestId: actions.newRequestId,
    offline,
    office: state.office,
    cursor: state.cursor,
    snapshots: state.snapshots,
    ellipsis,
  });
  /** Starts a key table action, or says why it is off. */
  const act = (id: ActionId, target: ActionTarget) => {
    setMessage(null);
    acts.start(id, target);
  };
  /** True, with the footer saying so, while offline: the caller sends nothing. */
  const refusedOffline = (): boolean => {
    if (offline) setMessage("offline: actions are disabled");
    return offline;
  };
  return { acts, act, refusedOffline };
}

/**
 * The keys of a daemon screen (`states.tsx`): `r` restarts a stopped daemon, `l` opens its log,
 * `c` copies the backup path; only these and quit work there. The loading screen has only quit, and
 * with the database held the log and the backup path (DIPO-555).
 */
function onDaemonScreenKey(
  screen: "stopped" | "database" | "loading",
  input: string,
  ctx: {
    readonly actions: TuiActions;
    readonly state: OfficeStoreState;
    readonly ellipsis: string;
    readonly setMessage: (message: string | null) => void;
  },
): void {
  const { actions, state, setMessage } = ctx;
  const report = (done: string) => (failure: string | null) => setMessage(failure ?? done);
  if (screen === "stopped" && input === "r") {
    setMessage(`starting the daemon${ctx.ellipsis}`);
    void actions.restartDaemon().then(report("daemon started; reconnecting"));
  } else if (input === "l" && screen !== "loading") {
    void actions.openLog().then(report("opened the daemon log"));
  } else if (screen === "database" && input === "c" && state.database?.backup !== undefined) {
    const { backup } = state.database;
    void actions.copy(backup).then((result) => setMessage(`${copyVerb(result)} ${backup}`));
  }
}

/**
 * The wheel over the chat scrolls it (DIPO-536); otherwise only the Desk answers the mouse (DIPO-515), and only where its keys act: not while a prompt, a
 * steer or an overlay has the keys, not on a daemon screen, not offline. It always has the rooms
 * band above it.
 */
function useDeskMouse(
  state: OfficeStoreState,
  free: boolean,
  home: Home,
  planning: Planning,
): void {
  useMouse((event: MouseEvent) => {
    // The wheel over the chat scrolls it, whatever has the keyboard (DIPO-536).
    if (planning.wheel(event)) return;
    if (!free || home.steering.draft !== null) return;
    if (daemonScreen(state) !== null || isOffline(state)) return;
    home.onDeskMouse(event, bodyTop(true));
  });
}

/**
 * What the planning view needs of the app besides the store: its way home and to itself, and for the
 * chat's cards the clock and the drop and discard prompts (DIPO-525).
 */
function planningArgs(
  clock: Clock,
  dispatch: (action: ModeAction) => void,
  acts: ReturnType<typeof useActions>,
) {
  return {
    clock,
    startPrompt: (action: "drop" | "discard", story: string) => {
      dispatch({ type: "home" });
      return acts.start(action, { story });
    },
  };
}

type SharedArgs = Pick<
  PlanningArgs,
  "store" | "actions" | "state" | "setMessage" | "refusedOffline"
>;

/** The chat, the planning view, the Retro and Roles rooms, and the place the chat is in (DIPO-526). */
function useRooms(options: {
  readonly shared: SharedArgs;
  readonly mode: Mode;
  readonly dispatch: (action: ModeAction) => void;
  readonly home: ReturnType<typeof useHome>;
  readonly acts: ReturnType<typeof useActions>;
  readonly clock: Clock;
  readonly viewer: ViewerStore;
  readonly openLink: (link: Link) => void;
}) {
  const { shared, mode, dispatch, home, acts, clock, viewer } = options;
  const { state, actions, store } = shared;
  const goHome = () => dispatch({ type: "home" });
  const chat = useChat(viewer);
  // The place a message is written from is known once the room is; the planning view reads it late.
  const context = useRef<() => ChatContext>(() => ({ room: "chat" }));
  const planning = usePlanning({
    ...shared,
    ...planningArgs(clock, dispatch, acts),
    viewer,
    drawsDialog: mode.kind === "planning",
    openLink: options.openLink,
    context: () => context.current(),
  });
  const { columns } = useWindowSize();
  // The room Chat full screen was opened from, which Shift-Tab goes back to.
  const cameFrom = useRef<"home" | "retro" | "roles">("home");
  if (mode.kind === "home" || mode.kind === "retro" || mode.kind === "roles") {
    cameFrom.current = mode.kind;
  }
  const fullScreen = () => dispatch({ type: "planning" });
  /** Shift-Tab: Chat full screen from a room or from the focused chat, and back from it. */
  const shiftTab = () => {
    if (mode.kind === "planning") dispatch({ type: cameFrom.current });
    else {
      chat.blur();
      fullScreen();
    }
  };
  /** Tab: the chat takes the keyboard where it shows; where it cannot, Chat opens full screen. */
  const focusChat = () => {
    if (columns - 1 < STRIP_MIN_WIDTH) fullScreen();
    else chat.focus();
  };
  const ro = { store, actions, state, leave: goHome };
  const retro = useRetro({
    ...ro,
    active: mode.kind === "retro",
    openStory: home.openStoryCard,
    discuss: (text) => {
      planning.discuss(text);
      focusChat();
    },
  });
  // The Roles room has the width the chat panel leaves it (DIPO-526).
  const rolesPanel = chat.shown && columns - 1 >= panelWidth("roles");
  const roles = useRoles({
    ...ro,
    active: mode.kind === "roles",
    chat: focusChat,
    columns: rolesPanel ? columns - PANEL_WIDTH : columns,
  });
  const screen = daemonScreen(state);
  const place = chatPlace(overlaid(mode), home, state, roles);
  const room = chatRoomOf(mode, home, screen, place);
  context.current = () => chatContext(place);
  const placement = chatPlacement({
    room: room ?? "desk",
    width: columns - 1,
    shown: chat.shown && room !== null,
    focused: chat.focused && room !== null,
  });
  const chatView: ChatView = { chat, place, room, placement };
  return {
    chat,
    planning,
    retro,
    roles,
    place,
    room,
    screen,
    chatView,
    focusChat,
    fullScreen,
    shiftTab,
  };
}

/** What the Desk calls to leave itself: the Offices switcher, the privacy confirmation, copy and the browser. */
function homeLinks(
  actions: TuiActions,
  state: OfficeStoreState,
  dispatch: (action: ModeAction) => void,
) {
  return {
    openSwitcher: () => dispatch({ type: "switcher", index: selectedOfficeIndex(state) }),
    openRetro: () => dispatch({ type: "retro" }),
    copy: (text: string) => actions.copy(text),
    confirmPrivacy: (key: string, value: boolean) =>
      dispatch({ type: "confirm-privacy", key, value }),
    openUrl: (url: string) => actions.openUrl(url),
  };
}

/** What the App builds its rooms and its focus layer from. */
interface OfficeArgs {
  readonly shared: SharedArgs;
  readonly mode: Mode;
  readonly dispatch: (action: ModeAction) => void;
  readonly acts: ReturnType<typeof useActions>;
  readonly act: (id: ActionId, target: ActionTarget) => void;
  readonly clock: Clock;
  readonly display: Display;
  readonly ellipsis: string;
  readonly viewer: ViewerStore;
}

/** Home, the rooms and the focus layer (`!`, `'`, links; DIPO-529), which call each other late. */
function useOffice(args: OfficeArgs) {
  const { shared, mode, dispatch, acts, act, clock, display, ellipsis, viewer } = args;
  const { state, actions, setMessage } = shared;
  // What home and the planning view call before the focus layer exists: set on every render below.
  const late = useRef({
    goBack: () => {},
    openLink: (_link: Link) => {},
  });
  const home = useHome({
    ...shared,
    clock,
    display,
    ellipsis,
    acts,
    act,
    ...homeLinks(actions, state, dispatch),
    initialView: viewer.load().room,
    goBack: () => late.current.goBack(),
  });
  const {
    chat,
    planning,
    retro,
    roles,
    place,
    room,
    screen,
    chatView,
    focusChat,
    fullScreen,
    shiftTab,
  } = useRooms({
    shared,
    mode,
    dispatch,
    home,
    acts,
    clock,
    viewer,
    openLink: (link) => late.current.openLink(link),
  });
  // The room is kept, so a restart opens it again (DIPO-529).
  const kept = roomKept(mode, home.view);
  useEffect(() => {
    if (kept !== null && viewer.load().room !== kept) viewer.save({ ...viewer.load(), room: kept });
  }, [kept, viewer]);
  const focus = useFocus({
    state,
    mode,
    dispatch,
    home,
    chat,
    planning,
    focusChat,
    copy: actions.copy,
    setMessage,
  });
  late.current = { goBack: focus.back, openLink: focus.open };
  return {
    home,
    chat,
    planning,
    retro,
    roles,
    place,
    room,
    screen,
    chatView,
    focusChat,
    fullScreen,
    shiftTab,
    focus,
  };
}

/** In Chat: on an empty input the room digits leave it; with text in it they are text. */
function planningKey(
  on: {
    planning: Planning;
    dispatch: (action: ModeAction) => void;
    home: { onKey: (i: string, k: Key) => void };
  },
  input: string,
  key: Key,
): void {
  const { planning, dispatch, home } = on;
  if (!planning.leaveKey(input)) planning.onKey(input, key);
  else if (input === "4") dispatch({ type: "retro" });
  else if (input === "6") dispatch({ type: "roles" });
  else {
    dispatch({ type: "home" });
    home.onKey(input, key);
  }
}

/** ctrl-q with a question waiting in the panel or the dock opens Chat full screen, where it is drawn (DIPO-557). */
function waitingKey(
  planning: Planning,
  mode: Mode,
  input: string,
  key: Key,
  fullScreen: () => void,
): boolean {
  if (!key.ctrl || input !== "q" || planning.waiting === null || mode.kind === "planning")
    return false;
  fullScreen();
  return true;
}

/** Tells the mouse switch whether keys go to the chat: its full screen, or the panel, dock or strip while focused (DIPO-562). */
function useChatMouse(actions: TuiActions, chatKeys: boolean): void {
  const { mouse } = actions;
  useEffect(() => {
    mouse?.(chatKeys);
  }, [mouse, chatKeys]);
}

export function App(props: AppProps) {
  const { store, clock, display, actions } = props;
  const state = useBatchedState(store, clock);
  // What the viewer keeps between runs; a TUI run without a file keeps it until it closes.
  const [viewer] = useState(() => actions.viewer ?? memoryViewerStore());
  const [mode, dispatch] = useReducer(modeReducer, props.startInSwitcher === true, (start) =>
    initialMode(start, viewer.load().room),
  );
  const [message, setMessage] = useState<string | null>(null);
  const onQuitKey = useQuitKey(clock, props.onQuit, setMessage);
  const { ellipsis } = glyphs(display.ascii);
  const { loading, body } = useLoading(store, state, props.open, dispatch, props.version);
  const { acts, act, refusedOffline } = useAppActions(store, actions, state, ellipsis, setMessage);
  const shared = { store, actions, state, setMessage, refusedOffline };
  const {
    home,
    chat,
    planning,
    retro,
    roles,
    place,
    room,
    screen,
    chatView,
    focusChat,
    fullScreen,
    shiftTab,
    focus,
  } = useOffice({ shared, mode, dispatch, acts, act, clock, display, ellipsis, viewer });
  useDeskMouse(state, mode.kind === "home" && acts.flow === null && !loading, home, planning);
  const modeKeys: ModeKeys = {
    ...shared,
    ellipsis,
    dispatch,
    resetHome: home.reset,
    sendPrivacy: home.sendPrivacy,
  };
  const overlays = useOverlays({ state, home, dispatch, setMessage });
  /** Picks the handler of the mode, once no prompt or screen took the key. */
  const modeKey = (input: string, key: Key) => {
    if (key.tab && key.shift && (mode.kind === "planning" || room !== null)) return shiftTab();
    if (mode.kind === "path") onPathKey(mode, input, key, modeKeys);
    else if (mode.kind === "confirm-privacy") onConfirmPrivacyKey(mode, input, modeKeys);
    else if (planning.keysIn(mode.kind)) planningKey({ planning, dispatch, home }, input, key);
    else if (chat.focused && room !== null) chatKey({ chat, planning, place, input, key });
    else if (overlays.onKey(mode, input, key)) return;
    else if (onQuitKey(input)) return;
    else if (mode.kind === "switcher") onSwitcherKey(mode, input, key, modeKeys);
    else if (onFocusKey(input, key, { home, focus, chat, room, focusChat })) return;
    else if (Object.hasOwn(ROOM_KEYS, input))
      dispatch({ type: ROOM_KEYS[input as keyof typeof ROOM_KEYS] });
    else if (mode.kind === "retro" || mode.kind === "roles") {
      // A room key or Offices leaves the retro or Roles room for it.
      if (leavesOverlay(input) || input === "O") {
        dispatch({ type: "home" });
        home.onKey(input, key);
      } else (mode.kind === "retro" ? retro : roles).onKey(input, key);
    } else home.onKey(input, key);
  };
  /** Picks the handler of the key. */
  const handleKey = (input: string, key: Key) => {
    if (key.ctrl && input === "c") return props.onQuit();
    const barred = loading ? (databaseHeld(state) ? "database" : "loading") : screen;
    if (barred !== null) {
      if (!onQuitKey(input))
        onDaemonScreenKey(barred, input, { actions, state, ellipsis, setMessage });
      return;
    }
    home.clearRefusal();
    if (state.notice !== null) store.dismissNotice();
    // An open action prompt or a steer takes every key (`actions.ts`).
    if (acts.key(input, key) || home.onSteerKey(input, key)) return;
    if (waitingKey(planning, mode, input, key, fullScreen)) return;
    acts.setMessage(null);
    modeKey(input, key);
  };
  useChatMouse(actions, planning.keysIn(mode.kind) || (chat.focused && room !== null));
  const typing =
    typesText(mode, chat.focused && room !== null) || acts.typing || home.steering.draft !== null;
  useKeys(!loading && typing, handleKey);

  if (loading) return <Loading display={display} body={body} message={message} />;
  return (
    <Screen
      mode={mode}
      state={state}
      clock={clock}
      display={display}
      home={home}
      acts={acts}
      planning={planning}
      retro={retro}
      roles={roles}
      chat={chatView}
      focus={{ count: focus.count, beyondDesk: focus.beyondDesk, back: focus.canBack }}
      message={message}
      {...(props.outputTailBytes === undefined ? {} : { outputTailBytes: props.outputTailBytes })}
    />
  );
}
