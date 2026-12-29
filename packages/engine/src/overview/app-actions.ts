// The app's actions (0030, cli-json.md): each command line the engine builds for the desk or the
// board becomes an argv the Mac app runs as `dipo <argv>`, with its key, its label and where the
// maintainer's typed text goes. `--office` is always in the argv of an office command, and `--yes`
// where the command asks first (`confirm`, or `confirmWhen` with its argument set), marked
// `confirm: true` so the app shows its own sheet. A command that needs the story id typed at a
// terminal (`irreversible`, or `irreversibleWhen` with its argument set) is never offered.

import {
  type AppAction,
  type AppChoice,
  type AppText,
  type CommandDefinition,
  type CommandName,
  findCommand,
  type OfficeId,
} from "@dipsaus-orchestrator/contract";

import { SUGGESTED_SHARE } from "../records/resume-policy";

/** The key and label of each command the app offers; the keys follow spec 6.15. */
const NAMES: Readonly<Record<string, { readonly key: string; readonly label: string }>> = {
  "gate.approve": { key: "A", label: "Approve" },
  "gate.reject": { key: "B", label: "Send back" },
  "work.answer": { key: "t", label: "Answer" },
  "work.resume": { key: "R", label: "Resume" },
  "work.run": { key: "S", label: "Start" },
  "work.steer": { key: "s", label: "Steer" },
  "test.start": { key: "H", label: "Hand test" },
  "nextUp.confirm": { key: "S", label: "Start" },
  "nextUp.decline": { key: "n", label: "Not now" },
  "idea.accept": { key: "F", label: "File as draft" },
  "idea.dismiss": { key: "x", label: "Dismiss" },
  "note.dismiss": { key: "x", label: "Dismiss" },
  "story.ready": { key: "Y", label: "Set Ready" },
  "story.drop": { key: "D", label: "Drop" },
  "story.park": { key: "P", label: "Park" },
  "daemon.resumeStarts": { key: "L", label: "Lift the pause" },
  "daemon.update": { key: "U", label: "Update" },
  "office.rescan": { key: "r", label: "Rescan" },
};

/** The flags whose value is the maintainer's text. */
const TEXT_FLAGS = new Set(["--note", "--text"]);

/** Splits a command line into words, keeping a double-quoted word whole with its quotes. */
export function words(line: string): string[] {
  return [...line.matchAll(/"[^"]*"|\S+/g)].map((match) => match[0]);
}

/** True for a placeholder such as `"<why>"` or `<command>`, which the maintainer's text replaces. */
function placeholder(word: string): boolean {
  return /^"<[^"]*>"$/.test(word) || /^<[^<>\s]+>$/.test(word);
}

/** The keys and labels of `dipo office confirm <action>` and `dipo office infer` (0013). */
const PROFILE_NAMES: Readonly<Record<string, { readonly key: string; readonly label: string }>> = {
  accept: { key: "A", label: "Accept" },
  edit: { key: "E", label: "Edit the command" },
  reject: { key: "X", label: "Reject" },
  set: { key: "E", label: "Set the command" },
  keep: { key: "K", label: "Keep" },
  "nothing-to-start": { key: "N", label: "Nothing to start" },
};

/** The key and label of a profile action: `pick <capability> <n>` takes the digit n. */
function profileName(argv: readonly string[]): { key: string; label: string } {
  if (argv[0] === "office" && argv[1] === "infer") return { key: "I", label: "Infer the command" };
  const action = argv[2] ?? "";
  if (action === "pick") return { key: argv[4] ?? "1", label: `Pick ${argv[4] ?? "1"}` };
  return PROFILE_NAMES[action] ?? { key: "C", label: "Confirm" };
}

/** The key and label of a command line: from the table, a test's pass or fail, or a top-up. */
function nameOf(command: CommandName, argv: readonly string[]): { key: string; label: string } {
  if (command === "office.confirm" || command === "office.infer") return profileName(argv);
  if (command === "test.record") {
    return argv[1] === "pass" ? { key: "P", label: "Pass" } : { key: "X", label: "Fail" };
  }
  if (command === "work.resume" && argv.includes("--budget")) return { key: "T", label: "Top up" };
  const named = NAMES[command];
  if (named !== undefined) return named;
  const verb = argv[0] ?? command;
  return {
    key: verb.slice(0, 1).toUpperCase(),
    label: verb.slice(0, 1).toUpperCase() + verb.slice(1),
  };
}

