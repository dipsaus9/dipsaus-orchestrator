// The Queue (`3`, 0009, DIPO-460, DIPO-532): two views, switched with `←→` and shown at the right of
// the rooms row. `now` lists the stories that can start, in next-up order, with the slots and one
// line counting what it leaves out. `plan` lists every open story by milestone in the backlog's
// order: a head with a bar of the Done stories over all, the open stories in chain order with a
// reason column (`next up`, `needs 447✗` (the dependency is parked, yours to clear), `needs 452→`
// (it moves by itself), a bare `needs 449` (it waits too), or the first failed Ready gate rule),
// `+ N more` for the stories past the fourth, a finished milestone folded to one line, the stories
// without a milestone last. From 100 columns the preview of the selected row sits at the right: a
// story's Story line, gate (`✓ 31 rules`, or every failed rule with its id, name and text, DIPO-616),
// needs, unblocks, touches and the CHAIN picture, a milestone's
// description, progress, what is Ready, why the rest is not, the next story and its chain.
// Everything in it is what the engine sent (`office.milestones`, `office.chain`, `story.gate`). `.`
// shows the Done stories (N). Rows are cut to the width.

import type { ReadyLine } from "@dipsaus-orchestrator/client";
import type { Milestone, StoryView } from "@dipsaus-orchestrator/contract";
import { Box } from "ink";

import {
  type Chain,
  chainPictureSpans,
  type GateFacts,
  needsSpans,
  refinedLines,
  shortId,
} from "./chain";
import { truncate } from "./format";
import type { Milestones } from "./milestones";
import type { Display } from "./options";
import { cutSpans, focused, type Span, SpanLine, spread } from "./spans";
import { glyphs } from "./views";

/** The two views of the Queue; it opens on `now` and remembers the choice. */
export const QUEUE_VIEWS = ["now", "plan"] as const;
export type QueueView = (typeof QUEUE_VIEWS)[number];

export type QueueGroup = "ready" | "waiting" | "refined" | "active" | "desk" | "done";

/** The list's width beside a preview, and the preview's gap to it. */
export const LIST_WIDTH = 62;
export const SPLIT_COLUMNS = 100;
const REASON_WIDTH = 13;
const LABEL_WIDTH = 9;
/** The title column of `plan`, and the cells of a milestone's bar. */
const PLAN_TITLE_WIDTH = 30;
const BAR_CELLS = 14;
/** Open stories a milestone shows before `+ N more`. */
export const SHOWN_STORIES = 4;

/** One selectable story row of the queue. */
export interface QueueRow {
  readonly view: StoryView;
  readonly group: QueueGroup;
  /** The first story that can start: the one `r` starts first and the engine offers as next up. */
  readonly nextUp: boolean;
}

/** One selectable line of the queue: a story, a milestone's head or its `+ N more` line. */
export type QueueEntry =
  | { readonly kind: "story"; readonly key: string; readonly row: QueueRow }
  | {
      readonly kind: "head";
      readonly key: string;
      readonly milestone: Milestone;
      readonly folded: boolean;
    }
  | {
      readonly kind: "more";
      readonly key: string;
      readonly milestone: Milestone;
      readonly hidden: number;
    };

/** The key of a milestone, for folding it and following it when the list changes. */
export function milestoneKey(milestone: Milestone): string {
  return `milestone:${milestone.id ?? milestone.title}`;
}

function groupOf(view: StoryView): QueueGroup {
  switch (view.column) {
    case "waiting":
      return "waiting";
    case "refined":
      return "refined";
    case "running":
    case "review":
      return "active";
    case "desk":
      return "desk";
    case "done":
      return "done";
    default:
      return "ready";
  }
}

const byKey = (stories: readonly StoryView[]) =>
  new Map(stories.map((view) => [String(view.key), view]));

/** The rows of `now`: the stories the engine says can start, in its order; the first is next up. */
export function nowEntries(read: Milestones | null, stories: readonly StoryView[]): QueueEntry[] {
  const known = byKey(stories);
  const entries: QueueEntry[] = [];
  for (const { key } of read?.now.canStart ?? []) {
    const view = known.get(key);
    if (view === undefined) continue;
    const row: QueueRow = { view, group: "ready", nextUp: entries.length === 0 };
    entries.push({ kind: "story", key: String(view.key), row });
  }
  return entries;
}

/** What `plan` needs besides the engine's answer: which milestones are folded or unfolded. */
export interface PlanOptions {
  /** Milestones whose head hides its stories (⏎ on the head). */
  readonly folded: ReadonlySet<string>;
  /** Milestones that show every open story (⏎ on `+ N more`). */
  readonly unfolded: ReadonlySet<string>;
  readonly showDone: boolean;
}

