// A chat's confirmed fix waits for a slot as a resume does (0002, 0026, DIPO-598): it starts after the
// maintainer's resumes and before fix rounds and new pickups, a pickup (next up's offers, `dipo run`)
// finds the slot it waits for taken, and the office's starts paused keeps it waiting.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import type { OfficeId } from "@dipsaus-orchestrator/contract";
import {
  type PlaceStart,
  Places,
  reopen,
  START_KINDS,
  stopAtInReview,
  waitForPlace,
} from "../../src/run-state";
import { findRun } from "../../src/records";
import { addAgent, MINUTE, type RoundsWorld, roundsWorld, storyRun } from "../run/rounds-helpers";

let w: RoundsWorld;

beforeEach(async () => {
  w = await roundsWorld("chat-fix-places-");
});

afterEach(() => w.close());

const now = (): number => w.t.clock.now();
const officeId = (): OfficeId => w.office.officeId as OfficeId;
const pickup: PlaceStart = { kind: START_KINDS.pickup, runId: null, since: 0 };
const fixStart = (story: string): PlaceStart => ({
  kind: START_KINDS.chatFix,
  runId: null,
  since: 0,
  story,
});

/** A story run waiting for its worker place as `kind` (a maintainer resume or a fix round). */
function waitingRun(story: string, kind: "resume" | "fix") {
  const s = storyRun(w, { story });
  addAgent(w, s.run, "developer", false);
  w.office.immediate(() => stopAtInReview(w.office, s.run, now()));
  w.office.immediate(() => {
    reopen(w.office, findRun(w.office, s.run)!, now(), { kind: "fix" });
    // A resume waits as `waitForPlace` says: the same wait, ranked first (0020).
    if (kind === "resume") waitForPlace(w.office, s.run, START_KINDS.resume, now());
  });
  return s;
}

describe("the start order of a chat's confirmed fix (0002)", () => {
  it("starts after the maintainer's resume and before the fix round, each as a slot frees", async () => {
    const resume = waitingRun("DIPO-1", "resume");
    w.t.clock.advance(MINUTE);
    const round = waitingRun("DIPO-2", "fix");
    const started: string[] = [];
    let waiting = [fixStart("DIPO-9")];
    const places = new Places({
      clock: w.t.clock,
      offices: { get: () => w.office },
      limit: () => 1,
      starters: {
        resume: async (_office, run) => {
          started.push(`resume ${run.story}`);
          addAgent(w, run.runId, "developer", true);
          return true;
        },
        fix: async (_office, run) => {
          started.push(`fix ${run.story}`);
          addAgent(w, run.runId, "developer", true);
          return true;
        },
      },
      chatFixes: {
        sweep: () => {},
        waiting: () => waiting,
        start: (office, start) => {
          started.push(`chat fix ${start.story}`);
          waiting = [];
          // `work.run` holds the slot it decided at once: a running story.
          const s = storyRun(w, { story: start.story ?? "" });
          addAgent(w, s.run, "developer", true);
          return true;
        },
      },
    });
    try {
      // The one slot goes to the maintainer's resume first.
      expect(await places.drain(officeId())).toBe(1);
      expect(started).toEqual(["resume DIPO-1"]);
      // Its session ends: the confirmed fix goes before the older fix round.
      w.office.immediate(() => stopAtInReview(w.office, resume.run, now()));
      expect(await places.drain(officeId())).toBe(1);
      expect(started).toEqual(["resume DIPO-1", "chat fix DIPO-9"]);
      expect(findRun(w.office, round.run)?.waiting).toBe("fix");
    } finally {
      places.close();
    }
  });

  it("makes a pickup wait behind it, naming the fix, so next up's offers and dipo run find no slot", () => {
    const places = new Places({
      clock: w.t.clock,
      offices: { get: () => w.office },
      limit: () => 1,
      starters: {},
      chatFixes: { sweep: () => {}, waiting: () => [fixStart("DIPO-9")], start: () => false },
    });
    try {
      // Nothing runs, yet the one slot is the fix's.
      expect(places.slotTaken(officeId(), pickup)).toContain("waiting first: DIPO-9");
      expect(places.freeSlots(officeId())).toBe(0);
      // The fix itself finds the slot free: it is not behind itself.
      expect(places.slotTaken(officeId(), fixStart("DIPO-9"))).toBeNull();
    } finally {
      places.close();
    }
  });

  it("starts nothing while the office's starts are paused, and starts once they lift", async () => {
    let paused: string | null = "the office's starts are paused (plan limit until later)";
    const started: string[] = [];
    let waiting = [fixStart("DIPO-9")];
    const places = new Places({
      clock: w.t.clock,
      offices: { get: () => w.office },
      limit: () => 1,
      startsPaused: () => paused,
      starters: {},
      chatFixes: {
        sweep: () => {},
        waiting: () => waiting,
        start: (_office, start) => {
          started.push(start.story ?? "");
          waiting = [];
          return true;
        },
      },
    });
    try {
      expect(await places.drain(officeId())).toBe(0);
      expect(started).toEqual([]);
      paused = null;
      expect(await places.drain(officeId())).toBe(1);
      expect(started).toEqual(["DIPO-9"]);
    } finally {
      places.close();
    }
  });
});
