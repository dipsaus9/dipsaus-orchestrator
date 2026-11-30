// The footer's hints come from the key registry (DIPO-457, DIPO-458): by view, with `when`, as
// `key label` with the verbs left and the global keys right, fitted to the width with `q q quit`
// kept; offline only the reading keys stay, then `actions off while offline`.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { fitHints, footerLine } from "./footer";
import {
  FOOTER_KEYS,
  footerHints,
  type FooterContext,
  type FooterView,
  hintText,
  NAV_KEYS,
} from "./keys";

const ctx: FooterContext = {
  offline: false,
  office: true,
  hasRow: true,
  planningOpen: false,
  narrow: false,
  planning: {
    session: false,
    sending: false,
    ending: null,
    card: false,
    editing: null,
    cards: false,
    dialog: null,
  },
};

const texts = (view: FooterView, c: FooterContext = ctx) => footerHints(view, c).map(hintText);
const line = (view: FooterView, width: number, c: FooterContext = ctx) =>
  footerLine(fitHints(footerHints(view, c), width), width);

const keys = (view: FooterView) => footerHints(view, ctx).map((hint) => hint.key);

describe("the footer registry", () => {
  it("gives every key an id, a key, a label and a priority", () => {
    const ids = new Set<string>();
    for (const entry of FOOTER_KEYS) {
      expect(ids.has(entry.id)).toBe(false);
      ids.add(entry.id);
      expect(entry.label).not.toBe("");
      expect(entry.priority).toBeGreaterThan(0);
    }
  });

  it("reads the hints of a view and its conditions from the registry, global keys at the right", () => {
    expect(texts("desk")).toEqual([
      "↑↓ move",
      "PgUp/PgDn scroll",
      "⏎ open story",
      "c copy id",
      ": commands",
      "? keys",
      "O offices",
      "q q quit",
    ]);
    // Below 100 columns ⏎ reads the focused item in full (DIPO-459).
    expect(texts("desk", { ...ctx, narrow: true })).toContain("⏎ read");
    expect(texts("desk", { ...ctx, hasRow: false, planningOpen: true })).toEqual([
      "5 plan",
      ": commands",
      "? keys",
      "O offices",
      "q q quit",
    ]);
    expect(line("queue", 100)).toMatch(
      /^↑↓ move   ⏎ story   ←→ view   r run   space mark +: commands   \? keys   O offices   q q quit$/,
    );
    expect(line("switcher", 100)).toMatch(/^↑↓ move   ⏎ open   a new path +esc back   q q quit$/);
    expect(line("switcher", 100)).toHaveLength(100);
  });

  it("keeps only the reading keys offline, then says actions are off", () => {
    expect(texts("desk", { ...ctx, offline: true })).toEqual([
      "↑↓ move",
      "⏎ open story",
      "q q quit",
    ]);
  });

  it("follows keymap.json changedFromToday: r run, p park, X drop, O offices, q q quit, y and n on a test", () => {
    expect(keys("queue")).toContain("r");
    expect(keys("queue")).not.toContain("u");
    expect(keys("desk")).toContain("O");
    expect(keys("desk")).not.toContain("o");
    expect(keys("checklist")).toEqual(["↑↓", "space", "y", "n", "esc", "q q"]);
    // `z` still expands the stream, but the Run's mock leaves it out of the footer.
    expect(keys("detail")).not.toContain("z");
    for (const view of ["desk", "queue", "detail"] as const) expect(keys(view)).toContain("c");
    for (const view of ["desk", "queue"] as const) expect(keys(view)).toContain("q q");
    for (const view of ["desk", "overview", "queue", "detail", "card"] as const) {
      // `p` is park now; privacy lives in the settings, and the digits are the rooms band's.
      expect(texts(view)).not.toContain("p privacy");
      expect(keys(view).some((key) => /^[1-6]$/.test(key))).toBe(false);
    }
  });

  it("ends the Floor, the Run and the story reader as their mocks do (DIPO-530)", () => {
    const running = { ...ctx };
    expect(line("overview", 112, running)).toMatch(
      /^↑↓ move {3}⏎ watch run +: commands {3}\? keys$/,
    );
    expect(texts("detail")).toEqual([
      "v stream",
      "↑↓ scroll",
      "G follow",
      "c copy id",
      "esc back",
      "? keys",
    ]);
    expect(texts("card")).toEqual([
      "←→ section",
      "↑↓ scroll",
      "⏎ expand round",
      "o open on GitHub",
      "esc back",
      "? keys",
    ]);
    expect(texts("overview", { ...ctx, offline: true })).toContain("q q quit");
  });

  it("puts one space between the key and the label of every hint, ⏎ and ⌥⏎ included (DIPO-530)", () => {
    const views = new Set(FOOTER_KEYS.flatMap((entry) => entry.views));
    const hints = [...views].flatMap((view) =>
      [false, true].flatMap((planning) =>
        footerHints(view, {
          ...ctx,
          planningOpen: planning,
          planning: { ...ctx.planning, session: planning, cards: planning },
        }),
      ),
    );
    hints.push(
      { key: "⏎", label: "send", priority: 1 },
      { key: "⌥⏎", label: "new line", priority: 1 },
    );
    expect(hints.some((hint) => hint.key.includes("⏎"))).toBe(true);
    for (const hint of hints) {
      if (hint.key === "") continue;
      expect(hintText(hint)).toBe(`${hint.key} ${hint.label}`);
      expect(hint.label).not.toStartWith(" ");
      expect(hint.key).not.toEndWith(" ");
    }
  });

  it("reads the planning keys from the session state", () => {
    expect(texts("planning")).toContain("tab kind");
    expect(texts("planning")).toContain("⏎ start");
    expect(texts("planning", { ...ctx, planning: { ...ctx.planning, session: true } })).toContain(
      "⏎ send",
    );
    expect(texts("planning", { ...ctx, planning: { ...ctx.planning, ending: "ask" } })).toEqual([
      "y end the session",
      "any other key keep it",
    ]);
  });

  it("reads the card keys, the edit keys and the end keys of the planning view (DIPO-487, DIPO-497)", () => {
    const session = { ...ctx.planning, session: true, cards: true };
    expect(texts("planning", { ...ctx, planning: session })).toEqual([
      "⏎ send",
      "shift-⏎ new line",
      "/end end session",
      "↑ cards",
      "tab stories",
      "esc back",
    ]);
    expect(texts("planning", { ...ctx, planning: { ...session, card: true } })).toEqual([
      "c confirm",
      "e edit",
      "x decline",
      "↑↓ card",
      "esc to the input",
    ]);
    expect(texts("planning", { ...ctx, planning: { ...session, editing: 2 } })).toEqual([
      "⏎ save proposal 2",
      "shift-⏎ new line",
      "esc cancel the edit",
    ]);
    expect(texts("planning", { ...ctx, planning: { ...session, ending: "listed" } })).toEqual([
      "any key close the list",
    ]);
    expect(
      texts("planning", { ...ctx, planning: { ...session, ending: "ask", sending: true } }).at(-1),
    ).toBe("sending");
    const planningKeys = FOOTER_KEYS.filter((entry) => entry.views.includes("planning")).map(
      (e) => e.key,
    );
    for (const gone of ["ctrl-y", "ctrl-d", "ctrl-r", "ctrl-g"])
      expect(planningKeys).not.toContain(gone);
  });

  it("names no ctrl- key in the hints of the dialog, the Composer and the top-up prompt (DIPO-491)", () => {
    const hints = FOOTER_KEYS.filter((entry) => entry.views.includes("planning")).map(
      (entry) => entry.key,
    );
    expect(hints.filter((key) => key.startsWith("ctrl-"))).toEqual([]);
    expect(
      FOOTER_KEYS.filter((entry) => /^(dialog|composer)/.test(entry.id)).map((entry) => entry.key),
    ).toEqual(expect.arrayContaining(["⏎", "esc"]));
  });

  it("gives the question dialog its keys over the input's, with sending (DIPO-455)", () => {
    const session = { ...ctx.planning, session: true, cards: true };
    const choosing = { ...session, dialog: { typing: false, submit: false } };
    expect(texts("planning", { ...ctx, planning: choosing })).toEqual([
      "⏎ pick",
      "↑↓ option",
      "←→ question",
      "esc write a message instead",
    ]);
    const submit = { ...session, sending: true, dialog: { typing: false, submit: true } };
    expect(texts("planning", { ...ctx, planning: submit })).toContain("⏎ send the answers");
    expect(texts("planning", { ...ctx, planning: submit }).at(-1)).toBe("sending");
    const typing = { ...session, dialog: { typing: true, submit: false } };
    expect(texts("planning", { ...ctx, planning: typing })).toEqual([
      "⏎ take the answer",
      "esc back to the options",
    ]);
  });

  it("gives the retro room period, table, stories and discuss, as 06-retro.txt does (DIPO-531)", () => {
    expect(texts("retro")).toEqual([
      "←→ period",
      "tab tier · type",
      "⏎ stories behind a row",
      "d discuss in a plan",
      ": commands",
      "? keys",
    ]);
  });

  it("gives the list of the stories behind a retro row move, open, discuss and back (DIPO-531)", () => {
    expect(texts("retroList")).toEqual([
      "d discuss in a plan",
      "↑↓ move",
      "⏎ open the story",
      "esc back",
      "q q quit",
    ]);
  });

  it("fits the width by dropping the lowest priority and keeps quit", () => {
    const hints = footerHints("queue", ctx);
    const fitted = footerLine(fitHints(hints, 30), 30);
    expect(fitted.length).toBeLessThanOrEqual(30);
    expect(fitted).toContain("q q quit");
    expect(footerLine(fitHints(hints, 10), 10)).toBe("  q q quit");
  });
});

