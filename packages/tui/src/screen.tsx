// What the TUI draws (0009, DIPO-443, DIPO-458): the header, the rooms, the mode that shows, the
// ticker and the footer, all in the Frame, which says to widen the terminal instead when it is too
// small. A stopped daemon or a database problem replaces the body with its screen; offline the
// body stays, frozen in shade, with what happened under it.

import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
import { type BackgroundItem, type Clock, RETRO_PERIODS } from "@dipsaus-orchestrator/contract";
import { useWindowSize } from "ink";
import { type ReactNode, useEffect } from "react";

import type { useActions } from "./actions";
import { type FocusView, unseenAnswer } from "./focus";
import { ChatBlock, type ChatView, ChatPanel, lineRow, stripRows, useSeen } from "./chat";
import { chatRows } from "./chat-rows";
import { chatArea, PANEL_WIDTH, STRIP_ROWS } from "./chat-layout";
import { Shaded } from "./colour";
import { footerKeys, footerLine, type Hint } from "./footer";
import { bodyTop, Frame, frameRows } from "./frame";
import { tickerLines } from "./format";
import { type Home, HomeMode } from "./home";
import { inSwitcherMode, type Mode } from "./mode";
import { ModeScreen, promptHeight } from "./modes";
import { OverlayOver } from "./overlays";
import { promptRows } from "./prompt-box";
import type { SegLine } from "./segments";
import { endingKind, type Planning, PlanningMode, stayedRefined } from "./planning";
import { dialogOnSubmit } from "./question-dialog";
import { QUEUE_VIEWS, type QueueView } from "./queue";
import { type Retro, RetroMode } from "./retro";
import { type Roles, RolesMode } from "./roles";
import type { Display } from "./options";
import {
  DaemonStoppedBody,
  DatabaseBody,
  daemonScreen,
  daemonScreenKeys,
  OFFLINE_LINES,
  OfflineLines,
} from "./states";
import { SpanLine } from "./spans";
import { useTick } from "./tick";
import { type TickerEvent, tickerLine } from "./ticker";
import {
  backgroundChip,
  backgroundTicker,
  dollars,
  glyphs,
  Header,
  type HeaderLevel,
  isOffline,
  officeName,
  type Room,
  Rooms,
} from "./views";
import {
  BackgroundDetailBody,
  BackgroundHeader,
  BackgroundTitle,
  itemStory,
} from "./background-detail";

export interface ScreenProps {
  readonly mode: Mode;
  readonly state: OfficeStoreState;
  readonly clock: Clock;
  readonly display: Display;
  readonly home: Home;
  readonly acts: ReturnType<typeof useActions>;
  readonly planning: Planning;
  readonly retro: Retro;
  readonly roles: Roles;
  /** The chat: its state, its place and where it shows (DIPO-526). */
  readonly chat: ChatView;
  /** What `!` and `'` have: the length of the attention list and whether `'` has a place (DIPO-529). */
  readonly focus: FocusView;
  /** The ticker's message of the moment, such as "press q again to quit". */
  readonly message: string | null;
  readonly outputTailBytes?: number;
}

/** The rows the story line and the Pipeline of a background level take above its rule. */
const LEVEL_ROWS = 2;

const overlaid = (mode: Mode) => mode.kind === "palette" || mode.kind === "help";

/** The room the rooms band marks, or null where it does not show; an overlay keeps its room's. */
function currentRoom(mode: Mode, home: Home): Room | null {
  if (mode.kind === "retro" || mode.kind === "roles") return mode.kind;
  if ((mode.kind === "palette" || mode.kind === "help") && mode.back !== "home") return mode.back;
  if (mode.kind !== "home" && mode.kind !== "confirm-privacy" && !overlaid(mode)) return null;
  switch (home.view) {
    case "desk":
    case "checklist":
      return "desk";
    case "overview":
      return "floor";
    case "queue":
      return "queue";
    default:
      return null;
  }
}

/** The ticker's events, after the engine's notice while it shows; null when there is nothing to say. */
function eventsTicker(
  notice: string | null,
  events: readonly TickerEvent[],
  width: number,
  ascii: boolean,
): string | null {
  const separator = `  ${glyphs(ascii).dot}  `;
  const line = tickerLine(
    events,
    width - (notice === null ? 0 : notice.length + separator.length),
    separator,
  );
  return notice === null ? line : line === null ? notice : `${notice}${separator}${line}`;
}

