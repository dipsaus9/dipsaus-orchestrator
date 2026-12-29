// `dipo desk [--office <id>] [--json]` (DIPO-158; 0020): reads `office.desk` and prints a
// count line, one line per item with an indented command line, and the stories parked by you apart; an
// empty desk prints `Nothing waits on you.`; `--json` prints the items of `office.attention`; the exit code is 0.

import { describe, expect, it } from "bun:test";

import { DeskItem, type OfficeId, officeDesk } from "@dipsaus-orchestrator/contract";
import { ManualClock } from "@dipsaus-orchestrator/testkit";

import type { ConnectMode, DaemonControl, DaemonSession } from "./daemon-commands";
import { age, EMPTY_DESK, formatDesk } from "./desk-command";
import { fakeWorkspace, type FakeWorkspaceOptions } from "../test/support/fake-workspace";
import { main, type CliDeps } from "./index";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D" as OfficeId;
const REPO = {
  mainWorktree: "/work/dipsaus-orchestrator",
  commonDir: "/work/dipsaus-orchestrator/.git",
};
const NOW = Date.parse("2026-10-23T12:00:00.000Z");
const MINUTE = 60_000;

const NO_LIFECYCLE: DaemonControl = {
  inspect: () => Promise.reject(new Error("inspect must not be called")),
  start: () => Promise.reject(new Error("start must not be called")),
  stop: () => Promise.reject(new Error("stop must not be called")),
  restart: () => Promise.reject(new Error("restart must not be called")),
};

type Sent = { name: string; args: unknown };

function fake(reply: (sent: Sent) => unknown, workspace: FakeWorkspaceOptions = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const sent: Sent[] = [];
  const modes: ConnectMode[] = [];
  const ws = fakeWorkspace({
    cwd: "/work/dipsaus-orchestrator/src",
    repository: { ...REPO, office: OFFICE, backlog: true },
    ...workspace,
  });
  const deps: CliDeps = {
    writeLine: (line) => out.push(line),
    writeError: (line) => err.push(line),
    runDaemon: async () => {
      throw new Error("runDaemon must not be called");
    },
    connectDaemon: async (mode) => {
      modes.push(mode);
      const session: DaemonSession = {
        command: (async () => {
          throw new Error("command must not be called");
        }) as DaemonSession["command"],
        read: (async (definition: { name: string }, args: unknown) => {
          const message = { name: definition.name, args };
          sent.push(message);
          return reply(message);
        }) as DaemonSession["read"],
        subscribe: () => {
          throw new Error("subscribe must not be called");
        },
        close: () => undefined,
      };
      return session;
    },
    daemon: NO_LIFECYCLE,
    clock: new ManualClock(NOW),
    clientChecks: [],
    stamp: undefined,
    runtime: { bun: "1.4.2", os: "linux", arch: "arm64" },
    workspace: ws,
  };
  return { deps, out, err, sent, modes, questions: ws.questions };
}

/** The `office.attention` answer of `items`; the CLI prints its items as they come. */
function attention(items: readonly unknown[]) {
  return {
    ok: true,
    result: { at: NOW, forYou: items.length, later: { count: 0, kinds: {} }, items },
  };
}

function ago(minutes: number): string {
  return new Date(NOW - minutes * MINUTE).toISOString();
}