/** The lines of `plan` the maintainer can stand on: heads, their open stories and `+ N more`. */
export function planEntries(
  read: Milestones | null,
  stories: readonly StoryView[],
  options: PlanOptions,
): QueueEntry[] {
  const known = byKey(stories);
  const entries: QueueEntry[] = [];
  for (const milestone of read?.milestones ?? []) {
    const key = milestoneKey(milestone);
    const folded = options.folded.has(key);
    entries.push({ kind: "head", key, milestone, folded });
    if (folded) continue;
    const views = milestone.open.flatMap(({ key: story }) => known.get(String(story)) ?? []);
    const unfolded = options.unfolded.has(key);
    const shown = unfolded ? views : views.slice(0, SHOWN_STORIES);
    for (const view of shown) {
      const row: QueueRow = { view, group: groupOf(view), nextUp: isFirstReady(read, view) };
      entries.push({ kind: "story", key: String(view.key), row });
    }
    // Every open story the list does not show counts, one this client has no row for yet too.
    const hidden = milestone.open.length - shown.length;
    if (!unfolded && hidden > 0) {
      entries.push({ kind: "more", key: `more:${key}`, milestone, hidden });
    }
  }
  if (options.showDone) {
    for (const view of stories.filter((story) => story.column === "done")) {
      entries.push({
        kind: "story",
        key: String(view.key),
        row: { view, group: "done", nextUp: false },
      });
    }
  }
  return entries;
}

/** Whether `view` is the story `now` offers first: the engine's first that can start. */
function isFirstReady(read: Milestones | null, view: StoryView): boolean {
  return String(read?.now.canStart[0]?.key) === String(view.key);
}

/** The story rows of `entries`, for what asks for a story. */
export function storyOf(entry: QueueEntry | undefined): QueueRow | null {
  return entry?.kind === "story" ? entry.row : null;
}

/** Marked Refined rows, by story key: the stories `Y` sets Ready (DIPO-482). */
export type Marks = ReadonlySet<string>;

/**
 * A Refined story as its row shows it once its gate is read: the read decides the row's mark and
 * step, as it decides the preview's Gate line, so the two never differ (DIPO-530).
 */
function withGate(view: StoryView, gate: GateFacts | null | undefined): StoryView {
  if (gate === null || gate === undefined) return view;
  if (gate.passed) {
    return { ...view, gatePasses: true, gateFailures: [], gateMessages: [] };
  }
  const failures = gate.failures.map((failure) => {
    const own = view.gateFailures?.find((entry) => entry.rule === failure.rule);
    return {
      rule: failure.rule,
      message: failure.message,
      text: failure.text ?? own?.text ?? failure.message,
    };
  });
  const { gatePasses: _passes, ...rest } = view;
  return {
    ...rest,
    gateFailures: failures,
    gateMessages: failures.map((failure) => failure.message),
  };
}

/** The first failed Ready gate rule's text of a Refined story; the message when no rule gave one. */
function gateReason(view: StoryView): string {
  const failure = view.gateFailures?.[0];
  return failure === undefined ? (view.gateMessages?.[0] ?? "") : failure.text;
}

const PASSES_STEP = "gate passes · space Y to set Ready";
const NOT_CHECKED = "gate not checked yet";

/** Whether a Refined story has no gate decision for its current content (DIPO-496). */
function gateUnchecked(view: StoryView): boolean {
  return (
    view.gatePasses !== true &&
    (view.gateFailures ?? []).length === 0 &&
    (view.gateMessages ?? []).length === 0
  );
}

interface Layout {
  readonly width: number;
  readonly idWidth: number;
  readonly titleWidth: number;
  readonly reasonWidth: number;
}

function layoutOf(rows: readonly QueueRow[], width: number, split: boolean, plan: boolean): Layout {
  const idWidth = Math.max(8, ...rows.map((row) => String(row.view.story).length));
  const prefix = 4 + idWidth + 2;
  const base = split ? REASON_WIDTH : Math.min(18, Math.max(0, width - prefix - 3 - 20));
  // A Refined row says its step in full (DIPO-496), so the reason column grows for it.
  const refined = rows.filter((row) => row.group === "refined").map((row) => row.view);
  const step = refined.some((view) => view.gatePasses === true)
    ? PASSES_STEP.length
    : refined.some(gateUnchecked)
      ? NOT_CHECKED.length
      : 0;
  const reasonWidth = Math.max(base, Math.min(step, Math.max(0, width - prefix - 3 - 11)));
  const fixed = plan && split ? PLAN_TITLE_WIDTH : null;
  if (fixed !== null) {
    return {
      width,
      idWidth,
      titleWidth: fixed,
      reasonWidth: Math.max(0, width - prefix - 3 - fixed),
    };
  }
  return { width, idWidth, titleWidth: Math.max(0, width - prefix - 3 - reasonWidth), reasonWidth };
}

