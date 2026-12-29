// The app's actions (0030, cli-json.md): each command line the engine builds for the desk or the
// board becomes an argv the Mac app runs as `dipo <argv>`, with its key, its label and where the
// maintainer's typed text goes. `--office` is always in the argv of an office command, and `--yes`
// where the command asks first (`confirm`, or `confirmWhen` with its argument set), marked
// `confirm: true` so the app shows its own sheet. A command that needs the story id typed at a
// terminal (`irreversible`, or `irreversibleWhen` with its argument set) is never offered.

import {
  type AppAction,
  type AppText,
  type CommandDefinition,
  type CommandName,
  findCommand,
  type OfficeId,
} from "@dipsaus-orchestrator/contract";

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

/** True for a placeholder such as `"<why>"`, which the maintainer's text replaces. */
function placeholder(word: string): boolean {
  return /^"<[^"]*>"$/.test(word);
}

/** The key and label of a command line: from the table, a test's pass or fail, or a top-up. */
function nameOf(command: CommandName, argv: readonly string[]): { key: string; label: string } {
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
 * The app action of one `dipo …` command line, or null when the app may not offer it (it needs the
 * id typed at a terminal, or the line is no dipo command).
 */
/** The argv of a command line's words after `dipo`, and where the typed text goes. */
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

export function appAction(
  command: CommandName,
  cli: string,
  office: OfficeId,
  primary = false,
): AppAction | null {
  const all = words(cli);
  if (all[0] !== "dipo" || all.length < 2) return null;
  const { argv, text } = argvOf(all);
  const definition = findCommand(command);
  if (typedOnly(definition, argv)) return null;
  if (!softwareLine(argv)) argv.push("--office", office);
  const asks = asksFirst(definition, argv);
  if (asks) argv.push("--yes");
  return {
    ...nameOf(command, argv),
    primary,
    argv,
    text,
    ...(asks ? { confirm: true as const } : {}),
  };
}
