// The text mocks of `docs/design/tui-v2/screens/`, `docs/design/chat-and-activity/screens/` and
// `docs/design/chat-cli/screens/` as
// cells (DIPO-520): `mockCells` reads a mock, `frameCells` reads a rendered frame, `expectScreen`
// holds the one to the other in every cell: character, role, bold, underline and the focus row's
// background. The mock wins over the code (the maintainer's rule, DIPO-460).

import { expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { ROLES, type Role, roleStyle } from "../../src/colour";
import type { Display } from "../../src/options";
import type { Rendered } from "./harness";

/** One terminal cell: what it shows and how it is painted. */
export interface Cell {
  readonly ch: string;
  readonly role: Role;
  readonly bold: boolean;
  /** Underlined, in the text's own colour (the maintainer's answer of 2026-11-28: no SGR 58). */
  readonly underline: boolean;
  /** On the focused row's background. */
  readonly sel: boolean;
}

export interface Screen {
  readonly cols: number;
  readonly rows: number;
  readonly cells: Cell[][];
}

const FOLDERS = ["tui-v2", "chat-and-activity", "chat-cli"] as const;
const CAPTION = /^=== (.*) · (\d+) cols × (\d+) rows ===$/;

const BLANK: Cell = { ch: " ", role: "fg", bold: false, underline: false, sel: false };

function folderUrl(folder: string): URL {
  return new URL(`../../../../docs/design/${folder}/screens/`, import.meta.url);
}

/** Every screen file of both folders: its folder and name. */
function screenFiles(): { folder: string; file: string }[] {
  return FOLDERS.flatMap((folder) =>
    readdirSync(folderUrl(folder))
      .filter((file) => file.endsWith(".txt"))
      .toSorted()
      .map((file) => ({ folder, file })),
  );
}

/** A caption that says `(replaced by …)` is design history: no screen is held to it. */
const REPLACED = /\(replaced by [^)]*\)/;

/** The captions of every screen file, as the guard test lists them: `<file>#<caption title>`. */
export function mockCaptions(): { file: string; title: string; key: string }[] {
  return screenFiles().flatMap(({ folder, file }) =>
    readFileSync(new URL(file, folderUrl(folder)), "utf8")
      .split("\n")
      .flatMap((line) => {
        const caption = CAPTION.exec(line);
        if (caption === null || REPLACED.test(caption[1]!)) return [];
        return [{ file, title: caption[1]!, key: `${file}#${caption[1]}` }];
      }),
  );
}

/** The folder of a screen file name. */
function folderOf(file: string): string {
  const found = screenFiles().find((entry) => entry.file === file);
  if (found === undefined) throw new Error(`no screen file ${file}`);
  return found.folder;
}

/** One row of a mock into `cols` cells; `[role]`, `[/]`, `[sel]`, `**` and `__` per spec.md, Reading the screen files. */
function parseRow(line: string, cols: number): Cell[] {
  const cells: Cell[] = [];
  const stack: string[] = [];
  let bold = false;
  let underline = false;
  const chars = Array.from(line);
  for (let at = 0; at < chars.length;) {
    const rest = chars.slice(at).join("");
    const tag = /^\[(\/|[a-z]+)\]/.exec(rest);
    if (tag !== null) {
      if (tag[1] === "/") stack.pop();
      else stack.push(tag[1]!);
      at += tag[0].length;
      continue;
    }
    if (rest.startsWith("**") || rest.startsWith("__")) {
      if (rest.startsWith("**")) bold = !bold;
      else underline = !underline;
      at += 2;
      continue;
    }
    const ch = chars[at]!;
    at += 1;
    const role = stack.toReversed().find((name) => name !== "sel");
    const unmarkedRule = role === undefined && (ch === "│" || ch === "─");
    cells.push({
      ch,
      role: unmarkedRule ? "faint" : ((role ?? "fg") as Role),
      bold,
      underline,
      sel: stack.includes("sel"),
    });
  }
  if (stack.length > 0 || bold || underline)
    throw new Error(`unclosed marker in mock row: ${line}`);
  while (cells.length < cols) cells.push(BLANK);
  return cells;
}

