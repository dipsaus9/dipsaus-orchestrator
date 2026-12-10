import { describe, expect, it } from "bun:test";
import { PlanningView } from "./work";

import {
  contractCommands,
  contractReads,
  DaemonState,
  DeskItem,
  FieldBlock,
  GateKind,
  GateView,
  Health,
  KNOWN_DESK_KINDS,
  KNOWN_HEALTH,
  KNOWN_PARK_REASONS,
  KNOWN_PHASES,
  KNOWN_WATCHDOG_SIGNALS,
  KNOWN_SKIP_REASONS,
  KNOWN_TIERS,
  Lifecycle,
  LIFECYCLES,
  officeCommands,
  officeDesk,
  OfficeSummary,
  officeReads,
  ParkReason,
  Phase,
  QueueColumn,
  QuestionView,
  WatchdogSignal,
  SkipReason,
  StoryView,
  TestView,
  Tier,
  Usage,
  UsageTotals,
  WorkRef,
  WorkView,
} from "./index";
import {
  gateView,
  invalidFieldBlocks,
  officeSummary,
  parkedStoryView,
  questionView,
  refinedStoryView,
  storyView,
  testView,
  usage,
  validFieldBlock,
  waitingStoryView,
  workRef,
  workView,
} from "../test/fixtures";

describe("closed enums", () => {
  it("Lifecycle has the exact states of 0005 and 0012", () => {
    expect([...LIFECYCLES]).toEqual([
      "Draft",
      "Refined",
      "Ready",
      "In Progress",
      "In Review",
      "Done",
      "Parked",
      "Removed",
    ]);
    expect(Lifecycle.options).toEqual([...LIFECYCLES]);
  });

  it("an unknown lifecycle fails", () => {
    expect(Lifecycle.safeParse("Waiting").success).toBe(false);
    expect(Lifecycle.safeParse("in progress").success).toBe(false);
  });

  it("DaemonState has the exact states of 0005 and an unknown one fails", () => {
    expect(DaemonState.options).toEqual(["starting", "recovering", "running", "draining"]);
    expect(DaemonState.safeParse("sleeping").success).toBe(false);
  });
});

describe("open enums", () => {
  const cases = [
    { name: "Tier", schema: Tier, known: KNOWN_TIERS, size: 3 },
    { name: "ParkReason", schema: ParkReason, known: KNOWN_PARK_REASONS, size: 8 },
    { name: "SkipReason", schema: SkipReason, known: KNOWN_SKIP_REASONS, size: 8 },
    { name: "Phase", schema: Phase, known: KNOWN_PHASES, size: 5 },
    { name: "WatchdogSignal", schema: WatchdogSignal, known: KNOWN_WATCHDOG_SIGNALS, size: 3 },
    { name: "Health", schema: Health, known: KNOWN_HEALTH, size: 5 },
  ];

  for (const { name, schema, known, size } of cases) {
    it(`${name} exports ${size} known values, accepts them and any other string`, () => {
      expect(known.length as number).toBe(size);
      for (const value of known) expect(schema.parse(value)).toBe(value);
      expect(schema.parse("added-in-a-later-minor")).toBe("added-in-a-later-minor");
      expect(schema.safeParse(5).success).toBe(false);
    });
  }

  it("names the eight park reasons of 0001", () => {
    expect([...KNOWN_PARK_REASONS]).toEqual([
      "ambiguous-spec",
      "verify-failing",
      "conflict",
      "scope-violation",
      "review-blocked",
      "budget-exceeded",
      "by-maintainer",
      "worker-failed",
    ]);
  });

  it("names the five phases and five health states of 0009", () => {
    expect([...KNOWN_PHASES]).toEqual(["setup", "build", "review", "test", "merge"]);
    expect([...KNOWN_HEALTH]).toEqual(["lost", "looping", "stuck", "quiet", "busy"]);
  });

  it("keeps the watchdog facts as evidence only, not as health words (0009)", () => {
    expect([...KNOWN_WATCHDOG_SIGNALS]).toEqual(["no-output", "same-failure", "host-lost"]);
    for (const word of ["asking", "limited", "paused"]) {
      expect(KNOWN_HEALTH as readonly string[]).not.toContain(word);
    }
    for (const word of ["quiet", "input-wait", "plan-limit"]) {
      expect(KNOWN_WATCHDOG_SIGNALS as readonly string[]).not.toContain(word);
    }
    expect(Object.keys(WorkView.shape)).not.toContain("signals");
  });

  it("queue columns and gate kinds are open too", () => {
    expect(QueueColumn.parse("triage")).toBe("triage");
    expect(GateKind.parse("design")).toBe("design");
  });
});