function reasonSpans(row: QueueRow, layout: Layout, chain: Chain, ascii: boolean): Span[] {
  const { view } = row;
  if (row.group === "ready") {
    return row.nextUp ? [{ text: "next up", role: "ok" }] : [{ text: "ready", role: "dim" }];
  }
  if (row.group === "waiting") {
    // A Refined dependency is a bare number here: the preview says why it is not Ready.
    const bare: Chain = {
      ...chain,
      nodes: chain.nodes.map((node) =>
        node.state === "refined" ? { ...node, state: "waiting" as const } : node,
      ),
    };
    return [{ text: "needs ", role: "dim" }, ...needsSpans(view.waitingOn ?? [], bare, ascii)];
  }
  if (row.group === "refined") {
    // The gate's stored verdict (DIPO-482): it passes, or the first failure in plain words.
    // The whole step when the column is wide enough for it, else the short word (the plan's column is 15).
    if (view.gatePasses === true) {
      return [
        {
          text: layout.reasonWidth >= PASSES_STEP.length ? PASSES_STEP : "gate passes",
          role: "ok",
        },
      ];
    }
    if (gateUnchecked(view)) {
      return [
        {
          text: layout.reasonWidth >= NOT_CHECKED.length ? NOT_CHECKED : "not checked",
          role: "dim",
        },
      ];
    }
    const ellipsis = glyphs(ascii).ellipsis;
    return [{ text: truncate(gateReason(view), layout.reasonWidth, ellipsis), role: "dim" }];
  }
  if (row.group === "active") {
    return [{ text: view.column === "review" ? "in review" : "running", role: "dim" }];
  }
  if (row.group === "desk") return [{ text: "parked", role: "dim" }];
  return [{ text: "done", role: "dim" }];
}

/**
 * A title cut to `width` at a word: the half word the cut lands in goes too, so a row reads
 * `Write proposed decision 0023…`, never `…0023 o…` (the Queue mocks).
 */
function cutTitle(title: string, width: number, ellipsis: string): string {
  const cut = truncate(title, width, ellipsis);
  if (cut === title || width <= ellipsis.length) return cut;
  const kept = title.slice(0, width - ellipsis.length);
  if (title[kept.length] === " " || !kept.includes(" ")) return cut;
  return kept.slice(0, kept.lastIndexOf(" ")).trimEnd() + ellipsis;
}

/** One story row of the list. */
function rowSpans(
  row: QueueRow,
  layout: Layout,
  state: { readonly selected: boolean; readonly marked: boolean },
  chain: Chain,
  display: Display,
): Span[] {
  const { selected, marked } = state;
  const g = glyphs(display.ascii);
  const { view } = row;
  const glyph: Span =
    row.group === "ready"
      ? { text: display.ascii ? ">" : "→", role: "ok" }
      : row.group === "waiting"
        ? { text: g.idle, role: "acc" }
        : row.group === "refined"
          ? view.gatePasses === true
            ? { text: g.met, role: "ok" }
            : { text: g.failed, role: "err" }
          : row.group === "active"
            ? { text: g.pending, role: "acc" }
            : row.group === "desk"
              ? { text: "!", role: "acc" }
              : { text: g.met, role: "dim" };
  const reason = cutSpans(reasonSpans(row, layout, chain, display.ascii), layout.reasonWidth);
  const title = cutTitle(view.title, layout.titleWidth - 1, g.ellipsis).padEnd(layout.titleWidth);
  return [
    { text: selected ? g.bar : " ", role: "acc" },
    { text: marked ? g.live : " ", role: "acc" },
    glyph,
    { text: " " },
    { text: String(view.story).padEnd(layout.idWidth + 2), role: "dim" },
    selected ? { text: title, role: "hi" } : { text: title },
    { text: (view.tier ?? " ").padEnd(3), role: "dim" },
    ...reason,
  ];
}

/** The bar of `done` over `total` in `cells` cells: the Done part in ok, the rest in faint. */
function barSpans(done: number, total: number, cells: number, ascii: boolean): Span[] {
  const filled = total === 0 ? 0 : Math.round((done / total) * cells);
  const cell = glyphs(ascii).done;
  return [
    { text: cell.repeat(filled), role: "ok" },
    { text: cell.repeat(cells - filled), role: "faint" },
  ];
}

