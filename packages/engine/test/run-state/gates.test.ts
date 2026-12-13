// Merge gates as data and records (0002): each waiting condition
// makes the gate wait for the maintainer and none decides it by rule; the summary names why it
// waits, and for a flagged story the manual test-plan entries and the worktree; the wait labels
// always hold `autorelease: pending`; a gate opened by rule is decided and recorded at once; a hand
// merge decides the open gate with the note "merged on the host".

import { afterEach, describe, expect, it } from "bun:test";

import { type GateId } from "@dipsaus-orchestrator/contract";

import {
  AUTORELEASE_LABEL,
  decideOnHandMerge,
  HAND_MERGE_NOTE,
  waitLabelsOn,
  type MergeWait,
  mergeGate,
  mergeGateSummary,
  mergeWaits,
  openMaintainerMergeGate,
  openMergeGate,
} from "../../src/run-state";
import { storyVerdicts } from "../../src/overview/feature";
import { waitLine } from "../../src/run-state/gates";
import { addAgent, type RoundsWorld, roundsWorld, storyRun } from "../run/rounds-helpers";

const HEAD = "1".repeat(40);
const MET = [{ n: 1, status: "met" as const, evidence: "fine" }];
const NONE = { autoMerge: true, testBeforeMerge: false, waitLabels: [] };

describe("mergeWaits", () => {
  it("decides by rule when nothing makes the gate wait", () => {
    expect(mergeWaits({ ...NONE, verdict: { criteria: MET, override: null } })).toEqual([]);
  });

  it("waits for each waiting condition", () => {
    const verdict = { criteria: MET, override: null };
    expect(mergeWaits({ ...NONE, autoMerge: false, verdict })).toEqual([{ kind: "autoMergeOff" }]);
    expect(mergeWaits({ ...NONE, testBeforeMerge: true, verdict })).toEqual([
      { kind: "testBeforeMerge" },
    ]);
    expect(
      mergeWaits({
        ...NONE,
        verdict: {
          criteria: [...MET, { n: 2, status: "maintainer", evidence: "an approval" }],
          override: null,
        },
      }),
    ).toEqual([{ kind: "maintainerCriteria", criteria: [2] }]);
    expect(
      mergeWaits({ ...NONE, verdict: { criteria: MET, override: { note: "ok", at: 1 } } }),
    ).toEqual([{ kind: "override" }]);
    expect(mergeWaits({ ...NONE, waitLabels: ["hold"], verdict })).toEqual([
      { kind: "waitLabel", labels: ["hold"] },
    ]);
  });
});

describe("waitLabelsOn", () => {
  it("always holds autorelease: pending, and the office's wait labels, in any case", () => {
    expect(waitLabelsOn(["autorelease: pending", "bug"], [])).toEqual([AUTORELEASE_LABEL]);
    expect(waitLabelsOn(["Hold", "bug"], ["hold"])).toEqual(["Hold"]);
    expect(waitLabelsOn(["bug"], ["hold"])).toEqual([]);
  });
});

describe("mergeGateSummary", () => {
  const pr = { number: 7, url: "https://github.com/o/r/pull/7" };

  it("says dipo merges when nothing waits", () => {
    expect(mergeGateSummary({ story: "DIPO-7", pr, head: HEAD, waits: [] })).toContain(
      "dipo commits the close-out and turns GitHub's auto-merge on",
    );
  });

  it("sends a head dipo did not push to a hand merge or a discard", () => {
    const text = mergeGateSummary({
      story: "DIPO-7",
      pr,
      head: HEAD,
      waits: [{ kind: "foreignHead", head: "f".repeat(40) }],
    });
    expect(text).toContain(`its head on GitHub is ${"f".repeat(12)}, which dipo did not push`);
    expect(text).toContain(
      "merge it by hand on GitHub, or discard the story with `dipo discard DIPO-7`",
    );
    expect(text).not.toContain("dipo approve");
  });

  it("names why it waits and what to do", () => {
    const text = mergeGateSummary({
      story: "DIPO-7",
      pr,
      head: HEAD,
      waits: [{ kind: "autoMergeOff" }, { kind: "maintainerCriteria", criteria: [3] }],
    });
    expect(text).toContain("merge.autoMerge is off");
    expect(text).toContain("#3");
    expect(text).toContain("dipo approve DIPO-7");
    expect(text).toContain("dipo reject DIPO-7 --note <text>");
  });

  it("lists a flagged story's manual test-plan entries and the dipo test line (DIPO-309)", () => {
    const text = mergeGateSummary({
      story: "DIPO-7",
      pr,
      head: HEAD,
      waits: [{ kind: "testBeforeMerge" }],
      manual: [
        { check: "Open the TUI", expect: "the greeting shows" },
        { check: "Run dipo watch" },
      ],
    });
    expect(text).toContain("1. Open the TUI (expect: the greeting shows)");
    expect(text).toContain("2. Run dipo watch");
    expect(text).toContain(`No test is recorded for ${HEAD.slice(0, 12)}.`);
    expect(text).toContain("`dipo test DIPO-7`");
    expect(text).not.toContain("worktree");
  });

  it("says a flagged story's new head needs a new test, and shows an unflagged story's result (DIPO-309)", () => {
    const older = "0".repeat(40);
    const flagged = mergeGateSummary({
      story: "DIPO-7",
      pr,
      head: HEAD,
      waits: [{ kind: "testBeforeMerge" }],
      test: { result: "pass", head: older, note: null },
    });
    expect(flagged).toContain("the new head needs a new test");
    expect(flagged).toContain(`a pass at ${older.slice(0, 12)}`);
    const unflagged = mergeGateSummary({
      story: "DIPO-7",
      pr,
      head: HEAD,
      waits: [],
      test: { result: "fail", head: HEAD, note: "Esc  does\nnot go back" },
    });
    expect(unflagged).toContain(
      `The maintainer's test of ${HEAD.slice(0, 12)} failed: Esc does not go back.`,
    );
    const waiting = mergeGateSummary({
      story: "DIPO-7",
      pr,
      head: HEAD,
      waits: [{ kind: "waitLabel", labels: ["hold"] }],
      test: { result: "pass", head: HEAD, note: null },
    });
    expect(waiting).toContain(`The maintainer's test of ${HEAD.slice(0, 12)} passed.`);
    expect(waiting).not.toContain("dipo test");
  });

  it("names a hand merge as the only way for autorelease: pending", () => {
    const text = mergeGateSummary({
      story: "DIPO-7",
      pr,
      head: HEAD,
      waits: [{ kind: "waitLabel", labels: [AUTORELEASE_LABEL] }],
    });
    expect(text).toContain("merge it by hand on GitHub");
    expect(text).not.toContain("dipo approve");
  });
});

