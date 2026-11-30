// What this viewer keeps between runs of the TUI (DIPO-526, 0024): whether the chat shows (`\`),
// and for each office the unsent text in the chat's input. It is the viewer's own and lives in a
// small file beside the daemon's state, never in the repository and never the only copy of a story
// fact (0007); a missing or unreadable file reads as the defaults, and a write that fails is
// ignored, because losing a draft is not worth stopping the TUI for.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface ViewerPrefs {
  /** The chat shows as a panel, a strip or a line; off leaves only the line. On by default. */
  readonly chat: boolean;
  /** The chat's unsent text by office. */
  readonly drafts: Readonly<Record<string, string>>;
}

export const DEFAULT_VIEWER: ViewerPrefs = { chat: true, drafts: {} };

/** Where the viewer's choices are read from and written to. */
export interface ViewerStore {
  load(): ViewerPrefs;
  save(prefs: ViewerPrefs): void;
}

/** Reads the prefs of a file's text; anything that is not the shape reads as the defaults. */
export function parseViewer(text: string): ViewerPrefs {
  try {
    const value = JSON.parse(text) as { chat?: unknown; drafts?: unknown };
    const drafts: Record<string, string> = {};
    if (typeof value.drafts === "object" && value.drafts !== null) {
      for (const [office, draft] of Object.entries(value.drafts)) {
        if (typeof draft === "string" && draft !== "") drafts[office] = draft;
      }
    }
    return { chat: value.chat !== false, drafts };
  } catch {
    return DEFAULT_VIEWER;
  }
}

/** The other keys of the file (the Queue's view, DIPO-532), which a save leaves as they are. */
function otherKeys(path: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** The prefs in a file at `path`: written whole, by renaming a temporary file over it. */
export function fileViewerStore(path: string): ViewerStore {
  return {
    load: () => {
      try {
        return parseViewer(readFileSync(path, "utf8"));
      } catch {
        return DEFAULT_VIEWER;
      }
    },
    save: (prefs) => {
      try {
        mkdirSync(dirname(path), { recursive: true });
        const temporary = `${path}.${process.pid}.tmp`;
        writeFileSync(temporary, `${JSON.stringify({ ...otherKeys(path), ...prefs })}\n`, {
          mode: 0o600,
        });
        renameSync(temporary, path);
      } catch {
        // The choice then lasts until the TUI closes.
      }
    },
  };
}

/** Prefs kept in memory: the store of a TUI run without a file, and of tests. */
export function memoryViewerStore(initial: ViewerPrefs = DEFAULT_VIEWER): ViewerStore {
  let kept = initial;
  return { load: () => kept, save: (prefs) => void (kept = prefs) };
}
