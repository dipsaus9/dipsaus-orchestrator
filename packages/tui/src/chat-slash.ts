// The chat's slash commands, pickers and what a command prints (DIPO-547, chat-cli 03 and 04), pure:
// the list `/` opens and how typing narrows it, the shortcuts `?` lists, the pickers of `/model`,
// `/effort` and `/resume`, and the blocks `/context`, `/cost`, `/help` and `/compact` leave in the
// conversation. The hook in `planning.tsx` runs the commands; nothing here sends anything.

import type { ChatContextView, MemoryView, PlanningView } from "@dipsaus-orchestrator/contract";

import { wrapSpans } from "./markdown";
import type { MentionMenu } from "./mentions";
import { ruleText, watchMarks } from "./memory";
import { type Span, spansText } from "./spans";

/** One command of the `/` list: its name without the slash and what it does. */
export interface SlashEntry {
  readonly name: string;
  readonly text: string;
}

/** The commands of the chat, in the order the list shows them, and no other (chat-cli 03). */
export const SLASH_COMMANDS: readonly SlashEntry[] = [
  { name: "model", text: "Set the model for this thread" },
  { name: "effort", text: "Set the effort for this thread" },
  {
    name: "context",
    text: "Show what this thread knows: the facts dipo sent and the context used",
  },
  { name: "clear", text: "Start a new thread (the open one stays in /resume)" },
  { name: "resume", text: "Open another thread of this office" },
  { name: "compact", text: "Summarise this thread into a fresh session" },
  { name: "cost", text: "Show this thread's spend and duration" },
  { name: "memory", text: "Show your rules and the watch list with their marks" },
  { name: "copy", text: "Copy the last answer, or /copy N for the Nth from the end" },
  { name: "new", text: "Start a planning thread with a kind and a goal" },
  { name: "end", text: "Close this thread (lists the stories that stayed Refined)" },
  { name: "help", text: "Show the commands and shortcuts" },
];

/** The words of the `/` list that sit before each command's text: the name is padded to this. */
const NAME_WIDTH = 23;

/** The text after the `/` the draft is, while it is one word with no space; null otherwise. */
export function slashQuery(draft: string): string | null {
  return /^\/(\S*)$/.exec(draft)?.[1] ?? null;
}

/** The commands whose name starts with `query`, in the list's order. */
export function slashMatches(query: string): readonly SlashEntry[] {
  return SLASH_COMMANDS.filter((command) => command.name.startsWith(query.toLowerCase()));
}

/** The list's menu for the draft: each command's row, the first matching one focused; null when none. */
export function slashMenu(query: string, focus: number): MentionMenu | null {
  const matches = slashMatches(query);
  if (matches.length === 0) return null;
  return {
    rows: matches.map((command) => `${`/${command.name}`.padEnd(NAME_WIDTH)}${command.text}`),
    focus: Math.min(focus, matches.length - 1),
    // Only the whole list says how to move in it; a narrowed one is short enough to see.
    hint: query === "" ? "↑↓ more · tab complete · ⏎ run" : null,
  };
}

/** A command typed in full: its name and the words after it. */
export interface SlashCall {
  readonly name: string;
  readonly rest: string;
}

/** The words `/general` and `/here` the engine still takes as text (the dock says them). */
const PASSED_ON = ["general", "here"] as const;

/** What the draft calls: a command of the list, or null for text that only starts with `/`. */
export function parseSlash(draft: string): SlashCall | null {
  const found = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(draft.trim());
  if (found === null) return null;
  const name = (found[1] ?? "").toLowerCase();
  if (!SLASH_COMMANDS.some((command) => command.name === name)) return null;
  return { name, rest: (found[2] ?? "").trim() };
}

/** True for `/general` and `/here`, which are sent to the engine as they are. */
export const isPassedOn = (draft: string): boolean =>
  PASSED_ON.some((word) => draft.trim().toLowerCase() === `/${word}`);

/** The keys `?` lists, in three columns (chat-cli 03). */
const SHORTCUTS: readonly (readonly [string, string, string])[] = [
  ["/ for commands", "double tap esc to rewind", "⏎ to send"],
  ["@ for file paths", "esc to interrupt", "shift + ⏎ for a new line"],
  ["↑ for earlier messages", "", "1-4 to a room"],
];

