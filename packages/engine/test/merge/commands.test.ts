// `gate.approve` and `gate.reject` on merge gates (0002) on a migrated state database built from
// fixtures: approve decides a waiting gate approved by the maintainer and kicks the auto-merge;
// reject decides it rejected and starts a fix round with the note; both answer
// gate.notWaitingOnMaintainer for a gate decided by rule; approve answers gate.handMergeOnly for a
// PR labelled autorelease: pending and for one whose head on GitHub dipo did not push; on the override gate of a story parked
// review-blocked, approve needs a note and records the override, resolves the park as override and
// returns the story to In Review with no session. The branch write is a fake.

import { afterEach, describe, expect, it } from "bun:test";

import {
  type GateId,
  type OfficeId,
  type RequestId,
  type RunId,
} from "@dipsaus-orchestrator/contract";

import { insertPark } from "../run/park-fixture";
import { appendEntries, type NewEntry } from "../../src/changelog/log";
import { CommandError } from "../../src/commands/errors";
import type { AsyncCommandContext } from "../../src/commands/registry";
import { OFFICE_DEFAULTS } from "../../src/config";
import { MergeGates, type MergeGatesDeps } from "../../src/merge";
import { gatePrecheck } from "../../src/run-state/gate-precheck";
import { cardPrechecks } from "../../src/run/card-prechecks";
import { decideMergeGate, mergeGate, mergeGatesOfRun } from "../../src/run-state";
import { supersedeMergeGate } from "../../src/run-state/gates";
import { reviewVerdictOfGate } from "../../src/review/store";
import type { ParkBranchRequest, UnparkBranchRequest } from "../../src/run/park";
import { findRun, runPhase, runSteps } from "../../src/records/run-records";

import { APPROVED, C1, H1, PR, type StoryWorld, storyWorld } from "./story-helpers";
import { backlogLayout } from "../story-store/backlog";

let s: StoryWorld;

afterEach(() => s?.close());

interface Gates {
  readonly gates: MergeGates;
  readonly kicks: OfficeId[];
  readonly rejects: { run: RunId; gateId: string; note: string }[];
  readonly lifts: UnparkBranchRequest[];
  readonly entries: NewEntry[];
  /** The parks the override put back on the branch. */
  readonly reparks: ParkBranchRequest[];
  /** The next commit throws, after the branch work. */
  failCommit: boolean;
  ctx(): AsyncCommandContext;
}

function gatesOf(world: StoryWorld, extra: Partial<MergeGatesDeps> = {}): Gates {
  const reparks: ParkBranchRequest[] = [];
  const kicks: OfficeId[] = [];
  const rejects: Gates["rejects"] = [];
  const lifts: UnparkBranchRequest[] = [];
  const entries: NewEntry[] = [];
  const gates = new MergeGates({
    stories: backlogLayout,
    labels: world.host,
    unpark: {
      lift: async (_office, request) => {
        lifts.push(request);
        return { commit: "u".repeat(40), pushed: true, pushError: null };
      },
    },
    reject: async (_office, run, reject) => {
      rejects.push({ run, ...reject });
      return true;
    },
    kick: (office) => kicks.push(office),
    holds: (office, gate, head) => world.merge.gateHolds(office, gate, head),
    view: world.host,
    repark: {
      write: async (_office, request) => {
        reparks.push(request);
        return {
          commit: "p".repeat(40),
          lastGoodCommit: "u".repeat(40),
          from: "In Review",
          pushed: true,
          pushError: null,
        };
      },
    },
    ...extra,
  });
  const self = { failCommit: false };
  const office = world.w.office;
  return {
    gates,
    kicks,
    rejects,
    lifts,
    entries,
    reparks,
    get failCommit() {
      return self.failCommit;
    },
    set failCommit(value) {
      self.failCommit = value;
    },
    ctx: () => {
      const now = world.w.t.clock.now();
      return {
        office,
        clock: world.w.t.clock,
        ids: world.w.t.ids,
        requestId: "req_1" as RequestId,
        origin: { kind: "cli" } as never,
        now,
        stories: new Map(),
        commit: (fn) => {
          if (self.failCommit) throw new Error("database is locked");
          office.immediate(() => {
            const made = [...(fn() ?? [])];
            entries.push(...made);
            appendEntries(office, made, { at: now });
          });
        },
      };
    },
  };
}

async function refused(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof CommandError) return error.error.code;
    throw error;
  }
  throw new Error("expected a refusal");
}