/**
 * The cells of one mock. `title` is a part of the caption (the whole file's one caption when it has
 * only one); a part that matches no caption or several is an error.
 */
export function mockCells(file: string, title?: string): Screen {
  const lines = readFileSync(new URL(file, folderUrl(folderOf(file))), "utf8").split("\n");
  const at = lines.flatMap((line, index) =>
    CAPTION.test(line) && (title === undefined || line.includes(title)) ? [index] : [],
  );
  if (at.length !== 1) {
    throw new Error(`${file}: ${at.length} captions match ${JSON.stringify(title ?? "")}`);
  }
  const [, , cols, rows] = CAPTION.exec(lines[at[0]!]!)!.map(Number);
  const body = lines.slice(at[0]! + 1, at[0]! + 1 + rows!);
  return { cols: cols!, rows: rows!, cells: body.map((line) => parseRow(line, cols!)) };
}

/** The foreground SGR code of an Ink colour name, or `38;5;n` for a 256-colour one. */
function fgCode(name: string): string {
  const palette = /^ansi256\((\d+)\)$/.exec(name);
  if (palette !== null) return `38;5;${palette[1]}`;
  const names = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];
  const bright = name.endsWith("Bright");
  const base = names.indexOf(bright ? name.slice(0, -6) : name);
  if (base < 0) throw new Error(`no SGR code for colour ${name}`);
  return String((bright ? 90 : 30) + base);
}

/** The wire form of an Ink colour: a name's SGR code, a hex colour's `t:r,g,b`, `ansi256(n)`'s `n`. */
function wireColour(name: string): string {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(name);
  if (hex !== null)
    return `t:${hex
      .slice(1)
      .map((part) => Number.parseInt(part, 16))
      .join(",")}`;
  const slot = /^ansi256\((\d+)\)$/.exec(name);
  return slot === null ? String(fgCode(name)) : slot[1]!;
}

/** How the roles look on the wire on a display, keyed `<fg or ->/<faint>`, and the focus row's background. */
interface Paints {
  readonly roles: ReadonlyMap<string, Role>;
  readonly sel: string | undefined;
}

const DARK: Display = { color: true, ascii: false };

function paintsOf(display: Display): Paints {
  const roles = new Map<string, Role>();
  let sel: string | undefined;
  for (const role of ROLES) {
    if (role === "bg") continue;
    const style = roleStyle(role, display);
    if (role === "sel") {
      sel = style.backgroundColor === undefined ? undefined : wireColour(style.backgroundColor);
      continue;
    }
    if (style.color === undefined) continue;
    roles.set(`${wireColour(style.color)}/${style.dimColor === true}`, role);
  }
  return { roles, sel };
}