/** The head of a milestone: its name bold, the bar and `done/total` at the right of the list. */
function headSpans(
  entry: Extract<QueueEntry, { kind: "head" }>,
  selected: boolean,
  layout: Layout,
  display: Display,
): Span[] {
  const { milestone } = entry;
  const g = glyphs(display.ascii);
  const left: Span[] = [
    { text: selected ? g.bar : " ", role: "acc" },
    { text: " " },
    { text: milestone.title, role: "hi", bold: true },
  ];
  const right: Span[] = [
    ...barSpans(milestone.done, milestone.total, BAR_CELLS, display.ascii),
    { text: ` ${milestone.done}/${milestone.total}  `, role: "dim" },
  ];
  return spread(left, right, layout.width);
}

interface ListLine {
  readonly key: string;
  readonly spans: readonly Span[];
  /** The index of the entry the line belongs to when it is the one that is selected, else null. */
  readonly row: number | null;
}

const blank = (key: string): ListLine => ({ key, spans: [], row: null });

/** The lines of `now`: the stories that can start, the slots and what the list leaves out. */
function nowLines(options: {
  entries: readonly QueueEntry[];
  selected: number;
  layout: Layout;
  chain: Chain;
  display: Display;
  marks: Marks;
  read: Milestones | null;
  slots: Slots | null;
}): ListLine[] {
  const { entries, layout, display, read } = options;
  const g = glyphs(display.ascii);
  const lines: ListLine[] = [
    {
      key: "head:now",
      row: null,
      spans: spread(
        [{ text: "CAN START NOW", role: "hi", bold: true }],
        [{ text: `${entries.length}  `, role: "dim" }],
        layout.width,
      ),
    },
  ];
  entries.forEach((entry, index) => {
    if (entry.kind !== "story") return;
    lines.push({
      key: entry.key,
      row: index,
      spans: rowSpans(
        entry.row,
        layout,
        { selected: index === options.selected, marked: options.marks.has(entry.key) },
        options.chain,
        display,
      ),
    });
  });
  if (options.slots !== null) {
    const { running, total } = options.slots;
    lines.push(blank("gap:slots"), {
      key: "slots",
      row: null,
      spans: spread(
        [{ text: "SLOTS", role: "dim" }],
        [
          {
            text:
              total === undefined
                ? `${running} running  `
                : `${running} of ${total} running ${g.dot} ${Math.max(0, total - running)} free  `,
            role: "dim",
          },
        ],
        layout.width,
      ),
    });
  }
  const left: string[] = [];
  if (read !== null && read.now.waiting > 0)
    left.push(`${read.now.waiting} waiting on a dependency`);
  if (read !== null && read.now.notReady > 0) left.push(`${read.now.notReady} not Ready yet`);
  if (left.length > 0) {
    lines.push(
      blank("gap:left-out"),
      {
        key: "left-out",
        row: null,
        spans: [{ text: `  ${left.join(` ${g.dot} `)}`, role: "dim" }],
      },
      {
        key: "left-out-plan",
        row: null,
        spans: [
          { text: "  ", role: "dim" },
          { text: g.arrow, role: "acc" },
          { text: " plan view shows them by milestone", role: "dim" },
        ],
      },
    );
  }
  return lines;
}

/** The lines of `plan`: each milestone's head, its stories, `+ N more` and the done toggle. */
function planLines(options: {
  entries: readonly QueueEntry[];
  selected: number;
  layout: Layout;
  chain: Chain;
  display: Display;
  marks: Marks;
  showDone: boolean;
  doneTotal: number;
}): ListLine[] {
  const { entries, layout, display } = options;
  const g = glyphs(display.ascii);
  const lines: ListLine[] = [];
  let doneHead = false;
  entries.forEach((entry, index) => {
    const selected = index === options.selected;
    if (entry.kind === "head") {
      if (lines.length > 0) lines.push(blank(`gap:${entry.key}`));
      lines.push({
        key: entry.key,
        row: index,
        spans: headSpans(entry, selected, layout, display),
      });
      const { milestone } = entry;
      if (milestone.total > 0 && milestone.open.length === 0) {
        lines.push({
          key: `all-done:${entry.key}`,
          row: null,
          spans: [{ text: `    ${g.met} all ${milestone.total} done`, role: "ok" }],
        });
      }
    } else if (entry.kind === "more") {
      lines.push({
        key: entry.key,
        row: index,
        spans: [
          { text: selected ? g.bar : " ", role: "acc" },
          {
            text: `   + ${entry.hidden} more ${g.dot} ${display.ascii ? "Enter" : "⏎"} unfolds`,
            role: "dim",
          },
        ],
      });
    } else {
      if (entry.row.group === "done" && !doneHead) {
        doneHead = true;
        lines.push(blank("gap:done"));
      }
      lines.push({
        key: entry.key,
        row: index,
        spans: rowSpans(
          entry.row,
          layout,
          { selected, marked: options.marks.has(entry.key) },
          options.chain,
          display,
        ),
      });
    }
  });
  if (options.doneTotal > 0) {
    if (lines.length > 0) lines.push(blank("gap:done-toggle"));
    lines.push({
      key: "toggle",
      row: null,
      spans: [
        {
          text: `  . ${options.showDone ? "hide" : "show"} done stories (${options.doneTotal})`,
          role: "dim",
        },
      ],
    });
  }
  return lines;
}

