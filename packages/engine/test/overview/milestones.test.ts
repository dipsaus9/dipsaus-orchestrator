// `office.milestones` (DIPO-532): each milestone's counts, its open stories in chain order and its
// chain, and the stories that can start in next-up order, all counted by `milestonesOf`.

import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  type QueueColumn,
  StoryId,
  StoryKey,
  type StoryView,
} from "@dipsaus-orchestrator/contract";

import { parseMilestoneFile, readMilestoneDefs } from "../../src/backlog/milestone-files";
import { type MilestoneDef, milestonesOf, type StoryFact } from "../../src/overview/milestones";

const id = (n: number) => StoryId.parse(`DIPO-${n}`);
const keyOf = (n: number) => StoryKey.parse(`sto_01J9ZK5Q8W3V4X6Y7Z${String(n).padStart(8, "0")}`);

function story(
  n: number,
  column: QueueColumn,
  extra: { waitingOn?: number[]; failure?: string } = {},
): StoryView {
  return {
    key: keyOf(n),
    story: id(n),
    provisional: false,
    title: `Decide story ${n}`,
    lifecycle: column === "done" ? "Done" : column === "refined" ? "Refined" : "Ready",
    column,
    ...(extra.waitingOn === undefined ? {} : { waitingOn: extra.waitingOn.map(id) }),
    ...(extra.failure === undefined
      ? {}
      : {
          gateFailures: [
            { rule: "R15", message: `ready failed R15: ${extra.failure}`, text: extra.failure },
          ],
        }),
  } as StoryView;
}

const defs: MilestoneDef[] = [
  { id: "m-4", title: "M4 Roster", description: "Skills." },
  { id: "m-5", title: "M5 Conversation", description: "The chat." },
];
const facts = (entries: [number, StoryFact][]) =>
  new Map(entries.map(([n, fact]) => [String(keyOf(n)), fact]));

const stories = [
  story(500, "done"),
  story(501, "ready"),
  story(502, "waiting", { waitingOn: [501] }),
  story(522, "refined", { failure: "1 unknown" }),
  story(523, "waiting", { waitingOn: [522] }),
  story(524, "waiting", { waitingOn: [523] }),
  story(525, "waiting", { waitingOn: [523] }),
  story(540, "ready"),
  story(541, "draft"),
];
const where = facts([
  [500, { milestone: "m-4" }],
  [501, { milestone: "m-4" }],
  [502, { milestone: "M4 Roster" }],
  [522, { milestone: "m-5", type: "spike" }],
  [523, { milestone: "m-5" }],
  [524, { milestone: "m-5" }],
  [525, { milestone: "m-5" }],
  [541, { milestone: "m-5" }],
]);

describe("milestonesOf", () => {
  const { milestones, now, done } = milestonesOf(stories, where, defs);

  it("counts each milestone, matching a story's milestone by id or by title", () => {
    const [m4, m5] = milestones;
    expect([m4?.done, m4?.total, m4?.ready, m4?.notYet]).toEqual([
      1,
      3,
      1,
      { unknowns: 0, waiting: 1, other: 0 },
    ]);
    // A draft is in no count.
    expect([m5?.done, m5?.total, m5?.ready, m5?.notYet]).toEqual([
      0,
      4,
      0,
      { unknowns: 1, waiting: 3, other: 0 },
    ]);
  });

  it("lists the open stories in chain order and the chain they are in", () => {
    const [m4, m5] = milestones;
    expect(m4?.open.map((s) => s.story)).toEqual([id(501), id(502)]);
    expect(m5?.open.map((s) => s.story)).toEqual([id(522), id(523), id(524), id(525)]);
    expect(m5?.chain).toEqual([{ levels: [[id(522)], [id(523)], [id(524), id(525)]] }]);
  });

  it("names the first story to act on and what the rest wait on", () => {
    const [m4, m5] = milestones;
    expect(m5?.next).toEqual({ story: id(522), text: "a spike: decide story 522" });
    expect(m5?.blocker).toEqual({ story: id(522), why: "1 unknown" });
    // A Ready story is moving: nothing blocks M4.
    expect(m4?.next?.story).toBe(id(501));
    expect(m4?.blocker).toBeUndefined();
  });

  it("puts the stories without a milestone last under NO MILESTONE", () => {
    expect(milestones.map((m) => m.title)).toEqual([
      "M4 Roster",
      "M5 Conversation",
      "NO MILESTONE",
    ]);
    expect(milestones[2]?.open.map((s) => s.story)).toEqual([id(540)]);
  });

  it("lists what can start in next-up order and counts what it leaves out", () => {
    expect(now.canStart.map((s) => s.story)).toEqual([id(501), id(540)]);
    expect(now).toMatchObject({ waiting: 4, notReady: 1 });
    expect(done).toBe(1);
  });

  it("orders what can start by milestone, priority, ordinal and id, as next up does", () => {
    const ready = [
      story(610, "ready"),
      story(611, "ready"),
      story(612, "ready"),
      story(613, "ready"),
    ];
    const order = milestonesOf(
      ready,
      facts([
        [610, { milestone: "m-5", priority: "low" }],
        [611, { milestone: "m-5", priority: "high", ordinal: 2000 }],
        [612, { milestone: "m-5", priority: "high", ordinal: 1000 }],
        [613, { milestone: "m-4", priority: "low" }],
      ]),
      defs,
    );
    expect(order.now.canStart.map((s) => s.story)).toEqual([id(613), id(612), id(611), id(610)]);
  });

  it("leaves a Ready story with an open dependency out of what can start", () => {
    const only = milestonesOf([story(1, "waiting", { waitingOn: [2] })], new Map(), defs);
    expect(only.now.canStart).toEqual([]);
    expect(only.now.waiting).toBe(1);
  });
});

describe("the milestone files", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it("reads the id, the title and the description, in the backlog's order", () => {
    const root = mkdtempSync(join(process.env["DIPO_TMP"] ?? "/tmp", "milestones-"));
    dirs.push(root);
    const folder = join(root, "backlog", "milestones");
    mkdirSync(folder, { recursive: true });
    const file = (n: number, title: string, text: string) =>
      writeFileSync(
        join(folder, `m-${n} - m${n}.md`),
        `---\nid: m-${n}\ntitle: "${title}"\n---\n\n## Description\n\n${text}\n`,
      );
    file(10, "M10 Late", "Last.");
    file(2, "M2 Early", "First\nline.");
    expect(readMilestoneDefs(root)).toEqual([
      { id: "m-2", title: "M2 Early", description: "First line." },
      { id: "m-10", title: "M10 Late", description: "Last." },
    ]);
    expect(readMilestoneDefs(join(root, "none"))).toEqual([]);
    expect(parseMilestoneFile("no front matter")).toBeNull();
  });
});