/** True when a `dipo` command line is no office command (`dipo daemon …`). */
function softwareLine(argv: readonly string[]): boolean {
  return argv[0] === "daemon";
}

/**
 * The argv of a command line's words after `dipo`, and where the typed text goes: after a text
 * flag, or at the end for a positional placeholder (the tail after `--` included).
 */
function argvOf(all: readonly string[]): { argv: string[]; text: AppText } {
  const argv: string[] = [];
  let text: AppText = null;
  for (let i = 1; i < all.length; i++) {
    const word = all[i] as string;
    const next = all[i + 1];
    if (TEXT_FLAGS.has(word) && next !== undefined && placeholder(next)) {
      text = { flag: word as "--note" | "--text" };
      i += 1;
    } else if (placeholder(word)) {
      text = { position: "end" };
    } else {
      argv.push(word.startsWith('"') && word.endsWith('"') ? word.slice(1, -1) : word);
    }
  }
  return { argv, text };
}

/** True when the command needs the id typed at a terminal, so the app never offers it. */
function typedOnly(definition: CommandDefinition | undefined, argv: readonly string[]): boolean {
  if (definition === undefined) return false;
  return (
    definition.irreversible ||
    (definition.irreversibleWhen !== undefined && argv.includes("--delete-branch"))
  );
}

/** True when the command asks yes or no first: `confirm`, or `confirmWhen` with its flag set. */
function asksFirst(definition: CommandDefinition | undefined, argv: readonly string[]): boolean {
  if (definition === undefined) return false;
  return (
    definition.confirm || (definition.confirmWhen ?? []).some((name) => argv.includes(`--${name}`))
  );
}

/** Inserts `added` before a `--` that ends the options, else at the end. */
function beforeDashes(argv: string[], added: readonly string[]): void {
  const dashes = argv.indexOf("--");
  argv.splice(dashes === -1 ? argv.length : dashes, 0, ...added);
}

/**
 * The app action of one `dipo …` command line, or null when the app may not offer it (it needs the
 * id typed at a terminal, or the line is no dipo command).
 */
export function appAction(
  command: CommandName,
  cli: string,
  office: OfficeId,
  primary = false,
): AppAction | null {
  const line = words(cli);
  if (line[0] !== "dipo" || line.length < 2) return null;
  const { argv, text } = argvOf(line);
  const definition = findCommand(command);
  if (typedOnly(definition, argv)) return null;
  if (!softwareLine(argv)) beforeDashes(argv, ["--office", office]);
  const asks = asksFirst(definition, argv);
  if (asks) beforeDashes(argv, ["--yes"]);
  const name = nameOf(command, argv);
  const choice = budgetChoice(argv);
  return {
    ...name,
    primary,
    argv,
    // The desk names a text only where the command needs it, so every text is required.
    text: text === null ? null : { ...text, required: true },
    ...(choice === null ? {} : { choice }),
    ...(asks ? { confirm: true as const } : {}),
  };
}

/** The top-ups the app offers a budget-exceeded park, the suggested share among them (0020). */
export const BUDGET_SHARES = [25, SUGGESTED_SHARE, 100] as const;

/**
 * A top-up's `--budget <value>` taken out of `argv` as a choice of shares, so the maintainer picks
 * one; null when the line has none.
 */
function budgetChoice(argv: string[]): AppChoice | null {
  const at = argv.indexOf("--budget");
  if (at === -1 || argv[at + 1] === undefined) return null;
  argv.splice(at, 2);
  return {
    flag: "--budget",
    options: BUDGET_SHARES.map((share) => ({
      label: `+${share}%`,
      detail: `the run's caps grow by ${share}%${share === SUGGESTED_SHARE ? " (suggested)" : ""}`,
      value: `+${share}%`,
    })),
  };
}

/** The actions with each key once: a key taken earlier on the item moves to the first free digit. */
export function uniqueKeys<T extends { readonly key: string }>(actions: readonly T[]): T[] {
  const taken = new Set<string>();
  return actions.map((action) => {
    let key = action.key;
    for (let digit = 1; taken.has(key) && digit <= 9; digit++) key = String(digit);
    taken.add(key);
    return key === action.key ? action : { ...action, key };
  });
}
