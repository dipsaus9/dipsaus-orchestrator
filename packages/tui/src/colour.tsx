// The one place the TUI styles text (0009, DIPO-320, DIPO-457): every colour and every bold run goes
// through `Colored`, which takes a role of `docs/design/tui-v2/roles.json` and drops the colour
// when the display has none (`NO_COLOR` or `--no-color`), so a monochrome terminal gets the same
// words and glyphs. Bold and underline stay under NO_COLOR. `colour.test.ts` keeps every other file
// free of Ink's colour props.

import { Box, Text, type TextProps } from "ink";
import { createElement, type ReactNode } from "react";

import type { Display } from "./options";
import type { Tone } from "./theme";

export const ROLES = [
  "bg",
  "fg",
  "hi",
  "dim",
  "faint",
  "acc",
  "ok",
  "err",
  "sel",
  "shade",
  "brand",
  "subtle",
  "success",
  "danger",
  "warning",
  "suggest",
] as const;
export type Role = (typeof ROLES)[number];

/**
 * The six roles of the chat (chat-cli spec.md, 0001): the CLI's own colours, used only inside the
 * chat. Each takes a 256-colour code in the default theme, which no tui-v2 role uses, and a
 * tui-v2 role in 16 colours and under NO_COLOR.
 */
export const CHAT_ROLES = ["brand", "subtle", "success", "danger", "warning", "suggest"] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

/** The 256-colour code of each chat role in the default theme, dark and light alike. */
export const CHAT_CODES: Readonly<Record<ChatRole, number>> = {
  brand: 173,
  subtle: 246,
  success: 71,
  danger: 204,
  warning: 214,
  suggest: 147,
};

/** The tui-v2 role each chat role is painted as in 16 colours. */
export const CHAT_BASE: Readonly<Record<ChatRole, Role>> = {
  brand: "acc",
  subtle: "dim",
  success: "ok",
  danger: "err",
  warning: "acc",
  suggest: "hi",
};

const isChatRole = (role: Role): role is ChatRole => role in CHAT_BASE;

/** How a role is painted on one theme. */
interface Paint {
  /** The foreground, or the background for `sel`; undefined is the terminal's default. */
  readonly color?: string;
  /** SGR 2, for the roles darker than dim. */
  readonly faint?: boolean;
}

type ByTone = Readonly<Record<Tone, Paint>>;

/** A paint that is the same on a dark and a light terminal. */
function both(paint: Paint): ByTone {
  return { dark: paint, light: paint };
}

/** A chat role's 256-colour paint. */
function chatPaint(role: ChatRole): Paint {
  return { color: `ansi256(${CHAT_CODES[role]})` };
}

/** Each role on its ANSI slot, so the terminal's own theme shows through, in dark and light. */
const ANSI: Readonly<Record<Role, ByTone>> = {
  bg: { dark: {}, light: {} },
  fg: { dark: {}, light: {} },
  hi: { dark: { color: "whiteBright" }, light: { color: "black" } },
  dim: { dark: { color: "blackBright" }, light: { color: "blackBright" } },
  faint: {
    dark: { color: "blackBright", faint: true },
    light: { color: "blackBright", faint: true },
  },
  acc: { dark: { color: "yellow" }, light: { color: "yellow" } },
  ok: { dark: { color: "green" }, light: { color: "green" } },
  err: { dark: { color: "red" }, light: { color: "red" } },
  sel: { dark: { color: "ansi256(235)" }, light: { color: "ansi256(255)" } },
  shade: {
    dark: { color: "black", faint: true },
    light: { color: "white", faint: true },
  },
  brand: both(chatPaint("brand")),
  subtle: both(chatPaint("subtle")),
  success: both(chatPaint("success")),
  danger: both(chatPaint("danger")),
  warning: both(chatPaint("warning")),
  suggest: both(chatPaint("suggest")),
};

/** The opt-in truecolor Classical theme, as the HTML previews paint it. */
export const TRUECOLOR: Readonly<Record<Role, Readonly<Record<Tone, string>>>> = {
  bg: { dark: "#1c1b19", light: "#f6f4f1" },
  fg: { dark: "#ddd8cf", light: "#2d2b2b" },
  hi: { dark: "#f6f2ea", light: "#141312" },
  dim: { dark: "#8f8a82", light: "#6e6a66" },
  faint: { dark: "#3d3a35", light: "#d3cfca" },
  acc: { dark: "#e1ad66", light: "#7d5411" },
  ok: { dark: "#a3c48e", light: "#3f6b2f" },
  err: { dark: "#e58b78", light: "#a33a2b" },
  sel: { dark: "#2a2824", light: "#ebe6de" },
  shade: { dark: "#4a4740", light: "#c9c5c0" },
  brand: { dark: "#d77757", light: "#d77757" },
  subtle: { dark: "#999999", light: "#666666" },
  success: { dark: "#4eba65", light: "#2c7a39" },
  danger: { dark: "#ff6b80", light: "#ab2b3f" },
  warning: { dark: "#ffc107", light: "#966c1e" },
  suggest: { dark: "#b1b9f9", light: "#5769f7" },
};

