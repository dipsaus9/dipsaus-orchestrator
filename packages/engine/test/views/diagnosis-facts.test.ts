// The facts a diagnosis reads (0030), on a real state database: the environment facts of a stop
// belong to the session that stopped (a host lost before an earlier resume does not explain a later
// park), an open run counts only an uncleared signal, the gate that waits on the maintainer is told
// by its kind, the box token's pause offers no command, a decided start reads as starting, and the
// why digest prints the diagnosis first, from the same facts as its lines.

import { describe, expect, it } from "bun:test";

import type { DeskItem, RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { OfficeHandle } from "../../src/db/office";
import { endRun } from "../../src/records/run-records";
import { whyOf } from "../../src/views/why";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { pass, task } from "../stories/helpers";
import { type StartedRun, startRun } from "./helpers";

const MINUTE = 60_000;

async function withStory(
  status: string,
  fn: (t: TestState, office: OfficeHandle, started: StartedRun) => Promise<void> | void,
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      pass(t, office, [task("TASK-1", { title: "A story", status: "Ready" })]);
      const started = startRun(t, office, "TASK-1", dir, { loopCap: 8 });
      if (status !== "Ready") pass(t, office, [task("TASK-1", { title: "A story", status })]);
      await fn(t, office, started);
    } finally {
      t.state.close();
    }
  });
}

function park(
  office: OfficeHandle,
  started: StartedRun,
  id: number,
  reason: string,
  at: number,
  resolvedAt: number | null = null,
): void {
  office.run(
    `insert into parks (office_id, park_id, key, story_id, run_id, reason, detail, at, resolved_at,
                        resolved_how, resolved_note)
     values ($office_id, $id, $key, 'TASK-1', $run, $reason, 'the detail', $at, $res, $how, $note)`,
    {
      id,
      key: started.key,
      run: started.run,
      reason,
      at,
      res: resolvedAt,
      how: resolvedAt === null ? null : "resume",
      note: resolvedAt === null ? null : "try again",
    },
  );
}

function hostLost(
  office: OfficeHandle,
  started: StartedRun,
  since: number,
  cleared: number | null,
): void {
  office.run(
    `insert into run_signals (office_id, run_id, signal, since, cleared_at)
     values ($office_id, $run, 'host-lost', $since, $cleared)`,
    { run: started.run, since, cleared },
  );
}

const diagnosisOf = (t: TestState, office: OfficeHandle, desk: readonly DeskItem[] = []) =>
  whyOf(office, "TASK-1", { now: t.clock.now(), desk: () => desk });

/** The desk's STARTS PAUSED item with `actions`. */
const paused = (actions: DeskItem["actions"]): DeskItem =>
  ({
    kind: "STARTS PAUSED",
    detail: "the plan limit is reached",
    fullDetail: "the plan limit is reached",
    since: "2026-12-29T08:00:00.000Z",
    blocks: ["TASK-1"],
    actions,
  }) as DeskItem;