/** `text` cut into lines of at most `width` characters at spaces. */
function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter((w) => w !== "")) {
    if (line !== "" && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else {
      line = line === "" ? word : `${line} ${word}`;
    }
  }
  if (line !== "") out.push(line);
  return out;
}

/** Words with a role each, cut into lines of at most `width` characters at spaces. */
function wrapWords(words: readonly Span[], width: number): Span[][] {
  const lines: Span[][] = [];
  let line: Span[] = [];
  let length = 0;
  for (const word of words) {
    if (length > 0 && length + 1 + word.text.length > width) {
      lines.push(line);
      line = [];
      length = 0;
    }
    if (length > 0) {
      line.push({ text: " " });
      length += 1;
    }
    line.push(word);
    length += word.text.length;
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

/** The words of `text`, each in `role`. */
function wordsOf(text: string, role?: Span["role"]): Span[] {
  return text
    .split(/\s+/)
    .filter((word) => word !== "")
    .map((word) => ({ text: word, ...(role === undefined ? {} : { role }) }));
}

/** What the preview needs: the chain, and the gate of the selected story as far as it is read. */
interface PreviewInput {
  readonly row: QueueRow;
  readonly chain: Chain;
  readonly gate: GateFacts | null | undefined;
  readonly width: number;
  readonly display: Display;
  /** In `now` a story that can start also says how it starts. */
  readonly view: QueueView;
}

const label = (text: string): Span => ({ text: text.padEnd(LABEL_WIDTH), role: "dim" });

/** Whether every failure of a failed gate carries its rule's name: an older engine sends none (DIPO-616). */
function namedFailures(gate: GateFacts): boolean {
  return gate.failures.length > 0 && gate.failures.every((failure) => failure.name !== undefined);
}

/** `2 rules fail`: how many rules a failed gate fails, a rule failed twice counted once. */
function failCount(gate: GateFacts): string {
  const rules = new Set(gate.failures.map((failure) => failure.rule)).size;
  return rules === 1 ? "1 rule fails" : `${rules} rules fail`;
}

/**
 * The Gate line and, for a failed gate, one entry per failure in rule order: its id, its rule's
 * name and its text, wrapped under the label (DIPO-616). From an older engine, without names, the
 * line shows the first failure's id and message and each further failure follows as id and message.
 */
function gateLines(input: PreviewInput): Span[][] {
  const { gate, row, display, width } = input;
  const g = glyphs(display.ascii);
  if (gate === undefined) return [[label("Gate"), { text: g.ellipsis, role: "dim" }]];
  if (gate === null) return [[label("Gate"), { text: "unavailable", role: "dim" }]];
  const indent: Span = { text: " ".repeat(LABEL_WIDTH) };
  if (!gate.passed && namedFailures(gate)) {
    const lines: Span[][] = [
      [label("Gate"), { text: g.failed, role: "err" }, { text: ` ${failCount(gate)}` }],
    ];
    for (const failure of gate.failures) {
      const words = [
        ...wordsOf(`${failure.name ?? ""}:`, "hi"),
        ...wordsOf(failure.text ?? failure.message),
      ];
      const hang = failure.rule.length + 1;
      wrapWords(words, Math.max(1, width - LABEL_WIDTH - hang)).forEach((spans, i) => {
        lines.push([
          indent,
          i === 0 ? { text: `${failure.rule} `, role: "dim" } : { text: " ".repeat(hang) },
          ...spans,
        ]);
      });
    }
    return lines;
  }
  if (!gate.passed) {
    const text = (failure: GateFacts["failures"][number] | undefined) => {
      const own = row.view.gateFailures?.find((entry) => entry.rule === failure?.rule);
      return `${failure?.rule ?? ""} ${own?.text ?? failure?.message ?? ""}`.trimEnd();
    };
    const [first, ...rest] = gate.failures;
    return [
      [label("Gate"), { text: g.failed, role: "err" }, { text: ` ${text(first)}` }],
      ...rest.map((failure): Span[] => [indent, { text: `  ${text(failure)}` }]),
    ];
  }
  const warnings = gate.warnings ?? [];
  const spans: Span[] = [
    label("Gate"),
    { text: g.met, role: "ok" },
    { text: ` ${gate.rules} rules` },
  ];
  if (warnings.length > 0) {
    spans.push(
      { text: ` ${g.dot} ` },
      { text: `${warnings.length} warning${warnings.length === 1 ? "" : "s"}`, role: "acc" },
      { text: ` ${warnings[0]?.rule ?? ""}` },
    );
  }
  return [spans];
}

/** The dim line over the title: the group, the tier and, for the story that starts first, that it is next up. */
function kindLine(row: QueueRow, dot: string): string {
  const tier = row.view.tier === undefined ? [] : [`tier ${row.view.tier}`];
  const kind =
    row.group === "ready"
      ? ["READY", ...tier, ...(row.nextUp ? ["next up"] : [])]
      : row.group === "waiting"
        ? ["WAITING ON A DEPENDENCY", ...tier]
        : row.group === "refined"
          ? ["REFINED", "not Ready yet", ...tier]
          : row.group === "active"
            ? [row.view.column === "review" ? "IN REVIEW" : "RUNNING", ...tier]
            : row.group === "desk"
              ? ["PARKED", ...tier]
              : ["DONE"];
  return kind.join(` ${dot} `);
}

/** The CHAIN picture of `rows`, and where to clear a park that blocks one. */
function chainLines(rows: Chain["rows"], chain: Chain, display: Display): Span[][] {
  if (rows.length === 0) return [];
  const g = glyphs(display.ascii);
  const arrow = display.ascii ? "->" : "→";
  const lines: Span[][] = [[], [{ text: "CHAIN", role: "dim" }]];
  for (const piece of rows) {
    lines.push(chainPictureSpans(piece, chain, arrow, g.dot, display.ascii));
  }
  const parked = rows.find((piece) => piece.parked !== undefined)?.parked;
  if (parked !== undefined) {
    lines.push(
      [],
      [{ text: `Everything below ${shortId(parked)} waits on the park`, role: "dim" }],
      [
        { text: "on your Desk. ", role: "dim" },
        { text: "1", role: "acc" },
        { text: " go there.", role: "dim" },
      ],
    );
  }
  return lines;
}

/** `a`, `a and b`, `a, b and c`. */
function sentenceList(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1) ?? ""}`;
}

/** The rules to fix, by name and id when the engine named them: `the Story line (R05)` (DIPO-616). */
function fixText(gate: GateFacts | null | undefined, own: readonly string[]): string {
  if (gate !== undefined && gate !== null && namedFailures(gate)) {
    const named = new Map(gate.failures.map((failure) => [failure.rule, failure.name ?? ""]));
    return sentenceList([...named].map(([rule, name]) => `the ${name} (${rule})`));
  }
  const rules = (gate === undefined || gate === null ? [] : gate.failures).map(
    (failure) => failure.rule,
  );
  return [...new Set(rules.length > 0 ? rules : own)].join(", ");
}

/** The last lines of a Refined story's preview: the next step to make it Ready (DIPO-496). */
function nextStepLines(input: PreviewInput): Span[][] {
  const { row, gate, width } = input;
  const id = String(row.view.story);
  const passes = gate === undefined || gate === null ? row.view.gatePasses === true : gate.passed;
  if (passes) {
    return [
      [
        { text: "Next  ", role: "dim" },
        { text: "space", role: "acc" },
        { text: " then " },
        { text: "Y", role: "acc" },
        { text: ` here, or dipo ready ${id}` },
      ],
    ];
  }
  const fix = fixText(
    gate,
    (row.view.gateFailures ?? []).map((failure) => failure.rule),
  );
  const step =
    fix === ""
      ? "check the gate: it has no decision for this content yet"
      : `fix ${fix}, then set it Ready`;
  const next = "Next  ";
  return wrapWords(wordsOf(step), Math.max(1, width - next.length)).map((spans, i) => [
    i === 0 ? { text: next, role: "dim" } : { text: " ".repeat(next.length) },
    ...spans,
  ]);
}

/** How a story that can start does: by `r`, or by itself once it is next up (DIPO-532). */
function startLines(row: QueueRow): Span[][] {
  return row.nextUp
    ? [
        [{ text: "Starts on r, or by itself as next up once", role: "dim" }],
        [{ text: "its files overlap no running story.", role: "dim" }],
      ]
    : [
        [{ text: "Starts on r, or by itself when it is next up", role: "dim" }],
        [{ text: "and its files overlap no running story.", role: "dim" }],
      ];
}

/** The preview of a story: the kind, the title, the labelled facts, the chain and where to fix it. */
function previewLines(input: PreviewInput): Span[][] {
  const { row, chain, gate, width, display } = input;
  const g = glyphs(display.ascii);
  const { view } = row;
  const lines: Span[][] = [[{ text: kindLine(row, g.dot), role: "dim" }]];
  for (const text of wrap(`${view.story} ${view.title}`, Math.min(60, width))) {
    lines.push([{ text, role: "hi", bold: true }]);
  }
  // The Story line under the title, from `story.gate` (DIPO-616).
  for (const text of wrap(gate?.storyLine ?? "", Math.min(60, width))) lines.push([{ text }]);
  lines.push([]);
  const waitingOn = view.waitingOn ?? [];
  if (row.group === "waiting" && waitingOn.length > 0) {
    lines.push([{ text: `Waiting on ${waitingOn.join(", ")}`, role: "dim" }], []);
  }
  const node = chain.nodes.find((candidate) => candidate.story === view.story);
  lines.push(...gateLines(input));
  lines.push([
    label("Needs"),
    ...(waitingOn.length === 0
      ? [{ text: "all done", role: "ok" as const }]
      : needsSpans(waitingOn, chain, display.ascii)),
  ]);
  for (const text of refinedLines(waitingOn, chain)) {
    lines.push([label("Refined"), { text, role: "acc" }]);
  }
  const unblocks = node?.unblocks ?? [];
  lines.push([label("Unblocks"), { text: unblocks.length === 0 ? "-" : unblocks.join(", ") }]);
  const touches = gate === undefined || gate === null ? [] : (gate.touches ?? []);
  if (touches.length === 0) lines.push([label("Touches"), { text: "-", role: "dim" }]);
  touches.forEach((path, i) => {
    lines.push([i === 0 ? label("Touches") : { text: " ".repeat(LABEL_WIDTH) }, { text: path }]);
  });
  if (row.group === "refined") lines.push([], ...nextStepLines(input));
  if (input.view === "now" && row.group === "ready") lines.push([], ...startLines(row));
  return lines;
}

/** Why the open stories that are not Ready are not, in counts: `1 has an open unknown, 5 wait`. */
function notYetText(milestone: Milestone): string {
  const { unknowns, waiting, other } = milestone.notYet;
  const parts = [
    ...(unknowns > 0
      ? [`${unknowns} ${unknowns === 1 ? "has an open unknown" : "have open unknowns"}`]
      : []),
    ...(waiting > 0 ? [`${waiting} ${waiting === 1 ? "waits" : "wait"}`] : []),
    ...(other > 0 ? [`${other} other`] : []),
  ];
  return parts.length === 0 ? "none" : parts.join(", ");
}

/** The preview of a milestone: its description, its numbers, the next story, its chain, its blocker. */
function milestoneLines(milestone: Milestone, input: Omit<PreviewInput, "row">): Span[][] {
  const { chain, width, display } = input;
  const g = glyphs(display.ascii);
  const lines: Span[][] = [
    [
      {
        text: `${milestone.id === undefined ? "STORIES" : "MILESTONE"} ${g.dot} ${milestone.title}`,
        role: "dim",
      },
    ],
  ];
  const description = wrap(milestone.description, Math.min(60, width));
  for (const text of description.slice(0, 3)) lines.push([{ text, role: "hi", bold: true }]);
  if (description.length > 3) lines.push([{ text: g.ellipsis, role: "dim" }]);
  lines.push(
    [],
    [
      label("Progress"),
      ...barSpans(milestone.done, milestone.total, BAR_CELLS, display.ascii),
      { text: ` ${milestone.done} of ${milestone.total} done` },
    ],
    [label("Ready"), { text: milestone.ready === 0 ? "none" : String(milestone.ready) }],
    [label("Not yet"), { text: notYetText(milestone) }],
  );
  if (milestone.next !== undefined) {
    lines.push([label("Next"), { text: `${milestone.next.story}, ${milestone.next.text}` }]);
  }
  lines.push(...chainLines(milestone.chain, chain, display));
  if (milestone.blocker !== undefined) {
    const where =
      milestone.id === undefined ? "these stories" : (milestone.title.split(" ")[0] ?? "");
    lines.push(
      [],
      ...wrapWords(
        [
          ...wordsOf(
            `Everything in ${where} waits on ${milestone.blocker.story}'s ${milestone.blocker.why}.`,
            "dim",
          ),
          { text: display.ascii ? "Enter" : "⏎", role: "acc" },
          ...wordsOf("on it, or", "dim"),
          { text: "tab", role: "acc" },
          ...wordsOf("to ask about it.", "dim"),
        ],
        width,
      ),
    );
  }
  return lines;
}

