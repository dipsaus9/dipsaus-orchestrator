// What this viewer keeps between runs of the TUI (DIPO-526, DIPO-529, 0024): whether the chat shows
// (`\`), the room it was in, whether the chat had the keyboard (the dock), and for each office the
// unsent text in the chat's input. It is the viewer's own and lives in a
// small file beside the daemon's state, never in the repository and never the only copy of a story
// fact (0007); a missing or unreadable file reads as the defaults, and a write that fails is
// ignored, because losing a draft is not worth stopping the TUI for.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { Clock, TimerHandle } from "@dipsaus-orchestrator/contract";

/** The rooms a restart opens again: the three of home, and the retro, chat and roles rooms. */
export const VIEWER_ROOMS = ["desk", "overview", "queue", "retro", "planning", "roles"] as const;
export type ViewerRoom = (typeof VIEWER_ROOMS)[number];

export interface ViewerPrefs {
  /** The room the TUI was in; null before any. */
  readonly room: ViewerRoom | null;
  /** The chat had the keyboard, in the dock or the panel. */
  readonly dock: boolean;
  /** The chat shows as a panel, a strip or a line; off leaves only the line. On by default. */
  readonly chat: boolean;
  /** The chat's unsent text by office. */
  readonly drafts: Readonly<Record<string, string>>;
}

export const DEFAULT_VIEWER: ViewerPrefs = { room: null, dock: false, chat: true, drafts: {} };

/** Where the viewer's choices are read from and written to. */
export interface ViewerStore {
  load(): ViewerPrefs;
  save(prefs: ViewerPrefs): void;
}

/** Reads the prefs of a file's text; anything that is not the shape reads as the defaults. */
export function parseViewer(text: string): ViewerPrefs {
  try {
    const value = JSON.parse(text) as {
      room?: unknown;
      dock?: unknown;
      chat?: unknown;
      drafts?: unknown;
    };
    const drafts: Record<string, string> = {};
    if (typeof value.drafts === "object" && value.drafts !== null) {
      for (const [office, draft] of Object.entries(value.drafts)) {
        if (typeof draft === "string" && draft !== "") drafts[office] = draft;
      }
    }
    const room = VIEWER_ROOMS.find((name) => name === value.room) ?? null;
    return { room, dock: value.dock === true, chat: value.chat !== false, drafts };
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

/** How long after the last key the draft is written. */
export const DRAFT_SAVE_MS = 250;

/**
 * Writes the chat's drafts to the viewer's store `delayMs` after the last change, and at once on
 * `flush` (the TUI's exit): a keystroke costs no write, and a kill loses at most the last
 * `delayMs` of typing.
 */
export class DraftSaver {
  readonly #viewer: ViewerStore;
  readonly #clock: Clock;
  readonly #delayMs: number;
  #drafts: Readonly<Record<string, string>> | null = null;
  #timer: TimerHandle | null = null;

  constructor(viewer: ViewerStore, clock: Clock, delayMs: number = DRAFT_SAVE_MS) {
    this.#viewer = viewer;
    this.#clock = clock;
    this.#delayMs = delayMs;
  }

  /** The drafts as they are now, to be written after the next quiet spell. */
  save(drafts: Readonly<Record<string, string>>): void {
    this.#drafts = drafts;
    if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);
    this.#timer = this.#clock.setTimeout(() => this.flush(), this.#delayMs);
  }

  /** Writes what waits, now. */
  flush(): void {
    if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);
    this.#timer = null;
    const drafts = this.#drafts;
    this.#drafts = null;
    if (drafts !== null) this.#viewer.save({ ...this.#viewer.load(), drafts });
  }
}