/** A world whose merge gate waits for the maintainer (`merge.autoMerge` off). */
async function waiting(): Promise<GateId> {
  s = await storyWorld();
  s.config = { ...OFFICE_DEFAULTS, merge: { ...OFFICE_DEFAULTS.merge, autoMerge: false } };
  await s.tick();
  const gate = mergeGatesOfRun(s.w.office, s.run)[0];
  if (gate === undefined) throw new Error("no gate opened");
  return gate.gate;
}

describe("gate.approve", () => {
  it("decides the waiting merge gate approved by the maintainer, with the note, and kicks the auto-merge", async () => {
    const gate = await waiting();
    const g = gatesOf(s);
    const out = await g.gates.approve(g.ctx(), { gate, note: "tested by hand" });
    expect(out.result).toEqual({ gate, decision: "approved" });
    expect(mergeGate(s.w.office, gate)?.decision).toMatchObject({
      decision: "approved",
      by: "maintainer",
      note: "tested by hand",
    });
    expect(g.entries.map((entry) => entry.type)).toEqual(["gate.decided"]);
    expect(g.kicks).toEqual([s.officeId]);
    // Auto-merge goes on at the next round.
    await s.tick();
    expect(s.host.armedAt).toEqual([{ number: PR, head: C1 }]);
  });

  it("answers gate.handMergeOnly for a PR whose head on GitHub dipo did not push", async () => {
    const gate = await waiting();
    s.host.set(PR, { headSha: "9".repeat(40) });
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate }))).toBe("gate.handMergeOnly");
    expect(mergeGate(s.w.office, gate)?.decision).toBeNull();
  });

  it("answers gate.handMergeOnly for a PR labelled autorelease: pending", async () => {
    const gate = await waiting();
    s.host.prLabelsOf.set(PR, ["autorelease: pending"]);
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate }))).toBe("gate.handMergeOnly");
    expect(mergeGate(s.w.office, gate)?.decision).toBeNull();
  });

  it("answers gate.handMergeOnly for a gate whose PR changes the release path; reject still decides it (DIPO-331)", async () => {
    s = await storyWorld();
    s.git.release.set(H1, [".github/workflows/ci.yml"]);
    await s.tick();
    const gate = mergeGatesOfRun(s.w.office, s.run)[0]!.gate;
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate, note: "looks fine" }))).toBe(
      "gate.handMergeOnly",
    );
    expect(mergeGate(s.w.office, gate)?.decision).toBeNull();
    expect(g.kicks).toEqual([]);
    const out = await g.gates.reject(g.ctx(), { gate, note: "leave CI alone" });
    expect(out.result).toEqual({ gate, decision: "rejected" });
    expect(g.rejects).toEqual([{ run: s.run, gateId: gate, note: "leave CI alone" }]);
  });

  it("keeps a ci-change story's PR that changes a workflow file a hand merge: approve refuses it and dipo never merges it (DIPO-617)", async () => {
    s = await storyWorld();
    s.w.office.immediate(() =>
      s.w.office.run(
        `insert into backlog_mirror (office_id, key, content_hash, kind, status, title, labels,
           read_at, source)
         values ($office_id, $key, 'h', 'task', 'In Review', 'A story', $labels, 0, 'branch')
         on conflict (office_id, key) do update set labels = excluded.labels`,
        { key: s.key, labels: JSON.stringify(["tier:L", "role:developer", "ci-change"]) },
      ),
    );
    s.git.release.set(H1, [".github/workflows/ci.yml"]);
    await s.tick();
    const opened = mergeGatesOfRun(s.w.office, s.run)[0]!;
    expect(opened).toMatchObject({ handMerge: "release-path", decision: null });
    expect(opened.summary).toContain("the maintainer merges it by hand on GitHub");
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate: opened.gate, note: "fine" }))).toBe(
      "gate.handMergeOnly",
    );
    await s.tick();
    expect(mergeGate(s.w.office, opened.gate)?.decision).toBeNull();
    expect(s.host.armedAt).toEqual([]);
    expect(g.kicks).toEqual([]);
  });

  it("answers gate.notWaitingOnMaintainer for a gate decided by rule, and for one decided already", async () => {
    s = await storyWorld();
    await s.tick();
    const rule = mergeGatesOfRun(s.w.office, s.run)[0]!.gate;
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate: rule }))).toBe(
      "gate.notWaitingOnMaintainer",
    );
    expect(await refused(g.gates.reject(g.ctx(), { gate: rule, note: "no" }))).toBe(
      "gate.notWaitingOnMaintainer",
    );
    expect(await refused(g.gates.approve(g.ctx(), { gate: "gat_unknown" as GateId }))).toBe(
      "gate.notWaitingOnMaintainer",
    );
  });
});

