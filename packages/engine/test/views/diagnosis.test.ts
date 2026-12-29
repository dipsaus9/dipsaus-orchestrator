// The diagnosis table (spec 6.6, 0030): every rule matches its own case, a specific cause wins over
// a generic one, no match is `unknown` with every rule's check, each pattern is named from the run's
// numbers, and a third stop with the same cause recommends filing, never resuming first.

import { describe, expect, it } from "bun:test";

import { Diagnosis, StoryId } from "@dipsaus-orchestrator/contract";

import {
  DIAGNOSIS_RULES,
  type DiagnosisFacts,
  diagnose,
  diagnosisLines,
  type ParkFact,
  type RunFacts,
  runPattern,
} from "../../src/views/diagnosis";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D";
const NOW = 1_767_000_000_000;

function run(overrides: Partial<RunFacts> = {}): RunFacts {
  return {
    id: "run_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D",
    active: false,
    phase: null,
    health: null,
    endKind: null,
    endedAt: null,
    loops: 1,
    loopCap: 8,
    reviewRounds: 0,
    reviewRoundsFailed: 0,
    reviewRoundCap: 3,
    ciAttempts: 0,
    ciCap: 3,
    tokens: 100_000,
    tokenLimit: 1_000_000,
    turns: 5,
    turnCap: 80,
    minutes: 10,
    minuteCap: 60,
    questions: 0,
    criteriaMet: 0,
    criteriaTotal: 3,
    setupFailed: null,
    hostPending: false,
    hostLost: false,
    repeatFailures: 0,
    ...overrides,
  };
}

const park = (reason: string, at = NOW - 1000, detail = "the detail"): ParkFact => ({
  reason,
  detail,
  at,
  resolvedAt: null,
});

function gate(
  overrides: Partial<NonNullable<DiagnosisFacts["gate"]>> = {},
): DiagnosisFacts["gate"] {
  return {
    kind: "ready",
    passed: true,
    failures: [],
    hash: "h",
    stale: false,
    at: NOW,
    ...overrides,
  };
}

function facts(overrides: Partial<DiagnosisFacts> = {}): DiagnosisFacts {
  return {
    office: OFFICE,
    story: StoryId.parse("DIPO-7"),
    lifecycle: "Ready",
    tier: null,
    column: "ready",
    now: NOW,
    park: null,
    parks: [],
    run: null,
    openQuestion: null,
    questionsOpen: [],
    pendingHosts: [],
    desk: [],
    gate: null,
    waitingOn: [],
    prBlock: null,
    openPrFailures: [],
    laneWaits: [],
    collisions: [],
    startsPaused: null,
    nextUp: null,
    slots: null,
    starting: false,
    fixStart: null,
    mergeGate: null,
    pr: null,
    storyPr: null,
    tried: [],
    failed: [],
    ...overrides,
  };
}

/** A parked story with `reason` and its open park listed. */
function parked(reason: string, overrides: Partial<DiagnosisFacts> = {}): DiagnosisFacts {
  const open = park(reason);
  return facts({ lifecycle: "Parked", park: open, parks: [open], run: run(), ...overrides });
}

const ruleOf = (f: DiagnosisFacts): string => diagnose(f).rule;

/** Three parks with `reason`, the last one open. */
const three = (reason: string): ParkFact[] => [
  { ...park(reason, NOW - 3000), resolvedAt: NOW - 2500 },
  { ...park(reason, NOW - 2000), resolvedAt: NOW - 1500 },
  park(reason),
];