/** The shortcut rows `?` shows in the place of the hint row: subtle, three columns. */
export function shortcutSpans(ascii: boolean): Span[][] {
  return SHORTCUTS.map((row): Span[] => [
    {
      text: `  ${(ascii ? row[0].replace("↑", "^").replace("⏎", "enter") : row[0]).padEnd(34)}${row[1].padEnd(38)}${ascii ? row[2].replace("⏎", "enter") : row[2]}`,
      role: "subtle",
    },
  ]);
}

/** A picker in the place of the input (chat-cli 04): a title, what it changes, numbered rows. */
export interface ChoicePicker {
  readonly kind: "model" | "effort" | "resume";
  readonly title: string;
  readonly subtitle: string;
  readonly rows: readonly PickerRow[];
  /** The cursor, a row's index. */
  readonly at: number;
  /** What Enter does, for the hint row. */
  readonly confirm: string;
}

/** One row of a picker: the value it sets (null for the default), its words and whether it is the current one. */
export interface PickerRow {
  readonly value: string | null;
  readonly label: string;
  readonly note: string;
  readonly current: boolean;
}

/** The model's family as the CLI names it: the word after the vendor, `vendor-family-5-5` is `family`. */
export function modelWord(model: string): string {
  return /^[a-z]+-([a-z]+)/.exec(model)?.[1] ?? model;
}

/** True when `model` is the one `word` names, or the family its full id names. */
const sameModel = (model: string, word: string): boolean =>
  model === word || modelWord(model) === word;

/** The picker of `/model`: the default first, then each model, the thread's current one marked. */
export function modelPicker(view: PlanningView): ChoicePicker {
  const own = view.settings?.model;
  const standard = view.defaults?.model ?? view.model;
  const rows: PickerRow[] = [
    {
      value: null,
      label: "Default (recommended)",
      note: `${modelWord(standard)} · the office's chat model`,
      current: own === undefined,
    },
    ...(view.choices?.models ?? []).map((model) => ({
      value: model.value,
      label: model.label,
      note: model.note ?? "",
      current: own !== undefined && sameModel(own, model.value),
    })),
  ];
  return {
    kind: "model",
    title: "Select model",
    subtitle:
      "Applies to this thread from its next answer. The office's default is .dipo/office.yaml's chat.model.",
    rows,
    at: Math.max(
      0,
      rows.findIndex((row) => row.current),
    ),
    confirm: "to confirm",
  };
}

/** The picker of `/effort`: the thread's own effort, or the office's, marked. */
export function effortPicker(view: PlanningView): ChoicePicker {
  const effective = view.settings?.effort ?? view.defaults?.effort ?? view.effort ?? "high";
  const rows: PickerRow[] = (view.choices?.efforts ?? []).map((effort) => ({
    value: effort.value,
    label: effort.label,
    note: "",
    current: effort.value === effective,
  }));
  return {
    kind: "effort",
    title: "Select effort",
    subtitle:
      "How hard this thread's model thinks before it answers. Applies from its next answer.",
    rows,
    at: Math.max(
      0,
      rows.findIndex((row) => row.current),
    ),
    confirm: "to confirm",
  };
}

/** One open thread as `/resume` lists it (`chat.threads`). */
export interface ThreadRow {
  readonly thread: string;
  readonly title: string;
  readonly n: number;
  readonly messages: number;
  readonly at: string;
  readonly current: boolean;
}

/** The picker of `/resume`: one row per open thread, the one the next message goes to marked. */
export function resumePicker(
  threads: readonly ThreadRow[],
  time: (at: string) => string,
): ChoicePicker {
  const rows: PickerRow[] = threads.map((thread) => ({
    value: thread.thread,
    label: thread.title,
    note: `thread ${thread.n} · ${thread.messages} ${thread.messages === 1 ? "message" : "messages"} · ${time(thread.at)}`,
    current: thread.current,
  }));
  return {
    kind: "resume",
    title: "Resume a thread",
    subtitle: "The next message goes to the thread you pick. The others stay open.",
    rows,
    at: Math.max(
      0,
      rows.findIndex((row) => row.current),
    ),
    confirm: "to resume",
  };
}