// The example of 0020, as the engine returns it.
const EXAMPLE: DeskItem[] = officeDesk.result.parse([
  {
    kind: "QUESTION",
    story: "DIPO-140",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1A",
    question: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1A",
    detail: '"Keep the old flag?"',
    since: ago(6),
    blocks: [],
    actions: [
      { command: "work.answer", cli: 'dipo answer qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1A "<answer>"' },
    ],
  },
  {
    kind: "PARKED",
    story: "DIPO-105",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1B",
    reason: "budget-exceeded",
    detail: "turn cap 61 of 60 · 7 files uncommitted",
    since: ago(9 * 60),
    blocks: [],
    actions: [{ command: "work.resume", cli: 'dipo resume DIPO-105 --budget +50% --note "<why>"' }],
  },
  {
    kind: "LEFTOVERS",
    story: "DIPO-98",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1C",
    detail: "Done on main (a1b2c3d) · branch has 3 commits not on main",
    since: ago(24 * 60),
    blocks: [],
    actions: [{ command: "work.discard", cli: 'dipo discard DIPO-98 --note "<why>"' }],
  },
  {
    kind: "PROPOSED STORY",
    story: "DIPO-122",
    idea: {
      id: "3f".repeat(32),
      origin: "proposal",
      title: "Split RunOutcomes",
      story: {
        found: "RunOutcomes holds two jobs.",
        evidence: [{ file: "src/run/outcomes.ts", line: 12 }],
        sourceStory: "DIPO-122",
        storyLine: "As maintainer I want RunOutcomes split so that each part stays readable.",
        proposed: "Split it in two.",
        why: "It grew.",
        serves: "m-3",
      },
    },
    detail: '"Split RunOutcomes" · milestone m-3 · from a worker\'s proposal',
    since: ago(2 * 24 * 60),
    blocks: [],
    actions: [
      { command: "idea.accept", cli: "dipo idea accept 3f3f3f3f" },
      { command: "idea.dismiss", cli: "dipo idea dismiss 3f3f3f3f" },
    ],
  },
  {
    kind: "DECISION NOTE",
    story: "DIPO-122",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D",
    note: { id: "cd".repeat(32), title: "Decision note for docs/decisions/0019.md" },
    detail: 'decision note · docs/decisions/0019.md, section "4": Note.',
    since: ago(2 * 24 * 60),
    blocks: [],
    actions: [{ command: "note.dismiss", cli: "dipo note dismiss cdcdcdcd" }],
    hand: "dipo never writes decision records: add the note by hand if you agree",
  },
  {
    kind: "PARKED BY YOU",
    story: "DIPO-129",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1F",
    reason: "by-maintainer",
    detail: "after M2",
    since: ago(3 * 24 * 60),
    blocks: [],
    actions: [{ command: "work.resume", cli: "dipo resume DIPO-129" }],
  },
]);

/** A story the maintainer parked with no note, like the example's. */
function byYou(story: string): DeskItem {
  return DeskItem.parse({ ...EXAMPLE[5], story, detail: "", fullDetail: "" });
}

const EXAMPLE_LINES = [
  "dipsaus-orchestrator · desk 5 · parked by you 1",
  'QUESTION       DIPO-140  "Keep the old flag?"  6m',
  '               dipo answer qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1A "<answer>"',
  "PARKED         DIPO-105  budget-exceeded · turn cap 61 of 60 · 7 files uncommitted  9h",
  '               dipo resume DIPO-105 --budget +50% --note "<why>"',
  "LEFTOVERS      DIPO-98   Done on main (a1b2c3d) · branch has 3 commits not on main  1d",
  '               dipo discard DIPO-98 --note "<why>"',
  'PROPOSED STORY DIPO-122  "Split RunOutcomes" · milestone m-3 · from a worker\'s proposal  2d',
  "               dipo idea accept 3f3f3f3f | dipo idea dismiss 3f3f3f3f",
  "                 Found: RunOutcomes holds two jobs.",
  "                 Evidence: src/run/outcomes.ts:12",
  "                 Source story: DIPO-122",
  "                 Story: As maintainer I want RunOutcomes split so that each part stays readable.",
  "                 Proposed: Split it in two.",
  "                 Why: It grew.",
  "                 Serves: milestone m-3",
  'DECISION NOTE  DIPO-122  decision note · docs/decisions/0019.md, section "4": Note.  2d',
  "               dipo note dismiss cdcdcdcd | dipo never writes decision records: add the note by hand if you agree",
  'Parked by you (1)  DIPO-129 "after M2"   dipo resume DIPO-129',
];

/** One NEXT UP item, with the office's `nextUp.autoStart` on or not. */
const nextUpItem = (autoStart: boolean) =>
  officeDesk.result.parse([
    {
      kind: "NEXT UP",
      story: "DIPO-5",
      key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1F",
      ...(autoStart ? { autoStart: "no-overlap" } : {}),
      detail: '"Five" · m-3 is the earliest milestone; priority high',
      since: ago(3),
      blocks: [],
      actions: [{ command: "nextUp.confirm", cli: "dipo next confirm DIPO-5" }],
    },
  ]);

