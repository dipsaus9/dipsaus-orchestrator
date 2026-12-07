// The office's memory of standing rules (`.dipo/memory.md`, 0028): Markdown with one rule per line,
// `- <text> (<date>)` and an optional `[path]` or `[ADR n]` after the date. Blank lines and `#`
// headings are free. The parser is pure and never throws: a line that is not a rule, a text over
// `MEMORY_RULE_MAX_CHARS` and a rule past `MEMORY_RULES_MAX` are each one problem naming the file
// and the line, and only that line is left out. A missing file is no rules.

export const MEMORY_FILE = ".dipo/memory.md";
/** The longest rule text, in characters (0028 section 2). */
export const MEMORY_RULE_MAX_CHARS = 240;
/** The most rules the file may hold (0028 section 2). */
export const MEMORY_RULES_MAX = 40;

/** One rule of the file. `ref` is its `[path]` or `[ADR n]`, as written between the brackets. */
export interface MemoryRule {
  readonly text: string;
  /** The day it was decided, `YYYY-MM-DD`. */
  readonly date: string;
  readonly ref?: string;
  /** Its line in the file, from 1. */
  readonly line: number;
}

export interface MemoryFile {
  readonly rules: readonly MemoryRule[];
  /** One message per refused line, each naming the file and the line, in line order. */
  readonly problems: readonly string[];
}

const RULE_LINE = /^- (.+?) \((\d{4}-\d{2}-\d{2})\)(?: \[([^\]\r\n]+)\])?\s*$/;

const validDay = (day: string): boolean => {
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(day);
};

/** Pure: the rules and the problems of the file's `text`; undefined text is no file. */
export function parseMemoryFile(text: string | undefined): MemoryFile {
  const rules: MemoryRule[] = [];
  const problems: string[] = [];
  if (text === undefined) return { rules, problems };
  const refuse = (line: number, why: string) => problems.push(`${MEMORY_FILE}:${line}: ${why}`);
  for (const [index, row] of text.replace(/\r\n?/g, "\n").split("\n").entries()) {
    const line = index + 1;
    if (row.trim() === "" || row.startsWith("#")) continue;
    const found = RULE_LINE.exec(row);
    if (found === null) {
      refuse(
        line,
        "not a rule; a rule is `- <text> (<YYYY-MM-DD>)` with an optional `[path]` or `[ADR n]`",
      );
      continue;
    }
    const [, ruleText = "", date = "", ref] = found;
    if (!validDay(date)) {
      refuse(line, `\`${date}\` is not a day`);
    } else if (ruleText.length > MEMORY_RULE_MAX_CHARS) {
      refuse(line, `the rule has ${ruleText.length} characters; at most ${MEMORY_RULE_MAX_CHARS}`);
    } else if (rules.length >= MEMORY_RULES_MAX) {
      refuse(line, `more than ${MEMORY_RULES_MAX} rules; the rule is left out`);
    } else {
      rules.push({ text: ruleText, date, ...(ref === undefined ? {} : { ref }), line });
    }
  }
  return { rules, problems };
}

/** Pure: a rule as its line of the file. */
export function renderRule(rule: Pick<MemoryRule, "text" | "date" | "ref">): string {
  return `- ${rule.text} (${rule.date})${rule.ref === undefined ? "" : ` [${rule.ref}]`}`;
}

/** The change a confirmed `memory` proposal makes: the lane target without its source. */
export interface MemoryChange {
  readonly action: "add" | "edit" | "remove";
  /** edit and remove: the text of the rule it names. */
  readonly rule?: string | undefined;
  /** add and edit: the new text. */
  readonly text?: string | undefined;
  /** The day; an add always has one, an edit keeps the rule's when it has none. */
  readonly date?: string | undefined;
  readonly path?: string | undefined;
  readonly adr?: number | undefined;
}

const refOf = (change: MemoryChange): string | undefined =>
  change.path ?? (change.adr === undefined ? undefined : `ADR ${change.adr}`);

export type MemoryApply =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly reason: string };

/**
 * Pure: the file's text after `change`, or why it does not apply. Every line the change does not
 * name stays as it is, a malformed one too. A change that would leave a rule over the limits, or an
 * add that holds a rule of this text already, does not apply.
 */
export function applyMemoryChange(text: string | undefined, change: MemoryChange): MemoryApply {
  const file = parseMemoryFile(text);
  const rows = text === undefined ? [] : text.replace(/\r\n?/g, "\n").split("\n");
  const named =
    change.rule === undefined ? undefined : file.rules.find((rule) => rule.text === change.rule);
  if (change.action === "edit" && named === undefined && change.text !== undefined) {
    // An edit that is on the file already holds: the rule reads as the edit says.
    const done = file.rules.find((rule) => rule.text === change.text);
    if (
      done !== undefined &&
      (change.date === undefined || done.date === change.date) &&
      (refOf(change) === undefined || done.ref === refOf(change))
    ) {
      return { ok: true, text: text ?? "" };
    }
  }
  if (change.action !== "add" && named === undefined) {
    return {
      ok: false,
      reason: `${MEMORY_FILE} holds no rule with the text "${change.rule ?? ""}"`,
    };
  }
  if (change.action === "remove" && named !== undefined) {
    rows.splice(named.line - 1, 1);
    return { ok: true, text: rows.join("\n") };
  }
  const newText = change.text ?? named?.text ?? "";
  if (newText === "" || newText.length > MEMORY_RULE_MAX_CHARS || /[\r\n]/.test(newText)) {
    return {
      ok: false,
      reason: `a rule is one line of 1 to ${MEMORY_RULE_MAX_CHARS} characters`,
    };
  }
  if (change.date !== undefined && !validDay(change.date)) {
    return { ok: false, reason: `\`${change.date}\` is not a day` };
  }
  if (change.action === "add") {
    if (file.rules.length >= MEMORY_RULES_MAX) {
      return { ok: false, reason: `${MEMORY_FILE} holds ${MEMORY_RULES_MAX} rules already` };
    }
    const held = file.rules.find((rule) => rule.text === newText);
    if (held !== undefined) {
      const same = held.date === change.date && held.ref === refOf(change) ? true : false;
      return same
        ? { ok: true, text: text ?? "" }
        : { ok: false, reason: `${MEMORY_FILE} holds a rule of this text already` };
    }
    if (change.date === undefined) return { ok: false, reason: "an added rule needs its date" };
    const ref = refOf(change);
    const line = renderRule({
      text: newText,
      date: change.date,
      ...(ref === undefined ? {} : { ref }),
    });
    if (parseMemoryFile(line).rules.length !== 1)
      return { ok: false, reason: "the rule does not read back as a rule" };
    const body = rows.length > 0 && rows.at(-1) === "" ? rows.slice(0, -1) : rows;
    return { ok: true, text: `${[...body, line].join("\n")}\n` };
  }
  if (named === undefined) return { ok: false, reason: "no rule" };
  const ref = refOf(change) ?? named.ref;
  const edited = renderRule({
    text: newText,
    date: change.date ?? named.date,
    ...(ref === undefined ? {} : { ref }),
  });
  if (parseMemoryFile(edited).rules.length !== 1)
    return { ok: false, reason: "the rule does not read back as a rule" };
  rows[named.line - 1] = edited;
  return { ok: true, text: rows.join("\n") };
}
