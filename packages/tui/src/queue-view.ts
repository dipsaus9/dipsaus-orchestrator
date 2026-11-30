// The Queue's view, `now` or `plan`, kept between runs (DIPO-532, DIPO-526's "remembered per
// viewer"): one small JSON file in the software's state folder, `tui.json`, next to the daemon's
// own files (0005). A missing, unreadable or foreign file means `now`; a write that fails is
// dropped, since a view not remembered costs the maintainer one key.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { QUEUE_VIEWS, type QueueView } from "./queue";

/** Where the Queue's view is read and written. */
export interface QueueViewStore {
  read(): QueueView;
  write(view: QueueView): void;
}

/** The view `now` the Queue opens on when nothing was kept. */
export const DEFAULT_QUEUE_VIEW: QueueView = "now";

function readObject(path: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The view kept in the JSON file at `path`; other keys of the file stay as they are. */
export function fileQueueView(path: string): QueueViewStore {
  return {
    read() {
      const kept = readObject(path)["queueView"];
      return QUEUE_VIEWS.find((view) => view === kept) ?? DEFAULT_QUEUE_VIEW;
    },
    write(view) {
      try {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, `${JSON.stringify({ ...readObject(path), queueView: view })}\n`);
      } catch {
        // Not remembered; the next run opens on `now`.
      }
    },
  };
}

/** A view kept in memory, for a TUI with nowhere to write. */
export function memoryQueueView(initial: QueueView = DEFAULT_QUEUE_VIEW): QueueViewStore {
  let view = initial;
  return {
    read: () => view,
    write: (next) => {
      view = next;
    },
  };
}
