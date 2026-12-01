// Event batching for the TUI (0009): the store applies every event at once, but the TUI
// takes its state at most 10 times per second. The first change after a quiet spell shows at
// once; changes within the next 100 ms are shown together when it ends.

import type { OfficeStore, OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { Clock, TimerHandle } from "@dipsaus-orchestrator/contract";
import { useEffect, useState } from "react";

/** At most 10 batches per second. */
export const BATCH_MS = 100;

/** Calls `flush` on the first change, then at most once per `intervalMs` while changes come. */
export class Batcher {
  readonly #clock: Clock;
  readonly #intervalMs: number;
  readonly #flush: () => void;
  #timer: TimerHandle | null = null;
  #dirty = false;

  constructor(clock: Clock, intervalMs: number, flush: () => void) {
    this.#clock = clock;
    this.#intervalMs = intervalMs;
    this.#flush = flush;
  }

  changed(): void {
    if (this.#timer !== null) {
      this.#dirty = true;
      return;
    }
    this.#flush();
    this.#arm();
  }

  stop(): void {
    if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);
    this.#timer = null;
    this.#dirty = false;
  }

  #arm(): void {
    this.#timer = this.#clock.setTimeout(() => {
      this.#timer = null;
      if (!this.#dirty) return;
      this.#dirty = false;
      this.#flush();
      this.#arm();
    }, this.#intervalMs);
  }
}

/** What streamed in waits for the batcher: the screen takes it at most 10 times per second (0009). */
export function batchedAppend(
  clock: Clock,
  setOutputs: (
    update: (shown: Readonly<Record<string, string>>) => Readonly<Record<string, string>>,
  ) => void,
) {
  let waiting: Record<string, string> = {};
  const batcher = new Batcher(clock, BATCH_MS, () => {
    const added = waiting;
    waiting = {};
    setOutputs((shown) => {
      const next = { ...shown };
      for (const [run, text] of Object.entries(added)) next[run] = (next[run] ?? "") + text;
      return next;
    });
  });
  const append = (run: string, text: string) => {
    waiting[run] = (waiting[run] ?? "") + text;
    batcher.changed();
  };
  return { append, batcher };
}

/** The store's state, taken at most once per `intervalMs`. */
export function useBatchedState(
  store: OfficeStore,
  clock: Clock,
  intervalMs: number = BATCH_MS,
): OfficeStoreState {
  const [state, setState] = useState(store.state);
  useEffect(() => {
    const batcher = new Batcher(clock, intervalMs, () => setState(store.state));
    const stop = store.subscribe(() => batcher.changed());
    // A change between the first render and this subscription.
    batcher.changed();
    return () => {
      stop();
      batcher.stop();
    };
  }, [store, clock, intervalMs]);
  return state;
}