describe("the facts of a diagnosis (0030)", () => {
  it("does not blame a host lost before an earlier resume for a later review-blocked park", () =>
    withStory("Parked", (t, office, started) => {
      // The run started at `start`; its host was lost, it parked and was resumed, then it parked again.
      const start = t.clock.now();
      t.clock.advance(60 * MINUTE);
      const now = t.clock.now();
      office.immediate(() => {
        hostLost(office, started, start + 10 * MINUTE, null);
        park(office, started, 1, "worker-failed", start + 20 * MINUTE, start + 30 * MINUTE);
        park(office, started, 2, "review-blocked", now - 5 * MINUTE);
        endRun(office, started.run as RunId, now - 5 * MINUTE, "parked");
      });
      const why = diagnosisOf(t, office);
      expect(why?.diagnosis).toMatchObject({ state: "stopped", rule: "review-blocked" });
      expect(why?.diagnosis?.pattern).toBeNull();
      expect(why?.diagnosis?.tried).toEqual([expect.stringContaining("with the note: try again")]);
      // The same loss inside the session that stopped is its cause.
      office.immediate(() => hostLost(office, started, now - 10 * MINUTE, now));
      expect(diagnosisOf(t, office)?.diagnosis).toMatchObject({
        rule: "host-lost",
        pattern: { name: "environment" },
      });
    }));

  it("does not report a setup failure of a session the maintainer resumed past", () =>
    withStory("In Progress", (t, office, started) => {
      const start = t.clock.now();
      t.clock.advance(60 * MINUTE);
      office.immediate(() => {
        office.run(
          `insert into change_log (office_id, seq, at, type, key, delta)
           values ($office_id, 9000, $at, 'engine.notice', $key, $delta)`,
          {
            at: start + 5 * MINUTE,
            key: started.key,
            delta: JSON.stringify({ code: "setup.failed", text: "bun install exited 1" }),
          },
        );
        park(office, started, 1, "worker-failed", start + 6 * MINUTE, start + 20 * MINUTE);
      });
      expect(diagnosisOf(t, office)?.diagnosis?.pattern).toBeNull();
    }));

  it("counts only an uncleared host loss for an open run", () =>
    withStory("In Progress", (t, office, started) => {
      t.clock.advance(60 * MINUTE);
      const now = t.clock.now();
      office.immediate(() => hostLost(office, started, now - 20 * MINUTE, now - 10 * MINUTE));
      expect(diagnosisOf(t, office)?.diagnosis?.pattern).toBeNull();
      office.immediate(() => hostLost(office, started, now - 5 * MINUTE, null));
      expect(diagnosisOf(t, office)?.diagnosis?.pattern?.name).toBe("environment");
    }));

  it("tells a merge gate from a test gate that waits on the maintainer", () =>
    withStory("In Review", (t, office, started) => {
      const gate = (id: string, kind: string, at: number): void => {
        office.run(
          `insert into gates (office_id, gate_id, kind, key, run_id, opened_at, waiting_on, summary)
           values ($office_id, $id, $kind, $key, $run, $at, 'maintainer', $summary)`,
          { id, kind, key: started.key, run: started.run, at, summary: `${kind} waits for you` },
        );
      };
      office.immediate(() => {
        endRun(office, started.run as RunId, t.clock.now(), "done");
        gate("gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C1A", "test", t.clock.now());
      });
      const test = diagnosisOf(t, office)?.diagnosis;
      expect(test?.rule).toBe("merge-gate");
      expect(test?.actions.map((a) => [a.key, a.argv.slice(0, 3)])).toEqual([
        ["S", ["test", "TASK-1", "--office"]],
        ["A", ["test", "pass", "TASK-1"]],
        ["B", ["test", "fail", "TASK-1"]],
      ]);
      office.immediate(() => gate("gat_01J9ZK5Q8W3V4X6Y7Z8A9B0C1B", "merge", t.clock.now() + 1));
      const merge = diagnosisOf(t, office)?.diagnosis;
      expect(merge?.actions.map((a) => [a.key, a.argv[0]])).toEqual([
        ["A", "approve"],
        ["B", "reject"],
      ]);
    }));

  it("offers the desk's own lift of the starts paused, and none for the box token's pause", () =>
    withStory("Ready", (t, office, started) => {
      office.immediate(() => endRun(office, started.run as RunId, t.clock.now(), "dropped"));
      const lift = diagnosisOf(t, office, [
        paused([{ command: "daemon.resumeStarts", cli: "dipo daemon resume-starts" }]),
      ])?.diagnosis;
      expect(lift?.rule).toBe("starts-paused");
      expect(lift?.actions.map((a) => a.argv)).toEqual([["daemon", "resume-starts"]]);
      const sticky = diagnosisOf(t, office, [paused([])])?.diagnosis;
      expect(sticky?.rule).toBe("starts-paused");
      expect(sticky?.actions).toEqual([]);
    }));

  it("reads a decided start without a run as starting", () =>
    withStory("Ready", (t, office, started) => {
      office.immediate(() => {
        endRun(office, started.run as RunId, t.clock.now(), "dropped");
        office.run(
          `insert into run_starts (office_id, run_id, key, story_id, agent_id, tier, model, loop_cap,
             started_at, role)
           values ($office_id, 'run_01J9ZK5Q8W3V4X6Y7Z8A9B0C9S', $key, 'TASK-1',
                   'agt_01J9ZK5Q8W3V4X6Y7Z8A9B0C9S', 'S', 'haiku', 3, $at, 'developer')`,
          { key: started.key, at: t.clock.now() },
        );
      });
      expect(diagnosisOf(t, office)?.diagnosis).toMatchObject({
        state: "running",
        rule: "starting",
      });
    }));

  it("prints the diagnosis first in the digest, before the verdict", () =>
    withStory("Parked", (t, office, started) => {
      office.immediate(() => {
        park(office, started, 1, "conflict", t.clock.now());
        endRun(office, started.run as RunId, t.clock.now(), "parked");
      });
      const why = diagnosisOf(t, office);
      expect(why?.lines[0]).toBe(`diagnosis: stopped; ${why?.diagnosis?.cause} (rule conflict)`);
      const verdict = why?.lines.findIndex((line) => line.startsWith("verdict:")) ?? -1;
      expect(verdict).toBeGreaterThan(0);
    }));
});