/** Where a picker row's words end and its tail (the note, the check) starts. */
const TAIL_COLUMN = 31;

/**
 * The picker in the place of the input (chat-cli 04): a bold title, one subtle line on what it
 * changes, the numbered rows with the cursor's in suggest and the current choice marked, and the
 * keys, between two rules.
 */
export function pickerSpans(picker: ChoicePicker, width: number, ascii: boolean): Span[][] {
  const cursor = ascii ? ">" : "❯";
  const check = ascii ? "*" : "✔";
  const bar: Span[] = [{ text: (ascii ? "-" : "─").repeat(Math.max(0, width)), role: "subtle" }];
  const row = (item: PickerRow, i: number): Span[] => {
    const focused = i === picker.at;
    const left = `${focused ? ` ${cursor} ` : "   "}${i + 1}. ${item.label}`;
    const tail = [item.note, item.current ? check : ""].filter((part) => part !== "").join(" ");
    const text =
      tail === ""
        ? left
        : `${left.length >= TAIL_COLUMN ? `${left} ` : left.padEnd(TAIL_COLUMN)}${tail}`;
    return [{ text, ...(focused ? { role: "suggest" as const } : {}) }];
  };
  const cut = (spans: Span[]): Span[] => {
    const full = spansText(spans);
    return full.length <= width ? spans : [{ ...spans[0]!, text: full.slice(0, width) }];
  };
  return [
    bar,
    [{ text: " " }, { text: picker.title, bold: true }],
    [{ text: ` ${picker.subtitle}`, role: "subtle" }],
    [],
    ...picker.rows.map((item, i) => cut(row(item, i))),
    [],
    [
      {
        text: ` ${ascii ? "enter" : "⏎"} ${picker.confirm} ${ascii ? "-" : "·"} esc to exit`,
        role: "subtle",
      },
    ],
    bar,
  ];
}

/** What a slash command left in the conversation, drawn by `localRows`. */
export type LocalOutput =
  | { readonly kind: "context"; readonly command: string }
  | { readonly kind: "help"; readonly command: string }
  | {
      readonly kind: "cost";
      readonly command: string;
      /** The office's spend today and this month, as its summary has them; null when unknown. */
      readonly office: {
        readonly tokens: number | null;
        readonly cost: number | null;
        readonly month: number | null;
      };
    }
  | {
      readonly kind: "memory";
      readonly command: string;
      /** What `office.memory` answered: nothing of it goes to the model. */
      readonly view: MemoryView;
    }
  | {
      readonly kind: "note";
      readonly command: string;
      readonly text: string;
      readonly failed: boolean;
    }
  | {
      readonly kind: "compact";
      readonly command: string;
      readonly startedAt: number;
      readonly endedAt: number | null;
      /** The messages the summary stands for, or the words of the error. */
      readonly result: number | string | null;
    };

/** `61000` as `61k`, `9100` as `9.1k`, `1700000` as `1.7M`: one decimal, without a trailing `.0`. */
const trimmed = (n: number, unit: string): string => `${n.toFixed(1).replace(/\.0$/, "")}${unit}`;

export function compactNumber(value: number): string {
  if (value >= 1_000_000) return trimmed(value / 1_000_000, "M");
  if (value >= 1_000) return trimmed(value / 1_000, "k");
  return String(value);
}

/** `252` seconds as `4m 12s`, `45` as `45s`, `3_725` as `1h 2m 5s`. */
export function durationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [
    hours > 0 ? `${hours}h` : "",
    hours > 0 || minutes > 0 ? `${minutes}m` : "",
    `${seconds}s`,
  ]
    .filter((part) => part !== "")
    .join(" ");
}

const dollars = (amount: number): string => `$${amount.toFixed(2)}`;

/** The echo of the command and the first row of its result. */
function echo(command: string): Span[] {
  return [{ text: ">", role: "subtle" }, { text: ` ${command}` }];
}