describe("formatDesk", () => {
  it("prints the 0020 example: a count line, each item with its command, parked by you apart", () => {
    expect(formatDesk("dipsaus-orchestrator", EXAMPLE, NOW)).toEqual(EXAMPLE_LINES);
  });

  it("heads the next-up group while the office starts those stories by itself (0010)", () => {
    const head = "Next up starts by itself when it shares no files (nextUp.autoStart: no-overlap)";
    expect(formatDesk("demo", nextUpItem(true), NOW).indexOf(head)).toBe(1);
    expect(formatDesk("demo", nextUpItem(false), NOW)).not.toContain(head);
  });

  it("ends the count line with today's and this month's tokens and UTC (DIPO-311)", () => {
    const lines = formatDesk("demo", EXAMPLE, NOW, [
      "today 1.2M of 4.0M tokens (30%, resets 00:00 UTC)",
      "this month 3k tokens",
    ]);
    expect(lines[0]).toBe(
      "demo · desk 5 · parked by you 1 · today 1.2M of 4.0M tokens (30%, resets 00:00 UTC) · this month 3k tokens",
    );
    expect(lines.slice(1)).toEqual(EXAMPLE_LINES.slice(1));
  });

  it("prints the READY TO SET item with its command line (DIPO-496)", () => {
    const ready = DeskItem.parse({
      kind: "READY TO SET",
      detail:
        "2 stories Refined but passing the gate: space and Y in the Queue (3) · DIPO-5, DIPO-6",
      since: ago(0),
      blocks: [],
      actions: [{ command: "story.ready", cli: "dipo ready DIPO-5 DIPO-6" }],
    });
    expect(formatDesk("demo", [ready], NOW)).toEqual([
      "demo · desk 1 · parked by you 0",
      "READY TO SET   2 stories Refined but passing the gate: space and Y in the Queue (3) · DIPO-5, DIPO-6  0m",
      "             dipo ready DIPO-5 DIPO-6",
    ]);
  });

  it("prints Nothing waits on you. for an empty desk", () => {
    expect(formatDesk("demo", [], NOW)).toEqual([EMPTY_DESK]);
    expect(EMPTY_DESK).toBe("Nothing waits on you.");
  });

  it("prints a hand action, an item with no command, and more stories parked by you below", () => {
    const merge = DeskItem.parse({
      kind: "MERGE",
      story: "DIPO-7",
      detail: "release PR",
      since: ago(0),
      blocks: [],
      actions: [],
      hand: "merge PR #7 by hand on GitHub",
    });
    const { hand: _, fullHand: _whole, ...withoutHand } = merge;
    const bare = DeskItem.parse({ ...withoutHand, story: "DIPO-8" });
    expect(formatDesk("demo", [merge, bare, byYou("DIPO-1"), byYou("DIPO-22")], NOW)).toEqual([
      "demo · desk 2 · parked by you 2",
      "MERGE DIPO-7  release PR  0m",
      "      merge PR #7 by hand on GitHub",
      "MERGE DIPO-8  release PR  0m",
      "      (no command in this dipo yet)",
      "Parked by you (2)  DIPO-1  dipo resume DIPO-129",
      "                   DIPO-22 dipo resume DIPO-129",
    ]);
  });

  it("prints the office's starts paused first, with no story, its command and what lifts it (0020)", () => {
    const paused = DeskItem.parse({
      kind: "STARTS PAUSED",
      detail: "no new session starts · plan limit until 2026-10-23T14:00:00.000Z",
      since: ago(5),
      blocks: [],
      actions: [{ command: "daemon.resumeStarts", cli: "dipo daemon resume-starts" }],
      hand: "It lifts by itself at 2026-10-23T14:02:00.000Z.",
    });
    expect(formatDesk("demo", [paused, byYou("DIPO-1")], NOW)).toEqual([
      "demo · desk 1 · parked by you 1",
      "STARTS PAUSED   no new session starts · plan limit until 2026-10-23T14:00:00.000Z  5m",
      "              dipo daemon resume-starts | It lifts by itself at 2026-10-23T14:02:00.000Z.",
      "Parked by you (1)  DIPO-1 dipo resume DIPO-129",
    ]);
  });

  it("prints a proposed story's card in full under its command line (DIPO-454)", () => {
    const found = `The poll retries at once. ${"Again and again. ".repeat(30)}The end.`;
    const item = DeskItem.parse({
      kind: "PROPOSED STORY",
      story: "DIPO-140",
      idea: {
        id: "3f".repeat(32),
        origin: "proposal",
        title: "Cap the PR poll retry",
        story: {
          found,
          evidence: [{ file: "src/poll.ts", line: 42, quote: "retry();" }],
          sourceStory: "DIPO-140",
          storyLine: "As maintainer I want the poll capped so that a dead host is not hammered.",
          proposed: "Back off and cap it.",
          why: "One request a second.",
          serves: "tech-debt",
        },
      },
      detail: '"Cap the PR poll retry" · tech debt · from a worker\'s proposal',
      since: ago(5),
      blocks: [],
      actions: [
        { command: "idea.accept", cli: "dipo idea accept 3f3f" },
        { command: "idea.dismiss", cli: "dipo idea dismiss 3f3f" },
      ],
    });
    expect(formatDesk("demo", [item], NOW)).toEqual([
      "demo · desk 1 · parked by you 0",
      'PROPOSED STORY DIPO-140  "Cap the PR poll retry" · tech debt · from a worker\'s proposal  5m',
      "               dipo idea accept 3f3f | dipo idea dismiss 3f3f",
      `                 Found: ${found}`,
      '                 Evidence: src/poll.ts:42 "retry();"',
      "                 Source story: DIPO-140",
      "                 Story: As maintainer I want the poll capped so that a dead host is not hammered.",
      "                 Proposed: Back off and cap it.",
      "                 Why: One request a second.",
      "                 Serves: tech debt",
    ]);
  });

  it("prints the whole text under the item, its line breaks kept (DIPO-483)", () => {
    const whole = `the first line of the question\n${"a long stretch of the question ".repeat(20)}end`;
    const item = DeskItem.parse({
      kind: "PARKED",
      story: "DIPO-3",
      reason: "ambiguous-spec",
      detail: whole.replace(/\s+/g, " ").slice(0, 60),
      fullDetail: whole,
      since: "2026-11-10T08:00:00.000Z",
      blocks: [],
      actions: [],
    });
    const lines = formatDesk("demo", [item], NOW);
    for (const line of whole.split("\n")) expect(lines).toContain(`${" ".repeat(7)}${line}`);
    expect(lines.some((line) => line.endsWith("end"))).toBe(true);
    expect(lines.join("\n")).not.toContain("…");
  });

  it("shows the age in minutes, hours, then days", () => {
    expect(age(NOW - 59 * MINUTE, NOW)).toBe("59m");
    expect(age(NOW - 60 * MINUTE, NOW)).toBe("1h");
    expect(age(NOW - 47 * 60 * MINUTE, NOW)).toBe("1d");
    expect(age(NOW + MINUTE, NOW)).toBe("0m");
  });
});