describe("the key table of DIPO-479", () => {
  const keymap = JSON.parse(
    readFileSync(new URL("../../../docs/design/tui-v2/keymap.json", import.meta.url), "utf8"),
  ) as { global: { id: string; key: string }[]; actions: { id: string; key: string }[] };
  const entries = new Map(
    [...keymap.global, ...keymap.actions].map((entry) => [entry.id, entry.key]),
  );

  it("reads the footer's keys from the registry: 5 plan, r run, d discuss, Enter send, /end", () => {
    expect(texts("desk", { ...ctx, planningOpen: true })).toContain("5 plan");
    expect(texts("queue")).toContain("r run");
    expect(texts("retro")).toContain("d discuss in a plan");
    const session = { ...ctx.planning, session: true };
    expect(texts("planning", { ...ctx, planning: session })).toEqual([
      "⏎ send",
      "shift-⏎ new line",
      "/end end session",
      "tab stories",
      "esc back",
    ]);
    expect(NAV_KEYS.find((nav) => nav.id === "planning")?.key).toBe("5");
  });

  it("has no Ready step key: the end question and the list are its only keys (DIPO-497)", () => {
    const ids = FOOTER_KEYS.map((key) => key.id);
    for (const id of ["readyYes", "readyNone", "readyTick", "readyMove", "readyKeep"]) {
      expect(ids).not.toContain(id);
    }
  });

  it("is held by keymap.json", () => {
    expect(entries.get("plan")).toBe("5");
    expect(entries.get("runNow")).toBe("r");
    expect(entries.get("markReady")).toBe("space");
    expect(entries.get("queueReady")).toBe("Y");
    expect(entries.get("queueView")).toBe("←→");
    expect(entries.get("milestoneFold")).toBe("⏎");
    expect(entries.get("discussPlan")).toBe("d");
    expect(entries.get("planSend")).toBe("⏎");
    expect(entries.get("planNewLine")).toBe("shift-⏎");
    expect(entries.get("planEnd")).toBe("/end");
  });
});
