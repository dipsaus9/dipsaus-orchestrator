// The Desk's previews, the state screens and the budget and failed cards held to their mocks cell
// for cell (DIPO-541): 11-desk-previews.txt, 12-states.txt and 15-budget-and-failed.txt. A mock of
// the Desk's right pane is read from the pane's first column (`PANE`), one of the list from the
// first. Times are UTC, as the test clock runs.

import { afterEach, describe, expect, it } from "bun:test";

import {
  DeskItem,
  type OfficeId,
  type OfficeSnapshot,
  type StoryView,
} from "@dipsaus-orchestrator/contract";

import { goldenSnapshots, OFFICES } from "../test/support/fake-session";
import { expectScreen, frameCells } from "../test/support/mock-screens";
import { render } from "../test/support/harness";
import { mount } from "../test/support/setup";
import { Loading, type LoadingStep } from "./loading";
import { DESK_LIST_COLUMNS } from "./desk";

const mounted: { unmount(): Promise<void> }[] = [];
const STREAM = `office:${OFFICES.dipsaus}`;
const NOW = "2026-10-14T13:40:00.000Z";
/** The first column of the Desk's preview pane: after the list, the rule and two spaces. */
const PANE = DESK_LIST_COLUMNS + 4;
const PROPOSAL = "ab".repeat(32);

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

const ago = (minutes: number) => new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

/** The golden office with `stories` added, each as `[id, title]`. */
function withStories(...stories: [string, string][]): ReadonlyMap<OfficeId, OfficeSnapshot> {
  const base = goldenSnapshots.get(OFFICES.dipsaus)!;
  const extra = stories.map(
    ([story, title], i) =>
      ({ ...base.stories[0], story, title, key: `sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D${i}0` }) as StoryView,
  );
  return new Map([[OFFICES.dipsaus, { ...base, stories: [...base.stories, ...extra] }]]);
}

/** A desk item of `kind` on `story`, 12 minutes old unless `extra` says otherwise. */
const item = (kind: string, story: string | undefined, extra: object) =>
  DeskItem.parse({
    kind,
    ...(story === undefined ? {} : { story }),
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D00",
    since: ago(12),
    blocks: [],
    actions: [],
    ...extra,
  });

/** The 1-based row of the first line of the frame that `holds`. */
const rowOf = (frame: string, holds: (line: string) => boolean) =>
  frame.split("\n").findIndex(holds) + 1;
const headingRow = (frame: string) => rowOf(frame, (line) => line.includes("NEEDS YOU"));

async function openDesk(
  desk: DeskItem[],
  stories: [string, string][] = [],
  options: { columns?: number; rows?: number; now?: string } = {},
) {
  const view = await mount({
    columns: options.columns ?? 112,
    rows: options.rows ?? 30,
    now: options.now ?? NOW,
    ...(stories.length === 0 ? {} : { snapshots: withStories(...stories) }),
  });
  mounted.push(view.ui);
  view.session.desk = desk;
  await view.ui.waitFor("daemon live");
  await view.ui.press("1");
  await view.ui.waitFor(desk.length === 0 ? "Nothing needs you" : String(desk[0]?.kind));
  return view;
}

function daemonState(to: string, seq: number) {
  return {
    cursor: { stream: "software", seq },
    at: "2026-10-14T10:05:00.000Z",
    type: "daemon.state",
    data: { from: "running", to },
  } as never;
}

const question = item("QUESTION", "DIPO-450", {
  question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0Q19",
  detail:
    "“The session confirms three stories. Backlog.md gives drafts a new ordinal on promote. Should I keep the ordinal the session showed, or let Backlog assign it?”",
  actions: [{ command: "work.answer", cli: 'dipo answer q_7f2c "…"' }],
});

/** The question of the offline mock: its story is a running one, so its preview shows the pipeline. */
const asking = item("QUESTION", "DIPO-450", {
  key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C19",
  question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0Q19",
  detail: '"Should filed stories keep their ordinal?"',
  actions: [{ command: "work.answer", cli: 'dipo answer q_7f2c "…"' }],
});

