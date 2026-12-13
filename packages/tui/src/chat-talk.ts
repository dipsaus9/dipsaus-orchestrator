// The parts of the chat that look as the CLI's chat does (DIPO-546, 0001, chat-cli spec.md), pure:
// the working line, the ask that takes the place of the input, and the foot of the input between
// two rules. The conversation is `transcript.ts`; the full screen and the panel assemble these.

import type { ChatCardView, PlanningProposalView } from "@dipsaus-orchestrator/contract";

import { cardChoices, cardText, dropTarget } from "./chat-cards";
import { composerRows } from "./composer";
import { wrapSpans } from "./markdown";
import type { MentionMenu } from "./mentions";
import type { Planning, RewindPicker } from "./planning";
import { type Span, spread } from "./spans";
import { shortcutSpans } from "./chat-slash";
import { tokensText } from "./stream";

/** The spinner's frames, one for each second. */
const SPINNER = ["·", "✢", "✳", "✶", "✻", "✽"] as const;
const SPINNER_ASCII = ["-", "\\", "|", "/", "-", "\\"] as const;

/** The words the working line takes in turn, a new one every three seconds. */
const WORDS = ["Pondering", "Reading", "Checking", "Weighing", "Considering"] as const;

/** The seconds an answer has run: since the maintainer's last message, as the line counts them. */
export function answerSeconds(planning: Planning, now: number): number {
  const view = planning.view;
  if (view === null) return 0;
  const sent = (view.messages ?? []).map((message) => Date.parse(message.at));
  const since = Math.max(Date.parse(view.startedAt), ...sent);
  return Math.max(0, Math.round((now - since) / 1000));
}

/**
 * The working line while an answer runs (chat-cli 01 and 05): a spinner and a word that changes
 * every few seconds, brand; then the seconds, the output tokens with an arrow and what stops it,
 * subtle. While the session thinks the word is Thinking. In the panel the words are short.
 */
export function workingSpans(options: {
  readonly seconds: number;
  readonly tokens: number;
  readonly thinking: boolean;
  readonly short: boolean;
  readonly ascii: boolean;
  /** False on the chat line, which has no room for what stops it (07-states.txt). */
  readonly stop?: boolean;
}): Span[] {
  const { seconds, tokens, thinking, short, ascii } = options;
  const frames = ascii ? SPINNER_ASCII : SPINNER;
  const word = thinking
    ? "Thinking"
    : (WORDS[Math.floor(seconds / 3) % WORDS.length] ?? "Pondering");
  const dot = ascii ? "-" : "·";
  const up = ascii ? "^" : "↑";
  const count = short ? tokensText(tokens) : `${tokensText(tokens)} tokens`;
  const stop = short ? "esc" : "esc to interrupt";
  const tail = options.stop === false ? "" : ` ${dot} ${stop}`;
  return [
    {
      text: `${frames[(seconds + 1) % frames.length]} ${word}${ascii ? "..." : "…"}`,
      role: "brand",
    },
    { text: ` (${seconds}s ${dot} ${up} ${count}${tail})`, role: "subtle" },
  ];
}

/**
 * What the session waits for before it goes on (DIPO-622), under the conversation while its model
 * session waits: the maintainer's decision or message, or a filing that has not landed.
 */
export function waitsSpans(waitsFor: string, ascii: boolean): Span[] {
  const dot = ascii ? "-" : "·";
  const words =
    waitsFor === "maintainer"
      ? "waiting for you"
      : waitsFor === "filing"
        ? "waiting for filing"
        : `waiting for ${waitsFor}`;
  return [{ text: `${dot} ${words}`, role: "subtle" }];
}

/** What a card asks, as its title, the text it holds, the engine's line on it and the question. */
interface AskText {
  readonly title: string;
  readonly body: readonly string[];
  readonly effect: string;
  readonly question: string;
  readonly second: string;
  /** The first choice's words; `Yes` unless the card only copies. */
  readonly first?: string;
}

const capsRow = (label: string, before: number, after: number): string =>
  `${label} ${before.toLocaleString("en-US")} → ${after.toLocaleString("en-US")}`;

/** The caps a top-up changes, before and after, as `dipo resume --budget` shows them. */
function capsLines(view: ChatCardView): string[] {
  const { caps } = view;
  if (caps === undefined) return [];
  return [
    [
      capsRow("token budget", caps.before.budgetTokens, caps.after.budgetTokens),
      capsRow("turns", caps.before.maxTurns, caps.after.maxTurns),
      capsRow("minutes", caps.before.maxMinutes, caps.after.maxMinutes),
    ].join(" · "),
  ];
}