/** `  ⎿  ` before a result's first row, five blanks before the others: the text lines up. */
function under(spans: readonly Span[], first: boolean, ascii: boolean): Span[] {
  return [
    { text: first ? `  ${ascii ? "L" : "⎿"} ` : "     ", role: "subtle" },
    ...(first ? [{ text: " " }] : []),
    ...spans,
  ];
}

/** The most rows of the block `/context` shows of the facts dipo sent: the rest is counted. */
const BLOCK_ROWS = 40;

/** The grid of `/context`: `columns` by `rows` cells; full ones brand, the rest subtle. */
function contextGrid(used: number, window: number, ascii: boolean): Span[][] {
  const columns = 10;
  const rows = 5;
  const share = window <= 0 ? 0 : Math.min(1, used / window);
  const filled = Math.floor(share * columns * rows);
  const half = share * columns * rows - filled >= 0.5;
  const [full, part, empty] = ascii ? ["#", "+", "."] : ["⛁", "⛀", "⛶"];
  return Array.from({ length: rows }, (_row, r): Span[] => {
    const cells = Array.from({ length: columns }, (_cell, c) => {
      const at = r * columns + c;
      if (at < filled) return { glyph: full, on: true };
      if (at === filled && half) return { glyph: part, on: true };
      return { glyph: empty, on: false };
    });
    const on = cells.filter((cell) => cell.on);
    const off = cells.filter((cell) => !cell.on);
    return [
      ...(on.length === 0
        ? []
        : [{ text: on.map((cell) => cell.glyph).join(" "), role: "brand" as const }]),
      ...(off.length === 0
        ? []
        : [
            {
              text: `${on.length === 0 ? "" : " "}${off.map((cell) => cell.glyph).join(" ")}`,
              role: "subtle" as const,
            },
          ]),
    ];
  });
}

const bold = (text: string): Span[] => [{ text, bold: true }];

/** The usage half of `/context`: the grid with what each part of the context holds beside it. */
function usageRows(view: PlanningView, context: ChatContextView, ascii: boolean): Span[][] {
  const { parts, window } = context;
  const used = context.tokens ?? parts.instructions + parts.facts + parts.messages;
  const share = window > 0 ? Math.round((used / window) * 100) : 0;
  const glyph = ascii ? "#" : "⛁";
  const part = (text: string): Span[] => [{ text: glyph, role: "brand" }, { text }];
  const side: (readonly Span[])[] = [
    [
      {
        text: `${modelWord(view.model)} · ${compactNumber(used)} of ${compactNumber(window)} tokens (${share}%)`,
      },
    ],
    [],
    part(` dipo's instructions and tools: ${compactNumber(parts.instructions)}`),
    part(` dipo's facts of your places: ${compactNumber(parts.facts)}`),
    part(` messages and answers: ${compactNumber(parts.messages)}`),
  ];
  const rows = contextGrid(used, window, ascii).map((cells, i): Span[] => [
    ...cells,
    ...((side[i] ?? []).length === 0 ? [] : [{ text: "   " }, ...(side[i] ?? [])]),
  ]);
  const free = `${" ".repeat(27)}${ascii ? "." : "⛶"} free: ${compactNumber(Math.max(0, window - used))}`;
  return [bold("Context usage"), ...rows, [{ text: free, role: "subtle" }]];
}

/** The facts half of `/context`: the last block as sent, cut to the rows that fit. */
function factsRows(
  context: ChatContextView,
  width: number,
  time: (at: string) => string,
): Span[][] {
  const sent = context.sentAt === undefined ? "" : ` · sent ${time(context.sentAt)}`;
  const head: Span[] = [
    { text: "The facts dipo sent with your last message", bold: true },
    { text: " " },
    { text: `(built by code, DIPO-524${sent})`, role: "subtle" },
  ];
  if (context.block === undefined) {
    return [head, [{ text: "none: the places of your messages had no facts to send" }]];
  }
  const lines = context.block
    .split("\n")
    .flatMap((line) => wrapSpans([{ text: line }], Math.max(10, width - 5), { indent: 0 }));
  const more =
    lines.length > BLOCK_ROWS
      ? [
          [
            {
              text: `… ${lines.length - BLOCK_ROWS} more rows of the block`,
              role: "subtle" as const,
            },
          ],
        ]
      : [];
  return [head, ...lines.slice(0, BLOCK_ROWS), ...more];
}

