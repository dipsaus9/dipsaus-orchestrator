// The office's settings as the chat's `settings` tool lists them (0025, DIPO-631): every leaf key of
// the configuration schema with its current value, its description and where it is changed. Built
// from the schemas, so a key added later shows up without a line here. `PALETTE_SETTINGS` is the one
// table written by hand: the keys that have an entry in the TUI palette, with the entry's text. The
// engine imports nothing from the TUI, so a test holds the table to the schema, not to the palette.

import { ANY_KEY, schemaAt, schemaKeyPaths, valueAt } from "./keys";
import { LOCAL_ALLOWED_KEYS, LOCAL_ONLY_KEYS, OfficeConfigSchema } from "./schema";
import type { OfficeConfig } from "./schema";

/** The settings that have a palette entry (`:` or Ctrl-K), by key, with the entry's text. */
export const PALETTE_SETTINGS: Readonly<Record<string, string>> = {
  "privacy.storePrompts": "Privacy: what dipo stores…",
  "privacy.storeCommandBodies": "Privacy: what dipo stores…",
  "privacy.keepRawEvents": "Privacy: what dipo stores…",
};

/** One setting: its key, its value now, what it is for and where it is changed. */
export interface Setting {
  readonly key: string;
  readonly value: unknown;
  readonly description: string;
  readonly changedIn: string;
}

const LOCAL_FILE = ".dipo/office.local.yaml on this Mac";
const OFFICE_FILE = ".dipo/office.yaml, by a story (dipo reads it from the base branch)";

/** Pure: the key a setting is listed under; a record's entries are listed as the record. */
const listedKey = (path: string): string =>
  path.endsWith(`.${ANY_KEY}`) ? path.slice(0, -2) : path;

/** Pure: where `key` is changed, from the files that accept its top-level key. */
export function changedIn(key: string): string {
  const top = key.split(".")[0] ?? key;
  const palette = PALETTE_SETTINGS[key];
  const paletteText = palette === undefined ? "" : `the palette entry "${palette}", or `;
  if ((LOCAL_ONLY_KEYS as readonly string[]).includes(top)) return `${paletteText}${LOCAL_FILE}`;
  if ((LOCAL_ALLOWED_KEYS as readonly string[]).includes(top)) {
    return `${paletteText}${LOCAL_FILE}, or ${OFFICE_FILE}`;
  }
  return `${paletteText}${OFFICE_FILE}`;
}

/** Pure: the description of `key`, or of its nearest section that has one. */
function descriptionOf(key: string): string {
  const parts = key.split(".");
  for (let length = parts.length; length > 0; length -= 1) {
    const found = schemaAt(OfficeConfigSchema, parts.slice(0, length))?.description;
    if (found !== undefined) return found;
  }
  return "";
}

/** Pure: every office setting with its value in `config`, sorted by key; `version` is no setting. */
export function officeSettings(config: OfficeConfig): Setting[] {
  const keys = new Set(
    schemaKeyPaths(OfficeConfigSchema)
      .filter((path) => path !== "version")
      .map(listedKey),
  );
  return [...keys].toSorted().map((key) => ({
    key,
    value: valueAt(config, key.split(".")),
    description: descriptionOf(key),
    changedIn: changedIn(key),
  }));
}
