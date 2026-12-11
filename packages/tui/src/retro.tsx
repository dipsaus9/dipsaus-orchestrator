// The retro room (`4`, DIPO-453, DIPO-531, 0022; `docs/design/tui-v2/screens/06-retro.txt`): the
// three headline numbers of a period, BY TIER or BY TYPE with the stories, cost, rounds, loops and
// time from Ready to merged of each, and the bars of why stories parked and where they came from.
// A value twice the median of its table's rows is err. The engine counts every number from its
// database (`office.retro`); the TUI only reads them and draws them. `←→` switches the period,
// which sits on the rooms row, `v` the table, `⏎` lists the stories behind the focused row and
// `⏎` on one opens the story reader. `d` carries the period's numbers into a planning session (`5`),
// until the chat takes them (DIPO-526); Esc goes back to home. The view reads again after the
// events that change a number. `w` focuses the watch list of the chat's memory (0028, DIPO-602),
// read from `office.memory` and drawn with the marks the engine gave it; on its focused item `s`
// sends `watchlist.seen`, `x` `watchlist.drop` and `f` `watchlist.file` as the maintainer's own
// commands. Its footer keys come from the key registry (`FOOTER_KEYS`).

import type { OfficeStore, OfficeStoreState } from "@dipsaus-orchestrator/client";
import {
  type EngineError,
  type OfficeId,
  RETRO_ORIGIN_WORDS,
  RETRO_ORIGINS,
  RETRO_PERIODS,
  type RetroColumn,
  type RetroHeadline,
  type RetroPeriod,
  type RetroRow,
  type StoryKey,
} from "@dipsaus-orchestrator/contract";
import { Box, type Key, useWindowSize } from "ink";
import { useEffect, useState } from "react";

import type { TuiActions } from "./app";
import type { Role } from "./colour";
import { type MemoryState, useMemory, watchMarks } from "./memory";
import type { Display } from "./options";
import { focused, type Span, SpanLine, spansText } from "./spans";
import { glyphs } from "./views";

export interface RetroResult {
  readonly period: RetroPeriod;
  readonly headline: RetroHeadline;
  readonly byTier: readonly RetroRow[];
  readonly byType: readonly RetroRow[];
  readonly parks: readonly { readonly reason: string; readonly count: number }[];
  readonly parkRest: { readonly reasons: number; readonly stories: number };
  readonly unknownBefore: number | null;
  readonly origins: Readonly<Record<string, number>>;
  /** The numbers as text, the first message of a planning session. */
  readonly lines: readonly string[];
}

export type RetroOutcome =
  | { readonly ok: true; readonly result: RetroResult }
  | { readonly ok: false; readonly error: EngineError };

/** `office.retro` for `office` over `period`. */
export type ReadRetro = (office: OfficeId, period: RetroPeriod) => Promise<RetroOutcome>;

/** The events after which a retro number may have changed. */
export const RETRO_EVENTS: ReadonlySet<string> = new Set([
  "story.state",
  "story.parked",
  "story.pr",
  "run.ended",
  "idea.passed",
  "idea.answered",
  "idea.rejected",
]);

export type RetroTable = "tier" | "type";

/** The period the room opens on. */
export const DEFAULT_PERIOD: RetroPeriod = "30d";

export interface Retro {
  readonly period: RetroPeriod;
  /** The numbers of `period`; null while they are read. */
  readonly result: RetroResult | null;
  readonly error: EngineError | null;
  readonly table: RetroTable;
  /** The focused row of the table, or of the stories list when it is open. */
  readonly focus: number;
  /** The row whose stories are listed, or null. */
  readonly list: RetroRow | null;
  /** The chat's memory: the watch list drawn under the origins. */
  readonly memory: MemoryState;
  /** True while the watch list has the keys. */
  readonly watching: boolean;
  /** The focused watch item's index. */
  readonly watchAt: number;
  /** What the last watch key did or why it failed; null for none. */
  readonly watchNote: { readonly text: string; readonly failed: boolean } | null;
  /** Handles a key of the retro mode. */
  onKey(input: string, key: Key): void;
}

/** The rows of the table shown. */
export function tableOf(result: RetroResult, table: RetroTable): readonly RetroRow[] {
  return table === "tier" ? result.byTier : result.byType;
}