/** The last half of `/context`: what the thread can look up. */
function lookupRows(context: ChatContextView): Span[][] {
  const base = context.base === undefined ? "" : ` at ${context.base}`;
  const look: readonly (readonly [string, string])[] = [
    ["files", `the base copy${base} with the backlog, read only`],
    ["web", "search and fetch"],
    ["dipo", "the facts above; live look-ups come with decision 0025"],
    ["acts", "never by itself: every action is a card you confirm"],
  ];
  return [
    bold("What it can look up"),
    ...look.map(([what, text]): Span[] => [{ text: `${what.padEnd(11)}${text}` }]),
  ];
}

/** `/context` (chat-cli 04): the usage of the context, then the facts as sent, then what it can look up. */
function contextRows(
  view: PlanningView | null,
  width: number,
  ascii: boolean,
  time: (at: string) => string,
): Span[][] {
  const context = view?.context;
  if (view === null || context === undefined) {
    return [under([{ text: "This thread has no context yet: ask something first." }], true, ascii)];
  }
  const sections = [
    usageRows(view, context, ascii),
    factsRows(context, width, time),
    lookupRows(context),
  ];
  const rows = sections.flatMap((section, i) => [...(i === 0 ? [] : [[]]), ...section]);
  return [
    ...rows.map((row, i) => (row.length === 0 && i > 0 ? [] : under(row, i === 0, ascii))),
    [],
    [
      {
        text: "     /context general drops the item from your next message · /context here adds it again",
        role: "subtle",
      },
    ],
  ];
}

/** `/cost` (chat-cli 04): the thread's spend and time, then the office's day and month. */
function costRows(
  view: PlanningView | null,
  local: Extract<LocalOutput, { kind: "cost" }>,
  now: number,
  ascii: boolean,
): Span[][] {
  const usage = view?.threadUsage ?? [];
  if (view === null || usage.length === 0) {
    return [under([{ text: "This thread has spent nothing yet." }], true, ascii)];
  }
  const sum = (pick: (u: (typeof usage)[number]["usage"]) => number) =>
    usage.reduce((total, entry) => total + pick(entry.usage), 0);
  const cost = usage.some((entry) => entry.usage.estimatedCost !== undefined)
    ? dollars(sum((u) => u.estimatedCost ?? 0))
    : "unknown";
  const first = view.sessions?.[0]?.startedAt ?? view.startedAt;
  const dot = ascii ? "-" : "·";
  const rows: string[] = [
    `${"Total cost:".padEnd(23)}${cost}`,
    `${"Total duration (API):".padEnd(23)}${durationText(sum((u) => u.elapsedMs))}`,
    `${"Total duration (wall):".padEnd(23)}${durationText(now - Date.parse(first))}`,
    "Usage by model:",
    ...usage.map((entry) => {
      const u = entry.usage;
      const money = u.estimatedCost === undefined ? "" : ` (${dollars(u.estimatedCost)})`;
      return `${`${modelWord(entry.model)}:`.padStart(14)}  ${compactNumber(u.inputTokens)} input, ${compactNumber(u.outputTokens)} output, ${compactNumber(u.cacheReadTokens)} cache read, ${compactNumber(u.cacheCreateTokens)} cache write${money}`;
    }),
  ];
  const { office } = local;
  const today = [
    ...(office.tokens === null ? [] : [`${compactNumber(office.tokens)} tokens`]),
    ...(office.cost === null ? [] : [dollars(office.cost)]),
    ...(office.month === null ? [] : [`this month ${dollars(office.month)}`]),
  ];
  if (today.length > 0) rows.push(`This office today: ${today.join(` ${dot} `)}`);
  return rows.map((text, i) => under([{ text }], i === 0, ascii));
}