/** The lines that stay on screen: from the top, moved down so the selected row shows. */
function windowOf<T extends { readonly row: number | null }>(
  lines: readonly T[],
  height: number,
  selected: number,
): readonly T[] {
  if (lines.length <= height) return lines;
  const at = lines.findIndex((line) => line.row === selected);
  const start = at === -1 ? 0 : Math.max(0, Math.min(lines.length - height, at + 1 - height));
  return lines.slice(start, start + height);
}

/** The slots: stories running and the office's limit, from `office.summary`. */
export interface Slots {
  readonly running: number;
  readonly total: number | undefined;
}

/** What the Queue is given. */
interface QueueProps {
  view: QueueView;
  entries: readonly QueueEntry[];
  selected: number;
  display: Display;
  columns: number;
  height: number;
  /** The dependency chain the engine sent. */
  chain: Chain;
  /** The milestones the engine sent: null while they are read. */
  read: Milestones | null;
  slots: Slots | null;
  /** The selected story's gate: undefined while it is read, null when it could not be. */
  gate: GateFacts | null | undefined;
  showDone: boolean;
  doneTotal: number;
  /** The rows marked with space. */
  marks: Marks;
  /** What `story.ready` answered, one line per story, under the list. */
  result: readonly ReadyLine[];
}

/** The lines of the list on the left: `now` or `plan`. */
function listFor(props: QueueProps, entries: readonly QueueEntry[], layout: Layout): ListLine[] {
  const { selected, display, chain } = props;
  const lines = { entries, selected, layout, chain, display, marks: props.marks };
  return props.view === "plan"
    ? planLines({ ...lines, showDone: props.showDone, doneTotal: props.doneTotal })
    : nowLines({ ...lines, read: props.read, slots: props.slots });
}

