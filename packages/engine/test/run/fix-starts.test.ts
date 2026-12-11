// The start of a chat's confirmed fix (0026, DIPO-598): the fix card's Yes journals the filing with a
// chat start; once the filing merged and the story reads Ready on the base, dipo starts it as
// `dipo run <ID>` would, with origin `chat`. A park or drop before cancels it, a refused pickup is
// not tried again and is named in the thread's next `[dipo]` line, and next up never offers it.

import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { RETRO_ORIGIN_WORDS, StoryId, type StoryKey } from "@dipsaus-orchestrator/contract";

import {
  addPlanningEntry,
  pendingFixStartLines,
  readPlanningRecord,
} from "../../src/records/planning-record";
import { unstartedFixKeys, waitingFixKeys, fixWhyOf } from "../../src/records/fix-waits";
import { registerChain } from "../../src/overview/chain";
import { retro } from "../../src/records/retro";
import { addStory } from "../../src/records/story-keys";
import { FixStarts, fixPlaceStarts, fixStartOf, type WorkStarter } from "../../src/run/fix-starts";
import { START_KINDS } from "../../src/run-state";
import type { ChatFiling, PlanningLane } from "../../src/story-store/planning";
import { mirrorStory } from "./park-fixture";
import { type RoundsWorld, roundsWorld } from "./rounds-helpers";

let w: RoundsWorld;

beforeEach(async () => {
  w = await roundsWorld("fix-starts-");
});

afterEach(() => w.close());

const THREAD = "run_thread";
const at = (): number => w.t.clock.now();

interface Fix {
  readonly key: StoryKey;
  readonly story: string;
  readonly filing: ChatFiling;
}

/** A fix the chat proposed as proposal `n`: the story on the base with `status`, its filing journaled. */
function fix(n: number, status: string, over: Partial<ChatFiling> = {}): Fix {
  const story = `DIPO-${n + 10}`;
  const { key } = w.office.immediate(() =>
    addStory(w.office, w.t.ids, { story: StoryId.parse(story) }, at()),
  );
  w.office.immediate(() => {
    mirrorStory(w.office, { key, story, status }, at());
    addPlanningEntry(w.office, THREAD, {
      kind: "story",
      run: "run_model",
      subject: story,
      proposal: n,
      text: "filed",
      at: at(),
    });
  });
  return {
    key,
    story,
    filing: {
      opId: n,
      run: "run_model",
      proposal: n,
      thread: THREAD,
      merged: true,
      closed: false,
      notice: `${story} is Ready: the Ready gate passed it`,
      ...over,
    },
  };
}

const setStatus = (f: Fix, status: string): void => {
  w.office.immediate(() =>
    w.office.run(
      "update backlog_mirror set status = $status where office_id = $office_id and key = $key",
      { key: f.key, status },
    ),
  );
};

interface Started {
  readonly story: string;
  readonly origin: string;
}

/** The starts with a fake `work.run` start that answers as `answer` says. */
function starts(filings: ChatFiling[], answer: () => ReturnType<WorkStarter>) {
  const calls: Started[] = [];
  const lane = { chatFilings: () => filings } as unknown as PlanningLane;
  const changed: string[] = [];
  const fixStarts = new FixStarts({
    clock: w.t.clock,
    ids: w.t.ids,
    requestId: () => "req_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D" as never,
    lane: () => lane,
    onChanged: (office) => changed.push(office),
  });
  fixStarts.bind((ctx, candidate) => {
    calls.push({ story: String(candidate.story), origin: ctx.origin });
    return answer();
  });
  return { starts: fixStarts, calls, changed };
}

const place = (f: Fix) => ({
  kind: START_KINDS.chatFix,
  runId: null,
  since: 0,
  story: f.story,
});