/** The path below a room, or the room the rooms band marks; neither on a daemon screen. */
function placeOf(
  props: ScreenProps,
  shown: boolean,
): { level: HeaderLevel | null; room: Room | null } {
  const level = shown && props.mode.kind === "home" ? levelOf(props.state, props.home) : null;
  const room = shown && level === null ? currentRoom(props.mode, props.home) : null;
  return { level, room };
}

const VIEW_ROOMS: Readonly<Record<string, string>> = {
  overview: "Floor",
  queue: "Queue",
  desk: "Desk",
};

/** Where the open run or story reader sits in the path of the header, or null in a room. */
function levelOf(state: OfficeStoreState, home: Home): HeaderLevel | null {
  const { detail, card } = home;
  if (detail !== null) {
    const story =
      state.work.find((candidate) => candidate.work.run === detail.target.run)?.work.story ??
      state.stories.find((candidate) => candidate.key === detail.target.key)?.story;
    return { room: VIEW_ROOMS[detail.back] ?? "Desk", leaf: String(story ?? detail.target.run) };
  }
  if (card !== null) {
    return {
      room: card.from === "retro" ? "Retro" : "Desk",
      leaf: String(card.item.story ?? card.item.kind),
    };
  }
  return null;
}

/** The footer keys: a daemon screen's own, else the mode's from the registry. */
function screenKeys(props: ScreenProps, columns: number): Hint[] {
  const { mode, state, display, home, acts, planning, chat } = props;
  const screen = daemonScreen(state);
  if (screen !== null) return daemonScreenKeys(screen, state.database?.backup !== undefined);
  return footerKeys(mode, home.footerView, state, isOffline(state), home.run, columns - 1, {
    chat:
      chat.room === null
        ? null
        : {
            placement: chat.placement,
            shown: chat.chat.shown,
            focused: chat.chat.focused,
            room: chat.place.label,
          },
    prompt: acts.promptHints(),
    row: home.rowHintList,
    retry: acts.retryable,
    desk: home.deskItem !== null,
    attention: props.focus.beyondDesk,
    back: props.focus.back,
    ascii: display.ascii,
    retroList: props.retro.list !== null,
    queue: { view: home.queueView, head: home.queueHead },
    backgroundRow: home.backgroundItem !== null,
    planning: {
      session: planning.view !== null,
      sending: planning.sending !== null,
      ending: endingKind(planning),
      asking: planning.asking !== null,
      answering: planning.answering,
      editing: planning.editing,
      dialog:
        planning.dialog === null
          ? null
          : {
              typing: planning.dialog.state.typing !== null,
              submit: dialogOnSubmit(planning.dialog.state),
            },
    },
  });
}

/** The body for the daemon's state: its screen, the mode's body frozen in shade, or the body. */
function StateBody(props: {
  readonly state: OfficeStoreState;
  readonly display: Display;
  readonly children: ReactNode;
}) {
  const { state, display } = props;
  const screen = daemonScreen(state);
  if (screen === "stopped") return <DaemonStoppedBody state={state} display={display} />;
  if (screen === "database") return <DatabaseBody state={state} display={display} />;
  if (!isOffline(state)) return props.children;
  return (
    <>
      <Shaded display={display}>{props.children}</Shaded>
      <OfflineLines state={state} display={display} />
    </>
  );
}

/**
 * The open prompt's box under the body (`prompt-box.ts`); none in the views with their own input,
 * and none when the Desk draws it in the focused item's preview.
 */
function panelRows(props: ScreenProps, columns: number): SegLine[] {
  const { mode, acts, home, display } = props;
  const own =
    inSwitcherMode(mode) ||
    mode.kind === "planning" ||
    mode.kind === "retro" ||
    mode.kind === "roles";
  if (own || overlaid(mode) || acts.flow === null || home.promptInDesk) return [];
  return promptRows(acts.flow, { width: columns - 1, ascii: display.ascii, context: true });
}

function RolesRoom(props: { props: ScreenProps; columns: number; height: number }) {
  const { display } = props.props;
  const { columns, height } = props;
  return (
    <RolesMode roles={props.props.roles} display={display} columns={columns} height={height} />
  );
}

/** The rows of the dock: what its content takes, up to the share of the body it may have. */
const DOCK_SHARE = 0.55;
const DOCK_MIN_ROWS = 6;
/** The rows of the dock below its content: the gap above the input and the input's own row. */
const MIN_ROOM_ROWS = 4;