/** The numbers of `period` for the open office, read when the room opens, with the period and after the events above. */
function useRetroNumbers(options: {
  readonly store: OfficeStore;
  readonly actions: TuiActions;
  readonly state: OfficeStoreState;
  readonly active: boolean;
  readonly period: RetroPeriod;
}): { result: RetroResult | null; error: EngineError | null } {
  const { store, actions, state: current, active, period } = options;
  const { office, snapshots } = current;
  const [state, setState] = useState<{
    result: RetroResult | null;
    error: EngineError | null;
  }>({ result: null, error: null });

  useEffect(() => {
    if (!active || office === null) return;
    let stopped = false;
    const read = () => {
      void actions.readRetro(office, period).then((outcome) => {
        if (stopped || store.state.office !== office) return;
        setState((previous) =>
          outcome.ok
            ? { result: outcome.result, error: null }
            : { result: previous.result, error: outcome.error },
        );
      });
    };
    read();
    const stop = store.onOfficeEvent((event) => {
      if (RETRO_EVENTS.has(event.type)) read();
    });
    return () => {
      stopped = true;
      stop();
    };
  }, [store, actions, office, active, snapshots, period]);

  // The numbers of another period are not shown under this one's name.
  return { result: state.result?.period === period ? state.result : null, error: state.error };
}

/** The retro of the open office. */
export function useRetro(options: {
  readonly store: OfficeStore;
  readonly actions: TuiActions;
  readonly state: OfficeStoreState;
  readonly active: boolean;
  readonly leave: () => void;
  /** `d`: opens the planning view with the retro's lines as the first message. */
  readonly discuss: (text: string) => void;
  /** `⏎` on a listed story: its reader, over home. */
  readonly openStory: (key: StoryKey) => void;
}): Retro {
  const { active, leave, discuss, openStory } = options;
  const [period, setPeriod] = useState<RetroPeriod>(DEFAULT_PERIOD);
  const [table, setTable] = useState<RetroTable>("tier");
  const [focus, setFocus] = useState(0);
  const [listed, setListed] = useState<number | null>(null);
  const { result, error } = useRetroNumbers({ ...options, period });
  const memory = useMemory({
    store: options.store,
    actions: options.actions,
    office: options.state.office,
    active,
  });
  const [watching, setWatching] = useState(false);
  const [watchAt, setWatchAt] = useState(0);
  const [watchNote, setWatchNote] = useState<Retro["watchNote"]>(null);
  const watch = memory.result?.watch ?? [];
  const watchFocus = Math.max(0, Math.min(watchAt, watch.length - 1));

  useEffect(() => {
    if (active) return;
    setListed(null);
    setFocus(0);
    setPeriod(DEFAULT_PERIOD);
    setTable("tier");
    setWatching(false);
    setWatchAt(0);
    setWatchNote(null);
  }, [active]);

  const rows = result === null ? [] : tableOf(result, table);
  const list = listed === null ? null : (rows[listed] ?? null);
  const count = list === null ? rows.length : list.behind.length;
  const at = Math.max(0, Math.min(focus, count - 1));
  const move = (delta: number) => setFocus(Math.max(0, at + delta));
  const talk = () => result !== null && discuss(discussText(result));

  /** The stories behind a row: ↑↓ move, `⏎` opens the reader, Esc closes the list. */
  const onListKey = (row: RetroRow, input: string, key: Key) => {
    if (key.escape) {
      setFocus(listed ?? 0);
      setListed(null);
    } else if (key.return) {
      const story = row.behind[at];
      if (story !== undefined) {
        leave();
        openStory(story.key);
      }
    } else if (input === "d") talk();
    else if (key.downArrow || input === "j") move(1);
    else if (key.upArrow || input === "k") move(-1);
  };

  /** The watch list's keys: ↑↓ move, `s` seen, `x` drop, `f` file, Esc back to the table. */
  const onWatchKey = (input: string, key: Key) => {
    const item = watch[watchFocus];
    if (key.escape) setWatching(false);
    else if (key.downArrow || input === "j") setWatchAt(Math.min(watch.length - 1, watchFocus + 1));
    else if (key.upArrow || input === "k") setWatchAt(Math.max(0, watchFocus - 1));
    else if (item !== undefined && item.state !== "filed" && WATCH_VERBS[input] !== undefined) {
      const verb = WATCH_VERBS[input] as WatchVerb;
      const office = options.state.office;
      if (office === null) return;
      void options.actions
        .sendCommand({
          office,
          command: verb.command,
          args: { idea: item.id },
          requestId: options.actions.newRequestId(),
          confirmed: false,
        })
        .then((outcome) => {
          setWatchNote(
            outcome.ok
              ? { text: `${verb.done}: ${item.title}`, failed: false }
              : { text: `${outcome.error.code}: ${outcome.error.message}`, failed: true },
          );
          if (outcome.ok) memory.reload();
        });
    }
  };

  const switchPeriod = (delta: number) => {
    const next = RETRO_PERIODS[RETRO_PERIODS.indexOf(period) + delta];
    if (next === undefined) return;
    setPeriod(next);
    setFocus(0);
  };

  /** The table: ←→ the period, v the table, `⏎` lists the focused row's stories. */
  const onTableKey = (input: string, key: Key) => {
    if (key.escape) leave();
    else if (input === "d") talk();
    else if (input === "w") {
      if (watch.length > 0) setWatching(true);
    } else if (key.leftArrow) switchPeriod(-1);
    else if (key.rightArrow) switchPeriod(1);
    else if (input === "v") {
      setTable(table === "tier" ? "type" : "tier");
      setFocus(0);
    } else if (key.return) {
      if ((rows[at]?.behind.length ?? 0) > 0) {
        setListed(at);
        setFocus(0);
      }
    } else if (key.downArrow || input === "j") move(1);
    else if (key.upArrow || input === "k") move(-1);
  };

  return {
    period,
    result,
    error,
    table,
    focus: at,
    list,
    memory,
    watching: watching && list === null,
    watchAt: watchFocus,
    watchNote,
    onKey: (input, key) =>
      list !== null
        ? onListKey(list, input, key)
        : watching
          ? onWatchKey(input, key)
          : onTableKey(input, key),
  };
}

