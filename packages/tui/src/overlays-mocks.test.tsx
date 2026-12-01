// The overlays of the Desk held to their mocks cell for cell (DIPO-540): the keys overlay
// (13-keys-overlay.txt), and the palette, the test overlay and the Desk's proposals as they are
// held to 09-palette.txt, 10-test-overlay.txt and 14-desk-proposals.txt. Times are UTC, as the test
// clock runs.

import { afterEach, describe, it } from "bun:test";

import { DeskItem } from "@dipsaus-orchestrator/contract";

import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];
const NOW = "2026-10-14T10:42:00.000Z";

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

/** The MERGE item of DIPO-446, the one the keys overlay and the test overlay are drawn over. */
const merge = DeskItem.parse({
  kind: "MERGE",
  story: "DIPO-446",
  key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D00",
  detail: "PR ready to merge",
  since: "2026-10-14T10:38:00.000Z",
  blocks: [],
  actions: [
    { command: "gate.approve", cli: "dipo approve DIPO-446" },
    { command: "gate.reject", cli: "dipo reject DIPO-446" },
    { command: "test.start", cli: "dipo test start DIPO-446" },
    { command: "story.park", cli: "dipo park DIPO-446" },
    { command: "story.drop", cli: "dipo drop DIPO-446" },
    { command: "work.discard", cli: "dipo discard DIPO-446" },
  ],
});

describe("13-keys-overlay.txt: the keys overlay over the Desk", () => {
  it("? on a MERGE item", async () => {
    const view = await mount({ columns: 112, rows: 24, now: NOW });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    view.session.desk = [merge];
    await view.ui.press("1");
    await view.ui.waitFor("DIPO-446");
    await view.ui.press("?");
    await view.ui.waitFor("on a MERGE item");
    expectScreen(view.ui, "13-keys-overlay.txt", "S9 Keys overlay");
  });
});
