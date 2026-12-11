// The footer's hints come from the key registry (DIPO-457, DIPO-458): by view, with `when`, as
// `key label` with the verbs left and the global keys right, fitted to the width with `q q quit`
// kept; offline only the reading keys stay, then `actions off while offline`.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { fitHints, footerLine } from "./footer";
import {
  ASK_FIRST,
  FOOTER_KEYS,
  footerHints,
  type FooterContext,
  type FooterView,
  GLOBAL_KEYS,
  hintText,
  KEY_TABLE,
  MOVE_KEYS,
  NAV_KEYS,
} from "./keys";

const ctx: FooterContext = {
  offline: false,
  office: true,
  hasRow: true,
  planningOpen: false,
  chat: null,
  narrow: false,
  planning: {
    session: false,
    sending: false,
    ending: null,
    asking: false,
    answering: false,
    editing: null,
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
    expect(texts("desk")).toEqual(["↑↓ move", "⏎ open story", ": commands", "? keys"]);
    // Below 100 columns ⏎ reads the focused item in full (DIPO-459).
    expect(texts("desk", { ...ctx, narrow: true })).toContain("⏎ read");
    expect(texts("desk", { ...ctx, hasRow: false })).toEqual([": commands", "? keys"]);
    expect(line("queue", 100)).toMatch(
      /^↑↓ move   ⏎ story   ←→ view   r run now   space mark   \. show done   c copy id +: commands   \? keys/,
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
    // Online the rooms' footers leave quit and Offices to the keys overlay (the mocks').
    expect(keys("desk")).not.toContain("q q");
    expect(keys("desk")).not.toContain("O");
  });

  it("follows keymap.json changedFromToday: r run now, p park, X drop, y and n on a test", () => {
    expect(keys("queue")).toContain("r");
    expect(keys("queue")).not.toContain("u");
    expect(keys("desk")).not.toContain("o");
    expect(keys("checklist")).toEqual(["↑↓", "space", "y", "n", "esc", "q q"]);
    // `z` still expands the stream, but the Run's mock leaves it out of the footer.
    expect(keys("detail")).not.toContain("z");
    for (const view of ["detail"] as const) expect(keys(view)).toContain("c");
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
          planning: { ...ctx.planning, session: planning, asking: planning },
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
    expect(texts("planning")).toContain("⏎ send");
    expect(texts("planning")).not.toContain("/end close thread");
    expect(texts("planning", { ...ctx, planning: { ...ctx.planning, session: true } })).toContain(
      "/end close thread",
    );
    expect(texts("planning", { ...ctx, planning: { ...ctx.planning, ending: "ask" } })).toEqual([
      "y end the session",
      "any other key keep it",
    ]);
  });

  it("offers the numbered choices while a card or a proposal asks, in the place of the input's keys (DIPO-546)", () => {
    const asking = { ...ctx.planning, session: true, asking: true };
    const choices = ["1-3 choose", "↑↓ move", "⏎ confirm", "esc no"];
    expect(texts("planning", { ...ctx, planning: asking })).toEqual([
      "PgUp PgDn scroll",
      ...choices,
    ]);
    expect(texts("dock", { ...ctx, planning: asking })).toEqual(expect.arrayContaining(choices));
    expect(texts("dock", { ...ctx, planning: asking })).not.toContain("⏎ send");
  });

  it("offers Esc to stop an answer in progress, and Up for the earlier messages (DIPO-546)", () => {
    const working = { ...ctx.planning, session: true, answering: true };
    expect(texts("planning", { ...ctx, planning: working })).toContain("esc stop");
    expect(texts("planning", { ...ctx, planning: working })).toContain("↑ earlier messages");
    expect(texts("planning")).not.toContain("esc stop");
    // In the dock Esc gives the keys back while nothing runs.
    expect(texts("dock")).toContain("esc back");
    expect(texts("dock", { ...ctx, planning: working })).not.toContain("esc back");
    expect(texts("planning")).not.toContain("esc back");
  });

  it("reads the history, the edit and the end keys of the planning view (DIPO-487, DIPO-497)", () => {
    const session = { ...ctx.planning, session: true };
    expect(texts("planning", { ...ctx, planning: session })).toEqual([
      "⏎ send",
      "shift-⏎ new line",
      "PgUp PgDn scroll",
      "/end close thread",
      "↑ earlier messages",
      "tab stories",
    ]);
    expect(texts("planning", { ...ctx, planning: { ...session, editing: 2 } })).toEqual([
      "⏎ save proposal 2",
      "shift-⏎ new line",
      "PgUp PgDn scroll",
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
      "v tier · type",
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

  it("fits the width by dropping the lowest priority and keeps ? keys", () => {
    const hints = footerHints("queue", ctx);
    const fitted = footerLine(fitHints(hints, 30), 30);
    expect(fitted.length).toBeLessThanOrEqual(30);
    expect(fitted).toContain("? keys");
    expect(footerLine(fitHints(hints, 10), 10)).toBe("    ? keys");
  });
});

describe("the key table of DIPO-479", () => {
  const keymap = JSON.parse(
    readFileSync(new URL("../../../docs/design/tui-v2/keymap.json", import.meta.url), "utf8"),
  ) as { global: { id: string; key: string }[]; actions: { id: string; key: string }[] };
  const entries = new Map(
    [...keymap.global, ...keymap.actions].map((entry) => [entry.id, entry.key]),
  );

  it("reads the footer's keys from the registry: r run now, d discuss, Enter send, /end", () => {
    expect(texts("queue")).toContain("r run now");
    expect(texts("retro")).toContain("d discuss in a plan");
    const session = { ...ctx.planning, session: true };
    expect(texts("planning", { ...ctx, planning: session })).toEqual([
      "⏎ send",
      "shift-⏎ new line",
      "PgUp PgDn scroll",
      "/end close thread",
      "↑ earlier messages",
      "tab stories",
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
    // The chat's keys of DIPO-546: the ask's numbered choices, Esc, Up and the leave keys.
    expect(entries.get("chatPick")).toBe("1-3");
    expect(FOOTER_KEYS.find((key) => key.id === "askPick")?.key).toBe("1-3");
    expect(entries.get("chatInterrupt")).toBe("esc");
    expect(entries.get("chatClear")).toBe("esc esc");
    expect(entries.get("chatHistory")).toBe("↑");
    expect(entries.get("chatShortcuts")).toBe("?");
    expect(entries.get("chatLeave")).toBe("1-4 6");
  });
});

describe("the chat keys of keymap.json (DIPO-526)", () => {
  const additions = JSON.parse(
    readFileSync(
      new URL("../../../docs/design/chat-and-activity/keymap-additions.json", import.meta.url),
      "utf8",
    ),
  ) as Record<"global" | "actions", { id: string; key: string; label: string }[]>;
  const keymap = JSON.parse(
    readFileSync(new URL("../../../docs/design/tui-v2/keymap.json", import.meta.url), "utf8"),
  ) as Record<"global" | "actions", { id: string; key: string; label: string }[]>;

  it("holds every entry of keymap-additions.json, as it is", () => {
    for (const section of ["global", "actions"] as const) {
      for (const entry of additions[section]) {
        const held = keymap[section].filter((candidate) => candidate.id === entry.id);
        expect(held.length, `${section} ${entry.id}`).toBeGreaterThan(0);
        expect(held.some((candidate) => candidate.key === entry.key)).toBe(true);
      }
    }
  });

  it("offers the chat keys in the footer of the rooms and of the chat", () => {
    const chat = { placement: "strip", shown: true, room: "Queue" } as const;
    expect(texts("queue", { ...ctx, chat })).toContain("tab ask");
    expect(texts("queue", { ...ctx, chat: { ...chat, placement: "panel" } })).toContain(
      "\\ hide chat",
    );
    expect(texts("queue", { ...ctx, chat: { ...chat, shown: false } })).toContain("\\ show chat");
    expect(texts("dock", { ...ctx, chat })).toContain("⏎ send");
  });
});

describe("no key is the backtick (DIPO-563)", () => {
  const keymap = JSON.parse(
    readFileSync(new URL("../../../docs/design/tui-v2/keymap.json", import.meta.url), "utf8"),
  ) as Record<"global" | "actions", { id: string; key: string }[]>;
  const additions = JSON.parse(
    readFileSync(
      new URL("../../../docs/design/chat-and-activity/keymap-additions.json", import.meta.url),
      "utf8",
    ),
  ) as Record<"global" | "actions", { id: string; key: string }[]>;

  it("binds none in keymap.json, its additions or the registries", () => {
    for (const file of [keymap, additions]) {
      for (const entry of [...file.global, ...file.actions]) {
        expect(String(entry.key).includes("`"), entry.id).toBe(false);
      }
    }
    for (const entry of [...KEY_TABLE, ...FOOTER_KEYS, ...NAV_KEYS, ...MOVE_KEYS, ...GLOBAL_KEYS]) {
      expect(String(entry.key).includes("`"), String(entry.key)).toBe(false);
    }
    expect(ASK_FIRST.key).toBe("tab");
  });

  it("holds the registry ids of the chat keys in keymap.json", () => {
    const ids = new Set(keymap.global.concat(keymap.actions).map((entry) => entry.id));
    for (const id of [
      "chat",
      "chatLeave",
      "askFirst",
      "tierType",
      "dockToRoom",
      "chatFullScreen",
    ]) {
      expect(ids.has(id), id).toBe(true);
    }
    const keyOf = (id: string) =>
      keymap.global.concat(keymap.actions).find((e) => e.id === id)?.key;
    expect(keyOf("chat")).toBe("tab");
    expect(keyOf("tierType")).toBe("v");
    expect(keyOf("chatFullScreen")).toBe("shift-tab");
    expect(FOOTER_KEYS.find((entry) => entry.id === "chatFullScreen")?.key).toBe("shift-tab");
    expect(FOOTER_KEYS.find((entry) => entry.id === "retroTable")?.key).toBe("v");
  });
});

describe("the retro room's watch list keys (DIPO-602)", () => {
  it("offers w only while the room has watch items, and gives the focused item seen, drop and file", () => {
    expect(texts("retro")).not.toContain("w watch list");
    expect(texts("retro", { ...ctx, watchItems: true })).toContain("w watch list");
    expect(texts("retroWatch")).toEqual([
      "↑↓ move",
      "s seen again",
      "x drop",
      "f file as a story",
      "esc back",
      "q q quit",
    ]);
  });
});