/** The preview on the right: the focused story's, or the focused milestone's. */
function previewFor(props: QueueProps, chosen: QueueEntry | undefined, width: number): Span[][] {
  if (chosen === undefined) return [];
  const input = {
    chain: props.chain,
    gate: props.gate,
    width,
    display: props.display,
    view: props.view,
  };
  return chosen.kind === "story"
    ? previewLines({ ...input, row: chosen.row })
    : milestoneLines(chosen.milestone, input);
}

export function Queue(props: QueueProps) {
  const { selected, display, gate } = props;
  const entries = props.entries.map((entry, index) =>
    entry.kind === "story" && index === selected && entry.row.group === "refined"
      ? { ...entry, row: { ...entry.row, view: withGate(entry.row.view, gate) } }
      : entry,
  );
  const width = props.columns - 1;
  const split = props.columns >= SPLIT_COLUMNS;
  const rows = entries.flatMap((entry) => (entry.kind === "story" ? [entry.row] : []));
  const layout = layoutOf(rows, split ? LIST_WIDTH : width, split, props.view === "plan");
  const list = listFor(props, entries, layout);
  const resultSpans = resultLines(props.result, display, width);
  const listHeight = Math.max(1, props.height - resultSpans.length);
  const shown = windowOf(list, listHeight, selected);
  const previewWidth = Math.max(0, width - LIST_WIDTH - 3);
  const preview = split ? previewFor(props, entries[selected], previewWidth) : [];
  const pane = display.ascii ? "|" : "│";
  return (
    <Box flexDirection="column">
      {Array.from({ length: listHeight }, (_, i) => {
        const line = shown[i];
        const left = line === undefined ? [] : line.spans;
        const right = preview[i] ?? [];
        const selectedRow = line !== undefined && line.row === selected;
        if (!split) {
          return line === undefined ? null : (
            <SpanLine
              key={line.key}
              spans={cutSpans(focused(spread(left, [], width), selectedRow), width)}
              display={display}
            />
          );
        }
        const padded = focused(spread(left, [], layout.width), selectedRow);
        return (
          <SpanLine
            key={line?.key ?? `pad:${i}`}
            spans={cutSpans(
              [
                ...cutSpans(padded, layout.width),
                { text: pane, role: "faint" },
                { text: "  " },
                ...cutSpans(right, previewWidth),
              ],
              width,
            )}
            display={display}
          />
        );
      })}
      {resultSpans.map((spans, i) => (
        <SpanLine key={`result:${i}`} spans={spans} display={display} />
      ))}
    </Box>
  );
}

/** At most this many result lines show; the rest is counted. */
const RESULT_LINES = 6;

/** The result of the last set-Ready: a heading and one line per story, cut to the width. */
function resultLines(result: readonly ReadyLine[], display: Display, width: number): Span[][] {
  if (result.length === 0) return [];
  const g = glyphs(display.ascii);
  const shown = result.slice(0, RESULT_LINES);
  const lines: Span[][] = [
    [{ text: " SET READY", role: "hi", bold: true }],
    ...shown.map((line): Span[] =>
      cutSpans(
        [
          { text: " " },
          line.state === "queued" ? { text: g.met, role: "ok" } : { text: g.failed, role: "err" },
          { text: ` ${line.story}  `, role: "dim" },
          { text: line.state === "queued" ? line.text : `refused: ${line.text}` },
        ],
        width,
      ),
    ),
  ];
  if (result.length > shown.length) {
    lines.push([{ text: ` and ${result.length - shown.length} more`, role: "dim" }]);
  }
  return lines;
}