// oxlint-disable-next-line no-control-regex
const SGR_OR_TEXT = /\u001b\[([0-9;]*)m|([^\u001b]+)/gu;

/** One rendered row into cells; the SGR state starts plain on every row. */
function readRow(line: string, paints: Paints): Cell[] {
  const cells: Cell[] = [];
  let fg: string | undefined;
  let faint = false;
  let bold = false;
  let underline = false;
  let background: string | undefined;
  for (const part of line.matchAll(SGR_OR_TEXT)) {
    if (part[2] === undefined) {
      const params = (part[1] === "" ? "0" : part[1]!).split(";").map(Number);
      for (let at = 0; at < params.length; at += 1) {
        const code = params[at]!;
        if (code === 0) {
          fg = undefined;
          faint = bold = underline = false;
          background = undefined;
        } else if (code === 1) bold = true;
        else if (code === 2) faint = true;
        else if (code === 22) faint = bold = false;
        else if (code === 4) underline = true;
        else if (code === 24) underline = false;
        else if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) fg = String(code);
        else if (code === 39) fg = undefined;
        else if (code === 38 && params[at + 1] === 5) {
          fg = String(params[at + 2]);
          at += 2;
        } else if (code === 49) background = undefined;
        else if (code === 48 && params[at + 1] === 5) {
          background = String(params[at + 2]);
          at += 2;
        } else if ((code === 38 || code === 48) && params[at + 1] === 2) {
          const rgb = `t:${params.slice(at + 2, at + 5).join(",")}`;
          if (code === 38) fg = rgb;
          else background = rgb;
          at += 4;
        } else if (code === 38 || code === 48) {
          throw new Error(`unread SGR ${part[1]}`);
        }
      }
      continue;
    }
    for (const ch of Array.from(part[2])) {
      const key = `${fg ?? "-"}/${faint}`;
      cells.push({
        ch,
        role: fg === undefined && !faint ? "fg" : (paints.roles.get(key) ?? (`?${key}` as Role)),
        bold,
        underline,
        sel: background !== undefined && background === paints.sel,
      });
    }
  }
  return cells;
}

/** The cells of a rendered frame (`FakeTerminal.rawFrame()`), padded to `cols` x `rows`. */
export function frameCells(
  raw: string,
  cols: number,
  rows: number,
  display: Display = DARK,
): Screen {
  const paints = paintsOf(display);
  const lines = raw.replace(/\n$/, "").split("\n");
  const cells = Array.from({ length: Math.max(rows, lines.length) }, (_, row) => {
    const read = readRow(lines[row] ?? "", paints);
    while (read.length < cols) read.push(BLANK);
    return read;
  });
  return { cols, rows: cells.length, cells };
}

function describeCell(cell: Cell): string {
  const style = [cell.bold ? "bold" : "", cell.underline ? "underline" : "", cell.sel ? "sel" : ""]
    .filter((word) => word !== "")
    .join("+");
  return `<${cell.ch} ${cell.role}${style === "" ? "" : ` ${style}`}>`;
}

/** Whether two cells look the same: a space shows no colour or bold, only underline and focus. */
function same(a: Cell, b: Cell): boolean {
  if (a.ch !== b.ch || a.underline !== b.underline || a.sel !== b.sel) return false;
  return a.ch === " " || (a.role === b.role && a.bold === b.bold);
}

/** A differing cell, 1-based: `row:col expected <…> got <…>`. */
export interface CellDiff {
  readonly row: number;
  readonly col: number;
  readonly text: string;
}

/** Every differing cell of two screens, in reading order. */
export function screenDiff(expected: Screen, got: Screen): CellDiff[] {
  const diffs: CellDiff[] = [];
  const cols = Math.max(expected.cols, got.cols);
  for (let row = 0; row < Math.max(expected.cells.length, got.cells.length); row += 1) {
    const want = expected.cells[row] ?? [];
    const have = got.cells[row] ?? [];
    for (let col = 0; col < Math.max(cols, want.length, have.length); col += 1) {
      const a = want[col] ?? BLANK;
      const b = have[col] ?? BLANK;
      if (same(a, b)) continue;
      diffs.push({
        row: row + 1,
        col: col + 1,
        text: `${row + 1}:${col + 1} expected ${describeCell(a)} got ${describeCell(b)}`,
      });
    }
  }
  return diffs;
}

/**
 * Captions with no `expectScreen` test, or with cells it tolerates, each with the story that closes
 * them (DIPO-520). A caption with no `cells` has no test at all. `cells` are `row` or
 * `row:from-to` (1-based, columns inclusive): the cells `expectScreen` lets differ. Every one must
 * still hide a difference, so the list only shrinks.
 */