function cardAsk(view: ChatCardView): AskText {
  const { card } = view;
  if (card.kind === "command") {
    const prompt = dropTarget(card);
    const copyOnly = cardChoices(view) === 2;
    return {
      title: "dipo command",
      body: [card.line, ...capsLines(view)],
      effect: card.effect,
      question:
        view.run !== undefined
          ? "Do you want to run it?"
          : prompt !== null
            ? `Do you want to open its ${prompt.action} prompt?`
            : "Do you want to copy it?",
      ...(copyOnly ? { first: "Copy the command" } : {}),
      second: "Copy the command",
    };
  }
  const title =
    card.kind === "answer" ? `answer ${view.target}'s question` : `${card.kind} ${view.target}`;
  const question: Readonly<Record<string, string>> = {
    resume: "Do you want to resume it?",
    ready: "Do you want to set it Ready?",
  };
  return {
    title,
    body: [cardText(card)],
    effect: view.consequence,
    question: question[card.kind] ?? "Do you want to send it?",
    second: "Copy the text",
  };
}

/** The title and the words of a proposal that waits for a decision. */
function proposalAsk(item: PlanningProposalView, lines: readonly string[]): AskText {
  return {
    title: `dipo proposal ${item.proposal.kind}`,
    body: lines,
    effect: "",
    // A fix is filed as a tier S story on the Yes, and asks as the CLI asks (0026).
    question:
      item.proposal.kind === "fix"
        ? "Fix it now?"
        : item.state === "failed"
          ? "Do you want to file it again?"
          : "Do you want to file it?",
    second: "Edit it first",
  };
}

/**
 * The rows of what asks (chat-cli 02): a rule in suggest, the title bold, the text indented, the
 * engine's line in subtle, the question and the three numbered choices with the cursor's in suggest.
 * `proposal` is the lines of a proposal's own words, from `proposalLines`.
 */
export function askSpans(options: {
  readonly planning: Planning;
  readonly width: number;
  readonly ascii: boolean;
  readonly proposalLines: (
    item: PlanningProposalView,
    focused: boolean,
    more: boolean,
  ) => readonly string[];
}): Span[][] {
  const { planning, width, ascii } = options;
  const asking = planning.asking;
  const view = planning.view;
  if (asking === null || view === null) return [];
  const text =
    asking.kind === "card"
      ? planning.chatCards.open.find((card) => card.n === asking.n)
      : (view.proposals ?? []).find((item) => item.n === asking.n);
  if (text === undefined) return [];
  const ask =
    asking.kind === "card"
      ? cardAsk(text as ChatCardView)
      : proposalAsk(
          text as PlanningProposalView,
          options.proposalLines(text as PlanningProposalView, true, asking.more),
        );
  // A line that opens with a section label, or with spaces, wraps under its own text (DIPO-621).
  const body = ask.body.flatMap((line) => {
    const hang = /^(?:(?:PROBLEM|SOLUTION|HOW) +| {10,})/.exec(line)?.[0].length ?? 0;
    const flat = line.replace(/\s+/g, " ").trim();
    const label = line.slice(0, hang).trim();
    return wrapSpans(
      [{ text: label === "" ? flat : flat.slice(label.length).trim() }],
      Math.max(10, width - 3),
      {
        prefix: [{ text: label === "" ? " ".repeat(hang) : label.padEnd(hang) }],
        indent: hang,
      },
    ).map((row): Span[] => [{ text: "   " }, ...row]);
  });
  const effect: Span[][] =
    ask.effect === ""
      ? []
      : wrapSpans([{ text: ask.effect, role: "subtle" }], Math.max(10, width - 3)).map(
          (row): Span[] => [{ text: "   " }, ...row],
        );
  const cursor = ascii ? ">" : "❯";
  const no: Span[] = [
    { text: `${ask.first === undefined ? 3 : 2}. No, and tell dipo what to do differently ` },
    { text: "(esc)", role: "subtle" },
  ];
  const choices: readonly (readonly Span[])[] =
    ask.first === undefined
      ? [[{ text: "1. Yes" }], [{ text: `2. ${ask.second}` }], no]
      : [[{ text: `1. ${ask.first}` }], no];
  return [
    [{ text: (ascii ? "-" : "─").repeat(Math.max(0, width)), role: "suggest" }],
    [{ text: ` ${ask.title}`, role: "suggest", bold: true }],
    [],
    ...body,
    ...effect,
    [],
    [{ text: ` ${ask.question}` }],
    ...choices.map((choice, at): Span[] =>
      at === asking.choice
        ? [
            { text: ` ${cursor} `, role: "suggest" },
            ...choice.map((span) => ({ ...span, role: "suggest" as const })),
          ]
        : [{ text: "   " }, ...choice],
    ),
  ];
}

/** A drop or discard card's prompt, as the one that 1 opens: used to word the ask. */
export function opensPrompt(view: ChatCardView): boolean {
  return dropTarget(view.card) !== null;
}

/** A rule of the input, subtle. */
function rule(width: number, ascii: boolean): Span[] {
  return [{ text: (ascii ? "-" : "─").repeat(Math.max(0, width)), role: "subtle" }];
}

/**
 * The input between two rules (chat-cli 01 and 05): `>` in subtle, the draft with the cursor, and
 * the hint row, `? for shortcuts` with what else runs at its right. While the maintainer recalls an
 * earlier message the hint row says how to go on. The panel has the hint row in place of its
 * closing rule; without the keyboard it shows its `idle` words between the rules.
 */