/** A key of the watch list: the command it sends and the words of its result. */
interface WatchVerb {
  readonly command: "watchlist.seen" | "watchlist.drop" | "watchlist.file";
  readonly done: string;
}

const WATCH_VERBS: Readonly<Record<string, WatchVerb>> = {
  s: { command: "watchlist.seen", done: "seen again" },
  x: { command: "watchlist.drop", done: "dropped" },
  f: { command: "watchlist.file", done: "filed for audit" },
};

function discussText(result: RetroResult): string {
  return ["Let's discuss this retro:", "", ...result.lines].join("\n");
}

const LEFT_WIDTH = 57;
const SPLIT_COLUMNS = 100;
const PARK_BAR = 12;
const ORIGIN_BAR = 15;
const LABEL_WIDTH = 17;
const ORIGIN_LABEL_WIDTH = 20;
const MIN_NAME_WIDTH = 6;
const FOCUS_TAIL = 5;

/** `4h 10m`, `1h 05m`, `45m`; a dash without a number. */
export function minutesText(minutes: number | null, dash: string): string {
  if (minutes === null) return dash;
  const whole = Math.round(minutes);
  return whole < 60
    ? `${whole}m`
    : `${Math.floor(whole / 60)}h ${String(whole % 60).padStart(2, "0")}m`;
}

const dollars = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;

const figure = (text: string): Span => ({ text, role: "hi", bold: true });
const label = (text: string): Span => ({ text, role: "dim" });

/** The three headline numbers: bold hi values, dim labels. */
function headlineSpans(headline: RetroHeadline, display: Display): Span[] {
  const { dot, dash } = glyphs(display.ascii);
  const arrow = display.ascii ? "->" : "→";
  const gap: Span = { text: "   " };
  const spent: Span[] =
    headline.costMicros === null
      ? [label("no cost reported")]
      : [
          figure(`$${Math.round(headline.costMicros / 1_000_000)}`),
          label(
            ` spent${headline.perStoryMicros === null ? "" : ` ${dot} ${dollars(headline.perStoryMicros)} per story`}`,
          ),
        ];
  return [
    figure(String(headline.merged)),
    label(" merged"),
    gap,
    ...spent,
    gap,
    figure(minutesText(headline.medianReadyToMergedMinutes, dash)),
    label(` median Ready ${arrow} merged`),
  ];
}

/** The bar of `count` out of `most`, at most `width` cells; at least one for a count. */
function barOf(count: number, most: number, width: number, display: Display): string {
  const cells = most === 0 ? 0 : Math.max(1, Math.ceil((count * width) / most));
  return glyphs(display.ascii).done.repeat(cells);
}

