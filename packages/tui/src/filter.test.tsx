// The `/` filter (keymap.json, DIPO-530): it narrows the Floor to the rows that match, `n` and `N`
// step between them while it is open, `esc` clears it, and `g G` jump to the first and last row.

import { afterEach, describe, expect, it } from "bun:test";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { mount } from "../test/support/setup";
import { matches, stepWrapped, typeFilter } from "./filter";
import { NO_KEY } from "./input";

const mounted: { unmount(): Promise<void> }[] = [];

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

async function openFloor() {
  const view = await mount({
    columns: 120,
    rows: 40,
    snapshots: new Map([[OFFICES.dipsaus, goldenSnapshots.get(OFFICES.dipsaus)!]]),
  });
  mounted.push(view.ui);
  await view.ui.waitFor("daemon live");
  return view.ui;
}

const selected = (frame: string) => frame.split("\n").find((line) => line.startsWith("▌")) ?? "";

/** Waits until the selected row names `story`: a key's render may land after the press returns. */
async function expectSelected(ui: { frame(): string }, story: string) {
  const limit = performance.now() + 2_000;
  while (!selected(ui.frame()).includes(story) && performance.now() < limit) await Bun.sleep(10);
  expect(selected(ui.frame())).toContain(story);
}

describe("the filter's pieces", () => {
  it("matches a case-insensitive substring of any field, and everything when empty", () => {
    expect(matches("RETRY", "DIPO-24", "Add verify retry")).toBe(true);
    expect(matches("nope", "DIPO-24", "Add verify retry")).toBe(false);
    expect(matches("", "DIPO-24")).toBe(true);
  });

  it("types, deletes, keeps on Enter and closes on Esc", () => {
    const open = { text: "", editing: true };
    const typed = typeFilter(open, "r", NO_KEY);
    expect(typed).toEqual({ text: "r", editing: true });
    expect(typeFilter(typed!, "", { ...NO_KEY, backspace: true })).toEqual(open);
    expect(typeFilter(typed!, "", { ...NO_KEY, return: true })).toEqual({
      text: "r",
      editing: false,
    });
    expect(typeFilter(open, "", { ...NO_KEY, return: true })).toBeNull();
    expect(typeFilter(typed!, "", { ...NO_KEY, escape: true })).toBeNull();
  });

  it("wraps round the ends of a list", () => {
    expect(stepWrapped(1, 1, 2)).toBe(0);
    expect(stepWrapped(0, -1, 2)).toBe(1);
    expect(stepWrapped(0, 1, 0)).toBe(0);
  });
});

describe("the Floor's filter", () => {
  it("/ filters the list and n N move between the matches (DIPO-530)", async () => {
    const ui = await openFloor();
    expect(ui.frame()).toContain("DIPO-19");
    await ui.press("/");
    await ui.waitFor("/ ▍");
    for (const char of "DIPO-2") await ui.press(char);
    await ui.waitFor("/ DIPO-2▍");
    await ui.press("enter");
    const frame = await ui.waitFor("n N next, previous");
    expect(frame).toContain("DIPO-21");
    expect(frame).toContain("DIPO-24");
    expect(frame).not.toContain("DIPO-19");
    await expectSelected(ui, "DIPO-21");
    await ui.press("n");
    await expectSelected(ui, "DIPO-24");
    await ui.press("n");
    await expectSelected(ui, "DIPO-21");
    await ui.press("N");
    await expectSelected(ui, "DIPO-24");
    await ui.press("escape");
    await ui.waitFor("DIPO-19");
    expect(ui.frame()).not.toContain("n N next");
  });

  it("n does nothing while no filter is open", async () => {
    const ui = await openFloor();
    await ui.press("n");
    await expectSelected(ui, "DIPO-21");
  });

  it("G jumps to the last row and g to the first", async () => {
    const ui = await openFloor();
    await ui.press("G");
    await expectSelected(ui, "DIPO-19");
    await ui.press("g");
    await expectSelected(ui, "DIPO-21");
  });
});