export function inputSpans(options: {
  readonly draft: string;
  readonly width: number;
  readonly rows: number;
  readonly focused: boolean;
  readonly recalling: boolean;
  /** Esc was pressed once on a typed draft: a second one clears it. */
  readonly clearing?: boolean;
  readonly ascii: boolean;
  /** The words the input shows while it is empty and has not the keyboard. */
  readonly idle: string;
  /** The panel's form: the hint row takes the place of the closing rule. */
  readonly panel: boolean;
  /** What shows at the right of the hint row. */
  readonly chip?: string;
  /** The `@` or `/` list under the input, in the place of the hint row's keys (DIPO-548, DIPO-547). */
  readonly menu?: MentionMenu | undefined;
  /** `?` was pressed on an empty input: the shortcuts take the place of the hint row (DIPO-547). */
  readonly shortcuts?: boolean;
}): Span[][] {
  const { draft, width, rows, focused, recalling, ascii } = options;
  const lines: Span[][] = [rule(width, ascii)];
  if (!focused && draft === "") {
    lines.push([
      { text: ">", role: "subtle" },
      { text: " " },
      { text: options.idle, role: "subtle" },
    ]);
    lines.push(rule(width, ascii));
    return lines;
  }
  const entry = composerRows(draft, width + 2, rows, "> ").map((row) =>
    focused ? row : row.replace(/_$/, ""),
  );
  entry.forEach((row, i) => {
    lines.push([
      ...(i === 0 ? [{ text: ">", role: "subtle" } as Span] : [{ text: " " }]),
      { text: row.slice(1), ...(focused ? {} : { role: "subtle" as const }) },
    ]);
  });
  if (!options.panel) lines.push(rule(width, ascii));
  if (options.menu !== undefined) {
    const { rows: paths, focus } = options.menu;
    paths.forEach((path, i) =>
      lines.push([i === focus ? { text: `  ${path}`, role: "suggest" } : { text: `  ${path}` }]),
    );
    const hint = options.menu.hint === undefined ? "tab complete · ⏎ send" : options.menu.hint;
    if (hint !== null) lines.push([{ text: `  ${hint}`, role: "subtle" }]);
    return lines;
  }
  if (options.shortcuts === true && draft === "") {
    lines.push(...shortcutSpans(ascii));
    return lines;
  }
  const hint = recalling
    ? "  ↑↓ earlier messages · esc clear"
    : options.clearing === true
      ? "  esc again to clear"
      : "  ? for shortcuts";
  lines.push(
    options.chip === undefined || recalling
      ? [{ text: hint, role: "subtle" }]
      : spread([{ text: hint, role: "subtle" }], [{ text: options.chip, role: "subtle" }], width),
  );
  return lines;
}

/** The widest the rewind picker's rows go: the time of a message ends at this column (chat-cli 04). */
const REWIND_WIDTH = 94;

/**
 * The rewind picker in the place of the input (chat-cli 04): a bold title, what it changes in
 * subtle, one numbered row per message of the thread (newest first, after `(current)`) with the
 * cursor's in suggest and the time it was sent at the right, what a rewind leaves alone and its
 * keys, between two rules.
 */
export function rewindSpans(options: {
  readonly picker: RewindPicker;
  readonly width: number;
  readonly ascii: boolean;
  /** The time of day of a message sent at an ISO time. */
  readonly time: (at: string) => string;
}): Span[][] {
  const { picker, width, ascii } = options;
  const cursor = ascii ? ">" : "❯";
  const dot = ascii ? "-" : "·";
  const end = Math.min(width, REWIND_WIDTH);
  const row = (n: number, label: string, at: string | null): Span[] => {
    const focused = picker.at === n - 1;
    const time = at === null ? "" : options.time(at);
    const left = `${focused ? ` ${cursor} ` : "   "}${n}. ${label}`;
    const room = Math.max(10, end - time.length);
    const cut = left.length > room - 1 ? `${left.slice(0, room - 2)}${ascii ? "." : "…"}` : left;
    const text = time === "" && !focused ? cut : cut.padEnd(room);
    return [
      { text, ...(focused ? { role: "suggest" as const } : {}) },
      ...(time === "" ? [] : [{ text: time, role: "subtle" as const }]),
    ];
  };
  const bar: Span[] = [{ text: (ascii ? "-" : "─").repeat(Math.max(0, width)), role: "subtle" }];
  return [
    bar,
    [{ text: " " }, { text: "Rewind", bold: true }],
    [
      {
        text: " Continue this thread from before one of your messages. The answers after it stay in the thread's record.",
        role: "subtle",
      },
    ],
    [],
    row(1, "(current)", null),
    ...picker.rows.map((message, i) => row(i + 2, message.text.replace(/\s+/g, " "), message.at)),
    [],
    [
      {
        text: " Cards that were confirmed stay confirmed: a rewind never undoes a command.",
        role: "subtle",
      },
    ],
    [{ text: ` ${ascii ? "enter" : "⏎"} to rewind ${dot} esc to exit`, role: "subtle" }],
    bar,
  ];
}
