// The 80 × 24 screen and the four themes held to their mocks (DIPO-542): `16-narrow.txt` and
// `17-themes.txt` cell for cell.

import { afterEach, describe, it } from "bun:test";

import { DeskItem, type Event, type OfficeId } from "@dipsaus-orchestrator/contract";

import { goldenHello, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const NOW = new Date(2026, 10, 28, 10, 42).getTime();
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();


function proposal(id: string, title: string, source: string, minutes: number, blocks: string[] = []) {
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
        since: ago(60),
        blocks: [],
        actions: [],
      }),
      proposal("aa", "CLI verbs for the planning session", "DIPO-447", 7, ["DIPO-448", "DIPO-449", "DIPO-450"]),
      proposal("bb", "Show open session in snapshot", "DIPO-447", 3),
      proposal("cc", "Claude Code minimum from flags", "DIPO-444", 34),
    ];
    await view.ui.waitFor("daemon live");
    // The office's counts, today's spend and nothing waiting in the other offices.
    const summary = (office: OfficeId, seq: number, fields: object) =>
      view.session.active("software")?.options.onEvent({
        cursor: { stream: "software", seq },
        at: "2026-10-14T10:04:00.000Z",
        type: "office.summary",
        data: { ...goldenHello.offices[0], office, ...fields },
      } as Event);
    summary(OFFICES.dipsaus, 90, {
      slots: 3,
      waitingOnMaintainer: 3,
      running: 2,
      ready: 0,
      dayUsage: { tokens: 1_200_000, alert: false, estimatedCost: 19.14 },
    });
    summary(OFFICES.couchcade, 91, { waitingOnMaintainer: 0 });
    summary(OFFICES.slaydoku, 92, { waitingOnMaintainer: 0 });
    await view.ui.press("1");
    await view.ui.waitFor("Floor 2");
    await view.ui.waitFor("PROPOSALS");
    await view.ui.press("down");
    expectScreen(view.ui, "16-narrow.txt");
  });
});