/** The ticker: a message that needs the maintainer now, else the notice and the latest events. */
function tickerFor(props: ScreenProps, columns: number): string | null {
  const { state, home, acts, display } = props;
  return (
    props.message ??
    home.filterLine ??
    acts.statusLine() ??
    home.refusal ??
    home.failure ??
    home.runSummary ??
    eventsTicker(state.notice, home.ticker, columns - 1, display.ascii) ??
    backgroundTicker(state)
  );
}

/** The keys of a background item's level (DIPO-528). */
function levelKeys(item: BackgroundItem): Hint[] {
  return [
    { key: "↑↓", label: "check", priority: 90 },
    ...(item.url === undefined ? [] : [{ key: "o", label: "PR", priority: 80 }]),
    { key: "c", label: "copy id", priority: 60 },
    { key: "esc", label: "back", priority: 100, side: "right" as const },
    { key: "?", label: "keys", priority: 100, side: "right" as const },
  ];
}

/** A background item's level (DIPO-528): the Frame around the item's header, title and checks. */
function LevelScreen(props: { readonly props: ScreenProps; readonly item: BackgroundItem }) {
  const { state, clock, display, home } = props.props;
  const { item } = props;
  const { columns, rows } = useWindowSize();
  const ticker = tickerFor(props.props, columns);
  const width = columns - 1;
  const height =
    rows - frameRows(false, ticker === null ? 0 : tickerLines(ticker, width).length) - LEVEL_ROWS;
  const title = state.stories.find((story) => String(story.story) === itemStory(item))?.title;
  return (
    <Frame
      display={display}
      header={
        <BackgroundHeader
          office={officeName(state) ?? "no office"}
          item={item}
          live={!isOffline(state)}
          now={clock.now()}
          width={width}
          display={display}
        />
      }
      rooms={<BackgroundTitle item={item} title={title ?? ""} width={width} display={display} />}
      ticker={ticker}
      keys={levelKeys(item)}
    >
      <BackgroundDetailBody
        item={item}
        focus={home.backgroundCheck}
        width={width}
        height={height}
        display={display}
      />
    </Frame>
  );
}

export function Screen(props: ScreenProps) {
  const { mode, state, home } = props;
  // A background item's level replaces the Floor under its header (DIPO-528).
  const level =
    daemonScreen(state) === null &&
    mode.kind === "home" &&
    home.view === "overview" &&
    home.detail === null
      ? home.levelItem
      : null;
  return level === null ? <RoomScreen {...props} /> : <LevelScreen props={props} item={level} />;
}

/** The rows the chat takes below the body: the strip, the dock or the line. */
function belowRows(chat: ChatView, bare: boolean, dockRows: number): number {
  if (bare || chat.room === null) return 0;
  switch (chat.placement) {
    case "strip":
      return 1 + STRIP_ROWS;
    case "dock":
      return 1 + dockRows;
    case "line":
      return 1;
    default:
      return 0;
  }
}

/** What the chat draws from: the thread, the place and the keyboard. */
function chatInputOf(props: ScreenProps) {
  const { planning, display, state, chat } = props;
  return {
    planning,
    place: chat.place,
    display,
    focused: chat.chat.focused,
    lane: state.lane,
    pick: chat.chat.pick,
    now: props.clock.now(),
  };
}

/** The dock's rows: its content, up to its share of what the room has. */
function dockRowsOf(props: ScreenProps, width: number, room0: number): number {
  if (props.chat.placement !== "dock") return 0;
  return Math.min(
    chatRows({ ...chatInputOf(props), width: width - 1, height: null, dock: true }).length,
    Math.max(DOCK_MIN_ROWS, Math.floor(room0 * DOCK_SHARE)),
    Math.max(1, room0 - MIN_ROOM_ROWS - 1),
  );
}

interface Sizes {
  readonly width: number;
  readonly dockRows: number;
  readonly height: number;
  readonly tickerRows: number;
  readonly bare: boolean;
}

