// The one way the TUI copies text (DIPO-561): pbcopy when the TUI runs on the maintainer's own Mac,
// OSC 52 over ssh, where the text must reach the terminal the maintainer sits at (0004: macOS only).
// The card, id and `/copy` copies all go through it.

import { osc52 } from "./colour";

/** How a copy went: `copied` when pbcopy took the text, `osc52` when it was sent to the terminal. */
export type CopyResult = "copied" | "osc52";

export interface ClipboardDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Pipes `text` to pbcopy; true when it took it. Absent: the terminal gets it. */
  readonly pbcopy?: (text: string) => Promise<boolean>;
  /** Writes to the terminal. */
  readonly write: (data: string) => void;
}

/** True while the TUI runs over ssh. */
export const overSsh = (env: Readonly<Record<string, string | undefined>>): boolean =>
  (env.SSH_TTY ?? "") !== "" || (env.SSH_CONNECTION ?? "") !== "";

/** Puts `text` on the clipboard: pbcopy locally, OSC 52 over ssh or when pbcopy fails. */
export async function copyToClipboard(text: string, deps: ClipboardDeps): Promise<CopyResult> {
  if (!overSsh(deps.env) && deps.pbcopy !== undefined) {
    const took = await deps.pbcopy(text).catch(() => false);
    if (took) return "copied";
  }
  deps.write(osc52(text));
  return "osc52";
}

/** What a copy says it did: `copied` or `sent to the terminal (OSC 52)`, then `what`. */
export const copyVerb = (result: CopyResult): string =>
  result === "copied" ? "copied" : "sent to the terminal (OSC 52)";