describe("the diagnosis table (spec 6.6)", () => {
  // One case per rule; the test below checks that the cases cover the whole table.
  const CASES: Record<string, DiagnosisFacts> = {
    done: facts({ lifecycle: "Done" }),
    "setup-failed": parked("worker-failed", { run: run({ setupFailed: "bun install exited 1" }) }),
    "host-never-claimed": parked("worker-failed", { run: run({ hostPending: true }) }),
    "host-lost": parked("worker-failed", { run: run({ hostLost: true }) }),
    "question-open": parked("ambiguous-spec", {
      openQuestion: { id: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D", text: "Which reader stays?" },
    }),
    "cap-budget": parked("budget-exceeded", { run: run({ tokens: 1_000_000 }) }),
    "cap-turns": parked("budget-exceeded", { run: run({ turns: 80 }) }),
    "cap-minutes": parked("budget-exceeded", { run: run({ minutes: 60 }) }),
    "budget-exceeded": parked("budget-exceeded"),
    "ci-cap": parked("verify-failing", { run: run({ ciAttempts: 3 }) }),
    "review-cap": parked("review-blocked", { run: run({ reviewRoundsFailed: 3 }) }),
    "review-blocked": parked("review-blocked"),
    "verify-loop-cap": parked("verify-failing", { run: run({ loops: 8 }) }),
    "verify-failing": parked("verify-failing"),
    conflict: parked("conflict"),
    "scope-violation": parked("scope-violation"),
    "ambiguous-spec": parked("ambiguous-spec"),
    "worker-failed": parked("worker-failed"),
    "by-maintainer": parked("by-maintainer"),
    parked: parked("some-new-reason"),
    "starts-paused": facts({
      startsPaused: {
        detail: "the plan limit is reached",
        actions: [{ command: "daemon.resumeStarts", cli: "dipo daemon resume-starts" }],
      },
    }),
    starting: facts({ starting: true }),
    "backlog-pr-blocked": facts({ prBlock: "PR #12: missing story file" }),
    "lane-pending": facts({ laneWaits: [{ text: "op 3 ready is pushed on PR #1046", at: NOW }] }),
    draft: facts({ lifecycle: "Draft" }),
    "gate-failing": facts({
      lifecycle: "Refined",
      gate: gate({ passed: false, failures: ["R20: it has no test plan"] }),
    }),
    refined: facts({
      lifecycle: "Refined",
      gate: gate({ passed: true }),
    }),
    dependency: facts({ waitingOn: [{ story: "DIPO-6", lifecycle: "In Progress" }] }),
    "fix-start": facts({ fixStart: "the fix waits for a free run slot" }),
    collision: facts({ collisions: [{ story: "DIPO-9", paths: ["src/a.ts"] }] }),
    "next-up-confirm": facts({ nextUp: "earliest milestone, priority high" }),
    capacity: facts({ slots: { used: 3, total: 3 } }),
    "ready-idle": facts({ slots: { used: 1, total: 3 } }),
    "question-waiting": facts({
      lifecycle: "In Progress",
      run: run({ active: true }),
      openQuestion: { id: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D", text: "Per run or per story?" },
    }),
    "merge-gate": facts({
      lifecycle: "In Review",
      mergeGate: { kind: "merge", summary: "merge waits for your approval" },
    }),
    "ci-failed": facts({ lifecycle: "In Review", pr: { number: 7, checks: "failed" } }),
    "ci-pending": facts({ lifecycle: "In Review", pr: { number: 7, checks: "pending" } }),
    looping: facts({ lifecycle: "In Progress", run: run({ active: true, health: "looping" }) }),
    stuck: facts({ lifecycle: "In Progress", run: run({ active: true, health: "stuck" }) }),
    running: facts({
      lifecycle: "In Progress",
      run: run({ active: true, health: "busy", phase: "build" }),
    }),
    "in-review": facts({ lifecycle: "In Review", pr: { number: 7, checks: "passed" } }),
  };

  it("has one case for every rule, and each case matches its rule", () => {
    expect(Object.keys(CASES).toSorted()).toEqual(DIAGNOSIS_RULES.map((r) => r.id).toSorted());
    for (const [rule, f] of Object.entries(CASES)) {
      const diagnosis = diagnose(f);
      expect({ rule, got: diagnosis.rule }).toEqual({ rule, got: rule });
      expect(Diagnosis.parse(diagnosis)).toEqual(diagnosis);
      expect(diagnosis.checked.length).toBeGreaterThan(0);
    }
  });

  it("covers every park reason and every skip reason of `dipo run --dry-run`", () => {
    for (const reason of [
      "ambiguous-spec",
      "verify-failing",
      "conflict",
      "scope-violation",
      "review-blocked",
      "budget-exceeded",
      "by-maintainer",
      "worker-failed",
    ]) {
      expect(ruleOf(parked(reason))).toBe(reason);
    }
    // parked, notReady, notRunnable, dependency, collision, capacity, pickupCheckFailed, starting.
    expect(diagnose(parked("conflict")).state).toBe("stopped");
    expect(ruleOf(facts({ lifecycle: "Refined" }))).toBe("refined");
    expect(ruleOf(CASES["backlog-pr-blocked"] as DiagnosisFacts)).toBe("backlog-pr-blocked");
    expect(ruleOf(CASES["dependency"] as DiagnosisFacts)).toBe("dependency");
    expect(ruleOf(CASES["collision"] as DiagnosisFacts)).toBe("collision");
    expect(ruleOf(CASES["capacity"] as DiagnosisFacts)).toBe("capacity");
    expect(
      ruleOf(
        facts({ gate: gate({ passed: false, failures: ["R13: waits on DIPO-6"], stale: true }) }),
      ),
    ).toBe("gate-failing");
    expect(ruleOf(facts({ lifecycle: "Ready", run: run({ active: true }) }))).toBe("running");
  });

  it("puts a specific cause before a generic one", () => {
    // The setup failure behind a worker-failed park, the cap behind a budget park.
    expect(ruleOf(parked("worker-failed", { run: run({ setupFailed: "x" }) }))).toBe(
      "setup-failed",
    );
    expect(ruleOf(parked("budget-exceeded", { run: run({ tokens: 2_000_000 }) }))).toBe(
      "cap-budget",
    );
    // An office-wide hold before the story's own state.
    expect(
      ruleOf(facts({ lifecycle: "Refined", startsPaused: { detail: "paused", actions: [] } })),
    ).toBe("starts-paused");
  });

  it("says unknown with every rule's check when none matches", () => {
    const diagnosis = diagnose(facts({ lifecycle: "In Progress" }));
    expect(diagnosis.rule).toBe("unknown");
    expect(diagnosis.state).toBe("waiting");
    expect(diagnosis.checked).toEqual(DIAGNOSIS_RULES.map((rule) => rule.checks));
    expect(diagnosis.recommended).toBeNull();
    expect(diagnosis.actions).toEqual([]);
    expect(diagnosisLines(diagnosis)[0]).toContain("(rule unknown)");
  });

  it("recommends filing at the third stop with the same cause, and resume is no longer first", () => {
    const parks = [
      { ...park("verify-failing", NOW - 3000), resolvedAt: NOW - 2500 },
      { ...park("verify-failing", NOW - 2000), resolvedAt: NOW - 1500 },
      park("verify-failing"),
    ];
    const diagnosis = diagnose(parked("verify-failing", { parks }));
    expect(diagnosis.recommended).toEqual({ key: "F", rule: "third stop with the same cause" });
    expect(diagnosis.actions[0]).toMatchObject({ key: "F", primary: true });
    expect(diagnosis.actions[0]?.argv).toEqual([
      "idea",
      expect.stringContaining("DIPO-7 stopped 3 times with verify-failing"),
      "--story",
      "DIPO-7",
      "--office",
      OFFICE,
    ]);
    expect(diagnosis.actions.find((a) => a.key === "R")?.primary).toBe(false);
    // Two stops with the same cause keep resume first.
    const twice = diagnose(parked("verify-failing", { parks: parks.slice(1) }));
    expect(twice.recommended).toBeNull();
    expect(twice.actions[0]).toMatchObject({ key: "R", primary: true });
  });

  it("gives actions their whole argv with the office, --yes and confirm where the CLI asks", () => {
    const budget = diagnose(CASES["cap-budget"] as DiagnosisFacts);
    expect(budget.actions[0]).toMatchObject({
      key: "T",
      label: "Top up and resume",
      primary: true,
      argv: ["resume", "DIPO-7", "--yes", "--office", OFFICE],
      text: { flag: "--note", required: true },
      confirm: true,
    });
    const paused = diagnose(CASES["starts-paused"] as DiagnosisFacts);
    expect(paused.actions[0]).toMatchObject({ key: "R", argv: ["daemon", "resume-starts"] });
    // The box token's pause has no command that lifts it: no action.
    const sticky = facts({ startsPaused: { detail: "the box token expired", actions: [] } });
    expect(diagnose(sticky).actions).toEqual([]);
    const steer = diagnose(CASES["running"] as DiagnosisFacts).actions[0];
    expect(steer).toMatchObject({ key: "M", text: { position: "end" } });
    // Commands that need the id typed are never offered.
    for (const f of Object.values(CASES)) {
      for (const action of diagnose(f).actions) {
        expect(action.argv[0]).not.toBe("discard");
        expect(action.argv).not.toContain("--delete-branch");
      }
    }
  });

  it("skips the third-stop rule for your own park and an unresumable one, and keeps a question's advice", () => {
    for (const reason of ["by-maintainer", "scope-violation"]) {
      const diagnosis = diagnose(parked(reason, { parks: three(reason) }));
      expect(diagnosis.recommended).toBeNull();
      expect(diagnosis.actions.some((a) => a.key === "F")).toBe(false);
    }
    const asked = diagnose(
      parked("ambiguous-spec", {
        parks: three("ambiguous-spec"),
        openQuestion: { id: "qst_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D", text: "Which one?" },
      }),
    );
    expect(asked.recommended?.key).toBe("t");
    expect(asked.actions.map((a) => [a.key, a.primary])).toEqual([
      ["F", false],
      ["t", true],
    ]);
  });

  it("puts an active run before the PR's CI, so a fix round with CI pending reads as running", () => {
    const f = facts({
      lifecycle: "In Review",
      run: run({ active: true, health: "busy", phase: "build" }),
      pr: { number: 7, checks: "pending" },
    });
    expect(ruleOf(f)).toBe("running");
  });

  it("offers the top-up as a choice of budgets, with the note required", () => {
    const action = diagnose(CASES["cap-budget"] as DiagnosisFacts).actions[0];
    expect(action?.choice).toEqual({
      flag: "--budget",
      options: [
        { label: "+25%", detail: "250,000 more tokens, 1,250,000 in all", value: "+25%" },
        { label: "+50%", detail: "500,000 more tokens, 1,500,000 in all", value: "+50%" },
      ],
    });
    expect(action?.text).toEqual({ flag: "--note", required: true });
  });

  it("uses the keys of spec 6.15, each once per item", () => {
    const allowed = new Set(["A", "B", "T", "R", "F", "D", "S", "Y", "U", "M", "N", "t"]);
    for (const [rule, f] of Object.entries(CASES)) {
      const keys = diagnose(f).actions.map((a) => a.key);
      expect({ rule, keys: [...new Set(keys)] }).toEqual({ rule, keys });
      for (const key of keys)
        expect({ rule, key, allowed: allowed.has(key) }).toMatchObject({ allowed: true });
    }
  });

  it("carries what was tried as given", () => {
    const tried = ["Resumed at 2026-12-29 08:40 UTC with the note: try again"];
    expect(diagnose(parked("conflict", { tried })).tried).toEqual(tried);
  });
});

describe("the run's pattern (spec 6.6)", () => {
  it("is null without a run, or when the numbers show no shape", () => {
    expect(runPattern(facts())).toBeNull();
    expect(runPattern(facts({ run: run() }))).toBeNull();
  });

  it("names environment for a failed setup, an unclaimed host or a lost one", () => {
    for (const r of [
      run({ setupFailed: "x" }),
      run({ hostPending: true }),
      run({ hostLost: true }),
    ]) {
      expect(runPattern(facts({ run: r }))?.name).toBe("environment");
    }
  });

  it("names retry-loop for repeated stops, repeated findings or the watchdog's loop", () => {
    const twice = [park("conflict", NOW - 5000), park("conflict")];
    expect(runPattern(parked("conflict", { parks: twice }))).toEqual({
      name: "retry-loop",
      text: "stopped 2 times with conflict",
    });
    expect(runPattern(facts({ run: run({ repeatFailures: 2 }) }))?.name).toBe("retry-loop");
    expect(runPattern(facts({ run: run({ health: "looping" }) }))?.name).toBe("retry-loop");
  });

  it("names budget for a cap that fired while the run made progress", () => {
    const pattern = runPattern(
      parked("budget-exceeded", { run: run({ criteriaMet: 2, loops: 3 }) }),
    );
    expect(pattern?.name).toBe("budget");
    expect(pattern?.text).toContain("2 of 3 criteria met");
    // No progress: not the budget shape.
    expect(
      runPattern(parked("budget-exceeded", { run: run({ criteriaMet: 0, loops: 5 }) })),
    ).toBeNull();
  });

  it("names underspecified for many questions at little spend", () => {
    expect(runPattern(facts({ run: run({ questions: 3, tokens: 100_000 }) }))).toEqual({
      name: "underspecified",
      text: "3 questions at 10% of the budget",
    });
  });

  it("names stuck-alone for high spend and no questions", () => {
    expect(runPattern(facts({ run: run({ tokens: 700_000 }) }))).toEqual({
      name: "stuck-alone",
      text: "70% of the budget spent, no questions asked",
    });
    expect(runPattern(facts({ run: run({ tokens: 700_000, questions: 1 }) }))).toBeNull();
  });
});