function tableLines(
  rows: readonly RetroRow[],
  focusRow: number | null,
  display: Display,
): Span[][] {
  const { dash } = glyphs(display.ascii);
  const arrow = display.ascii ? "->" : "→";
  const nameWidth = Math.max(MIN_NAME_WIDTH, ...rows.map((row) => row.name.length + 1));
  const lines: Span[][] = [
    [
      {
        text: `${" ".repeat(nameWidth)}stories  cost/st  rounds  loops  Ready${arrow}merged`,
        role: "dim",
      },
    ],
  ];
  rows.forEach((row, i) => {
    const flag = (column: RetroColumn): Role | undefined =>
      row.high.includes(column) ? "err" : undefined;
    const number = (value: number | null): string => (value === null ? dash : value.toFixed(1));
    const cells: Span[] = [
      { text: row.name.padEnd(nameWidth), role: "acc" },
      { text: String(row.stories).padStart(5) },
      {
        text: (row.costPerStoryMicros === null ? dash : dollars(row.costPerStoryMicros)).padStart(
          9,
        ),
      },
      { text: number(row.rounds).padStart(8), role: flag("rounds") },
      { text: number(row.loops).padStart(7), role: flag("loops") },
      {
        text: minutesText(row.readyToMergedMinutes, dash).padStart(14),
        role: flag("readyToMerged"),
      },
    ];
    // The focused row's background runs five cells past the last column.
    cells.push({ text: " ".repeat(FOCUS_TAIL) });
    lines.push([...focused(cells, i === focusRow)]);
  });
  return lines;
}

const heading = (text: string): Span[] => [{ text, role: "hi", bold: true }];

/** WHY STORIES PARKED: the top reasons as acc bars, the rest as one faint line. */
function parkLines(result: RetroResult, display: Display): Span[][] {
  const { parks, parkRest } = result;
  const lines: Span[][] = [heading("WHY STORIES PARKED")];
  if (parks.length === 0) return [...lines, [{ text: "no story parked", role: "dim" }]];
  const most = Math.max(...parks.map((park) => park.count), parkRest.stories);
  for (const { reason, count } of parks) {
    lines.push([
      { text: reason.slice(0, LABEL_WIDTH - 1).padEnd(LABEL_WIDTH) },
      { text: barOf(count, most, PARK_BAR, display), role: "acc" },
      { text: ` ${count}` },
    ]);
  }
  if (parkRest.reasons > 0) {
    lines.push([
      {
        text: `${parkRest.reasons} other reason${parkRest.reasons === 1 ? "" : "s"}`.padEnd(
          LABEL_WIDTH,
        ),
        role: "dim",
      },
      { text: barOf(parkRest.stories, most, PARK_BAR, display), role: "faint" },
      { text: ` ${parkRest.stories}`, role: "dim" },
    ]);
  }
  return lines;
}

/** WHERE STORIES CAME FROM: the origins with stories, then the ones from before dipo kept it. */
function originLines(result: RetroResult, display: Display): Span[][] {
  const lines: Span[][] = [heading("WHERE STORIES CAME FROM")];
  const counts = result.origins;
  const known = RETRO_ORIGINS.filter((origin) => origin !== "unknown" && (counts[origin] ?? 0) > 0);
  const unknown = counts.unknown ?? 0;
  const most = Math.max(0, ...known.map((origin) => counts[origin] ?? 0), unknown);
  for (const origin of known) {
    const count = counts[origin] ?? 0;
    lines.push([
      { text: RETRO_ORIGIN_WORDS[origin].padEnd(ORIGIN_LABEL_WIDTH) },
      { text: barOf(count, most, ORIGIN_BAR, display), role: "acc" },
      { text: ` ${count}` },
    ]);
  }
  if (unknown > 0) {
    lines.push([
      {
        text: (result.unknownBefore === null
          ? "unknown"
          : `unknown (before ${result.unknownBefore})`
        ).padEnd(ORIGIN_LABEL_WIDTH),
        role: "dim",
      },
      { text: barOf(unknown, most, ORIGIN_BAR, display), role: "faint" },
      { text: ` ${unknown}`, role: "dim" },
    ]);
  }
  if (lines.length === 1) lines.push([{ text: "no story yet", role: "dim" }]);
  return lines;
}

/** The most watch items drawn at once; the list scrolls to keep the focused one in view. */
const WATCH_SHOWN = 4;