const budget = item("PARKED", "DIPO-447", {
  reason: "budget-exceeded",
  since: ago(31),
  blocks: ["DIPO-448", "DIPO-449", "DIPO-450"],
  detail: "Used 2.0M of 2.0M · loop 6 of 8 · criteria 8/10",
  actions: [{ command: "work.resume", cli: 'dipo resume DIPO-447 --budget +50% --note "…"' }],
});

const proposal = DeskItem.parse({
  kind: "PROPOSED STORY",
  story: "DIPO-21",
  key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0D00",
  idea: {
    id: PROPOSAL,
    origin: "proposal",
    title: "CLI verbs for planning",
    run: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0C01",
    story: {
      found: "The planning session has no CLI verbs.",
      evidence: [{ file: "packages/cli/src/index.ts", line: 12, quote: "plan" }],
      sourceStory: "DIPO-21",
      storyLine: "As maintainer I want CLI verbs for planning so that I can plan from a script.",
      proposed: "Add them.",
      why: "It grew.",
      serves: "m-3",
    },
  },
  detail: `"CLI verbs for planning" · milestone m-3`,
  since: ago(180),
  blocks: [],
  actions: [
    { command: "idea.accept", cli: `dipo idea accept ${PROPOSAL}` },
    { command: "idea.dismiss", cli: `dipo idea dismiss ${PROPOSAL}` },
  ],
});

describe("11-desk-previews.txt: the right pane of the Desk", () => {
  it("QUESTION with the Composer open", async () => {
    const { ui } = await openDesk(
      [question],
      [["DIPO-450", "Should filed stories keep their ordinal?"]],
    );
    await ui.press("a");
    await ui.press("Keep the session's order. Only new drafts get a fresh ordinal.");
    await ui.waitFor("ordinal.▍");
    expectScreen(ui, "11-desk-previews.txt", "S1c QUESTION", headingRow(ui.frame()), PANE);
  });

  it("PARKED budget-exceeded with the top-up prompt after r", async () => {
    const { ui, session } = await openDesk([budget], [["DIPO-447", "Planning tools for workers"]]);
    session.commandReply = (name, args) => {
      if (name !== "work.resume") return undefined;
      const share = (args as { budget: { share: number } }).budget.share;
      return {
        ok: false,
        error: {
          code: "confirmation.required",
          message: "A top-up needs confirmation.",
          retryable: false,
          details: {
            before: { budgetTokens: 2_000_000, maxTurns: 400, maxMinutes: 60 },
            after: {
              budgetTokens: 2_000_000 * (1 + share / 100),
              maxTurns: 400 * (1 + share / 100),
              maxMinutes: 90,
            },
          },
        },
      };
    };
    await ui.press("r");
    await ui.waitFor("top up");
    await ui.press("tab");
    await ui.press("Only the two reattach shards.");
    await ui.press("enter");
    await ui.waitFor("2.0M → 3.0M tokens · 400 → 600 turns");
    expectScreen(ui, "11-desk-previews.txt", "S1c PARKED", headingRow(ui.frame()), PANE);
  });

  it("NEXT UP", async () => {
    const { ui } = await openDesk(
      [
        item("NEXT UP", "DIPO-452", {
          detail: "first Ready story whose dependencies are Done",
          actions: [
            { command: "nextUp.confirm", cli: "dipo next confirm DIPO-452" },
            { command: "nextUp.decline", cli: "dipo next decline DIPO-452" },
          ],
        }),
      ],
      [["DIPO-452", "File every incoming idea as a draft"]],
    );
    expectScreen(ui, "11-desk-previews.txt", "S1c NEXT UP", headingRow(ui.frame()), PANE);
  });

  it("STARTS PAUSED", async () => {
    const { ui } = await openDesk([
      item("STARTS PAUSED", undefined, {
        detail: "Claude plan limit reached",
        since: "2026-10-14T12:40:00.000Z",
        hand: "by itself",
        actions: [
          {
            command: "daemon.resumeStarts",
            cli: "dipo daemon resume-starts",
            consequence: "Lift it early, only if you raised your plan.",
          },
        ],
      }),
    ]);
    expectScreen(ui, "11-desk-previews.txt", "S1c STARTS PAUSED", headingRow(ui.frame()), PANE);
  });
});

