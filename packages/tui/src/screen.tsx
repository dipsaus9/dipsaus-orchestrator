// What the TUI draws (0009, DIPO-443, DIPO-458): the header, the rooms, the mode that shows, the
// ticker and the footer, all in the Frame, which says to widen the terminal instead when it is too
// small. A stopped daemon or a database problem replaces the body with its screen; offline the
// body stays, frozen in shade, with what happened under it.

import type { OfficeStoreState } from "@dipsaus-orchestrator/client";
<<<<<<< 86ff49bb7f7193c1d2b05b515ec79d62454685e2
import type { Clock } from "@dipsaus-orchestrator/contract";
import { Box, useWindowSize } from "ink";
import type { ReactNode } from "react";

import type { useActions } from "./actions";
import { ChatBlock, type ChatView, ChatPanel, lineRow, stripRows, useSeen } from "./chat";
import { chatRows } from "./chat-rows";
import { PANEL_WIDTH, STRIP_ROWS } from "./chat-layout";
=======
import type { BackgroundItem, Clock } from "@dipsaus-orchestrator/contract";
import { useWindowSize } from "ink";
import type { ReactNode } from "react";

import type { useActions } from "./actions";
import { dropTarget } from "./chat-cards";
>>>>>>> bdd4b23874a8da08c16336ce2de93f70a2fd6ec2
import { Shaded } from "./colour";
import { footerKeys, type Hint } from "./footer";
import { Frame, frameRows } from "./frame";
import { tickerLines } from "./format";
import { type Home, HomeMode } from "./home";
import { inSwitcherMode, type Mode } from "./mode";
import { ModeScreen, promptHeight } from "./modes";
import { OverlayOver } from "./overlays";
import { promptRows } from "./prompt-box";
import type { SegLine } from "./segments";
import { endingKind, type Planning, PlanningMode, stayedRefined } from "./planning";
import { dialogOnSubmit } from "./question-dialog";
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
<<<<<<< 86ff49bb7f7193c1d2b05b515ec79d62454685e2
import { SpanLine } from "./spans";
import { Header, isOffline, type Room, Rooms } from "./views";
=======
import { backgroundTicker, Header, isOffline, officeName, type Room, Rooms } from "./views";
import {
  BackgroundDetailBody,
  BackgroundHeader,
  BackgroundTitle,
  itemStory,
} from "./background-detail";
>>>>>>> bdd4b23874a8da08c16336ce2de93f70a2fd6ec2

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

