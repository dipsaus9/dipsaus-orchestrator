// The Retro room's watch list keys (0028, DIPO-602): `w` focuses the list, ↑↓ move, and on the
// focused item `s` sends `watchlist.seen`, `x` `watchlist.drop` and `f` `watchlist.file` as the
// maintainer's own commands. The list is `office.memory`'s, read again after each command; the TUI
// marks nothing itself.

import type { OfficeStore, OfficeStoreState } from "@dipsaus-orchestrator/client";
import type { Key } from "ink";
import { useEffect, useState } from "react";

import type { TuiActions } from "./app";
import { type MemoryState, useMemory } from "./memory";

/** A key of the watch list: the command it sends and the words of its result. */
interface WatchVerb {
  readonly command: "watchlist.seen" | "watchlist.drop" | "watchlist.file";
  readonly done: string;
}

const WATCH_VERBS: Readonly<Record<string, WatchVerb>> = {
  s: { command: "watchlist.seen", done: "seen again" },
  x: { command: "watchlist.drop", done: "dropped" },
  f: { command: "watchlist.file", done: "filed for audit" },
};

export interface WatchList {
  readonly memory: MemoryState;
  /** True while the watch list has the keys. */
  readonly watching: boolean;
  /** The focused item's index. */
  readonly at: number;
  /** What the last key did or why it failed; null for none. */
  readonly note: { readonly text: string; readonly failed: boolean } | null;
  /** `w`: gives the list the keys when it has an item. */
  open(): void;
  /** A key while the list has them. */
  onKey(input: string, key: Key): void;
}

/** The watch list of the open office, read while `active`. */
export function useWatchList(options: {
  readonly store: OfficeStore;
  readonly actions: TuiActions;
  readonly state: OfficeStoreState;
  readonly active: boolean;
}): WatchList {
  const { store, actions, state, active } = options;
  const memory = useMemory({ store, actions, office: state.office, active });
  const [watching, setWatching] = useState(false);
  const [moved, setMoved] = useState(0);
  const [note, setNote] = useState<WatchList["note"]>(null);
  const watch = memory.result?.watch ?? [];
  const at = Math.max(0, Math.min(moved, watch.length - 1));

  useEffect(() => {
    if (active) return;
    setWatching(false);
    setMoved(0);
    setNote(null);
  }, [active]);

  const send = (verb: WatchVerb, id: string, title: string) => {
    if (state.office === null) return;
    void actions
      .sendCommand({
        office: state.office,
        command: verb.command,
        args: { idea: id },
        requestId: actions.newRequestId(),
        confirmed: false,
      })
      .then((outcome) => {
        setNote(
          outcome.ok
            ? { text: `${verb.done}: ${title}`, failed: false }
            : { text: `${outcome.error.code}: ${outcome.error.message}`, failed: true },
        );
        if (outcome.ok) memory.reload();
      });
  };

  return {
    memory,
    watching,
    at,
    note,
    open: () => {
      if (watch.length > 0) setWatching(true);
    },
    onKey: (input, key) => {
      const item = watch[at];
      const verb = WATCH_VERBS[input];
      if (key.escape) setWatching(false);
      else if (key.downArrow || input === "j") setMoved(Math.min(watch.length - 1, at + 1));
      else if (key.upArrow || input === "k") setMoved(Math.max(0, at - 1));
      else if (item !== undefined && item.state !== "filed" && verb !== undefined) {
        send(verb, item.id, item.title);
      }
    },
  };
}