export const KNOWN_GAPS: Readonly<Record<string, { story: string; cells?: readonly string[] }>> = {
<<<<<<< 77a4d093d2aaf69aaffeb7f9d4fe6b09ef6f2ccf
  // The chat line and its keys, the "! n for you" chip and the rooms row of the chat (DIPO-526) are not in this older mock.
  "04-story-reader.txt#S4 Story: read the reviews (Reviews tab) · ux-spec mock 14": {
    story: "DIPO-539",
    cells: ["1:83-93", "28:2-112", "30:74-103"],
  },
  // The chat line and its keys, the "! n for you" chip and the rooms row of the chat (DIPO-526) are not in this older mock.
  "03-run.txt#S3 Run: watch and steer a live box · ux-spec mock 13": {
    story: "DIPO-539",
    cells: ["1:83-93", "28:2-112", "30:74-103"],
  },
  // The chat line and its keys, the "! n for you" chip and the rooms row of the chat (DIPO-526) are not in this older mock.
  "02-floor.txt#S2 Floor: what the team is doing · ux-spec mock 8": {
    story: "DIPO-539",
    cells: ["1:60-70", "2:21-36", "27:2-112", "30:72-90"],
  },
  "01-desk.txt#S1b Desk: a full day, every kind (setup first, then engine order; MERGE in focus; a planning session open) · ux-spec mock 2":
    { story: "DIPO-539" },
  "03-run.txt#S7 Steer open at the foot of the stream, then the sent `you` line · ux-spec mock 21":
    { story: "DIPO-539" },
  // The header's spend and clock and the rooms row's counts and last two rooms are DIPO-530's; the period at the right end is held.
  // The chat line and its keys, the "! n for you" chip and the rooms row of the chat (DIPO-526) are not in this older mock.
  "06-retro.txt#S2c Retro: how to prepare work better (30d) · ux-spec mock 10": {
    story: "DIPO-539",
    cells: ["1:31-112", "2:8-36", "28:2-112", "30:80-90"],
  },
  "07-plan.txt#S2d Plan: a conversation with the planner · ux-spec mock 11, changed by DIPO-487": {
    story: "DIPO-539",
    // Rows 3 and 4 are the chat room's head (02-chat-room.txt), which replaces this mock's (DIPO-526).
    cells: ["1", "3", "4", "15", "16", "17", "28:2-2"],
  },
  "08-offices.txt#S2e Offices · ux-spec mock 12": { story: "DIPO-539" },
=======
>>>>>>> ab1284943bf3349697a80332bcda5a5178e01bd6
  "09-palette.txt#S5 Command palette over the Floor (body behind in shade) · ux-spec mock 15": {
    story: "DIPO-540",
  },
  "10-test-overlay.txt#S1d Test overlay over the Desk (t on a MERGE item) · ux-spec mock 7": {
    story: "DIPO-540",
  },
<<<<<<< 77a4d093d2aaf69aaffeb7f9d4fe6b09ef6f2ccf
  "11-desk-previews.txt#S1c QUESTION preview, `a` pressed (Composer open) · ux-spec mock 3": {
    story: "DIPO-541",
  },
  "11-desk-previews.txt#S1c PARKED budget-exceeded preview, `r` pressed · ux-spec mock 4": {
    story: "DIPO-541",
  },
  "11-desk-previews.txt#S1c NEXT UP preview · ux-spec mock 5": { story: "DIPO-541" },
  "11-desk-previews.txt#S1c STARTS PAUSED preview · ux-spec mock 6": { story: "DIPO-541" },
  "12-states.txt#S6 Empty Desk · ux-spec mock 16": { story: "DIPO-541" },
  "12-states.txt#S6 Daemon stopped · ux-spec mock 17": { story: "DIPO-541" },
  "12-states.txt#S8 Offline, view frozen (body in shade) · ux-spec mock 25": { story: "DIPO-541" },
  "12-states.txt#S8 Recovering: database unavailable · ux-spec mock 26": { story: "DIPO-541" },
  "12-states.txt#S7 Pending action, then the result in place · ux-spec mock 22": {
    story: "DIPO-541",
  },
  "12-states.txt#S7 Discard (D): red border, typed id · ux-spec mock 23": { story: "DIPO-541" },
  "12-states.txt#S7 Drop (X): acc border, red once the branch box is ticked · ux-spec mock 24": {
    story: "DIPO-541",
  },
=======
>>>>>>> ab1284943bf3349697a80332bcda5a5178e01bd6
  "13-keys-overlay.txt#S9 Keys overlay over the Desk (? on a MERGE item) · ux-spec mock 27": {
    story: "DIPO-540",
  },
  "14-desk-proposals.txt#S1 Desk: what needs you (Since band, SETUP, PROPOSALS, PROPOSED STORY preview, +2 elsewhere) · ux-spec mock 1":
<<<<<<< 77a4d093d2aaf69aaffeb7f9d4fe6b09ef6f2ccf
    { story: "DIPO-540" },
  "15-budget-and-failed.txt#S6 Budget reached (lands on the Desk) · ux-spec mock 18": {
    story: "DIPO-541",
  },
  "15-budget-and-failed.txt#S6 Run failed · ux-spec mock 19": { story: "DIPO-541" },
  "16-narrow.txt#S6 At 80 × 24: single pane, no preview, no ticker, no Since line · ux-spec mock 20":
    { story: "DIPO-542" },
  "17-themes.txt#S10 Truecolor, light (Classical on paper) · ux-spec mock 28": {
    story: "DIPO-542",
  },
  "17-themes.txt#S10 16 colours, light · ux-spec mock 29": { story: "DIPO-542" },
  "17-themes.txt#S10 16 colours, dark · ux-spec mock 30": { story: "DIPO-542" },
  "17-themes.txt#S10 NO_COLOR · ux-spec mock 31": { story: "DIPO-542" },
  // The Queue's own rows (DIPO-532), the answer's fold line, which 07-plan draws on two rows (DIPO-521), and the draft beside a focused card, which the keys do not allow.
  "01-queue-with-dock.txt#C1 Queue with the chat docked (too narrow for the panel, after `) · a command card in focus":
    {
      story: "DIPO-546",
      // The Queue above the dock is the old waiting and refined groups of 05-queue.txt; the room draws the milestones' plan view (10-queue-now.txt, 11-queue-plan.txt, DIPO-532), so its rows are held there.
      cells: [
        "1:31-103",
        "2",
        ...rowsOf(4, 13),
        "16:2-55",
        "17:2-55",
        "18:2-2",
        "19:2-54",
        "27:4-40",
      ],
    },
  "02-chat-room.txt#C2 Chat, full screen (5): one conversation in threads, led by context · changes 07-plan.txt":
    {
      story: "DIPO-546",
      // The header (DIPO-530), the first answer's fold line, which the mock sets beside its dot, and the filed lines, which the mock sets inside the answer and a line for an edit (DIPO-521, DIPO-525); the thread's head, the second answer, and the card are held; the input's `>` stays plain while a card has the focus, as in 07-plan.txt.
      cells: ["1", ...rowsOf(12, 23), "28:2-2"],
    },
=======
    { story: "DIPO-530" },
>>>>>>> ab1284943bf3349697a80332bcda5a5178e01bd6
  "03-floor-background.txt#C3 Floor: the BACKGROUND group, the header chip and the chat line (chat hidden with \\)":
    { story: "DIPO-543", cells: ["2", "27", "30"] },
  "04-background-detail.txt#C3 Floor › a background item: a story PR's checks (chat hidden with \\)":
<<<<<<< 77a4d093d2aaf69aaffeb7f9d4fe6b09ef6f2ccf
    { story: "DIPO-543", cells: ["27", "30"] },
  // Only the focused steer card's cells (rows 13 to 17, from the dock's `│`) are held (DIPO-525); the Run's own chrome of the mock (a breadcrumb header, no rooms band, the pipeline above a full-width rule) is DIPO-530's, and the panel cannot line up with it before that.
  "05-run-with-dock-wide.txt#C1 Run with the chat docked on the right (152 columns or wider) · a steer card in focus":
    {
      story: "DIPO-546",
      cells: [...rowsOf(1, 12), ...rowsOf(13, 17).map((row) => `${row}:1-96`), ...rowsOf(18, 30)],
    },
=======
    { story: "DIPO-526", cells: ["27", "30"] },
>>>>>>> ab1284943bf3349697a80332bcda5a5178e01bd6
  "06-desk-jump-and-line.txt#C4 Desk: the attention count, a question and the chat line (chat hidden with \\)":
    {
      story: "DIPO-543",
      // The QUESTION preview's kind line and title, its wrap and the Park button's ellipsis, the ticker's `asked a question` and `answered in Chat` events, and the footer's chat keys while the chat is hidden (the line says `\` chat`) are not the Desk's yet (DIPO-530).
      cells: ["4:79-93", "5:59-98", "11:95-97", "28", "30:63-84"],
    },
<<<<<<< 77a4d093d2aaf69aaffeb7f9d4fe6b09ef6f2ccf
  "07-states.txt#C5 Input while dipo answers: the message waits": { story: "DIPO-546" },
  "07-states.txt#C5 Context line in the dock": { story: "DIPO-546" },
  "07-states.txt#C5 A refused command, with its reason (ticker and card)": { story: "DIPO-546" },
  "07-states.txt#C5 A thread that closed by itself": { story: "DIPO-546" },
  "07-states.txt#C5 Chat while the daemon is away (conversation in shade, input kept)": {
    story: "DIPO-546",
  },
  "07-states.txt#C6 Too narrow for a dock (below 100 columns): ` opens the chat full screen; esc returns to the room":
    { story: "DIPO-546" },
  "08-desk-chat-panel.txt#C7 Desk with the chat panel on (154 columns or wider) · the keyboard in the room":
    {
      story: "DIPO-546",
      cells: [
        "6:65-96",
        "7:28-39",
        "8:50-88",
        "11:50-76",
        "12:5-12",
        "13:83-95",
        "14:50-57",
        "15:50-72",
        "16:50-91",
        "17:50-64",
        "18:50-72",
        "28:4-63",
      ],
    },
  "09-queue-chat-strip.txt#C7 Queue with the chat strip (the Queue below 168 columns) · the keyboard in the room":
    {
      story: "DIPO-546",
      // The rows of the list and the preview are the plan view of DIPO-532 (11-queue-plan.txt), not 05-queue.txt's groups.
      cells: [
        "1:36-52",
        "2:104-112",
        "4",
        "5:45-112",
        ...rowsOf(6, 9),
        ...rowsOf(11, 13),
        "28:1-112",
        "30:51-112",
      ],
    },
=======
>>>>>>> ab1284943bf3349697a80332bcda5a5178e01bd6
  "10-queue-now.txt#C8 Queue · now: only what can start (chat hidden with \\)": {
    story: "DIPO-543",
    cells: ["1:61-73", "28", "30"],
  },
  "11-queue-plan.txt#C8 Queue · plan: every open story by milestone (chat hidden with \\)": {
    story: "DIPO-543",
    cells: ["1:61-73", "2:34-48", "28", "30"],
  },
  // The chat's slash commands, pickers and menus are not drawn yet; the story named builds each (DIPO-535).
  "03-input-menus.txt#K3 Slash commands: / opens the list under the input": { story: "DIPO-547" },
  "03-input-menus.txt#K3 Slash commands narrowed by typing": { story: "DIPO-547" },
  "03-input-menus.txt#K3 @ file mentions: @ lists the files of the base copy": {
    story: "DIPO-548",
  },
  "03-input-menus.txt#K3 ? for shortcuts": { story: "DIPO-547" },
  "04-pickers.txt#K4 /model: the model of this thread": { story: "DIPO-547" },
  "04-pickers.txt#K4 /effort: the effort of this thread": { story: "DIPO-547" },
  "04-pickers.txt#K4 /context: what this thread knows": { story: "DIPO-547" },
  "04-pickers.txt#K4 /cost: this thread's spend": { story: "DIPO-547" },
  "04-pickers.txt#K4 Esc twice: rewind to an earlier message": { story: "DIPO-549" },
  "04-pickers.txt#K4 /compact": { story: "DIPO-547" },
};

