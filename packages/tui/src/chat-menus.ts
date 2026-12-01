// The chat's slash commands, their lists and what they show (DIPO-547, chat-cli 03 and 04), pure:
// the `/` list under the input, the `?` shortcuts, the pickers of `/model`, `/effort` and
// `/resume`, and the output of `/context`, `/cost`, `/compact` and `/help`. The state and the keys
// are `chat-commands.ts`; the full screen assembles these rows.

import type { PlanningView } from "@dipsaus-orchestrator/contract";

import { wrapSpans } from "./markdown";
import type { Span } from "./spans";

/** One slash command of the chat and what it does; the list is these and no other (spec.md). */
export interface ChatCommand {
  readonly name: string;
  readonly about: string;
}

export const SLASH_COMMANDS: readonly ChatCommand[] = [
  { name: "/model", about: "Set the model for this thread" },
  { name: "/effort", about: "Set the effort for this thread" },
  {
    name: "/context",
    about: "Show what this thread knows: the facts dipo sent and the context used",
  },
  { name: "/clear", about: "Start a new thread (the open one stays in /resume)" },
  { name: "/resume", about: "Open another thread of this office" },
  { name: "/compact", about: "Summarise this thread into a fresh session" },
  { name: "/cost", about: "Show this thread's spend and duration" },
  { name: "/new", about: "Start a planning thread with a kind and a goal" },
  { name: "/end", about: "Close this thread (lists the stories that stayed Refined)" },
  { name: "/help", about: "Show the commands and shortcuts" },
];

/** The width of the name column of the list: a name and the spaces up to its words. */
const NAME_WIDTH = 23;

/** The `/` list as it is open: what the typed text leaves of the commands, and the focused one. */
export interface SlashMenu {
  readonly items: readonly ChatCommand[];
  readonly at: number;
  /** The list is narrowed by typed letters. */
  readonly narrowed: boolean;
}

/** Pure: the commands whose names start with the draft, when the draft is only `/` and letters. */
export function slashItems(draft: string): readonly ChatCommand[] {
  if (!/^\/[a-z]*$/.test(draft)) return [];
  return SLASH_COMMANDS.filter((command) => command.name.startsWith(draft));
}

/** The rows under the input (chat-cli 03): the focused command in suggest, a hint row last. */
export function menuSpans(menu: SlashMenu, ascii: boolean): Span[][] {
  const dot = ascii ? "-" : "·";
  const rows = menu.items.map((command, i): Span[] => {
    const text = `  ${command.name.padEnd(NAME_WIDTH)}${command.about}`;
    return i === menu.at ? [{ text, role: "suggest" }] : [{ text }];
  });
  if (menu.narrowed) return rows;
  return [
    ...rows,
    [
      {
        text: `  ${ascii ? "up/down" : "↑↓"} more ${dot} tab complete ${dot} ${ascii ? "enter" : "⏎"} run`,
        role: "subtle",
      },
    ],
  ];
}

/** The shortcuts `?` shows in place of the hint row, in three columns. */
const SHORTCUT_ROWS: readonly (readonly [string, string, string])[] = [
  ["/ for commands", "double tap esc to rewind", "⏎ to send"],
  ["@ for file paths", "esc to interrupt", "shift + ⏎ for a new line"],
  ["↑ for earlier messages", "` back (empty input)", "1-4 to a room"],
];

/** The rows of the shortcuts (chat-cli 03), subtle. */
export function shortcutSpans(): Span[][] {
  return SHORTCUT_ROWS.map(([a, b, c]): Span[] => [
    { text: `  ${a.padEnd(34)}${b.padEnd(38)}${c}`, role: "subtle" },
  ]);
}

/** The model of a thread as the pickers and the head name it: `vendor-family-5-5` is `family`. */
export function modelName(model: string): string {
  return /^[a-z]+-([a-z]+)/.exec(model)?.[1] ?? model;
}

/** What a picker lets the maintainer choose among. */
export interface PickerChoice {
  /** The value `chat.settings` or `chat.resume` takes. */
  readonly value: string;
  readonly label: string;
  /** Words after the label, in the text's own colour. */
  readonly about?: string | undefined;
}

/** A picker in the place of the input (chat-cli 04): its title, its words, its choices and its cursor. */
export interface ChoicePicker {
  readonly kind: "model" | "effort" | "resume";
  readonly title: string;
  readonly words: string;
  readonly choices: readonly PickerChoice[];
  /** The choice marked with a tick: what the thread uses now. */
  readonly current: number | null;
  readonly at: number;
}

const LABEL_WIDTH = 25;