describe("views", () => {
  const cases = [
    { name: "WorkRef", schema: WorkRef, value: workRef },
    { name: "StoryView running", schema: StoryView, value: storyView },
    { name: "StoryView parked", schema: StoryView, value: parkedStoryView },
    { name: "StoryView waiting", schema: StoryView, value: waitingStoryView },
    { name: "StoryView refined", schema: StoryView, value: refinedStoryView },
    { name: "WorkView", schema: WorkView, value: workView },
    { name: "GateView", schema: GateView, value: gateView },
    { name: "QuestionView", schema: QuestionView, value: questionView },
    { name: "TestView", schema: TestView, value: testView },
    { name: "Usage", schema: Usage, value: usage },
  ];

  for (const { name, schema, value } of cases) {
    it(`${name} fixture parses`, () => {
      expect(schema.parse(value)).toEqual(value as never);
    });
  }

  it("parses an unknown health, park reason, tier and phase in views", () => {
    expect(WorkView.safeParse({ ...workView, health: "dozing", phase: "design" }).success).toBe(
      true,
    );
    expect(
      StoryView.safeParse({
        ...parkedStoryView,
        tier: "XL",
        parked: { ...parkedStoryView.parked, reason: "waiting-on-vendor" },
      }).success,
    ).toBe(true);
  });

  it("fails a view with an unknown lifecycle", () => {
    expect(StoryView.safeParse({ ...storyView, lifecycle: "Waiting" }).success).toBe(false);
  });

  it("splits cache tokens into creation and reads", () => {
    expect(Object.keys(UsageTotals.shape)).toEqual(
      expect.arrayContaining(["cacheCreateTokens", "cacheReadTokens"]),
    );
    expect(Object.keys(UsageTotals.shape)).not.toContain("cacheTokens");
  });

  it("counts the budget in tokens only", () => {
    const dollars = { ...usage, budget: { ...usage.budget, unit: "usd" } };
    expect(Usage.safeParse(dollars).success).toBe(false);
    const { budgetShare: _share, ...withoutShare } = usage;
    expect(Usage.safeParse(withoutShare).success).toBe(false);
  });

  it("keeps a permission question apart from a question", () => {
    expect(QuestionView.safeParse({ ...questionView, kind: "question" }).success).toBe(true);
    expect(QuestionView.safeParse({ ...questionView, kind: "poll" }).success).toBe(false);
  });

  it("OfficeSummary takes day usage and evidence", () => {
    const summary = {
      ...officeSummary,
      dayUsage: {
        tokens: 1_200_000,
        limit: 4_000_000,
        share: 0.3,
        alert: false,
        estimatedCost: 3.1,
      },
      evidence: { dayUsage: "claimed" },
    };
    expect(OfficeSummary.parse(summary)).toEqual(summary as never);
  });

  // Minor-1 additions of DIPO-97: optional, so a summary or view without them still parses.
  it("OfficeSummary takes an optional whole-day output retention period", () => {
    expect(OfficeSummary.parse(officeSummary).outputRetentionDays).toBe(7);
    const { outputRetentionDays: _, ...without } = officeSummary;
    expect(OfficeSummary.safeParse(without).success).toBe(true);
    for (const bad of [0, -1, 1.5, "7"]) {
      const summary = { ...officeSummary, outputRetentionDays: bad };
      expect(OfficeSummary.safeParse(summary).success).toBe(false);
    }
  });

  it("StoryView carries each failed gate rule with its id next to the message", () => {
    const view = StoryView.parse(refinedStoryView);
    expect(view.gateFailures?.[0]?.rule).toBe("R15");
    expect(view.gateFailures?.[0]?.message).toBe(view.gateMessages?.[0] ?? "");
    const { gateFailures: _, ...without } = refinedStoryView;
    expect(StoryView.safeParse(without).success).toBe(true);
    const noText = { ...refinedStoryView, gateFailures: [{ rule: "R15", message: "m" }] };
    expect(StoryView.safeParse(noText).success).toBe(false);
  });
});

