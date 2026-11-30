// The retro room (DIPO-453, DIPO-531): `4` opens it from home, it draws the numbers the engine
// counted per period (`office.retro`), held to `06-retro.txt` cell for cell; ←→ switches the
// period, tab the table, ⏎ lists the stories behind a row and opens one in the reader. The TUI
// counts nothing itself.

import { afterEach, describe, expect, it } from "bun:test";

import { StoryId, StoryKey } from "@dipsaus-orchestrator/contract";

import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";
import type { RetroResult } from "./retro";

const mounted: { unmount(): Promise<void> }[] = [];

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const key = (n: string) => `sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C${n}`;
const BEHIND_L = [
  ["DIPO-12", "12"],
  ["DIPO-19", "19"],
  ["DIPO-21", "01"],
  ["DIPO-24", "24"],
  ["DIPO-29", "29"],
].map(([story, n]) => ({ story: StoryId.parse(story), key: StoryKey.parse(key(n!)) }));

/** The 30d numbers of the mock: L is twice the median in rounds, loops and time; its cost is not flagged. */
const MONTH: RetroResult = {
  period: "30d",
  headline: {
    merged: 38,
    costMicros: 214_000_000,
    perStoryMicros: 5_630_000,
    medianReadyToMergedMinutes: 250,
  },
  byTier: [
    {
      name: "S",
      stories: 14,
      costPerStoryMicros: 1_900_000,
      rounds: 0.4,
      loops: 1.1,
      readyToMergedMinutes: 65,
      high: [],
      behind: [],
    },
    {
      name: "M",
      stories: 19,
      costPerStoryMicros: 5_800_000,
      rounds: 1.2,
      loops: 2.3,
      readyToMergedMinutes: 280,
      high: [],
      behind: [],
    },
    {
      name: "L",
      stories: 5,
      costPerStoryMicros: 15_700_000,
      rounds: 2.8,
      loops: 5,
      readyToMergedMinutes: 680,
      high: ["rounds", "loops", "readyToMerged"],
      behind: BEHIND_L,
    },
  ],
  byType: [
    {
      name: "bug",
      stories: 12,
      costPerStoryMicros: 3_000_000,
      rounds: 0.5,
      loops: 1,
      readyToMergedMinutes: 90,
      high: [],
      behind: [],
    },
    {
      name: "feature",
      stories: 26,
      costPerStoryMicros: 6_400_000,
      rounds: 1.4,
      loops: 3,
      readyToMergedMinutes: 300,
      high: [],
      behind: [],
    },
  ],
  parks: [
    { reason: "budget-exceeded", count: 6 },
    { reason: "ambiguous-spec", count: 4 },
    { reason: "verify-failing", count: 3 },
    { reason: "review-blocked", count: 1 },
  ],
  parkRest: { reasons: 4, stories: 1 },
  unknownBefore: 452,
  origins: { planned: 21, proposal: 9, finding: 5, quick: 2, aside: 0, unknown: 1 },
  lines: ["Period: the last 30d", "38 merged, $214.00 spent"],
};

const WEEK: RetroResult = {
  ...MONTH,
  period: "7d",
  headline: { ...MONTH.headline, merged: 9 },
  lines: ["Period: the last 7d", "9 merged"],
};

const ALL: RetroResult = {
  ...MONTH,
  period: "all",
  headline: { ...MONTH.headline, merged: 120 },
  lines: ["Period: all time", "120 merged"],
};

/** The fake session answers each period with its own numbers. */
const BY_PERIOD = (args: { period?: string }) =>
  args.period === "7d" ? WEEK : args.period === "all" ? ALL : MONTH;

async function open() {
  const view = await mount({ columns: 113, rows: 30 });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  view.session.retro = BY_PERIOD;
  await view.ui.press("4");
  await view.ui.waitFor("WHY STORIES PARKED");
  return view;
}

describe("the retro room", () => {
  it("matches the ux-spec's S2c for the 30d period, the L row in focus", async () => {
    const { ui } = await open();
    await ui.press("down");
    await ui.press("down");
    expectScreen(ui, "06-retro.txt");
  });

  it("reads the numbers of the period it opens on, 30d, from the engine", async () => {
    const { session } = await open();
    const read = session.reads.find((entry) => entry.name === "office.retro");
    expect(read?.args).toMatchObject({ period: "30d" });
  });

  it("shows the engine's error when the numbers cannot be read, and Esc goes home", async () => {
    const view = await mount({ columns: 113, rows: 30 });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("4");
    await view.ui.waitFor("capability.missing: none");
    await view.ui.press("escape");
    await view.ui.waitFor(": commands");
  });
});

