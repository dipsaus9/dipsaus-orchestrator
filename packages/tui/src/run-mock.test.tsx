// The Run and the story reader held to their mocks (DIPO-530): `03-run.txt` and
// `04-story-reader.txt` cell for cell, from a DIPO-447 that is merging.

import { afterEach, describe, it } from "bun:test";

import { StoryId, StoryKey } from "@dipsaus-orchestrator/contract";
import type {
  OfficeSnapshot,
  OutputMarker,
  RunRecord,
  StoryView,
  WorkView,
} from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";
import type { RetroResult } from "./retro";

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

const KEY_444 = "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D44";
const TITLE_444 =
  "Say “refused” in daemon status, remove code for older dipo versions, explain the Claude minimum";

const ZERO = {
  inputTokens: 0,
  outputTokens: 0,
  cacheCreateTokens: 0,
  cacheReadTokens: 0,
  turns: 0,
  elapsedMs: 0,
};

const criterion = (n: number, evidence: string) => ({ n, status: "met", evidence });

const reviewRound = (n: number, commit: string, at: string, extra: object) => ({
  gate: `gat_01J9ZK5Q8W3V4X6Y7Z8A9B0G0${n}`,
  run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0R44",
  kind: "review",
  decision: "approved",
  by: "reviewer",
  at: `2026-10-14T${at}:00.000Z`,
  review: {
    round: n,
    commit,
    codeTreeKey: "tree",
    summary: "ok",
    model: "opus-5.5",
    usage: ZERO,
    verdict: "approved",
    ...extra,
  },
});

/** The two review rounds of DIPO-444: round 1 folded, round 2 open with its advisory. */
function reviews(): unknown[] {
  const advisory = {
    severity: "advisory",
    kind: "maintainability",
    file: "db/migrations/0001-base.ts",
    line: 790,
    text: "The signal_stop column is still in the base migration (default 0, never read).",
    quote: "signal_stop integer not null default 0 check (signal_stop in (0, 1)),",
  };
  return [
    reviewRound(1, "975b20c1111111111111111111111111111111111", "10:09", {
      criteria: [criterion(1, "a"), criterion(2, "b"), criterion(3, "c")],
      findings: [advisory],
    }),
    reviewRound(2, "5cdb3871111111111111111111111111111111111", "10:19", {
      criteria: [
        criterion(
          1,
          "formatRunning in `daemon-commands.ts` prints `refused` when status.databaseUnavailable is set, with stateReason after it. The protocol state stays unchanged.",
        ),
        criterion(
          2,
          "The signalStop field, the branch in verifyHostForSignal, the daily-copy deletion (removeDailyBackups, DAILY) and the older-steps hand-off test are removed.",
        ),
        criterion(
          3,
          "`probe.ts` has one comment on MIN_CLAUDE_VERSION that says what set it and why it is not lowered; the value is unchanged.",
        ),
      ],
      findings: [advisory],
      commentUrl: "https://github.com/o/r/pull/444#issuecomment-2",
    }),
  ];
}

describe("the story reader", () => {
  it("matches the ux-spec's S4 (DIPO-530)", async () => {
    const base = goldenSnapshots.get(OFFICES.dipsaus)!;
    const story = {
      key: KEY_444,
      story: "DIPO-444",
      provisional: false,
      title: TITLE_444,
      lifecycle: "Done",
      tier: "M",
      column: "done",
    } as StoryView;
    const view = await mount({
      columns: 113,
      rows: 30,
      snapshots: new Map([[OFFICES.dipsaus, { ...base, work: [], stories: [story] }]]),
      now: "2026-10-14T10:42:00.000Z",
    });
    mounted.push(view.ui);
    view.session.verdicts.set(KEY_444, reviews());
    view.session.runs.set(KEY_444, [
      {
        run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0R44",
        agents: [],
        role: "developer",
        tier: "M",
        model: "claude-opus-5-5",
        startedAt: "2026-10-14T09:40:00.000Z",
        endedAt: "2026-10-14T10:21:00.000Z",
        outcome: "done",
        usage: { ...ZERO, elapsedMs: 41 * 60_000, estimatedCost: 3.2 },
        doneReport: {
          status: "done",
          summary: "s",
          notes: undefined,
          proposals: [{ title: "Drop signal_stop" }],
        },
      } as unknown as RunRecord,
    ]);
    // The mock opened the story from the Retro room's list of the stories behind a row.
    view.session.retro = {
      period: "30d",
      headline: {
        merged: 1,
        costMicros: 3_200_000,
        perStoryMicros: 3_200_000,
        medianReadyToMergedMinutes: 41,
      },
      byTier: [
        {
          name: "M",
          stories: 1,
          costPerStoryMicros: 3_200_000,
          rounds: 2,
          loops: 1,
          readyToMergedMinutes: 41,
          high: [],
          behind: [{ story: StoryId.parse("DIPO-444"), key: StoryKey.parse(KEY_444) }],
        },
      ],
      byType: [],
      parks: [],
      parkRest: { reasons: 0, stories: 0 },
      unknownBefore: 0,
      origins: { planned: 1, proposal: 0, finding: 0, quick: 0, aside: 0, unknown: 0 },
      lines: [],
    } satisfies RetroResult;
    await view.ui.waitFor("daemon live");
    await view.ui.press("4");
    await view.ui.waitFor("BY TIER");
    await view.ui.press("enter");
    await view.ui.waitFor("STORIES");
    await view.ui.press("enter");
    await view.ui.waitFor("Reviews 2");
    await view.ui.press("right");
    await view.ui.press("right");
    await view.ui.waitFor("ROUND 2");
    expectScreen(view.ui, "04-story-reader.txt", "S4 Story");
  });
});

describe("steering the Run (DIPO-539)", () => {
  /** The Run of the S3 mock with the Composer open on a two-line message. */
  async function steering() {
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
    await view.ui.press("s");
    await view.ui.waitFor("steer DIPO-447");
    await view.ui.press("Don’t raise the timeout. The real host must");
    await view.ui.press("\u001b[13;2u");
    await view.ui.press("bind within 4.5 s; find why it doesn’t.");
    return view;
  }

  it("matches the ux-spec's S7 with the Composer open", async () => {
    const view = await steering();
    expectScreen(view.ui, "03-run.txt", "S7 Steer open");
  });

  it("matches the ux-spec's S7 once sent: the `you` line and the Composer closed", async () => {
    const view = await steering();
    view.session.commandReply = (name) =>
      name === "work.steer"
        ? { ok: true, result: { run: RUN_47, delivered: "next-turn" }, changed: true }
        : undefined;
    await view.ui.press("enter");
    await view.ui.waitFor("delivered next turn");
    expectScreen(view.ui, "03-run.txt", "S7 The sent");
  });
});