/** WATCH LIST: the chat's gaps not yet filed, each with its sightings, age and marks. */
function watchLines(retro: Retro, display: Display): Span[][] {
  const { bar, dot } = glyphs(display.ascii);
  const watch = retro.memory.result?.watch ?? [];
  const lines: Span[][] = [heading("WATCH LIST")];
  if (watch.length === 0) return [];
  const first = Math.max(0, Math.min(retro.watchAt - WATCH_SHOWN + 1, watch.length - WATCH_SHOWN));
  watch.slice(first, first + WATCH_SHOWN).forEach((item, i) => {
    const on = retro.watching && first + i === retro.watchAt;
    const mark: Role | undefined =
      item.state === "stale" ? "err" : item.due === true ? "acc" : undefined;
    lines.push(
      [
        ...focused(
          [
            { text: on ? bar : " ", role: "acc" },
            { text: ` ${item.title}`, ...(item.state === "filed" ? { role: "dim" as const } : {}) },
          ],
          on,
        ),
      ],
      [{ text: `   ${watchMarks(item).replaceAll(" · ", ` ${dot} `)}`, role: mark ?? "dim" }],
    );
  });
  if (watch.length > WATCH_SHOWN) {
    lines.push([{ text: `${watch.length} items`, role: "dim" }]);
  }
  if (retro.watchNote !== null) {
    lines.push([{ text: retro.watchNote.text, role: retro.watchNote.failed ? "err" : "dim" }]);
  }
  return lines;
}

/** The right pane: the origins, then the watch list when there is one. */
const withWatch = (origins: Span[][], watch: Span[][]): Span[][] =>
  watch.length === 0 ? origins : [...origins, [], ...watch];

/** The two panes side by side, `│` between, `rows` rows tall; below `SPLIT_COLUMNS` one above the other. */
function panes(
  left: readonly Span[][],
  right: readonly Span[][],
  rows: number,
  width: number,
  display: Display,
): Span[][] {
  if (width < SPLIT_COLUMNS) return [...left, [], ...right].slice(0, rows);
  const rule = display.ascii ? "|" : "│";
  return Array.from({ length: rows }, (_, i): Span[] => {
    const own = left[i] ?? [];
    const pad = Math.max(0, LEFT_WIDTH - spansText(own).length);
    return [
      ...own,
      { text: " ".repeat(pad) },
      { text: rule, role: "faint" },
      { text: "   " },
      ...(right[i] ?? []),
    ];
  });
}

/** The stories behind a row, `⏎` opening one in the reader. */
function storyLines(
  retro: Retro,
  row: RetroRow,
  state: OfficeStoreState,
  display: Display,
): Span[][] {
  const { bar, dot } = glyphs(display.ascii);
  const lines: Span[][] = [
    [
      { text: `STORIES ${dot} ${row.name}`, role: "hi", bold: true },
      { text: ` ${dot} ${row.stories} ${row.stories === 1 ? "story" : "stories"}`, role: "dim" },
    ],
    [],
  ];
  const idWidth = Math.max(...row.behind.map((story) => String(story.story).length));
  row.behind.forEach((story, i) => {
    const view = state.stories.find((candidate) => candidate.key === story.key);
    const on = i === retro.focus;
    lines.push([
      ...focused(
        [
          { text: on ? bar : " ", role: "acc" },
          { text: ` ${String(story.story).padEnd(idWidth)}  `, role: "acc" },
          { text: view?.title ?? "" },
          { text: `  ${view?.lifecycle ?? ""}`, role: "dim" },
        ],
        on,
      ),
    ]);
  });
  return lines;
}

export interface RetroModeProps {
  readonly retro: Retro;
  readonly state: OfficeStoreState;
  readonly display: Display;
  /** Rows for the view. */
  readonly height: number;
}

/** The retro mode's body. */
export function RetroMode(props: RetroModeProps) {
  const { retro, state, display, height } = props;
  const { columns } = useWindowSize();
  const width = columns - 1;
  const { result } = retro;
  let lines: Span[][];
  if (result === null) {
    const text =
      retro.error === null ? " reading…" : ` ${retro.error.code}: ${retro.error.message}`;
    lines = [[{ text, role: "dim" }]];
  } else if (retro.list !== null) {
    lines = storyLines(retro, retro.list, state, display);
  } else {
    const rows = tableOf(result, retro.table);
    const empty = rows.length === 0;
    const left = [
      heading(retro.table === "tier" ? "BY TIER" : "BY TYPE"),
      ...(empty
        ? [[{ text: "no story ran in this period", role: "dim" } as Span]]
        : tableLines(rows, retro.focus, display)),
      [],
      ...parkLines(result, display),
    ];
    lines = [
      headlineSpans(result.headline, display),
      [],
      ...panes(
        left,
        withWatch(originLines(result, display), watchLines(retro, display)),
        Math.max(0, height - 2),
        width,
        display,
      ),
    ];
  }
  return (
    <Box flexDirection="column">
      {Array.from({ length: height }, (_, i) => (
        <SpanLine key={i} spans={lines[i] ?? []} display={display} />
      ))}
    </Box>
  );
}