/** The ANSI slot of a role (what a terminal that follows its own theme paints). */
export function ansiPaint(role: Role, tone: Tone): Paint {
  return ANSI[role][tone];
}

/** The Ink style of `role` on `display`; empty when the display has no colour or the role is a default. */
export function roleStyle(named: Role, display: Display): TextProps {
  if (!display.color) return {};
  // In 16 colours a chat role is the tui-v2 role the spec maps it to.
  const role = display.ansi16 === true && isChatRole(named) ? CHAT_BASE[named] : named;
  const tone = display.tone ?? "dark";
  if (display.classical === true) {
    // The previews paint the background only on the focus row; bg is the terminal's own.
    if (role === "sel") return { backgroundColor: TRUECOLOR.sel[tone] };
    if (role === "bg") return {};
    return { color: TRUECOLOR[role][tone] };
  }
  const paint = ANSI[role][tone];
  if (paint.color === undefined) return {};
  if (role === "sel") return { backgroundColor: paint.color };
  return { color: paint.color, ...(paint.faint === true ? { dimColor: true } : {}) };
}

/** The Ink style that paints a background in the shade role (a maintainer's message block); empty without colour. */
export function shadeBackground(display: Display): TextProps {
  if (!display.color) return {};
  const tone = display.tone ?? "dark";
  if (display.classical === true) return { backgroundColor: TRUECOLOR.shade[tone] };
  return { backgroundColor: tone === "dark" ? "black" : "white" };
}

export interface ColoredProps {
  readonly display: Display;
  /** No colour when undefined: the text is plain, also on a colour display. */
  readonly role?: Role | undefined;
  readonly bold?: boolean;
  readonly underline?: boolean;
  /** Painted on the shade role's background. */
  readonly shade?: boolean;
  readonly wrap?: TextProps["wrap"];
  readonly children: ReactNode;
}

/** `children` in `role`, bold and underlined as asked; plain, bar bold and underline, without colour. */
export function Colored(props: ColoredProps) {
  const { display, role, bold, underline, shade, wrap, children } = props;
  const style: TextProps = {
    ...(role === undefined ? {} : roleStyle(role, display)),
    ...(bold === true ? { bold } : {}),
    ...(underline === true ? { underline } : {}),
    ...(shade === true ? shadeBackground(display) : {}),
  };
  return (
    <Text {...style} {...(wrap === undefined ? {} : { wrap })}>
      {children}
    </Text>
  );
}

/** The SGR codes that paint the shade role on `display`; "" without colour. */
function shadeCodes(display: Display): string {
  if (!display.color) return "";
  const tone = display.tone ?? "dark";
  if (display.classical === true) {
    const hex = TRUECOLOR.shade[tone];
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
    return `\u001b[38;2;${r};${g};${b}m`;
  }
  return tone === "dark" ? "\u001b[2;30m" : "\u001b[2;37m";
}

// oxlint-disable-next-line no-control-regex
const SGR = /\u001b\[[0-9;]*m/g;

/**
 * Its children's text repainted in shade (the frozen offline body, overlay backdrops): every colour
 * inside is dropped so stale data can't be mistaken for live data. Ink runs a node's
 * `internal_transform` over every line its subtree writes; a Box takes no such prop, so this is a
 * plain `ink-box` with one. Without colour the text stays as it is.
 */
export function Shaded(props: { readonly display: Display; readonly children: ReactNode }) {
  const codes = shadeCodes(props.display);
  if (codes === "") return <Box flexDirection="column">{props.children}</Box>;
  const transform = (line: string) => `${codes}${line.replace(SGR, "")}\u001b[0m`;
  return createElement(
    "ink-box",
    {
      style: { flexDirection: "column", flexGrow: 0, flexShrink: 1, flexWrap: "nowrap" },
      internal_transform: transform,
    },
    props.children,
  );
}

/**
 * The OSC 52 sequence that puts `text` on the clipboard of the terminal (and of the terminal over
 * ssh); the terminal draws nothing for it (`c`, DIPO-458). Every escape the TUI writes is in this file.
 */
export function osc52(text: string): string {
  return `\u001b]52;c;${Buffer.from(text, "utf8").toString("base64")}\u0007`;
}

/** Turns press and wheel reporting on, in SGR form (`mouse.ts`, DIPO-515). */
export const MOUSE_ON = "\u001b[?1000h\u001b[?1006h";

/** Turns it off again, in the reverse order. */
export const MOUSE_OFF = "\u001b[?1006l\u001b[?1000l";

/** Turns alternate scroll off, so a wheel step is never sent as Up or Down (`run.tsx`, DIPO-562). */
export const ALTERNATE_SCROLL_OFF = "\u001b[?1007l";