describe("dipo desk", () => {
  it("reads office.desk for the office of the current directory without starting the daemon", async () => {
    const ctx = fake(() => ({ ok: true, result: EXAMPLE }));
    expect(await main(["desk"], ctx.deps)).toBe(0);
    expect(ctx.modes).toEqual(["running"]);
    expect(ctx.sent).toEqual([{ name: "office.desk", args: { office: OFFICE } }]);
    expect(ctx.out).toEqual(EXAMPLE_LINES);
    expect(ctx.err).toEqual([]);
  });

  it("prints the one MERGE item office.desk returns for a moved PR, with the new gate (DIPO-498)", async () => {
    const merge = DeskItem.parse({
      kind: "MERGE",
      story: "DIPO-489",
      key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1A",
      gate: "gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C1B",
      detail: "decision records changed: approve or reject the merge",
      since: ago(3),
      blocks: [],
      actions: [
        { command: "gate.approve", cli: "dipo approve DIPO-489" },
        { command: "gate.reject", cli: 'dipo reject DIPO-489 --note "<why>"' },
      ],
    });
    const ctx = fake(() => ({ ok: true, result: [merge] }));
    expect(await main(["desk"], ctx.deps)).toBe(0);
    expect(ctx.out).toEqual(formatDesk("dipsaus-orchestrator", [merge], NOW));
    expect(ctx.out.filter((line) => line.startsWith("MERGE"))).toHaveLength(1);
    expect(ctx.out.join("\n")).toContain("dipo approve DIPO-489");
    const json = fake(() => attention([merge]));
    expect(await main(["desk", "--json"], json.deps)).toBe(0);
    expect(JSON.parse(json.out[0] ?? "")).toEqual([merge]);
  });

  it("prints Nothing waits on you. for an empty desk and exits 0", async () => {
    const ctx = fake(() => ({ ok: true, result: [] }));
    expect(await main(["desk", "--office", OFFICE], ctx.deps)).toBe(0);
    expect(ctx.out).toEqual(["Nothing waits on you."]);
  });

  it("names the office by its id with --office", async () => {
    const ctx = fake(() => ({ ok: true, result: EXAMPLE.slice(0, 1) }));
    expect(await main(["desk", "--office", OFFICE], ctx.deps)).toBe(0);
    expect(ctx.out[0]).toBe(`${OFFICE} · desk 1 · parked by you 0`);
  });

  it("prints the items of office.attention with --json (0030)", async () => {
    const ctx = fake(() => attention(EXAMPLE));
    expect(await main(["desk", "--json"], ctx.deps)).toBe(0);
    expect(ctx.sent.map((sent) => sent.name)).toEqual(["office.attention"]);
    expect(ctx.out).toHaveLength(1);
    expect(JSON.parse(ctx.out[0] ?? "")).toEqual(EXAMPLE);
  });

  it("carries an item's whole text in --json (DIPO-483)", async () => {
    const whole = `${"the question, whole ".repeat(30)}end`;
    const item = DeskItem.parse({
      kind: "PARKED",
      story: "DIPO-3",
      detail: whole.slice(0, 80),
      fullDetail: whole,
      since: "2026-11-10T08:00:00.000Z",
      blocks: [],
      actions: [],
    });
    const ctx = fake(() => attention([item]));
    expect(await main(["desk", "--json"], ctx.deps)).toBe(0);
    expect(JSON.parse(ctx.out[0] ?? "")[0].fullDetail).toBe(whole);
  });

  it("refuses an unknown argument with the usage exit code", async () => {
    const ctx = fake(() => ({ ok: true, result: [] }));
    expect(await main(["desk", "--all"], ctx.deps)).toBe(2);
    expect(ctx.sent).toEqual([]);
  });
});

describe("dipo desk outside an office", () => {
  it("names a Backlog.md folder that is not an office and asks nothing, even at a terminal", async () => {
    const ctx = fake(() => ({ ok: true, result: [] }), {
      interactive: true,
      answers: ["y"],
      repository: { ...REPO, backlog: true },
    });
    expect(await main(["desk"], ctx.deps)).toBe(1);
    expect(ctx.questions).toEqual([]);
    expect(ctx.sent).toEqual([]);
    expect(ctx.err).toEqual([
      "dipo: /work/dipsaus-orchestrator is not an office; run `dipo office open` to open it.",
    ]);
    expect(ctx.out).toEqual([]);
  });

  it("asks nothing when the daemon does not know the office of the folder", async () => {
    const ctx = fake(
      () => ({ ok: false, error: { code: "office.unknown", message: "no such office" } }),
      { interactive: true, answers: ["y"] },
    );
    expect(await main(["desk"], ctx.deps)).toBe(1);
    expect(ctx.questions).toEqual([]);
    expect(ctx.sent.map((sent) => sent.name)).toEqual(["office.desk"]);
    expect(ctx.err).toEqual([
      "dipo: /work/dipsaus-orchestrator is not an office; run `dipo office open` to open it.",
    ]);
  });
});