describe("a confirmed fix waits for its filing, then for a slot (0026)", () => {
  it("is no fix to start until its filing merged and the story reads Ready on the base", () => {
    const pending = fix(1, "Ready", { merged: false });
    const { starts: s } = starts([pending.filing], () => ({ started: true }));
    s.sweep(w.office);
    // The filing has not merged: the story is not marked and does not wait.
    expect(waitingFixKeys(w.office)).toEqual([]);
    const landed = fix(2, "Ready");
    const { starts: both } = starts([pending.filing, landed.filing], () => ({ started: true }));
    both.sweep(w.office);
    expect(waitingFixKeys(w.office).map((each) => String(each.story))).toEqual([landed.story]);
    expect(fixPlaceStarts(w.office)).toEqual([
      { kind: START_KINDS.chatFix, runId: null, since: at(), story: landed.story },
    ]);
  });

  it("starts as dipo run would, with origin chat, and follows the story to started, merged or parked", () => {
    const f = fix(1, "Ready");
    const { starts: s, calls } = starts([f.filing], () => ({ started: true }));
    s.sweep(w.office);
    expect(fixStartOf(w.office, THREAD, 1, f.filing)).toEqual({ state: "waiting" });
    expect(s.start(w.office, place(f))).toBe(true);
    expect(calls).toEqual([{ story: f.story, origin: "chat" }]);
    expect(waitingFixKeys(w.office)).toEqual([]);
    expect(fixStartOf(w.office, THREAD, 1, f.filing)).toEqual({ state: "started" });
    setStatus(f, "Parked");
    expect(fixStartOf(w.office, THREAD, 1, f.filing)).toEqual({ state: "parked" });
    setStatus(f, "Done");
    expect(fixStartOf(w.office, THREAD, 1, f.filing)).toEqual({ state: "merged" });
    // A started fix is not started again.
    expect(s.start(w.office, place(f))).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("keeps waiting when the start finds every slot taken, and tries again", () => {
    const f = fix(1, "Ready");
    let answer: ReturnType<WorkStarter> = { later: "every slot is taken" };
    const { starts: s, calls } = starts([f.filing], () => answer);
    s.sweep(w.office);
    expect(s.start(w.office, place(f))).toBe(false);
    expect(waitingFixKeys(w.office)).toHaveLength(1);
    answer = { started: true };
    expect(s.start(w.office, place(f))).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it("is cancelled by a park or a drop before it started, and nothing else cancels it", () => {
    const parked = fix(1, "Ready");
    const dropped = fix(2, "Ready");
    const other = fix(3, "Ready");
    const { starts: s, calls } = starts([parked.filing, dropped.filing, other.filing], () => ({
      started: true,
    }));
    s.sweep(w.office);
    setStatus(parked, "Parked");
    w.office.immediate(() =>
      w.office.run(
        "update stories set removed_at = 1 where office_id = $office_id and key = $key",
        { key: dropped.key },
      ),
    );
    s.sweep(w.office);
    expect(fixStartOf(w.office, THREAD, 1, parked.filing).state).toBe("cancelled");
    expect(fixStartOf(w.office, THREAD, 2, dropped.filing).state).toBe("cancelled");
    // Resuming the parked story does not bring the start back.
    setStatus(parked, "Ready");
    s.sweep(w.office);
    expect(waitingFixKeys(w.office).map((each) => String(each.story))).toEqual([other.story]);
    expect(s.start(w.office, place(parked))).toBe(false);
    expect(calls).toEqual([]);
    expect(s.start(w.office, place(other))).toBe(true);
    expect(calls.map((call) => call.story)).toEqual([other.story]);
  });

  it("closes a filing the lane closed as cancelled in the thread's line", () => {
    const f = fix(1, "Ready", { merged: false, closed: true, notice: "the backlog PR was closed" });
    expect(fixStartOf(w.office, THREAD, 9, f.filing)).toEqual({
      state: "cancelled",
      why: "the backlog PR was closed",
    });
  });
});

describe("a refused pickup is not tried again, and the thread's next line names why (0026)", () => {
  it("settles refused, keeps the story Ready, never offers it, and tells the thread once", () => {
    const f = fix(1, "Ready");
    const { starts: s, calls } = starts([f.filing], () => ({
      refused: "work.run skipped it: pickupCheckFailed",
    }));
    s.sweep(w.office);
    expect(s.start(w.office, place(f))).toBe(false);
    // Not tried again: it no longer waits.
    expect(waitingFixKeys(w.office)).toEqual([]);
    expect(s.start(w.office, place(f))).toBe(false);
    expect(calls).toHaveLength(1);
    expect(fixStartOf(w.office, THREAD, 1, f.filing)).toEqual({
      state: "refused",
      why: "work.run skipped it: pickupCheckFailed",
    });
    // The story stays Ready, and next up never offers it.
    expect(unstartedFixKeys(w.office).has(f.key)).toBe(true);
    expect(fixWhyOf(w.office, f.key)).toContain("was refused: work.run skipped it");
    // The thread's next message carries one line that names why; a later message does not.
    const record = readPlanningRecord(w.office, THREAD);
    const lines = pendingFixStartLines(record);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(
      `${f.story} you proposed was filed Ready, but dipo did not start it`,
    );
    expect(lines[0]).toContain("work.run skipped it: pickupCheckFailed");
    w.office.immediate(() =>
      addPlanningEntry(w.office, THREAD, { kind: "message", text: "ok", at: at() }),
    );
    expect(pendingFixStartLines(readPlanningRecord(w.office, THREAD))).toEqual([]);
  });

  it("settles a filing that landed Refined as not started, with the gate's message", () => {
    const f = fix(1, "Refined", { notice: "DIPO-11 is Refined: ready DIPO-11 failed criteria" });
    const { starts: s, calls } = starts([f.filing], () => ({ started: true }));
    s.sweep(w.office);
    expect(waitingFixKeys(w.office)).toEqual([]);
    expect(fixStartOf(w.office, THREAD, 1, f.filing)).toEqual({
      state: "refused",
      why: "ready DIPO-11 failed criteria",
    });
    expect(calls).toEqual([]);
  });
});

describe("the retro counts a chat's fix as chat fix (0026)", () => {
  it("marks the story's origin fix once its filing landed, and says it as chat fix", () => {
    const f = fix(1, "Ready");
    const { starts: s } = starts([f.filing], () => ({ started: true }));
    s.sweep(w.office);
    const result = retro(w.office, { period: "30d", now: at() + 1 });
    expect(result.origins["fix"]).toBe(1);
    expect(RETRO_ORIGIN_WORDS.fix).toBe("chat fix");
    expect(result.lines.join("\n")).toContain("chat fix 1");
  });
});

describe("the chain read sends the waiting fixes for UP NEXT (0026)", () => {
  it("lists a fix that waits for a slot, and none once it started", () => {
    let handle: ((ctx: never) => unknown) | undefined;
    registerChain({
      addRead: (read: { handle: (ctx: never) => unknown }) => {
        handle = read.handle;
      },
    } as never);
    const f = fix(1, "Ready");
    const { starts: s } = starts([f.filing], () => ({ started: true }));
    s.sweep(w.office);
    const read = () => handle?.({ office: w.office } as never) as { fixes?: string[] };
    expect(read().fixes?.map(String)).toEqual([f.story]);
    s.start(w.office, place(f));
    expect(read().fixes).toBeUndefined();
  });
});
