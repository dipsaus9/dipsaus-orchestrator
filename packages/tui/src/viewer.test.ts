// The draft's save (DIPO-560): 250 ms after the last key, and when the TUI closes.

import { describe, expect, it } from "bun:test";

import type { Clock, TimerHandle } from "@dipsaus-orchestrator/contract";

import { DEFAULT_VIEWER, DraftSaver, memoryViewerStore } from "./viewer";

class StepClock implements Clock {
  #now = 0;
  #timers = new Map<number, { due: number; callback: () => void }>();
  #next = 1;
  now = () => this.#now;
  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const id = this.#next++;
    this.#timers.set(id, { due: this.#now + delayMs, callback });
    return id as unknown as TimerHandle;
  }
  clearTimeout(handle: TimerHandle): void {
    this.#timers.delete(handle as unknown as number);
  }
  advance(ms: number): void {
    this.#now += ms;
    for (const [id, timer] of this.#timers) {
      if (timer.due > this.#now) continue;
      this.#timers.delete(id);
      timer.callback();
    }
  }
}

describe("DraftSaver", () => {
  it("writes 250 ms after the last key, not on each key", () => {
    const clock = new StepClock();
    const viewer = memoryViewerStore();
    let writes = 0;
    const saved = viewer.save;
    viewer.save = (prefs) => {
      writes += 1;
      saved(prefs);
    };
    const saver = new DraftSaver(viewer, clock);
    for (const text of ["h", "he", "hel", "hell", "hello"]) {
      saver.save({ office: text });
      clock.advance(100);
    }
    expect(writes).toBe(0);
    // The last key was 100 ms ago: nothing at 249 ms, the write at 250 ms.
    clock.advance(149);
    expect(writes).toBe(0);
    clock.advance(1);
    expect(writes).toBe(1);
    expect(viewer.load().drafts).toEqual({ office: "hello" });
  });

  it("writes what waits on flush, keeps the other prefs and writes nothing twice", () => {
    const clock = new StepClock();
    const viewer = memoryViewerStore({ ...DEFAULT_VIEWER, room: "queue" });
    const saver = new DraftSaver(viewer, clock);
    saver.save({ office: "draft" });
    saver.flush();
    expect(viewer.load()).toEqual({
      ...DEFAULT_VIEWER,
      room: "queue",
      drafts: { office: "draft" },
    });
    viewer.save({ ...viewer.load(), drafts: {} });
    clock.advance(1_000);
    saver.flush();
    expect(viewer.load().drafts).toEqual({});
  });
});
