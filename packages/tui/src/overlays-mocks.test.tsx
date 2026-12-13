// The overlays of the Desk held to their mocks cell for cell (DIPO-540): the keys overlay
// (13-keys-overlay.txt), and the palette, the test overlay and the Desk's proposals as they are
// held to 09-palette.txt, 10-test-overlay.txt and 14-desk-proposals.txt. Times are UTC, as the test
// clock runs.

import { afterEach, describe, it } from "bun:test";

import { DeskItem } from "@dipsaus-orchestrator/contract";

import { OFFICES } from "../test/support/fake-session";
import { BATCH_MS } from "./batch";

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

/** The open test of DIPO-446, as `test.started` carries it: the steps and the box's shell line. */
const testStarted = {
  cursor: { stream: `office:${OFFICES.dipsaus}`, epoch: "e2", seq: 20 },
  at: "2026-10-14T10:05:00.000Z",
  type: "test.started",
  data: {
    test: "tst_01J9ZK5Q8W3V4X6Y7Z8A9B0T46",
    story: "DIPO-446",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D00",
    checkout: "test-446",
    head: "5cdb387",
    steps: [
      {
        check: "Start a planning session from the TUI",
        expect: "the planning view opens with kind and goal",
      },
      {
        check: "Send a two-line message",
        expect: "both lines arrive, the answer streams with spend",
      },
      {
        check: "Close the TUI, reopen it, ask a third question",
        expect: "the session continues where it stopped",
      },
    ],
    url: "http://localhost:4321",
    shell: "dipo test shell DIPO-446",
    startedAt: "2026-10-14T10:03:00.000Z",
  },
} as never;

describe("10-test-overlay.txt: the test overlay over the Desk", () => {
  it("t on a MERGE item with the test open, two steps ticked", async () => {
    const view = await mount({ columns: 112, rows: 23, now: NOW });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    view.session.desk = [merge];
    await view.ui.press("1");
    await view.ui.waitFor("DIPO-446");
    view.session.active(`office:${OFFICES.dipsaus}`)?.options.onEvent(testStarted);
    await Bun.sleep(BATCH_MS + 50);
    await view.ui.press("t");
    await view.ui.waitFor("test DIPO-446");
    await view.ui.press(" ");
    await view.ui.waitFor("✓ 1 Start");
    await view.ui.press("down");
    await view.ui.press(" ");
    await view.ui.waitFor("✓ 2 Send");
    await view.ui.press("down");
    await view.ui.waitFor("▌ ○ 3 Close");
    expectScreen(view.ui, "10-test-overlay.txt", "S1d Test overlay");
  });
});

describe("09-palette.txt: the command palette over the Floor", () => {
  it(": with the query pa on a run", async () => {
    const view = await mount({ columns: 112, rows: 22, now: NOW });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("2");
    await view.ui.waitFor("RUNNING");
    await view.ui.press(":");
    await view.ui.press("p");
    await view.ui.press("a");
    await view.ui.waitFor("pa▍");
    expectScreen(view.ui, "09-palette.txt", "S5 Command palette");
  });
});

/** A proposed story of the Desk, filed from `story` `minutes` ago, as the engine sends it. */
const idea = (id: string, title: string, minutes: number, story: string) =>
  DeskItem.parse({
    kind: "PROPOSED STORY",
    story,
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D00",
    idea: {
      id,
      origin: "proposal",
      title,
      run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0C01",
      story: {
        found: "The planning session has no CLI verbs.",
        evidence: [{ file: "packages/cli/src/index.ts", line: 12, quote: "plan" }],
        sourceStory: story,
        storyLine: "As maintainer I want CLI verbs for planning so that I can plan from a script.",
        proposed: "Add them.",
        why: "It grew.",
        serves: "m-3",
      },
    },
    detail: `"${title}" · milestone m-3`,
    since: new Date(Date.parse(NOW) - minutes * 60_000).toISOString(),
    blocks: [],
    actions: [
      { command: "idea.accept", cli: `dipo idea accept ${id}` },
      { command: "idea.dismiss", cli: `dipo idea dismiss ${id}` },
    ],
  });

describe("14-desk-proposals.txt: the Desk with its proposals", () => {
  it("SETUP, PROPOSALS and the proposed story's preview", async () => {
    const view = await mount({ columns: 112, rows: 30, now: NOW });
    mounted.push(view.ui);
    view.session.desk = [
      DeskItem.parse({
        kind: "PROFILE",
        key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D00",
        detail: "dev profile unresolved",
        stops: "the test command refuses",
        since: new Date(Date.parse(NOW) - 60 * 60_000).toISOString(),
        blocks: [],
        actions: [],
      }),
      idea("ab".repeat(32), "CLI verbs for the planning session", 7, "DIPO-447"),
      idea("cd".repeat(32), "Show open session in snapshot", 3, "DIPO-447"),
      idea("ef".repeat(32), "Claude Code minimum from flags", 34, "DIPO-444"),
    ] as never;
    await view.ui.waitFor("daemon live");
    await view.ui.press("1");
    await view.ui.waitFor("CLI verbs");
    await view.ui.press("down");
    await view.ui.waitFor("▌ ◆ CLI verbs");
    expectScreen(view.ui, "14-desk-proposals.txt", "S1 Desk: what needs you");
  });
});