describe("gate.reject", () => {
  it("decides the gate rejected with the note and starts a fix round with it", async () => {
    const gate = await waiting();
    const g = gatesOf(s);
    const out = await g.gates.reject(g.ctx(), { gate, note: "The greeting is wrong." });
    expect(out.result).toEqual({ gate, decision: "rejected" });
    expect(mergeGate(s.w.office, gate)?.decision).toMatchObject({
      decision: "rejected",
      by: "maintainer",
      note: "The greeting is wrong.",
    });
    expect(g.rejects).toEqual([{ run: s.run, gateId: gate, note: "The greeting is wrong." }]);
    // A second decision on the same gate is refused.
    expect(await refused(g.gates.approve(g.ctx(), { gate }))).toBe("gate.notWaitingOnMaintainer");
  });
});

/** A world whose story parked review-blocked; the auto-merge opened its override gate. */
async function blocked(): Promise<GateId> {
  s = await storyWorld({
    judged: {
      ...APPROVED,
      verdict: "blocked",
      criteria: [
        { n: 1, status: "met", evidence: "fine" },
        { n: 2, status: "unmet", evidence: "nothing checks an empty name" },
      ],
    },
  });
  s.w.office.immediate(() => {
    insertPark(s.w.office, {
      parkId: 1,
      key: s.key,
      story: "DIPO-7",
      runId: s.run,
      reason: "review-blocked",
      from: "In Review",
      detail: "blocked",
      at: 0,
    });
    s.w.office.run(
      "update runs set end_kind = 'parked' where office_id = $office_id and run_id = $run",
      { run: s.run },
    );
  });
  await s.tick();
  return mergeGatesOfRun(s.w.office, s.run)[0]!.gate;
}

describe("approving past a blocked review", () => {
  it("answers gate.noteRequired without a note", async () => {
    const gate = await blocked();
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate }))).toBe("gate.noteRequired");
    expect(await refused(g.gates.approve(g.ctx(), { gate, note: "  " }))).toBe("gate.noteRequired");
    expect(g.lifts).toEqual([]);
  });

  it("with a note records the override, resolves the park as override and returns the story to In Review", async () => {
    const gate = await blocked();
    const g = gatesOf(s);
    await g.gates.approve(g.ctx(), { gate, note: "The empty name cannot happen here." });
    // The park lifted on the branch, back to In Review.
    expect(g.lifts).toEqual([
      expect.objectContaining({ story: "DIPO-7", branch: "DIPO-7/a-story", to: "In Review" }),
    ]);
    expect(mergeGate(s.w.office, gate)?.decision).toMatchObject({
      decision: "approved",
      by: "maintainer",
      note: "The empty name cannot happen here.",
    });
    expect(reviewVerdictOfGate(s.w.office, s.verdict.gate)?.override).toMatchObject({
      note: "The empty name cannot happen here.",
    });
    expect(runSteps(s.w.office, s.run).filter((step) => step.kind === "override")).toHaveLength(1);
    const park = s.w.office.get<{ resolved_how: string | null }>(
      "select resolved_how from parks where office_id = $office_id and park_id = 1",
    );
    expect(park?.resolved_how).toBe("override");
    // In Review with no session: the run stands open again, in phase merge.
    expect(findRun(s.w.office, s.run)).toMatchObject({ ending: null });
    expect(findRun(s.w.office, s.run)?.endedAt).not.toBeNull();
    expect(runPhase(s.w.office, s.run)).toBe("merge");
    expect(
      s.w.office.get("select 1 from agents where office_id = $office_id and ended_at is null"),
    ).toBeNull();
    expect(g.entries.find((entry) => entry.type === "story.state")?.delta).toMatchObject({
      from: "Parked",
      to: "In Review",
    });
    expect(g.kicks).toEqual([s.officeId]);
    // The override gate is the merge decision: green checks on the head turn auto-merge on.
    await s.tick();
    expect(s.host.armedAt).toEqual([{ number: PR, head: C1 }]);
  });

  it("refuses the override of a story whose run is still open, before the branch changes", async () => {
    const gate = await blocked();
    // A crash, or a review-blocked park written by hand, left the run open beside the park.
    s.w.office.immediate(() =>
      s.w.office.run(
        "update runs set ended_at = null, end_kind = null where office_id = $office_id and run_id = $run",
        { run: s.run },
      ),
    );
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate, note: "Merge it." }))).toBe(
      "gate.notWaitingOnMaintainer",
    );
    expect(g.lifts).toEqual([]);
    expect(mergeGate(s.w.office, gate)?.decision).toBeNull();
    expect(runSteps(s.w.office, s.run).filter((step) => step.kind === "override")).toEqual([]);
    const park = s.w.office.get<{ resolved_at: number | null }>(
      "select resolved_at from parks where office_id = $office_id and park_id = 1",
    );
    expect(park?.resolved_at).toBeNull();
    expect(findRun(s.w.office, s.run)).toMatchObject({ endedAt: null, ending: null });
  });

  it("leaves the story parked when the override is rejected", async () => {
    const gate = await blocked();
    const g = gatesOf(s);
    await g.gates.reject(g.ctx(), { gate, note: "Fix it first." });
    expect(g.rejects).toEqual([]);
    const park = s.w.office.get<{ resolved_at: number | null }>(
      "select resolved_at from parks where office_id = $office_id and park_id = 1",
    );
    expect(park?.resolved_at).toBeNull();
  });
});

