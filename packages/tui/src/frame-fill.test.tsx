// The Frame fills the terminal (DIPO-530): on a 40-row terminal the keys sit on row 40 in every
// room and level, however short the body is.

import { afterEach, describe, expect, it } from "bun:test";

import { DeskItem } from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const ROWS = 40;

async function open() {
  const view = await mount({
    columns: 120,
    rows: ROWS,
    snapshots: new Map([[OFFICES.dipsaus, goldenSnapshots.get(OFFICES.dipsaus)!]]),
  });
  mounted.push(view.ui);
  view.session.desk = [
    DeskItem.parse({
      kind: "PARKED",
      story: "DIPO-26",
      key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C26",
      reason: "ambiguous-spec",
      detail: "May the compose file start the database?",
      since: "2026-10-14T09:00:00.000Z",
      blocks: [],
      actions: [],
    }),
  ];
  await view.ui.waitFor("daemon live");
  return view.ui;
}

/** The frame's rows: the keys must be the last one, and the frame as tall as the terminal. */
function expectKeysOnLastRow(frame: string, where: string) {
  const rows = frame.split("\n");
  expect(rows.length, `${where}: rows`).toBe(ROWS);
  expect(rows.at(-1)?.trim(), `${where}: the last row`).not.toBe("");
  expect(rows.at(-2), `${where}: the rule over the keys`).toMatch(/^─+$/);
}

describe("the Frame's height", () => {
  it("puts the keys on the last row in every room and level (DIPO-530)", async () => {
    const ui = await open();
    for (const [room, text] of [
      ["1", "PARKED"],
      ["2", "RUNNING"],
      ["3", "CAN START NOW"],
      ["4", "Retro"],
    ] as const) {
      await ui.press(room);
      await ui.waitFor(text);
      expectKeysOnLastRow(ui.frame(), `room ${room}`);
    }
    // The Run, from the Floor.
    await ui.press("2");
    await ui.waitFor("RUNNING");
    await ui.press("enter");
    await ui.waitFor("following");
    expectKeysOnLastRow(ui.frame(), "the Run");
    await ui.press("escape");
    // The story reader, from the Desk.
    await ui.press("1");
    await ui.waitFor("PARKED");
    await ui.press("enter");
    await ui.waitFor("Reviews");
    expectKeysOnLastRow(ui.frame(), "the story reader");
  });
});