function covers(spec: string, diff: CellDiff): boolean {
  const [row, range] = spec.split(":");
  if (Number(row) !== diff.row) return false;
  if (range === undefined) return true;
  const [from, to] = range.split("-").map(Number);
  return diff.col >= from! && diff.col <= to!;
}

function rowText(screen: Screen, row: number): string {
  return (screen.cells[row - 1] ?? [])
    .map((cell) => cell.ch)
    .join("")
    .trimEnd();
}

/**
 * Holds the last frame of `rendered` to the mock `file`, caption part `title`, in every cell, header,
 * rooms row, rules, ticker and footer included. Fails with each differing cell and both rows; the
 * cells of a `KNOWN_GAPS` entry are the only ones allowed to differ. A mock of a few rows is a
 * piece of a screen: `at` is the 1-based row of the frame where it starts, and `col` the 1-based
 * column, for a mock of one pane (11-desk-previews.txt, 15-budget-and-failed.txt). `display` is the
 * theme the frame is painted in (the dark ANSI one by default); without colour every role of the mock
 * is the terminal's own and only `▌` marks the focus row (17-themes.txt), bold and underline stay.
 */
export function expectScreen(
  rendered: Pick<Rendered, "rawFrame">,
  file: string,
  title?: string,
  at = 1,
  col = 1,
  display: Display = DARK,
): void {
  const caption = mockCaptions().filter(
    (entry) => entry.file === file && (title === undefined || entry.title.includes(title)),
  );
  if (caption.length !== 1)
    throw new Error(`${file}: ${caption.length} captions match ${title ?? ""}`);
  const key = caption[0]!.key;
  const drawn = mockCells(file, title);
  const mock: Screen = display.color
    ? drawn
    : {
        ...drawn,
        cells: drawn.cells.map((row) =>
          row.map((cell) => ({ ...cell, role: "fg" as const, sel: false })),
        ),
      };
  const piece = rendered
    .rawFrame()
    .replace(/\n$/, "")
    .split("\n")
    .slice(at - 1, at - 1 + mock.rows);
  const whole = frameCells(piece.join("\n"), mock.cols + col - 1, mock.rows, display);
  const frame: Screen = {
    cols: mock.cols,
    rows: whole.rows,
    cells: whole.cells.map((row) => row.slice(col - 1, col - 1 + mock.cols)),
  };
  const diffs = screenDiff(mock, frame);
  const specs = KNOWN_GAPS[key]?.cells ?? [];
  const stale = specs.filter((spec) => !diffs.some((diff) => covers(spec, diff)));
  if (stale.length > 0) {
    throw new Error(`${key}: ${stale.join(", ")} match the mock now; remove them from KNOWN_GAPS`);
  }
  const wrong = diffs.filter((diff) => !specs.some((spec) => covers(spec, diff)));
  const rows = [...new Set(wrong.map((diff) => diff.row))];
  const report = rows.flatMap((row) => {
    const cells = wrong.filter((diff) => diff.row === row);
    return [
      ...cells.slice(0, 12).map((diff) => diff.text),
      ...(cells.length > 12 ? [`… ${cells.length - 12} more cells in row ${row}`] : []),
      `  expected row ${row}: ${rowText(mock, row)}`,
      `  got row      ${row}: ${rowText(frame, row)}`,
    ];
  });
  expect(wrong.length, `${key} differs from its mock:\n${report.join("\n")}`).toBe(0);
}