describe("12-states.txt: the empty Desk and the daemon states", () => {
  it("the empty Desk", async () => {
    const { ui } = await openDesk([], [], { rows: 16 });
    expectScreen(ui, "12-states.txt", "S6 Empty Desk", 2);
  });

  it("daemon stopped", async () => {
    const view = await mount({ columns: 112, rows: 30, now: "2026-10-14T10:12:00.000Z" });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    view.session.active("software")?.options.onEvent(daemonState("draining", 51));
    await view.ui.waitFor("◌ daemon stopping");
    view.session.setState("reconnecting");
    await view.ui.waitFor("✗ daemon stopped");
    expectScreen(view.ui, "12-states.txt", "S6 Daemon stopped");
  });

  it("offline, the view frozen in shade", async () => {
    const { ui, session } = await openDesk([asking], [], { rows: 16 });
    session.setState("reconnecting");
    await ui.waitFor("offline since");
    expectScreen(ui, "12-states.txt", "S8 Offline");
  });

  it("recovering: the database is unavailable", async () => {
    const view = await mount({ columns: 112, rows: 16, now: "2026-10-14T09:12:00.000Z" });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    view.session.active("software")?.options.onEvent(daemonState("recovering", 50));
    await view.ui.waitFor("◌ daemon recovering");
    const stream = view.session.active(STREAM);
    stream!.active = false;
    stream?.options.onEnded?.({
      code: "database.unavailable",
      message: "the state database is unavailable",
      retryable: true,
      details: {
        reason: "migration 0004 failed: disk full",
        backup: "dipo.db.2026-11-06T09-12.bak",
      },
    } as never);
    await view.ui.waitFor("Database unavailable");
    expectScreen(view.ui, "12-states.txt", "S8 Loading: database unavailable");
  });
});

describe("12-states.txt: the prompts and the pending row", () => {
  const accepted = {
    ok: true,
    result: {
      idea: PROPOSAL,
      state: "accepted",
      draft: "draft-31",
      flush: { state: "opened", branch: "backlog/x", pr: "https://github.com/o/r/pull/612" },
    },
    changed: true,
    cursor: { stream: STREAM, seq: 20 },
  };

  it("an accept is pending on its row, then the result stands in place", async () => {
    const view = await openDesk([proposal]);
    view.session.commandReply = (name) =>
      name === "idea.accept" ? (accepted as never) : undefined;
    await view.ui.press("y");
    await view.ui.waitFor("accepting…");
    expectScreen(view.ui, "12-states.txt", "S7 Pending action", headingRow(view.ui.frame()));
    view.session.active(STREAM)?.options.onEvent({
      cursor: { stream: STREAM, seq: 20 },
      at: "2026-10-14T13:41:00.000Z",
      type: "idea.answered",
      data: { idea: PROPOSAL, state: "accepted" },
    } as never);
    await view.ui.waitFor("accepted · draft-31");
    expectScreen(
      view.ui,
      "12-states.txt",
      "S7 The result in place: accepted",
      headingRow(view.ui.frame()),
    );
  });

  it("a failed accept says why on its row, with ^R retry", async () => {
    const { ui, session } = await openDesk([proposal]);
    session.commandReply = (name) =>
      name === "idea.accept"
        ? ({
            ok: false,
            error: {
              code: "lane.waiting",
              message: "push access to origin failed",
              retryable: true,
            },
          } as never)
        : undefined;
    await ui.press("y");
    await ui.waitFor("accept failed");
    expectScreen(ui, "12-states.txt", "S7 The result in place: failed", headingRow(ui.frame()));
  });

  it("discard: a red box with what is lost and the typed id", async () => {
    const { ui, session } = await openDesk([
      item("PARKED", "DIPO-447", {
        reason: "ambiguous-spec",
        detail: "x",
        actions: [{ command: "work.discard", cli: 'dipo discard DIPO-447 --note "<why>"' }],
      }),
    ]);
    session.losses.set("DIPO-447", {
      commits: [
        { sha: "a1f9e20", subject: "Read-only planning box" },
        { sha: "7c03b5d", subject: "Turn-by-turn session protocol" },
        { sha: "e88d412", subject: "Bypass tests for the planner role" },
      ],
    });
    await ui.press("D");
    await ui.waitFor("Discard DIPO-447?");
    await ui.press("Wrong approach, replan as two stories");
    await ui.press("enter");
    await ui.waitFor("to confirm");
    await ui.press("DIPO-44");
    expectScreen(
      ui,
      "12-states.txt",
      "S7 Discard",
      rowOf(ui.frame(), (line) => line.includes("┌")),
      PANE,
    );
  });

  it("drop: an acc box in the Queue until the branch is ticked", async () => {
    const view = await mount({ columns: 112, rows: 30, now: NOW });
    mounted.push(view.ui);
    await view.ui.waitFor("daemon live");
    await view.ui.press("3");
    await view.ui.waitFor("▌ → DIPO-30");
    view.session.losses.set("DIPO-30", {
      commits: [{ sha: "4f2a9c1", subject: "Cap the retries" }],
    });
    await view.ui.press("X");
    await view.ui.waitFor("Drop DIPO-30");
    expectScreen(
      view.ui,
      "12-states.txt",
      "S7 Drop",
      rowOf(view.ui.frame(), (line) => line.startsWith("┌")),
    );
    await view.ui.press(" ");
    await view.ui.waitFor("[x] also delete its branch");
    // Ticked, the border turns red (the mock's caption).
    const top = frameCells(
      view.ui.rawFrame().split("\n")[rowOf(view.ui.frame(), (line) => line.startsWith("┌")) - 1]!,
      112,
      1,
    );
    expect(top.cells[0]![0]!.role).toBe("err");
  });
});