/** The focused chat card, as the footer's keys read it (DIPO-525). */
function chatCardOf(planning: Planning) {
  const focused = planning.chatCards.open.find((card) => card.n === planning.focusedCard);
  if (focused === undefined) return null;
  return { kind: focused.card.kind, prompt: dropTarget(focused.card)?.action ?? null };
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
    ascii: display.ascii,
    planning: {
      session: planning.view !== null,
      sending: planning.sending !== null,
      ending: endingKind(planning),
      card: planning.focused !== null || planning.focusedCard !== null,
      editing: planning.editing,
      editingCard: planning.editingCard,
      chatCard: chatCardOf(planning),
      cards:
        (planning.view?.proposals ?? []).some((p) => p.state === "open" || p.state === "failed") ||
        planning.chatCards.open.length > 0,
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

<<<<<<< 86ff49bb7f7193c1d2b05b515ec79d62454685e2
/** The rows of the dock: what its content takes, up to the share of the body it may have. */
const DOCK_SHARE = 0.55;
const DOCK_MIN_ROWS = 6;
/** The rows of the dock below its content: the gap above the input and the input's own row. */
const MIN_ROOM_ROWS = 4;

export function Screen(props: ScreenProps) {
  const { mode, state, clock, display, home, acts, planning, retro, chat } = props;
  const { columns, rows } = useWindowSize();
  const offline = isOffline(state);
  const inSwitcher = inSwitcherMode(mode);
  const screen = daemonScreen(state);
  const panelOn = chat.placement === "panel" && chat.room !== null;
  const width = columns - 1;
  const roomColumns = panelOn ? columns - PANEL_WIDTH : columns;
  const ticker =
=======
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

/** The ticker's line of the moment: a message, an action's status, a refusal, a notice, else the background's. */
function tickerOf(props: ScreenProps): string | null {
  const { state, acts, home } = props;
  return (
>>>>>>> bdd4b23874a8da08c16336ce2de93f70a2fd6ec2
    props.message ??
    acts.statusLine() ??
    home.refusal ??
    home.failure ??
    home.runSummary ??
    state.notice ??
    backgroundTicker(state)
  );
}

/** A background item's level (DIPO-528): the Frame around the item's header, title and checks. */
function LevelScreen(props: { readonly props: ScreenProps; readonly item: BackgroundItem }) {
  const { state, clock, display, home } = props.props;
  const { item } = props;
  const ticker = tickerOf(props.props);
  const { columns, rows } = useWindowSize();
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

function RoomScreen(props: ScreenProps) {
  const { mode, state, clock, display, home, acts, planning, retro } = props;
  const { columns, rows } = useWindowSize();
  const offline = isOffline(state);
  const inSwitcher = inSwitcherMode(mode);
  const screen = daemonScreen(state);
  const ticker = tickerOf(props);

  const keys = screenKeys(props, columns);
  const room = screen === null ? currentRoom(mode, home) : null;
  const bare = home.expanded && home.detail !== null && screen === null;
  const panel = panelRows(props, roomColumns);
  const tickerRows =
    ticker === null ? 0 : tickerLines(ticker, panelOn ? width - PANEL_WIDTH : width).length;
  // The bands and the lines under the body stay on screen; the view gets the rest.
  const room0 =
    rows -
    frameRows(room !== null, tickerRows) -
    panel.length -
    promptHeight(mode, roomColumns) -
    (offline && screen === null ? OFFLINE_LINES : 0);
  // The chat's rows under the body: the strip, the dock or the line.
  const chatInput = {
    planning,
    place: chat.place,
    display,
    focused: chat.chat.focused,
    lane: state.lane,
    pick: chat.chat.pick,
  };
  const dockRows =
    chat.placement === "dock"
      ? Math.min(
          chatRows({ ...chatInput, width: width - 1, height: null, dock: true }).length,
          Math.max(DOCK_MIN_ROWS, Math.floor(room0 * DOCK_SHARE)),
          Math.max(1, room0 - MIN_ROOM_ROWS - 1),
        )
      : 0;
  const below =
    bare || chat.room === null
      ? 0
      : chat.placement === "strip"
        ? 1 + STRIP_ROWS
        : chat.placement === "dock"
          ? 1 + dockRows
          : chat.placement === "line"
            ? 1
            : 0;
  const height = bare ? rows - 1 : room0 - below;

  const seen = chat.placement !== "line" || mode.kind === "planning";
  useSeen(chat.chat, seen, planning.view?.turns ?? 0);

  const retroBody = <RetroMode retro={retro} height={height} />;
  const rolesBody = <RolesRoom props={props} columns={roomColumns} height={height} />;
  const homeBody = (
    <HomeMode
      home={home}
      columns={roomColumns}
      height={height}
      keysActive={mode.kind === "home" && acts.flow === null}
      {...(props.outputTailBytes === undefined ? {} : { outputTailBytes: props.outputTailBytes })}
    />
  );
  const roomBody = (
    <ModeScreen
      mode={mode}
      state={state}
      display={display}
      clock={clock}
      columns={roomColumns}
      panel={panel}
      planning={
        <PlanningMode
          planning={planning}
          display={display}
          columns={columns}
          height={height}
          lane={state.lane}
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
          columns={roomColumns}
          height={height}
          behind={{ home: homeBody, retro: retroBody, roles: rolesBody }}
        />
      }
      home={homeBody}
    />
  );

  const unseen = (planning.view?.turns ?? 0) > chat.chat.seen;
  const chatBelow =
    bare || chat.room === null ? null : chat.placement === "strip" ? (
      <ChatBlock
        display={display}
        width={width}
        rows={stripRows(planning, chat.place, display, width)}
      />
    ) : chat.placement === "dock" ? (
      <ChatBlock
        display={display}
        width={width}
        rows={chatRows({ ...chatInput, width: width - 1, height: dockRows, dock: true })}
      />
    ) : chat.placement === "line" ? (
      <SpanLine
        display={display}
        spans={lineRow({ planning, place: chat.place, display, width, now: clock.now(), unseen })}
      />
    ) : null;
  const chatSide = panelOn ? (
    <ChatPanel
      display={display}
      rows={chatRows({
        ...chatInput,
        width: PANEL_WIDTH - 3,
        height: height + tickerRows,
        dock: false,
      })}
    />
  ) : undefined;

  return (
    <Frame
      display={display}
      header={
        <Header
          state={state}
          display={display}
          now={clock.now()}
          columns={columns - 1}
          planOpen={
            room === "desk" && state.planning !== null && stayedRefined(state.planning).length > 0
          }
          {...(inSwitcher ? { title: "Offices" } : {})}
        />
      }
      rooms={room === null ? undefined : <Rooms state={state} display={display} current={room} />}
      ticker={ticker}
      keys={keys}
      bare={bare}
      {...(chatSide === undefined ? {} : { panel: chatSide })}
      {...(chatBelow === null ? {} : { below: chatBelow })}
    >
      <StateBody state={state} display={display}>
        {roomBody}
      </StateBody>
    </Frame>
  );
}
