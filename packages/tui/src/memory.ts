// The chat's memory as the rooms read it (0028, DIPO-602): `office.memory` answers the rules of
// `.dipo/memory.md`, the lines it refused and the watch list, each with the marks code gave it. The
// Roles and Retro rooms and `/memory` draw that one answer and never mark an entry themselves.

import type { OfficeStore } from "@dipsaus-orchestrator/client";
import type { EngineError, MemoryView, OfficeId } from "@dipsaus-orchestrator/contract";
import { useCallback, useEffect, useState } from "react";

import type { TuiActions } from "./app";

export type MemoryOutcome =
  | { readonly ok: true; readonly result: MemoryView }
  | { readonly ok: false; readonly error: EngineError };

/** `office.memory` for `office`. */
export type ReadMemory = (office: OfficeId) => Promise<MemoryOutcome>;

/** The events after which a rule, a mark or a watch item may have changed. */
export const MEMORY_EVENTS: ReadonlySet<string> = new Set([
  "roles.changed",
  "idea.passed",
  "idea.answered",
  "idea.held",
  "idea.rejected",
]);

export interface MemoryState {
  readonly result: MemoryView | null;
  readonly error: EngineError | null;
  /** Reads the memory again, for after a command of a room. */
  readonly reload: () => void;
}

/** The memory of the open office, read while `active`, after each event above and on `reload`. */
export function useMemory(options: {
  readonly store: OfficeStore;
  readonly actions: TuiActions;
  readonly office: OfficeId | null;
  readonly active: boolean;
}): MemoryState {
  const { store, actions, office, active } = options;
  const [state, setState] = useState<{ result: MemoryView | null; error: EngineError | null }>({
    result: null,
    error: null,
  });
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);

  useEffect(() => {
    if (!active || office === null) return;
    let stopped = false;
    const read = () => {
      void actions.readMemory(office).then((outcome) => {
        if (stopped || store.state.office !== office) return;
        setState((previous) =>
          outcome.ok
            ? { result: outcome.result, error: null }
            : { result: previous.result, error: outcome.error },
        );
      });
    };
    read();
    const stop = store.onOfficeEvent((event) => {
      if (MEMORY_EVENTS.has(event.type)) read();
    });
    return () => {
      stopped = true;
      stop();
    };
  }, [store, actions, office, active, round]);

  return { ...state, reload };
}

/** A rule as one row: its text, date and reference. */
export function ruleText(rule: MemoryView["rules"][number]): string {
  return `${rule.text} (${rule.date}${rule.ref === undefined ? "" : `, ${rule.ref}`})`;
}

/** A watch item's marks as words: sightings, age and `stale`, `due` or `filed`. */
export function watchMarks(item: MemoryView["watch"][number]): string {
  const n = item.sightings.length;
  return [
    `seen ${n} ${n === 1 ? "time" : "times"}`,
    `${item.ageDays} days old`,
    ...(item.due === true ? ["due"] : []),
    ...(item.state === "watching" ? [] : [item.state]),
  ].join(" · ");
}