describe("a value twice the median", () => {
  it("is in err on the L row and on no row below it", async () => {
    const { ui } = await open();
    const { frameCells } = await import("../test/support/mock-screens");
    const screen = frameCells(ui.rawFrame(), 112, 30);
    const roleAt = (row: number, text: string) => {
      const line = screen.cells[row - 1]!;
      const at = line
        .map((cell) => cell.ch)
        .join("")
        .indexOf(text);
      return line[at]!.role;
    };
    // Rows 8 to 10 are S, M and L; the cost cell ($15.70) is never flagged.
    expect(roleAt(10, "2.8")).toBe("err");
    expect(roleAt(10, "5.0")).toBe("err");
    expect(roleAt(10, "11h 20m")).toBe("err");
    expect(roleAt(10, "$15.70")).toBe("fg");
    expect(roleAt(9, "1.2")).toBe("fg");
    expect(roleAt(9, "2.3")).toBe("fg");
    expect(roleAt(9, "4h 40m")).toBe("fg");
    expect(roleAt(8, "0.4")).toBe("fg");
  });
});

describe("the period", () => {
  it("sits on the rooms row, and ←→ move it over 7d, 30d and all, the numbers following", async () => {
    const { ui, session } = await open();
    const rooms = () => ui.frame().split("\n")[1]!;
    expect(rooms().trimEnd().endsWith("7d  30d  all")).toBe(true);
    expect(ui.frame()).toContain("38 merged");
    await ui.press("left");
    await ui.waitFor("9 merged");
    expect(session.reads.at(-1)?.args).toMatchObject({ period: "7d" });
    // 7d is the first: another ← stays.
    await ui.press("left");
    expect(ui.frame()).toContain("9 merged");
    await ui.press("right");
    await ui.waitFor("38 merged");
    await ui.press("right");
    await ui.waitFor("120 merged");
    expect(session.reads.at(-1)?.args).toMatchObject({ period: "all" });
    await ui.press("right");
    expect(ui.frame()).toContain("120 merged");
  });
});

describe("the table", () => {
  it("tab switches between BY TIER and BY TYPE and back", async () => {
    const { ui } = await open();
    expect(ui.frame()).toContain("BY TIER");
    await ui.press("tab");
    const frame = await ui.waitFor("BY TYPE");
    expect(frame).not.toContain("BY TIER");
    expect(frame).toContain("feature");
    expect(frame).toContain("$6.40");
    await ui.press("tab");
    await ui.waitFor("BY TIER");
    expect(ui.frame()).not.toContain("BY TYPE");
  });
});

describe("the stories behind a row", () => {
  it("lists the stories of the L row on Enter, and Enter on one opens the story reader", async () => {
    const { ui, session } = await open();
    await ui.press("down");
    await ui.press("down");
    await ui.press("enter");
    const list = await ui.waitFor("STORIES · L");
    expect(list).toContain("DIPO-12");
    expect(list).toContain("Office registry");
    expect(list).toContain("DIPO-29");
    expect(list).not.toContain("BY TIER");
    await ui.press("down");
    await ui.press("enter");
    const reader = await ui.waitFor("Criteria");
    expect(reader).toContain("DIPO-19");
    expect(reader).toContain("Review the merge slot");
    expect(session.reads.find((read) => read.name === "story.detail")?.args).toMatchObject({
      story: key("19"),
    });
  });

  it("Esc closes the list to the table with the row still focused, a row with no stories lists nothing", async () => {
    const { ui } = await open();
    await ui.press("enter");
    await Bun.sleep(50);
    expect(ui.frame()).toContain("BY TIER");
    await ui.press("down");
    await ui.press("down");
    await ui.press("enter");
    await ui.waitFor("STORIES · L");
    await ui.press("escape");
<<<<<<< 74ee78901ae3a919b9ffb7b7a0b530f6a9cc8cbf
    await ui.waitFor("1 Desk");
    expect(ui.frame()).not.toContain("Retro: counted");
=======
    await ui.waitFor("BY TIER");
>>>>>>> 5eb68d829a1dc228aa99d44ed9590f931333698d
  });
});

describe("discuss in a plan (DIPO-479)", () => {
<<<<<<< 74ee78901ae3a919b9ffb7b7a0b530f6a9cc8cbf
  it("gives the chat the keyboard on d with the retro's numbers in the input, and P does nothing", async () => {
    const { ui, session } = await open();
    session.retro = { office: "x", lines: LINES };
    await ui.press("4");
    await ui.waitFor("Tier M, type feature: 5 stories, 4 merged");
=======
  it("opens the planning view on d with the period's numbers in the input, and P does nothing", async () => {
    const { ui } = await open();
    await ui.press("left");
    await ui.waitFor("9 merged");
>>>>>>> 5eb68d829a1dc228aa99d44ed9590f931333698d
    await ui.press("P");
    await Bun.sleep(50);
    expect(ui.frame()).not.toContain("in Retro");
    await ui.press("d");
<<<<<<< 74ee78901ae3a919b9ffb7b7a0b530f6a9cc8cbf
    const frame = await ui.waitFor("in Retro");
    expect(frame).toContain("Proposed stories you dismissed: 2_");
=======
    const frame = await ui.waitFor("no open planning session");
    expect(frame).toContain("Period: the last 7d");
    expect(frame).toContain("9 merged_");
>>>>>>> 5eb68d829a1dc228aa99d44ed9590f931333698d
  });
});