describe("15-budget-and-failed.txt: the state cards on the Desk", () => {
  it("a budget park offers the top-ups", async () => {
    const { ui } = await openDesk([budget], [["DIPO-447", "Planning tools for workers"]]);
    expectScreen(ui, "15-budget-and-failed.txt", "S6 Budget reached", headingRow(ui.frame()), PANE);
  });

  it("a failed run offers to start again", async () => {
    const snapshots = withStories(["DIPO-450", "Should filed stories keep their ordinal?"]);
    const work = snapshots.get(OFFICES.dipsaus)!.work[0]!;
    const view = await mount({ columns: 112, rows: 30, now: NOW, snapshots });
    mounted.push(view.ui);
    view.session.desk = [
      item("PARKED", "DIPO-450", {
        key: work.work.key,
        reason: "verify-failing",
        detail: "bun run verify → 2 shards failed (reattach.test.ts)",
        actions: [{ command: "work.resume", cli: "dipo resume DIPO-450" }],
      }),
    ];
    await view.ui.waitFor("daemon live");
    await view.ui.press("1");
    await view.ui.waitFor("PARKED");
    expectScreen(
      view.ui,
      "15-budget-and-failed.txt",
      "S6 Run failed",
      headingRow(view.ui.frame()),
      PANE,
    );
  });
});

describe("12-states.txt: the loading screen (DIPO-555)", () => {
  const display = { color: true, ascii: false };
  const drawn = (kind: LoadingStep["kind"]) => {
    const step: LoadingStep =
      kind === "opening" ? { kind, office: "dipsaus-orchestrator" } : { kind };
    const ui = render(<Loading display={display} body={{ step }} message={null} />, {
      columns: 80,
      rows: 4,
    });
    mounted.push(ui);
    return ui;
  };

  it("names each step under the first line", () => {
    const connecting = drawn("connecting");
    expectScreen(connecting, "12-states.txt", "S8 Loading: connecting to the daemon");
    const starting = drawn("starting");
    expectScreen(starting, "12-states.txt", "S8 Loading: starting the daemon");
    const recovering = drawn("recovering");
    expectScreen(recovering, "12-states.txt", "S8 Loading: the daemon is recovering");
    const opening = drawn("opening");
    expectScreen(opening, "12-states.txt", "S8 Loading: opening the office");
  });
});