describe("a gate decided only for the head it holds for", () => {
  it("refuses approve and reject when the story PR moved to a head the gate does not hold for", async () => {
    const gate = await waiting();
    // A push to the PR with new code that has no verdict.
    const H2 = "2".repeat(40);
    s.w.office.immediate(() =>
      s.w.office.run("update story_prs set head_sha = $head where office_id = $office_id", {
        head: H2,
      }),
    );
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate }))).toBe("gate.notWaitingOnMaintainer");
    expect(await refused(g.gates.reject(g.ctx(), { gate, note: "x" }))).toBe(
      "gate.notWaitingOnMaintainer",
    );
    expect(mergeGate(s.w.office, gate)?.decision).toBeNull();
    expect(g.rejects).toEqual([]);
  });

  it("decides a gate for a later head its verdict holds for (a task-file commit on top)", async () => {
    const gate = await waiting();
    const C2 = "3".repeat(40);
    s.git.trees.set(C2, "tree-1");
    s.w.office.immediate(() =>
      s.w.office.run("update story_prs set head_sha = $head where office_id = $office_id", {
        head: C2,
      }),
    );
    // dipo pushed it: GitHub shows the same head.
    s.host.set(PR, { headSha: C2 });
    const g = gatesOf(s);
    expect((await g.gates.approve(g.ctx(), { gate })).result.decision).toBe("approved");
  });
});

describe("an override that cannot be recorded after its lift", () => {
  it("puts the park back on the branch and reports it", async () => {
    const gate = await blocked();
    const g = gatesOf(s);
    g.failCommit = true;
    await expect(g.gates.approve(g.ctx(), { gate, note: "fine" })).rejects.toThrow(
      "dipo put the park back on the branch",
    );
    expect(g.lifts).toHaveLength(1);
    expect(g.reparks).toEqual([
      expect.objectContaining({ story: "DIPO-7", reason: "review-blocked", note: "blocked" }),
    ]);
    expect(mergeGate(s.w.office, gate)?.decision).toBeNull();
  });

  it("lifts nothing when the gate was decided right before the lift", async () => {
    const gate = await blocked();
    const g = gatesOf(s, {
      // The PR moved on (the park commit); while its head is read, another client decides.
      holds: async (office, held) => {
        office.immediate(() =>
          decideMergeGate(office, held.gate, {
            decision: "rejected",
            by: "maintainer",
            note: "no",
            at: 1,
          }),
        );
        return true;
      },
    });
    s.w.office.immediate(() =>
      s.w.office.run("update story_prs set head_sha = $head where office_id = $office_id", {
        head: "4".repeat(40),
      }),
    );
    expect(await refused(g.gates.approve(g.ctx(), { gate, note: "fine" }))).toBe(
      "gate.notWaitingOnMaintainer",
    );
    expect(g.lifts).toEqual([]);
  });
});