/** The rows of a picker: rules, a bold title, one subtle line, numbered choices and a hint row. */
export function pickerSpans(picker: ChoicePicker, width: number, ascii: boolean): Span[][] {
  const bar: Span[] = [{ text: (ascii ? "-" : "─").repeat(Math.max(0, width)), role: "subtle" }];
  const cursor = ascii ? ">" : "❯";
  const tick = ascii ? "x" : "✔";
  const dot = ascii ? "-" : "·";
  const rows = picker.choices.map((choice, i): Span[] => {
    const focused = i === picker.at;
    const label = `${i + 1}. ${choice.label}`;
    const marked = picker.current === i;
    const text = `${focused ? ` ${cursor} ` : "   "}${label}`;
    const about = choice.about ?? "";
    const rest = marked ? `${about}${about === "" ? "" : " "}${tick}` : about;
    const line = rest === "" ? text : `${text.padEnd(3 + 3 + LABEL_WIDTH)}${rest}`;
    return [{ text: line, ...(focused ? { role: "suggest" as const } : {}) }];
  });
  return [
    bar,
    [{ text: " " }, { text: picker.title, bold: true }],
    [{ text: ` ${picker.words}`, role: "subtle" }],
    [],
    ...rows,
    [],
    [{ text: ` ${ascii ? "enter" : "⏎"} to confirm ${dot} esc to exit`, role: "subtle" }],
    bar,
  ];
}

/** The efforts of `/effort`. */
export const EFFORT_CHOICES: readonly PickerChoice[] = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

/** The picker of `/model` from the thread's view: its choice, or the office's default. */
export function modelPicker(view: PlanningView): ChoicePicker {
  const fallback = view.defaults?.model ?? view.model;
  const chosen = view.chosen?.model;
  const choices: PickerChoice[] = [
    {
      value: fallback,
      label: "Default (recommended)",
      about: `${modelName(fallback)} · the office's chat model`,
    },
    ...(view.models ?? []),
  ];
  const current =
    chosen === undefined ? 0 : choices.findIndex((c, i) => i > 0 && c.value === chosen);
  return {
    kind: "model",
    title: "Select model",
    words:
      "Applies to this thread from its next answer. The office's default is .dipo/office.yaml's chat.model.",
    choices,
    current: current < 0 ? null : current,
    at: Math.max(0, current),
  };
}

/** The picker of `/effort` from the thread's view. */
export function effortPicker(view: PlanningView): ChoicePicker {
  const chosen = view.chosen?.effort ?? view.defaults?.effort ?? view.effort;
  const current = EFFORT_CHOICES.findIndex((choice) => choice.value === chosen);
  return {
    kind: "effort",
    title: "Select effort",
    words: "How hard this thread's model thinks before it answers. Applies from its next answer.",
    choices: EFFORT_CHOICES,
    current: current < 0 ? null : current,
    at: Math.max(0, current),
  };
}

/** One open thread of the office, as `/resume` lists it. */
export interface ThreadRow {
  readonly thread: string;
  readonly title: string;
  readonly messages: number;
  readonly lastAt: string;
  readonly current: boolean;
}

/** The picker of `/resume`: the office's open threads, the one that runs marked. */
export function resumePicker(
  threads: readonly ThreadRow[],
  time: (at: string) => string,
): ChoicePicker {
  const current = threads.findIndex((thread) => thread.current);
  return {
    kind: "resume",
    title: "Resume a thread",
    words: "Continue another thread of this office in a fresh session. Your messages stay with it.",
    choices: threads.map((thread) => ({
      value: thread.thread,
      label: thread.title.length > 40 ? `${thread.title.slice(0, 39)}…` : thread.title,
      about: `${thread.messages} ${thread.messages === 1 ? "message" : "messages"} · ${time(thread.lastAt)}`,
    })),
    current: current < 0 ? null : current,
    at: Math.max(0, current),
  };
}

/** `56000` as `56k`, `1700000` as `1.7M`, `9100` as `9.1k`: the CLI's short counts. */
export function shortCount(tokens: number): string {
  if (tokens >= 1_000_000) return `${trim(tokens / 1_000_000)}M`;
  if (tokens >= 1_000) {
    const thousands = tokens / 1_000;
    return `${thousands >= 100 ? Math.round(thousands) : trim(thousands)}k`;
  }
  return String(tokens);
}

const trim = (value: number): string => String(Math.round(value * 10) / 10);

/** `252000` ms as `4m 12s`, `12000` as `12s`, `4000000` as `1h 6m`. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** What `/context` shows: the read of `chat.context`, as the TUI keeps it. */
export interface ContextData {
  readonly model: string;
  readonly tokens: number | null;
  readonly limit: number;
  readonly parts: {
    readonly instructions: number;
    readonly facts: number;
    readonly messages: number;
  };
  readonly facts: { readonly block: string; readonly message: string; readonly at: string } | null;
  readonly base: string | null;
}