/** The chat's rows between the body and the ticker: the strip, the dock or the line. */
function chatBelowOf(props: ScreenProps, sizes: Sizes): ReactNode {
  const { planning, display, clock, chat } = props;
  const { width, dockRows, bare } = sizes;
  if (bare || chat.room === null) return null;
  const input = chatInputOf(props);
  if (chat.placement === "strip") {
    return (
      <ChatBlock
        display={display}
        width={width}
        rows={stripRows(planning, chat.place, display, width)}
      />
    );
  }
  if (chat.placement === "dock") {
    return (
      <ChatBlock
        display={display}
        width={width}
        rows={chatRows({ ...input, width: width - 1, height: dockRows, dock: true })}
      />
    );
  }
  if (chat.placement !== "line") return null;
  const unseen = unseenAnswer(planning, chat.chat);
  return (
    <SpanLine
      display={display}
      spans={lineRow({ planning, place: chat.place, display, width, now: clock.now(), unseen })}
    />
  );
}

/** The chat panel at the right of the body and the ticker, where the room leaves the width. */
function chatSideOf(props: ScreenProps, sizes: Sizes): ReactNode {
  const { display } = props;
  return (
    <ChatPanel
      display={display}
      rows={chatRows({
        ...chatInputOf(props),
        width: PANEL_WIDTH - 3,
        height: sizes.height + sizes.tickerRows,
        dock: false,
      })}
    />
  );
}

/** The mode that shows in the body, in `columns` and `height`. */
function RoomBody(props: { props: ScreenProps; columns: number; height: number }) {
  const { mode, state, display, clock, home, acts, planning, retro } = props.props;
  const { columns, height } = props;
  const panel = panelRows(props.props, columns);
  const retroBody = <RetroMode retro={retro} state={state} display={display} height={height} />;
  const rolesBody = <RolesRoom props={props.props} columns={columns} height={height} />;
  const homeBody = (
    <HomeMode
      home={home}
      columns={columns}
      height={height}
      keysActive={mode.kind === "home" && acts.flow === null}
      {...(props.props.outputTailBytes === undefined
        ? {}
        : { outputTailBytes: props.props.outputTailBytes })}
    />
  );
  return (
    <ModeScreen
      mode={mode}
      state={state}
      display={display}
      clock={clock}
      columns={columns}
      panel={panel}
      planning={
        <PlanningMode
          planning={planning}
          display={display}
          columns={columns}
          height={height}
          lane={state.lane}
          now={clock.now()}
          chip={chatChip(state, display.ascii)}
          hint={planningHint(props.props, columns)}
        />
      }
      retro={retroBody}
      roles={rolesBody}
      overlay={
        <OverlayOver
          mode={mode}
          home={home}
          state={state}
          display={display}
          columns={columns}
          height={height}
          behind={{ home: homeBody, retro: retroBody, roles: rolesBody }}
        />
      }
      home={homeBody}
    />
  );
}

/** `$0.84 this thread`: what the open thread has cost; null before the engine counted it. */
function threadSpend(planning: Planning): string | null {
  const cost = planning.view?.usage.estimatedCost;
  return cost === undefined ? null : `${dollars(cost)} this thread`;
}

/** The keys of a form the foot holds, one subtle row: the question dialog, a proposal's form, the end list. */
function planningHint(props: ScreenProps, columns: number): string {
  const { planning } = props;
  const form = planning.dialog !== null || planning.editing !== null || planning.ending !== null;
  if (!form) return "";
  const keys = screenKeys(props, columns).filter((hint) => hint.side !== "right");
  return footerLine(keys, columns - 3);
}

/** What else runs, at the right of the chat's hint row: `◌ 2 in background · 1 run` (chat-cli 01). */
function chatChip(state: OfficeStoreState, ascii: boolean): string {
  const { dot } = glyphs(ascii);
  const chip = backgroundChip(state, ascii);
  const running =
    state.offices.find((entry) => entry.office === state.office)?.summary?.running ?? 0;
  return [
    ...(chip === null ? [] : [`${chip.glyph} ${chip.words}`]),
    ...(running === 0 ? [] : [`${running} ${running === 1 ? "run" : "runs"}`]),
  ].join(` ${dot} `);
}

/** True while a thread has filed stories that wait on a Ready step. */
function planOpenIn(state: OfficeStoreState): boolean {
  return state.planning !== null && stayedRefined(state.planning).length > 0;
}

/** What the room's `←→` switches, at the right end of the rooms band: the Retro's period, the Queue's view. */
function roomSwitcher(
  room: Room | null,
  period: Retro["period"],
  view: QueueView,
): { readonly items: readonly string[]; readonly current: string } | undefined {
  if (room === "retro") return { items: RETRO_PERIODS, current: period };
  return room === "queue" ? { items: QUEUE_VIEWS, current: view } : undefined;
}