/** The `expectScreen(…, "<file>", "<title>")` calls of some test sources, as `[file, title or undefined]`. */
export function screenCalls(sources: readonly string[]): [string, string | undefined][] {
  const call =
    /\bexpectScreen\(\s*[^,()]+,\s*"([^"]+)"(?:\s*,\s*"([^"]+)")?(?:\s*,\s*[^;]+?)?\s*,?\s*\);/g;
  return sources.flatMap((text) =>
    [...text.matchAll(call)].map((m): [string, string | undefined] => [m[1]!, m[2]]),
  );
}

/**
 * What the guard (DIPO-520) refuses: a caption with neither an \`expectScreen\` call nor a
 * \`KNOWN_GAPS\` entry, a gap that names no story, no caption or a caption that has a call yet lists
 * no cells (or has no call yet lists cells).
 */
export function guardProblems(
  captions: readonly { file: string; title: string; key: string }[],
  calls: readonly [string, string | undefined][],
  gaps: Readonly<Record<string, { story: string; cells?: readonly string[] }>>,
): string[] {
  const problems: string[] = [];
  const called = (caption: { file: string; title: string }) =>
    calls.some(
      ([file, title]) =>
        file === caption.file && (title === undefined || caption.title.includes(title)),
    );
  for (const caption of captions) {
    const gap = gaps[caption.key];
    if (gap === undefined) {
      if (!called(caption))
        problems.push(`${caption.key}: no expectScreen call and no KNOWN_GAPS entry`);
      continue;
    }
    if (!/^DIPO-\d+$/.test(gap.story)) problems.push(`${caption.key}: KNOWN_GAPS names no story`);
    if (called(caption) && gap.cells === undefined) {
      problems.push(`${caption.key}: has an expectScreen call, so its KNOWN_GAPS entry must go`);
    }
    if (!called(caption) && gap.cells !== undefined) {
      problems.push(`${caption.key}: KNOWN_GAPS lists cells but no expectScreen call holds it`);
    }
  }
  for (const key of Object.keys(gaps)) {
    if (!captions.some((caption) => caption.key === key)) problems.push(`${key}: no such caption`);
  }
  return problems;
}