/** What `/cost` shows, read from the thread's view and the office's summary when it ran. */
export interface CostData {
  readonly model: string;
  readonly cost: number | undefined;
  readonly apiMs: number;
  readonly wallMs: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheCreateTokens: number;
  readonly today: { readonly tokens: number; readonly cost: number | undefined } | null;
}

/** The output of a slash command that stays under the conversation, until the next message. */
export type LocalOutput =
  | {
      readonly kind: "context";
      readonly command: string;
      readonly data: ContextData;
      readonly time: string;
    }
  | { readonly kind: "cost"; readonly data: CostData }
  | { readonly kind: "compact"; readonly since: number }
  | { readonly kind: "compacted"; readonly messages: number }
  | { readonly kind: "help" }
  | { readonly kind: "note"; readonly command: string; readonly text: string };

/** The command line of an output: `> /cost`, the `>` in subtle. */
function commandRow(command: string): Span[] {
  return [{ text: ">", role: "subtle" }, { text: ` ${command}` }];
}

/** The `⎿` row that opens a command's answer, and the indent of the rows under it. */
function lead(ascii: boolean): Span {
  return { text: ascii ? "  `- " : "  ⎿ ", role: "subtle" };
}

const INDENT = "     ";

const indented = (...spans: Span[]): Span[] => [{ text: INDENT, role: "subtle" }, ...spans];

/** The grid of cells that shows how full the context is, five rows of ten. */
function gridRows(used: number, limit: number, ascii: boolean): Span[][] {
  const cells = 50;
  const filled = limit === 0 ? 0 : (used / limit) * cells;
  const full = ascii ? "#" : "⛁";
  const part = ascii ? "+" : "⛀";
  const empty = ascii ? "." : "⛶";
  const glyph = (n: number) => (n + 1 <= Math.floor(filled) ? full : n < filled ? part : empty);
  return Array.from({ length: 5 }, (_, row): Span[] => {
    const marks = Array.from({ length: 10 }, (_cell, col) => glyph(row * 10 + col));
    const usedMarks = marks.filter((mark) => mark !== empty);
    const emptyMarks = marks.filter((mark) => mark === empty);
    return [
      ...(usedMarks.length === 0 ? [] : [{ text: usedMarks.join(" "), role: "brand" as const }]),
      ...(emptyMarks.length === 0
        ? []
        : [
            {
              text: `${usedMarks.length === 0 ? "" : " "}${emptyMarks.join(" ")}`,
              role: "subtle" as const,
            },
          ]),
    ];
  });
}

/** `/context` (chat-cli 04): the context used, then the facts dipo sent exactly as sent, then what it can look up. */
function contextRows(
  output: Extract<LocalOutput, { kind: "context" }>,
  width: number,
  ascii: boolean,
): Span[][] {
  const { data } = output;
  const dot = ascii ? "-" : "·";
  const used = data.tokens ?? 0;
  const percent = data.limit === 0 ? 0 : Math.round((used / data.limit) * 100);
  const total =
    data.tokens === null
      ? `${modelName(data.model)} ${dot} no answer yet, so nothing is counted`
      : `${modelName(data.model)} ${dot} ${shortCount(used)} of ${shortCount(data.limit)} tokens (${percent}%)`;
  const legend = ascii ? "#" : "⛁";
  const key = (words: string, amount: number): Span[] => [
    { text: legend, role: "brand" },
    { text: ` ${words}: ${shortCount(amount)}` },
  ];
  const side: Span[][] = [
    [{ text: total }],
    [],
    key("dipo's instructions and tools", data.parts.instructions),
    key("dipo's facts of your places", data.parts.facts),
    key("messages and answers", data.parts.messages),
  ];
  const grid = gridRows(used, data.limit, ascii).map((cells, i): Span[] => [
    ...indented(),
    ...cells,
    { text: "   " },
    ...(side[i] ?? []),
  ]);
  const free = data.tokens === null ? data.limit : Math.max(0, data.limit - used);
  const blank: Span[] = [];
  const facts: Span[][] =
    data.facts === null
      ? [indented({ text: "No message of this thread carried facts yet.", role: "subtle" })]
      : [
          indented({ text: `sent ${output.time}, with "${data.facts.message}"`, role: "subtle" }),
          ...data.facts.block
            .split("\n")
            .flatMap((line) =>
              wrapSpans([{ text: line }], Math.max(20, width - INDENT.length), { indent: 0 }).map(
                (row): Span[] => indented(...row),
              ),
            ),
        ];
  const word = (name: string, text: string): Span[] =>
    indented({ text: `${name.padEnd(11)}${text}` });
  return [
    commandRow(output.command),
    [lead(ascii), { text: " " }, { text: "Context usage", bold: true }],
    ...grid,
    [
      {
        text: `${" ".repeat(INDENT.length + 19 + 3)}${ascii ? "." : "⛶"} free: ${shortCount(free)}`,
        role: "subtle",
      },
    ],
    blank,
    indented(
      { text: "The facts dipo sent with your last message", bold: true },
      { text: ` (built by code, DIPO-524)`, role: "subtle" },
    ),
    ...facts,
    blank,
    indented({ text: "What it can look up", bold: true }),
    word(
      "files",
      data.base === null
        ? "the base copy, with the backlog, read only"
        : `the base copy at ${data.base.slice(0, 8)} with the backlog, read only`,
    ),
    word("web", "search and fetch"),
    word("dipo", "the facts above; live look-ups come with decision 0025"),
    word("acts", "never by itself: every action is a card you confirm"),
    blank,
    indented({
      text: "/context general drops the item from your next message · /context here adds it again".replaceAll(
        "·",
        dot,
      ),
      role: "subtle",
    }),
  ];
}