describe("the precheck a chat card shares with approve and reject (DIPO-604, 0026)", () => {
  const sources = {
    resumption: () => undefined,
    workRun: () => undefined,
    update: () => null,
    startsPaused: () => undefined,
    unavailable: () => null,
    stories: {} as never,
    lane: () => undefined,
    nextUp: () => undefined,
  };

  it("gives the card the gate and its head, and the handler refuses what the precheck refuses", async () => {
    const gate = await waiting();
    const checks = cardPrechecks(s.w.office, sources);
    const head = mergeGate(s.w.office, gate)!.head.slice(0, 12);
    expect(checks.approve("DIPO-7", {})).toMatchObject({ ok: true, args: { gate, head } });
    expect(checks.reject("DIPO-7", { note: "no" })).toMatchObject({
      ok: true,
      args: { gate, head },
    });
    // The same refusal from both, for a reject without a note.
    const noNote = checks.reject("DIPO-7", { note: "  " });
    expect(noNote).toMatchObject({ ok: false });
    const g = gatesOf(s);
    expect(await refused(g.gates.reject(g.ctx(), { gate, note: "  " }))).toBe("gate.noteRequired");
    expect(
      (gatePrecheck(s.w.office, gate, { decision: "reject", note: "  " }) as CommandError).message,
    ).toBe((noNote as { refusal: string }).refusal);
  });

  it("refuses the card for a gate decided by rule, with the handler's own words", async () => {
    s = await storyWorld();
    await s.tick();
    const rule = mergeGatesOfRun(s.w.office, s.run)[0]!.gate;
    const checks = cardPrechecks(s.w.office, sources);
    expect(checks.approve("DIPO-7", {})).toMatchObject({
      ok: false,
      refusal: expect.stringContaining("no merge gate of DIPO-7 waits"),
    });
    const g = gatesOf(s);
    const refusal = gatePrecheck(s.w.office, rule, { decision: "approve" }) as CommandError;
    expect(refusal.error.code).toBe("gate.notWaitingOnMaintainer");
    expect(await refused(g.gates.approve(g.ctx(), { gate: rule }))).toBe(refusal.error.code);
  });

  it("keeps the release-path gate refused by gate.approve, at the card and at the handler", async () => {
    s = await storyWorld();
    s.git.release.set(H1, [".github/workflows/ci.yml"]);
    await s.tick();
    const gate = mergeGatesOfRun(s.w.office, s.run)[0]!.gate;
    const checks = cardPrechecks(s.w.office, sources);
    expect(checks.approve("DIPO-7", { note: "ok" })).toMatchObject({
      ok: false,
      refusal: expect.stringContaining("release path"),
    });
    const g = gatesOf(s);
    expect(await refused(g.gates.approve(g.ctx(), { gate, note: "ok" }))).toBe(
      "gate.handMergeOnly",
    );
  });

  it("refuses the Yes of an approve or reject whose head moved, with the head moved message, and sends nothing", async () => {
    const gate = await waiting();
    const checks = cardPrechecks(s.w.office, sources);
    const bound = checks.approve("DIPO-7", {}) as unknown as { args: { head: string } };
    const { head } = bound.args;
    // The card was read: now a push gives the PR a new head.
    const H2 = "2".repeat(40);
    s.w.office.immediate(() =>
      s.w.office.run("update story_prs set head_sha = $head where office_id = $office_id", {
        head: H2,
      }),
    );
    const g = gatesOf(s);
    for (const attempt of [
      () => g.gates.approve(g.ctx(), { gate, head }),
      () => g.gates.reject(g.ctx(), { gate, note: "x", head }),
    ]) {
      const error = await attempt().then(
        () => null,
        (thrown: unknown) => thrown as CommandError,
      );
      expect(error?.error.code).toBe("gate.notWaitingOnMaintainer");
      expect(error?.message).toContain("the head moved: review the new gate");
    }
    expect(mergeGate(s.w.office, gate)?.decision).toBeNull();
    expect(g.kicks).toEqual([]);
    expect(g.rejects).toEqual([]);
    expect(g.entries).toEqual([]);
  });

  it("refuses the Yes with the head moved message when the gate was superseded by a new head", async () => {
    const gate = await waiting();
    const head = mergeGate(s.w.office, gate)!.head.slice(0, 12);
    s.w.office.immediate(() =>
      supersedeMergeGate(s.w.office, gate, "2".repeat(40), s.w.t.clock.now()),
    );
    const g = gatesOf(s);
    const error = await g.gates.approve(g.ctx(), { gate, head }).then(
      () => null,
      (thrown: unknown) => thrown as CommandError,
    );
    expect(error?.message).toContain("the head moved: review the new gate");
    expect(g.kicks).toEqual([]);
  });

  it("decides a gate whose head is the one the card showed", async () => {
    const gate = await waiting();
    const head = mergeGate(s.w.office, gate)!.head.slice(0, 12);
    const g = gatesOf(s);
    expect((await g.gates.approve(g.ctx(), { gate, head })).result.decision).toBe("approved");
  });
});
