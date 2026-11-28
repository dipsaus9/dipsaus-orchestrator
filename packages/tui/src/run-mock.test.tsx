// The Run and the story reader held to their mocks (DIPO-530): `03-run.txt` and
// `04-story-reader.txt` cell for cell, from a DIPO-447 that is merging.

import { afterEach, describe, it } from "bun:test";

import type {
  OfficeSnapshot,
  OutputMarker,
  StoryView,
  WorkView,
} from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];
const RUN_47 = "run_01J9ZK5Q8W3V4X6Y7Z8AHQXTSVN67";
const TITLE = "Run a planning session with Claude in a read-only box that I talk to turn by turn";

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

/** The stored worker output of the mock: the review's lines, then the merge's, and the marker flags. */
function mockOutput(): { text: string; markers: OutputMarker[] } {
  const markers: OutputMarker[] = [];
  let text = "";
  const add = (line: string) => {
    text += `${line}\n`;
  };
  const mark = (value: string, at: string) => {
    const line = `[dipo] 2026-10-14T${at}:00.000Z phase ${value}\n`;
    markers.push({
      from: Buffer.byteLength(text),
      to: Buffer.byteLength(text) + Buffer.byteLength(line),
      kind: "phase",
      value,
      at: `2026-10-14T${at}:00.000Z`,
    });
    text += line;
  };
  mark("review", "10:39");
  add("[tool] read engine/src/workers/claude-cli/tools.ts");
  add("[tool] read engine/test/workers/planning-tools.test.ts");
  add("[tool] read engine/src/workers/claude-cli/box-plan.ts");
  add("[tool] grep box/workers.ts planning|Planning");
  for (let i = 0; i < 4; i++) add("[thinking] 0.3s ~250 tokens");
  add("[tool] read engine/test/run/planning-session.ci.test.ts");
  add("[tool] grep docs/decisions [Pp]lanning");
  add("[tool] grep engine/src/ingest maxMinutes|PLANNER_ROLE");
  add(
    "Tool sets, the read-only box, the bypass tests and the ADR text all check out so far. Next I'm looking at the model proxy's cap handling.",
  );
  add("[tool] grep records/proxied-usage.ts PLANNER|planning");
  add("[tool] grep box/review-box.ts PLANNING|planning");
  add("verdict approved · 10/10 criteria met · 1 advisory");
  mark("merge", "10:40");
  add("[tool] bash git merge --ff-only dipo/447");
  add("[thinking] 1.1s");
  return { text, markers };
}

/** DIPO-447 merging: ten of ten criteria, review round 1, 28% of the budget. */
function merging(): { snapshot: OfficeSnapshot; work: WorkView } {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const first = base.work[0]!;
  const usage = first.usage;
  const work = {
    ...first,
    phase: "merge",
    startedAt: "2026-10-14T10:06:00.000Z",
    health: "busy",
    progress: { criteriaMet: 10, criteriaTotal: 10, loop: 1, loopCap: 8, reviewRound: 1 },
    usage: {
      ...usage,
      run: {
        ...usage.run,
        inputTokens: 474,
        outputTokens: 152_000,
        cacheCreateTokens: 491_000,
        cacheReadTokens: 58_900_000,
        turns: 255,
        elapsedMs: 36 * 60_000,
      },
      budgetShare: 0.28,
      budget: { ...usage.budget, limit: 2_000_000 },
    },
    work: {
      ...first.work,
      story: "DIPO-447",
      key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D47",
      run: RUN_47,
      model: "opus-5.5",
    },
  } as WorkView;
  const story = {
    key: work.work.key,
    story: work.work.story,
    provisional: false,
    title: TITLE,
    lifecycle: "In Progress",
    tier: "M",
    column: "running",
    work: work.work,
  } as StoryView;
  return { snapshot: { ...base, work: [work], stories: [story] }, work };
}

describe("the Run", () => {
  it("matches the ux-spec's S3 (DIPO-530)", async () => {
    const { snapshot } = merging();
    const view = await mount({
      columns: 113,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, snapshot]]),
      now: "2026-10-14T10:42:00.000Z",
      outputTailBytes: 100_000,
    });
    mounted.push(view.ui);
    const { text, markers } = mockOutput();
    view.session.output.set(`${RUN_47}:worker`, text);
    view.session.markers.set(`${RUN_47}:worker`, markers);
    await view.ui.waitFor("DIPO-447");
    await view.ui.press("enter");
    await view.ui.waitFor("following");
    expectScreen(view.ui, "03-run.txt", "S3 Run");
  });
});