/** The rooms band under the header; none outside an office's rooms. */
function roomsBand(
  room: Room | null,
  state: OfficeStoreState,
  display: Display,
  columns: number,
  switcher?: { readonly items: readonly string[]; readonly current: string },
) {
  if (room === null) return undefined;
  return (
    <Rooms
      state={state}
      display={display}
      current={room}
      width={columns - 1}
      {...(switcher === undefined ? {} : { switcher })}
    />
  );
}

/** Tells the chat where it is on the screen, for the wheel's hit test (DIPO-536). */
function useChatArea(props: ScreenProps, sizes: Sizes & { readonly rooms: boolean }): void {
  const { mode, planning, chat } = props;
  const area = chatArea({
    placement: mode.kind === "planning" ? "full" : chat.room === null ? "line" : chat.placement,
    width: sizes.width,
    bodyTop: bodyTop(sizes.rooms),
    height: sizes.height,
    ticker: sizes.tickerRows,
    dockRows: sizes.dockRows,
  });
  useEffect(() => {
    planning.window.area = area;
  });
}

/** The header's level, and in Chat full screen the thread's spend (DIPO-546). */
function headerPlace(level: HeaderLevel | null, chat: Planning | null) {
  if (chat !== null) return { level: { room: "", leaf: "Chat" }, thread: threadSpend(chat) };
  return level === null ? {} : { level };
}

function offlineRows(state: OfficeStoreState, plain: boolean): number {
  return plain && isOffline(state) ? OFFLINE_LINES : 0;
}

function RoomScreen(props: ScreenProps) {
  const { mode, state, clock, display, home, planning, chat, retro } = props;
  const { columns, rows } = useWindowSize();
  const screen = daemonScreen(state);
  const panelOn = chat.placement === "panel" && chat.room !== null;
  const width = columns - 1;
  const roomColumns = panelOn ? columns - PANEL_WIDTH : columns;
  // Chat full screen draws its own foot, and says only what needs the maintainer now (DIPO-546).
  const own = mode.kind === "planning" && screen === null;
  const ticker = own ? props.message : tickerFor(props, columns);
  const { level, room } = placeOf(props, screen === null);
  const bare = screen === null && home.expanded && home.detail !== null;
  const tickerRows =
    ticker === null ? 0 : tickerLines(ticker, panelOn ? width - PANEL_WIDTH : width).length;
  // The bands and the lines under the body stay on screen; the view gets the rest.
  const room0 =
    rows -
    frameRows(room !== null, tickerRows, level === null, !own) -
    panelRows(props, roomColumns).length -
    promptHeight(mode, roomColumns) -
    offlineRows(state, screen === null);
  const dockRows = dockRowsOf(props, width, room0);
  const height = bare ? rows - 1 : room0 - belowRows(chat, bare, dockRows);
  const sizes = { width, dockRows, height, tickerRows, bare };

  // The working line counts seconds wherever the chat shows it.
  useTick(clock, planning.answering);

  const seen = chat.placement !== "line" || mode.kind === "planning";
  useSeen(chat.chat, seen, planning.view?.turns ?? 0);

  useChatArea(props, { ...sizes, rooms: room !== null });

  const chatBelow = chatBelowOf(props, sizes);
  const chatSide = panelOn ? chatSideOf(props, sizes) : undefined;
  const switcher = roomSwitcher(room, retro.period, home.queueView);
  return (
    <Frame
      display={display}
      header={
        <Header
          state={state}
          display={display}
          now={clock.now()}
          columns={columns - 1}
          planOpen={room === "desk" && planOpenIn(state)}
          forYou={props.focus.count}
          {...headerPlace(level, own ? planning : null)}
          {...(inSwitcherMode(mode) ? { title: "Offices" } : {})}
        />
      }
      rooms={roomsBand(room, state, display, columns, switcher)}
      ticker={ticker}
      topRule={level === null}
      footer={!own}
      keys={screenKeys(props, columns)}
      bare={bare}
      {...(chatSide === undefined ? {} : { panel: chatSide })}
      {...(chatBelow === null ? {} : { below: chatBelow })}
    >
      <StateBody state={state} display={display}>
        <RoomBody props={props} columns={roomColumns} height={height} />
      </StateBody>
    </Frame>
  );
}