describe("the gate records", () => {
  let w: RoundsWorld;
  afterEach(() => w?.close());

  it("records a gate opened by rule as approved, with gate.reached and gate.decided", async () => {
    w = await roundsWorld("merge-gates-");
    const story = storyRun(w, { story: "DIPO-7" });
    addAgent(w, story.run, "developer", false);
    const made = w.office.immediate(() =>
      openMergeGate(w.office, w.t.ids, {
        runId: story.run,
        key: story.key,
        head: HEAD,
        waits: [],
        summary: "merges",
        phase: "merge",
        at: 5,
      }),
    );
    expect(made.gate).toMatchObject({
      head: HEAD,
      waitingOn: "rule",
      decision: { decision: "approved", by: "rule", note: null, at: 5 },
    });
    expect(made.entries.map((entry) => entry.type)).toEqual([
      "work.output",
      "work.phase",
      "gate.reached",
      "gate.decided",
    ]);
    // The audit trail shows the merge decision.
    expect(storyVerdicts(w.office, story.key)).toEqual([
      expect.objectContaining({ kind: "merge", decision: "approved", by: "rule" }),
    ]);
    expect(openMaintainerMergeGate(w.office, story.key)).toBeNull();
  });

  it("decides the open gate approved by the maintainer with 'merged on the host' after a hand merge", async () => {
    w = await roundsWorld("merge-gates-");
    const story = storyRun(w, { story: "DIPO-7" });
    addAgent(w, story.run, "developer", false);
    const gate: GateId = w.office.immediate(
      () =>
        openMergeGate(w.office, w.t.ids, {
          runId: story.run,
          key: story.key,
          head: HEAD,
          waits: [{ kind: "autoMergeOff" }],
          summary: "waits",
          phase: "merge",
          at: 5,
        }).gate.gate,
    );
    expect(openMaintainerMergeGate(w.office, story.key)?.gate).toBe(gate);
    const entries = w.office.immediate(() => decideOnHandMerge(w.office, story.key, 9));
    expect(entries).toEqual([
      expect.objectContaining({
        type: "gate.decided",
        delta: { gate, decision: "approved", by: "maintainer", note: HAND_MERGE_NOTE },
      }),
    ]);
    expect(mergeGate(w.office, gate)?.decision).toEqual({
      decision: "approved",
      by: "maintainer",
      note: HAND_MERGE_NOTE,
      at: 9,
    });
    // Nothing is open any more.
    expect(w.office.immediate(() => decideOnHandMerge(w.office, story.key, 10))).toEqual([]);
  });
});

describe("the no-required-checks reason (DIPO-628)", () => {
  const verdict = { criteria: MET, override: null };
  const reason = (passedChecks: string[]) => {
    const [wait] = mergeWaits({ ...NONE, verdict, noRequiredChecks: true, passedChecks });
    return waitLine(wait as MergeWait);
  };

  it("names the checks that passed and where to set one", () => {
    const line = reason(["ci", "lint"]);
    expect(line).toContain('"ci", "lint"');
    expect(line).toContain("branch protection or ruleset, under required status checks");
  });

  it("says the head ran none yet", () => {
    expect(reason([])).toContain("ran no passing check yet");
  });

  it("adds nothing when the base requires a check", () => {
    expect(mergeWaits({ ...NONE, verdict, passedChecks: ["ci"] })).toEqual([]);
  });
});
