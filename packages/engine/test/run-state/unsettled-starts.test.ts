// A place start that has not settled (DIPO-606, 0002): the drain claims a place in a serialized
// step and runs the starter outside it, so a start that waits (for the auto-merge queue, a box)
// holds its slot but never the serialized queue. A second drain meanwhile starts no more sessions
// than `caps.parallelRuns` allows and never the same run twice, and a start past its deadline logs
// one warning. Real Places on a migrated state database built from fixtures under DIPO_TMP; the
// starters are fakes the test settles by hand.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import type { OfficeId, RunId } from "@dipsaus-orchestrator/contract";

import { findRun } from "../../src/records";
import { PLACE_START_DEADLINE_MS, Places, START_KINDS, stopAtInReview } from "../../src/run-state";
import { addAgent, type RoundsWorld, roundsWorld, storyRun } from "../run/rounds-helpers";

let w: RoundsWorld;

beforeEach(async () => {
  w = await roundsWorld("unsettled-");
});

afterEach(() => w.close());

const officeId = (): OfficeId => w.office.officeId as OfficeId;

/** A story run reopened for a fix round, waiting for the worker place since `since`. */
function waitingFix(story: string, since: number): RunId {
  const s = storyRun(w, { story });
  addAgent(w, s.run, "developer", false);
  w.office.immediate(() => {
    stopAtInReview(w.office, s.run, w.t.clock.now());
    w.office.run(
      `update runs set ended_at = null, end_kind = null, waiting = $kind, waiting_since = $at
        where office_id = $office_id and run_id = $run`,
      { run: s.run, kind: START_KINDS.fix, at: since },
    );
  });
  return s.run;
}

interface Gate {
  readonly run: RunId;
  open(ok: boolean): void;
}

/** Places whose fix starter waits until the test opens its gate; each call is recorded. */
function places(limit: number) {
  const calls: RunId[] = [];
  const gates: Gate[] = [];
  const warned: { message: string; fields: Readonly<Record<string, unknown>> }[] = [];
  const built = new Places({
    clock: w.t.clock,
    offices: { get: () => w.office },
    limit: () => limit,
    starters: {
      fix: (_office, run) => {
        calls.push(run.runId);
        const { promise, resolve } = Promise.withResolvers<boolean>();
        gates.push({
          run: run.runId,
          open: (ok) => {
            if (ok) addAgent(w, run.runId, "developer", true);
            resolve(ok);
          },
        });
        return promise;
      },
    },
    warn: (message, fields) => warned.push({ message, fields }),
  });
  return { places: built, calls, gates, warned };
}

/** Lets every pending microtask and serialized step run. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe("a second drain while a start is unsettled (DIPO-606)", () => {
  it("with caps.parallelRuns 1 starts no second session, and the next one once the first ended", async () => {
    const first = waitingFix("DIPO-1", 1);
    const second = waitingFix("DIPO-2", 2);
    const p = places(1);
    const draining = p.places.drain(officeId());
    await flush();
    expect(p.calls).toEqual([first]);
    // The first start waits; its claim holds the one slot.
    expect(findRun(w.office, first)?.waiting).toBeNull();
    const again = p.places.drain(officeId());
    await flush();
    expect(p.calls).toEqual([first]);
    expect(findRun(w.office, second)?.waiting).toBe(START_KINDS.fix);
    p.gates[0]?.open(true);
    expect(await draining).toBe(1);
    await again;
    expect(p.calls).toEqual([first]);
    p.places.close();
  });

  it("never starts the same run twice, and a start that did not happen waits again", async () => {
    const run = waitingFix("DIPO-1", 1);
    // The developer's last session started before this claim.
    w.t.clock.advance(1_000);
    const p = places(3);
    const draining = p.places.drain(officeId());
    await flush();
    const again = p.places.drain(officeId());
    await flush();
    expect(p.calls).toEqual([run]);
    p.gates[0]?.open(false);
    await Promise.all([draining, again]);
    expect(findRun(w.office, run)?.waiting).toBe(START_KINDS.fix);
    p.places.close();
  });

  it("does not hold the next start behind one that waits", async () => {
    const first = waitingFix("DIPO-1", 1);
    const second = waitingFix("DIPO-2", 2);
    const p = places(2);
    const draining = p.places.drain(officeId());
    await flush();
    expect(p.calls).toEqual([first, second]);
    p.gates[1]?.open(true);
    p.gates[0]?.open(true);
    expect(await draining).toBe(2);
    p.places.close();
  });
});

describe("a place start past its deadline (DIPO-606)", () => {
  it("logs one warning naming the run and the start kind, and changes nothing else", async () => {
    const run = waitingFix("DIPO-1", 1);
    const p = places(1);
    const draining = p.places.drain(officeId());
    await flush();
    w.t.clock.advance(PLACE_START_DEADLINE_MS - 1);
    expect(p.warned).toEqual([]);
    w.t.clock.advance(1);
    expect(p.warned).toEqual([
      {
        message: "a session that waited for its place has not started within its deadline",
        fields: {
          office: officeId(),
          run,
          kind: START_KINDS.fix,
          deadlineMs: PLACE_START_DEADLINE_MS,
        },
      },
    ]);
    // Still claimed, not waiting again: the start may yet settle.
    expect(findRun(w.office, run)?.waiting).toBeNull();
    w.t.clock.advance(PLACE_START_DEADLINE_MS);
    expect(p.warned).toHaveLength(1);
    p.gates[0]?.open(true);
    expect(await draining).toBe(1);
    p.places.close();
  });
});