const money = (amount: number | undefined): string =>
  amount === undefined ? "unknown" : `$${amount.toFixed(2)}`;

/** `/cost` (chat-cli 04). */
function costRows(data: CostData, ascii: boolean): Span[][] {
  const dot = ascii ? "-" : "·";
  const today =
    data.today === null
      ? []
      : [
          indented({
            text: `This office today: ${shortCount(data.today.tokens)} tokens ${dot} ${money(data.today.cost)}`,
          }),
        ];
  return [
    commandRow("/cost"),
    [lead(ascii), { text: `Total cost:            ${money(data.cost)}` }],
    indented({ text: `Total duration (API):  ${duration(data.apiMs)}` }),
    indented({ text: `Total duration (wall): ${duration(data.wallMs)}` }),
    indented({ text: "Usage by model:" }),
    indented({
      text: `${modelName(data.model).padStart(13)}:  ${shortCount(data.inputTokens)} input, ${shortCount(data.outputTokens)} output, ${shortCount(data.cacheReadTokens)} cache read, ${shortCount(data.cacheCreateTokens)} cache write (${money(data.cost)})`,
    }),
    ...today,
  ];
}

/** `/compact` while it runs (a spinner and the seconds) and once it is done. */
function compactRows(
  output: Extract<LocalOutput, { kind: "compact" | "compacted" }>,
  now: number,
  ascii: boolean,
): Span[][] {
  if (output.kind === "compact") {
    const seconds = Math.max(0, Math.round((now - output.since) / 1000));
    return [
      commandRow("/compact"),
      [
        { text: `${ascii ? "*" : "✻"} Compacting${ascii ? "..." : "…"}`, role: "brand" },
        { text: ` (${seconds}s)`, role: "subtle" },
      ],
    ];
  }
  const n = output.messages;
  return [
    commandRow("/compact"),
    [
      { text: `  ${ascii ? "`-" : "⎿"}  `, role: "subtle" },
      {
        text: `Compacted ${ascii ? "-" : "·"} this thread goes on in a fresh session with a summary of the ${n} ${n === 1 ? "message" : "messages"} before it`,
        role: "subtle",
      },
    ],
  ];
}

/** `/help`: every command and every shortcut. */
function helpRows(ascii: boolean): Span[][] {
  return [
    commandRow("/help"),
    [lead(ascii), { text: " " }, { text: "Commands", bold: true }],
    ...SLASH_COMMANDS.map((command) =>
      indented({ text: `${command.name.padEnd(NAME_WIDTH)}${command.about}` }),
    ),
    [],
    indented({ text: "Shortcuts", bold: true }),
    ...shortcutSpans().map((row) =>
      indented(...row.map((span) => ({ ...span, text: span.text.slice(2) }))),
    ),
  ];
}

/** The rows of a slash command's output (chat-cli 04), under the conversation. */
export function localRows(
  output: LocalOutput,
  options: { readonly width: number; readonly ascii: boolean; readonly now: number },
): Span[][] {
  const { width, ascii, now } = options;
  switch (output.kind) {
    case "context":
      return contextRows(output, width, ascii);
    case "cost":
      return costRows(output.data, ascii);
    case "compact":
    case "compacted":
      return compactRows(output, now, ascii);
    case "help":
      return helpRows(ascii);
    case "note":
      return [
        commandRow(output.command),
        [lead(ascii), { text: " " }, { text: output.text, role: "subtle" }],
      ];
  }
}
