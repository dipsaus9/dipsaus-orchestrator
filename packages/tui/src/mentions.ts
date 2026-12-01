// The `@` menu of the chat input (DIPO-548, chat-cli 03): the paths of the base copy the chat reads,
// matched as the palette matches, and what a completed or sent message says about them. The
// engine sends the paths with the planning view (`files`); the menu never reads the repository.

import { fuzzyMatch } from "./palette";

/** The rows the `@` menu shows at most. */
export const MENTION_ROWS = 10;

/**
 * A list under the input: the `@` menu's matching paths, or the `/` list's commands (DIPO-547),
 * and the row the cursor is on. `hint` is the row after the list: the `@` menu's by default, none
 * when null.
 */
export interface MentionMenu {
  readonly rows: readonly string[];
  readonly focus: number;
  readonly hint?: string | null;
}

/** The text after the `@` the draft ends with, or null when the draft ends with no `@` word. */
export function mentionQuery(draft: string): string | null {
  return /(?:^|\s)@(\S*)$/.exec(draft)?.[1] ?? null;
}

/**
 * The paths the query matches: the ones that start with it first, then the tightest match, and
 * the tree order (the order of `files`) breaks ties. An empty query lists every path in tree order.
 */
export function mentionMatches(files: readonly string[], query: string): string[] {
  const scored: { path: string; rank: number; span: number; at: number }[] = [];
  files.forEach((path, at) => {
    const hit = fuzzyMatch(query, path);
    if (hit === null) return;
    const span = hit.length === 0 ? 0 : (hit.at(-1) ?? 0) - (hit[0] ?? 0);
    scored.push({ path, rank: path.startsWith(query) ? 0 : 1, span, at });
  });
  return scored
    .toSorted((a, b) => a.rank - b.rank || a.span - b.span || a.at - b.at)
    .map((item) => item.path);
}

/** The draft with its `@` word replaced by `@path`, and a space after it so the menu closes. */
export function completeMention(draft: string, path: string): string {
  return draft.replace(/@(\S*)$/, `@${path} `);
}

/** The paths the message names with `@`, in the order written, each once. */
export function mentionedPaths(text: string): string[] {
  const paths = [...text.matchAll(/(?:^|\s)@(\S+)/g)].map((match) => match[1] ?? "");
  return [...new Set(paths)];
}
