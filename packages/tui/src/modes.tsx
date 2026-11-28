// The modes around home (0009, DIPO-443): the office switcher, the typed repository path and the
// privacy confirmation. Each has its key handler and its component; `ModeScreen` draws the one
// that shows, with home's body behind the privacy question.

import type { OfficeStore, OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { Clock, OfficeId } from "@dipsaus-orchestrator/contract";
import { Text, type Key } from "ink";
import type { Dispatch, ReactNode } from "react";

import type { TuiActions } from "./app";
import type { Mode, ModeAction } from "./mode";
import { type Filter, filterLine, matches, stepWrapped, typeFilter } from "./filter";
import type { Display } from "./options";
import { type SegLine, SegRow } from "./segments";
import { confirmPrompt, settingName } from "./settings";
import { OfficesBody } from "./views";

/** The row of the switcher the open office is on. */
export function selectedOfficeIndex(state: OfficeStoreState): number {
  const index = state.offices.findIndex((entry) => entry.office === state.office);
  return index === -1 ? 0 : index;
}

/** The state with only the offices that hold the filter's text, by name and path. */
export function filterOffices(
  state: OfficeStoreState,
  filter: Filter | undefined,
): OfficeStoreState {
  if (filter === undefined || filter.text.trim() === "") return state;
  return {
    ...state,
    offices: state.offices.filter((entry) => matches(filter.text, entry.name, entry.path)),
  };
}

/** What the keys of the modes need from the app around them. */
export interface ModeKeys {
  readonly store: OfficeStore;
  readonly actions: TuiActions;
  readonly state: OfficeStoreState;
  readonly ellipsis: string;
  readonly dispatch: Dispatch<ModeAction>;
  readonly setMessage: (message: string | null) => void;
  /** True, with the footer saying so, while offline: the caller sends nothing. */
  readonly refusedOffline: () => boolean;
  /** The maintainer switched office: home forgets what it had selected. */
  readonly resetHome: () => void;
  /** `office.setPrivacy` for a confirmed setting. */
  readonly sendPrivacy: (key: string, value: boolean) => void;
}

function switchTo(ctx: ModeKeys, office: OfficeId, name: string) {
  ctx.setMessage(`opening ${name}${ctx.ellipsis}`);
  void ctx.store.switchTo(office).then((outcome) => {
    if (outcome.ok) {
      ctx.setMessage(null);
      ctx.dispatch({ type: "home" });
      ctx.resetHome();
    } else {
      ctx.setMessage(`${outcome.error.code}: ${outcome.error.message}`);
    }
  });
}

function openPath(ctx: ModeKeys, path: string, index: number) {
  ctx.setMessage(`opening ${path}${ctx.ellipsis}`);
  void ctx.actions.openPath(path).then((outcome) => {
    if (!outcome.ok) {
      ctx.setMessage(outcome.message);
      ctx.dispatch({ type: "switcher", index });
      return;
    }
    switchTo(ctx, outcome.value, path);
  });
}

export function onPathKey(
  current: Extract<Mode, { kind: "path" }>,
  input: string,
  key: Key,
  ctx: ModeKeys,
) {
  if (key.escape) {
    ctx.dispatch({ type: "switcher", index: current.index });
    ctx.setMessage(null);
  } else if (key.return) {
    const path = current.text.trim();
    if (path === "" || ctx.refusedOffline()) return;
    openPath(ctx, path, current.index);
  } else if (key.backspace || key.delete) {
    ctx.dispatch({ type: "erase" });
  } else if (!key.ctrl && !key.meta && input !== "") {
    ctx.dispatch({ type: "type", input });
  }
}

export function onConfirmPrivacyKey(
  current: Extract<Mode, { kind: "confirm-privacy" }>,
  input: string,
  ctx: ModeKeys,
) {
  ctx.dispatch({ type: "home" });
  if (input !== "y" && input !== "Y") {
    ctx.setMessage(`${settingName(current.key)} stays as it was`);
    return;
  }
  if (ctx.refusedOffline()) return;
  ctx.sendPrivacy(current.key, current.value);
}

/** The keys of the offices' filter: `/` opens it, `n N` step, esc clears; true when one was taken. */
function onOfficeFilterKey(
  current: Extract<Mode, { kind: "switcher" }>,
  input: string,
  key: Key,
  ctx: ModeKeys,
  count: number,
): boolean {
  const { filter } = current;
  if (filter?.editing === true) {
    ctx.dispatch({ type: "office-filter", filter: typeFilter(filter, input, key) });
  } else if (input === "/") {
    ctx.dispatch({ type: "office-filter", filter: { text: filter?.text ?? "", editing: true } });
  } else if (filter !== undefined && key.escape) {
    ctx.dispatch({ type: "office-filter", filter: null });
  } else if (filter !== undefined && (input === "n" || input === "N")) {
    const index = stepWrapped(current.index, input === "n" ? 1 : -1, count);
    ctx.dispatch({ type: "office-filter", filter, index });
  } else return false;
  return true;
}

export function onSwitcherKey(
  current: Extract<Mode, { kind: "switcher" }>,
  input: string,
  key: Key,
  ctx: ModeKeys,
) {
  const offices = filterOffices(ctx.state, current.filter).offices;
  if (onOfficeFilterKey(current, input, key, ctx, offices.length)) return;
  if (key.escape) {
    if (ctx.state.office !== null) ctx.dispatch({ type: "home" });
  } else if (key.downArrow || input === "j") {
    ctx.dispatch({ type: "move", delta: 1, count: offices.length });
  } else if (key.upArrow || input === "k") {
    ctx.dispatch({ type: "move", delta: -1, count: offices.length });
  } else if (key.return) {
    const entry = offices[current.index];
    if (entry === undefined || ctx.refusedOffline()) return;
    switchTo(ctx, entry.office, entry.name);
  } else if (input === "a") {
    if (ctx.refusedOffline()) return;
    ctx.setMessage(null);
    ctx.dispatch({ type: "enter-path" });
  }
}

/** The lines under a body: an open action prompt's box (`prompt-box.ts`). */
function Panel(props: { readonly lines: readonly SegLine[]; readonly display: Display }) {
  return props.lines.map((line, i) => <SegRow key={i} line={line} display={props.display} />);
}

interface ScreenProps {
  readonly state: OfficeStoreState;
  readonly display: Display;
  readonly clock: Clock;
  readonly columns: number;
}

/** Offices: the offices, and the typed path under them in the path mode. */
function SwitcherMode(
  props: ScreenProps & {
    readonly index: number;
    readonly path?: string;
    readonly filter?: Filter | undefined;
  },
) {
  const dot = props.display.ascii ? "-" : "·";
  return (
    <>
      <OfficesBody
        state={filterOffices(props.state, props.filter)}
        display={props.display}
        index={props.index}
        now={props.clock.now()}
        columns={props.columns}
        path={props.path ?? null}
      />
      {props.filter === undefined ? null : (
        <Text wrap="truncate-end">{filterLine(props.filter, dot, "▍")}</Text>
      )}
    </>
  );
}

/** The question before a privacy change, under the panel. */
function ConfirmPrivacyMode(props: {
  readonly mode: Extract<Mode, { kind: "confirm-privacy" }>;
  readonly home: ReactNode;
  readonly panel: readonly SegLine[];
  readonly display: Display;
}) {
  return (
    <>
      {props.home}
      <Panel lines={props.panel} display={props.display} />
      <Text>{` ${confirmPrompt(props.mode.key, props.mode.value)} [y/N]`}</Text>
    </>
  );
}

export interface ModeScreenProps extends ScreenProps {
  readonly mode: Mode;
  /** What home shows: its view, or the detail. */
  readonly home: ReactNode;
  /** What the planning view shows (DIPO-449). */
  readonly planning: ReactNode;
  /** What the retro view shows (DIPO-453). */
  readonly retro: ReactNode;
  /** What the Roles room shows (DIPO-473). */
  readonly roles: ReactNode;
  /** What the palette and the keys overlay show (DIPO-463). */
  readonly overlay: ReactNode;
  /** Home's lines under its body; the switcher has none. */
  readonly panel: readonly SegLine[];
}

/** The body of the mode, then the lines and prompt under it. */
export function ModeScreen(props: ModeScreenProps) {
  const { mode } = props;
  switch (mode.kind) {
    case "switcher":
      return <SwitcherMode {...props} index={mode.index} filter={mode.filter} />;
    case "path":
      return <SwitcherMode {...props} index={mode.index} path={mode.text} />;
    case "confirm-privacy":
      return (
        <ConfirmPrivacyMode
          mode={mode}
          home={props.home}
          panel={props.panel}
          display={props.display}
        />
      );
    case "planning":
      return props.planning;
    case "retro":
      return props.retro;
    case "roles":
      return props.roles;
    case "palette":
    case "help":
      return props.overlay;
    case "home":
      return (
        <>
          {props.home}
          <Panel lines={props.panel} display={props.display} />
        </>
      );
  }
}

/** The lines the prompt of the mode takes under the body at `columns` wide. */
export function promptHeight(mode: Mode, columns: number): number {
  switch (mode.kind) {
    case "confirm-privacy":
      // A confirmation question that wraps takes more than one line.
      return Math.ceil((confirmPrompt(mode.key, mode.value).length + 8) / Math.max(1, columns));
    default:
      return 0;
  }
}