describe("office commands and reads", () => {
  it("has no planning.ready and no ready field on the planning view (DIPO-497)", () => {
    expect(officeCommands.map((d): string => d.name)).not.toContain("planning.ready");
    expect(Object.keys(PlanningView.shape)).not.toContain("ready");
  });

  it("defines every command and read of this story", () => {
    expect(officeCommands.map((d): string => d.name).toSorted()).toEqual(
      [
        "work.run",
        "work.answer",
        "work.steer",
        "work.resume",
        "work.discard",
        "story.park",
        "story.drop",
        "story.ready",
        "gate.approve",
        "gate.reject",
        "idea.accept",
        "idea.dismiss",
        "idea.add",
        "watchlist.add",
        "watchlist.seen",
        "watchlist.drop",
        "watchlist.file",
        "note.dismiss",
        "nextUp.confirm",
        "nextUp.decline",
        "test.start",
        "test.record",
        "chat.message",
        "chat.interrupt",
        "chat.rewind",
        "chat.cardDecline",
        "chat.settings",
        "chat.compact",
        "chat.resume",
        "planning.start",
        "planning.continue",
        "planning.message",
        "planning.record",
        "planning.answer",
        "planning.end",
        "planning.confirm",
        "planning.edit",
        "planning.decline",
      ].toSorted(),
    );
    expect(officeReads.map((d): string => d.name).toSorted()).toEqual(
      [
        "office.snapshot",
        "story.detail",
        "story.diff",
        "work.outputRange",
        "office.digest",
        "office.chain",
        "office.milestones",
        "story.gate",
        "story.losses",
        "office.stats",
        "work.preview",
        "work.prompt",
        "office.desk",
        "office.ideas",
        "office.memory",
        "office.retro",
        "office.roles",
        "chat.history",
        "chat.threads",
      ].toSorted(),
    );
    const names = [...contractCommands, ...contractReads].map((d) => d.name);
    for (const definition of [...officeCommands, ...officeReads]) {
      expect(names).toContain(definition.name);
    }
  });

  it("marks office commands as office-level", () => {
    for (const definition of officeCommands) expect(definition.level).toBe("office");
  });

  it("marks only work.discard irreversible among the office commands", () => {
    expect(officeCommands.filter((d) => d.irreversible).map((d) => d.name)).toEqual([
      "work.discard",
    ]);
  });

  it("test.record needs a note on fail", () => {
    const record = officeCommands.find((d) => d.name === "test.record");
    expect(
      record?.args.safeParse({ test: "tst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D", result: "fail" }).success,
    ).toBe(false);
    expect(
      record?.args.safeParse({ test: "tst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D", result: "pass" }).success,
    ).toBe(true);
  });

  it("knows no plan-limit hold: no skip reason, health or signal for it (DIPO-359, 0020)", () => {
    expect(KNOWN_SKIP_REASONS as readonly string[]).not.toContain("planLimit");
    expect(KNOWN_HEALTH as readonly string[]).not.toContain("limited");
    expect(KNOWN_HEALTH as readonly string[]).not.toContain("paused");
    expect(KNOWN_WATCHDOG_SIGNALS as readonly string[]).not.toContain("plan-limit");
  });

  it("work.run reports an unknown skip reason without failing", () => {
    const run = officeCommands.find((d) => d.name === "work.run");
    const result = {
      started: [],
      skipped: [{ story: "DIPO-31", key: workRef.key, reason: "quota" }],
    };
    expect(run?.result.safeParse(result).success).toBe(true);
  });
});

describe("field block", () => {
  it("parses a valid block", () => {
    expect(FieldBlock.parse(validFieldBlock)).toEqual(validFieldBlock as never);
  });

  it("parses an empty block and not_applicable alone", () => {
    expect(FieldBlock.safeParse({}).success).toBe(true);
    expect(FieldBlock.safeParse({ test_plan: { not_applicable: "Docs only." } }).success).toBe(
      true,
    );
  });

  it("accepts an unknown park reason", () => {
    const block = { park: { ...validFieldBlock.park, reason: "waiting-on-vendor" } };
    expect(FieldBlock.safeParse(block).success).toBe(true);
  });

  for (const [name, block] of Object.entries(invalidFieldBlocks)) {
    it(`fails "${name}"`, () => {
      expect(FieldBlock.safeParse(block).success).toBe(false);
    });
  }

  it("asks to quote a non-string text value", () => {
    const result = FieldBlock.safeParse(invalidFieldBlocks["answer: 5173"]);
    const messages = result.error?.issues.map((issue) => issue.message) ?? [];
    expect(messages.some((message) => message.includes("quote this value"))).toBe(true);
  });
});

// DIPO-158 (0020): the desk item and the `office.desk` read.
describe("the desk", () => {
  const item = {
    kind: "PARKED",
    story: "DIPO-105",
    key: "sto_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D",
    pr: { number: 7, url: "https://github.com/o/r/pull/7", state: "open" },
    reason: "review-blocked",
    detail: "round 3 blocked",
    since: "2026-10-23T10:00:00.000Z",
    blocks: ["DIPO-106"],
    actions: [
      { command: "work.resume", cli: 'dipo resume DIPO-105 --note "<why>"' },
      { command: "gate.approve", cli: 'dipo approve DIPO-105 --note "<why>"' },
    ],
  };

  it("parses an item with its actions, and a kind a later minor adds", () => {
    // A sender that leaves `fullDetail` out reads as its row form (DIPO-483).
    expect(DeskItem.parse(item)).toEqual({ ...item, fullDetail: item.detail } as never);
    expect(DeskItem.safeParse({ ...item, kind: "SOMETHING NEW" }).success).toBe(true);
    expect(KNOWN_DESK_KINDS).toContain("PARKED BY YOU");
    expect(KNOWN_DESK_KINDS[0]).toBe("PROFILE");
    expect(KNOWN_DESK_KINDS.indexOf("PARKED BY YOU")).toBeGreaterThan(
      KNOWN_DESK_KINDS.indexOf("NEXT UP"),
    );
  });

  it("needs a detail, a since, blocks and actions, and a dotted command name", () => {
    for (const field of ["detail", "since", "blocks", "actions"]) {
      const { [field as keyof typeof item]: _, ...without } = item;
      expect(DeskItem.safeParse(without).success).toBe(false);
    }
    const bad = { ...item, actions: [{ command: "resume", cli: "dipo resume DIPO-105" }] };
    expect(DeskItem.safeParse(bad).success).toBe(false);
  });

  it("office.desk takes an office and returns the items as a list", () => {
    expect(officeDesk.result.safeParse([item]).success).toBe(true);
    expect(officeDesk.args.safeParse({}).success).toBe(false);
  });
});