/** `/memory`: the rules with their `check` marks, the lines that failed to load and the watch list with its marks. */
function memoryRows(view: MemoryView, ascii: boolean): Span[][] {
  const dot = ascii ? "-" : "·";
  const rows: Span[][] = [];
  const add = (spans: Span[]) => rows.push(under(spans, rows.length === 0, ascii));
  add([{ text: `Rules (${view.rules.length})`, bold: true }]);
  if (view.rules.length === 0) add([{ text: "none in .dipo/memory.md", role: "subtle" }]);
  for (const rule of view.rules) {
    add([{ text: `${ruleText(rule)}` }]);
    if (rule.check !== undefined) add([{ text: `  check: ${rule.check}`, role: "danger" }]);
  }
  for (const problem of view.problems)
    add([{ text: `failed to load: ${problem}`, role: "danger" }]);
  add([{ text: `Watch list (${view.watch.length})`, bold: true }]);
  if (view.watch.length === 0) add([{ text: "nothing is being watched", role: "subtle" }]);
  for (const item of view.watch) {
    const marks = watchMarks(item).replaceAll(" · ", ` ${dot} `);
    add([{ text: `${item.id.slice(0, 12)} ${item.title}` }]);
    add([
      {
        text: `  ${marks}`,
        role: item.state === "stale" ? "danger" : "subtle",
      },
    ]);
  }
  return rows;
}

/** `/help`: every command and every shortcut. */
function helpRows(ascii: boolean): Span[][] {
  const rows: Span[][] = [
    under([{ text: "Commands", bold: true }], true, ascii),
    ...SLASH_COMMANDS.map((command) =>
      under([{ text: `${`/${command.name}`.padEnd(10)}${command.text}` }], false, ascii),
    ),
    [],
    under([{ text: "Shortcuts", bold: true }], false, ascii),
    ...shortcutSpans(ascii).map((row) => under([{ text: spansText(row).trim() }], false, ascii)),
  ];
  return rows;
}

/** `/compact` (chat-cli 04): the working line, then what it did. */
function compactRows(
  local: Extract<LocalOutput, { kind: "compact" }>,
  now: number,
  ascii: boolean,
): Span[][] {
  const seconds = Math.max(0, Math.round(((local.endedAt ?? now) - local.startedAt) / 1000));
  const dot = ascii ? "-" : "·";
  const rows: Span[][] = [
    [
      { text: `${ascii ? "*" : "✻"} Compacting${ascii ? "..." : "…"}`, role: "brand" },
      { text: " " },
      { text: `(${seconds}s ${dot} esc to cancel)`, role: "subtle" },
    ],
  ];
  const { result } = local;
  if (typeof result === "number") {
    rows.push([
      {
        text: `  ${ascii ? "L" : "⎿"}  Compacted ${dot} this thread goes on in a fresh session with a summary of the ${result} ${result === 1 ? "message" : "messages"} before it`,
        role: "subtle",
      },
    ]);
  } else if (typeof result === "string") {
    rows.push([{ text: `  ${ascii ? "L" : "⎿"}  ${result}`, role: "danger" }]);
  }
  return rows;
}

/**
 * What a command left in the conversation (chat-cli 04): the command echoed, then its result under
 * `⎿`. `width` is the cells of a row; `time` makes a clock time of an ISO time.
 */
export function localRows(options: {
  readonly local: LocalOutput;
  readonly view: PlanningView | null;
  readonly width: number;
  readonly ascii: boolean;
  readonly now: number;
  readonly time: (at: string) => string;
}): Span[][] {
  const { local, view, width, ascii, now } = options;
  const body = ((): Span[][] => {
    switch (local.kind) {
      case "context":
        return contextRows(view, width, ascii, options.time);
      case "cost":
        return costRows(view, local, now, ascii);
      case "memory":
        return memoryRows(local.view, ascii);
      case "help":
        return helpRows(ascii);
      case "compact":
        return compactRows(local, now, ascii);
      case "note":
        return [
          under(
            [{ text: local.text, ...(local.failed ? { role: "danger" as const } : {}) }],
            true,
            ascii,
          ),
        ];
    }
  })();
  return [echo(local.command), ...body];
}
