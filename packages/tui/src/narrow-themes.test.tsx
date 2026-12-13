// The 80 × 24 screen and the four themes held to their mocks (DIPO-542): `16-narrow.txt` and
// `17-themes.txt` cell for cell.

import { afterEach, describe, it } from "bun:test";

import { DeskItem, type Event, type OfficeId } from "@dipsaus-orchestrator/contract";

import { goldenHello, goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";
import type { Display } from "./options";

const mounted: { unmount(): Promise<void> }[] = [];

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const NOW = new Date(2026, 10, 28, 10, 42).getTime();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

/** The office's counts, today's spend and nothing waiting in the other offices. */
function countOffice(view: Awaited<ReturnType<typeof mount>>, waiting: number): void {
  const summary = (office: OfficeId, seq: number, fields: object) =>
    view.session.active("software")?.options.onEvent({
      cursor: { stream: "software", seq },
      at: "2026-10-14T10:04:00.000Z",
      type: "office.summary",
      data: { ...goldenHello.offices[0], office, ...fields },
    } as Event);
  summary(OFFICES.dipsaus, 90, {
    slots: 3,
    waitingOnMaintainer: waiting,
    running: 2,
    ready: 0,
    dayUsage: { tokens: 1_200_000, alert: false, estimatedCost: 19.14 },
  });
  summary(OFFICES.couchcade, 91, { waitingOnMaintainer: 0 });
  summary(OFFICES.slaydoku, 92, { waitingOnMaintainer: 0 });
}

function proposal(
  id: string,
  title: string,
  source: string,
  minutes: number,
  blocks: string[] = [],
) {
  return DeskItem.parse({
    kind: "PROPOSED STORY",
    story: source,
    idea: {
      id: id.repeat(32),
      origin: "proposal",
      title,
      story: {
        found: "f",
        evidence: [],
        sourceStory: source,
        storyLine: "As maintainer I want x so that y.",
        proposed: "p",
        why: "w",
        serves: "m-3",
      },
    },
    detail: `follow-up · ${source}`,
    since: ago(minutes),
    blocks,
    actions: [],
  });
}

describe("the narrow screen (DIPO-542)", () => {
  it("matches screens/16-narrow.txt", async () => {
    const view = await mount({ columns: 81, rows: 24, now: NOW });
    mounted.push(view.ui);
    view.session.desk = [
      DeskItem.parse({
        kind: "PROFILE",
        detail: "dev profile unresolved",
        stops: "the test command refuses",
        since: ago(60),
        blocks: [],
        actions: [],
      }),
      proposal("aa", "CLI verbs for the planning session", "DIPO-447", 7, [
        "DIPO-448",
        "DIPO-449",
        "DIPO-450",
      ]),
      proposal("bb", "Show open session in snapshot", "DIPO-447", 3),
      proposal("cc", "Claude Code minimum from flags", "DIPO-444", 34),
    ];
    await view.ui.waitFor("daemon live");
    countOffice(view, 3);
    await view.ui.press("1");
    await view.ui.waitFor("Floor 2");
    await view.ui.waitFor("PROPOSALS");
    await view.ui.press("down");
    expectScreen(view.ui, "16-narrow.txt");
  });
});

const NOW_THEMED = new Date(2026, 10, 28, 13, 44).getTime();
const key = (n: number) => `sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C${n}`;

/** DIPO-446 waiting to be merged and DIPO-447 parked on its budget, at 13:44. */
async function openThemed(display: Display) {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const stories = [
    { key: key(46), story: "DIPO-446", title: "Planning tools", column: "desk" },
    { key: key(47), story: "DIPO-447", title: "CLI verbs", column: "desk" },
  ].map((story) => ({ provisional: false, lifecycle: "In Progress", tier: "M", ...story }));
  const view = await mount({
    columns: 81,
    rows: 24,
    now: NOW_THEMED,
    display,
    snapshots: new Map([
      [OFFICES.dipsaus, { ...base, stories, work: [], gates: [], questions: [] } as never],
    ]),
  });
  mounted.push(view.ui);
  view.session.desk = [
    DeskItem.parse({
      kind: "MERGE",
      story: "DIPO-446",
      key: key(46),
      gate: "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0G46",
      pr: { number: 46, url: "https://github.com/o/r/pull/46", state: "open" },
      detail: "reviewer passed, test passed",
      since: new Date(NOW_THEMED - 8 * 60_000).toISOString(),
      blocks: [],
      actions: [
        { command: "gate.approve", cli: "dipo approve DIPO-446" },
        { command: "gate.reject", cli: "dipo reject DIPO-446" },
      ],
    }),
    DeskItem.parse({
      kind: "PARKED",
      story: "DIPO-447",
      key: key(47),
      reason: "budget-exceeded",
      detail: "budget reached",
      since: new Date(NOW_THEMED - 31 * 60_000).toISOString(),
      blocks: [],
      actions: [],
    }),
  ];
  await view.ui.waitFor("daemon live");
  countOffice(view, 2);
  await view.ui.press("1");
  await view.ui.waitFor("Floor 2");
  return view;
}

describe("the themes (DIPO-542)", () => {
  it("matches the truecolor light card of screens/17-themes.txt", async () => {
    const { ui } = await openThemed({ color: true, ascii: false, tone: "light", classical: true });
    expectScreen(ui, "17-themes.txt", "Truecolor, light", 1, 1, {
      color: true,
      ascii: false,
      tone: "light",
      classical: true,
    });
  });

  it("matches the 16 colours light card of screens/17-themes.txt", async () => {
    const { ui } = await openThemed({ color: true, ascii: false, tone: "light" });
    expectScreen(ui, "17-themes.txt", "16 colours, light", 1, 1, {
      color: true,
      ascii: false,
      tone: "light",
    });
  });

  it("matches the 16 colours dark card of screens/17-themes.txt", async () => {
    const { ui } = await openThemed({ color: true, ascii: false, tone: "dark" });
    expectScreen(ui, "17-themes.txt", "16 colours, dark");
  });

  it("matches the NO_COLOR card of screens/17-themes.txt", async () => {
    const { ui } = await openThemed({ color: false, ascii: false });
    expectScreen(ui, "17-themes.txt", "NO_COLOR", 1, 1, { color: false, ascii: false });
  });
});