/** A task file of the checkout as the gap check reads it: its status and the text it may name a screen in. */
export interface GapTask {
  readonly status: string;
  readonly named: string;
}

/** The text of a task file that may name a screen: its front matter and its Description section. */
function namedIn(text: string): string {
  return text
    .split(/^## /m)
    .filter((part, index) => index === 0 || part.startsWith("Description"))
    .join("\n");
}

/** The task files under `tasks` (a `backlog/tasks` directory), by story id (DIPO-535). */
export function gapTasks(tasks: string): Map<string, GapTask> {
  return new Map(
    readdirSync(tasks).flatMap((name) => {
      const id = /^(dipo-\d+) - /i.exec(name);
      if (id === null) return [];
      const text = readFileSync(join(tasks, name), "utf8");
      const status = /^status: (.*)$/m.exec(text);
      return [
        [
          id[1]!.toUpperCase(),
          { status: status?.[1]?.replace(/['"]/g, "") ?? "", named: namedIn(text) },
        ] as const,
      ];
    }),
  );
}

/**
 * What the gap check (DIPO-535) refuses: a `KNOWN_GAPS` entry whose story has no task file under
 * `backlog/tasks`, whose task is Done, or whose task names no screen file of the entry.
 */
export function gapProblems(
  gaps: Readonly<Record<string, { story: string }>>,
  tasks: ReadonlyMap<string, GapTask>,
): string[] {
  return Object.entries(gaps).flatMap(([key, gap]) => {
    const file = key.split("#")[0]!;
    const task = tasks.get(gap.story);
    if (task === undefined) {
      return [
        `${key}: ${gap.story} has no task file under backlog/tasks (archived or not a story)`,
      ];
    }
    if (task.status === "Done") return [`${key}: ${gap.story} is Done`];
    if (!task.named.includes(file)) {
      return [`${key}: ${gap.story} does not name ${file} in its description or references`];
    }
    return [];
  });
}
