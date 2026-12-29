// The rules every new `--json` command of the Mac app follows (0030, cli-json.md): it prints one
// JSON object on stdout, and on failure an object with an `error` key, on stdout too, whose code
// comes from the engine's error, the daemon's state or the usage. The text lines on stderr stay,
// for a person at a terminal. Existing `--json` commands keep their errors on stderr.

import { type AppError } from "@dipsaus-orchestrator/contract";

import type { OfficeId } from "@dipsaus-orchestrator/contract";

import type { OfficeCommandDeps } from "./office-commands";
import { parseOptions } from "./office-commands";

/** The error object of a failed command, from the lines it wrote to stderr and its exit code. */
export function errorObject(lines: readonly string[], code: number): AppError {
  const text = lines.join("\n").trim();
  const engine = /^dipo: ([a-z][\w-]*(?:\.[\w-]+)+): ([\s\S]*)$/.exec(text);
  if (engine !== null) {
    return { error: { code: engine[1] as string, message: (engine[2] as string).trim() } };
  }
  const message = text.replace(/^dipo: /, "").split("\nRun `dipo --help`")[0] ?? "";
  if (code === 2) return { error: { code: "cli.usage", message } };
  if (/no daemon is running/.test(message)) return { error: { code: "daemon.stopped", message } };
  if (/did not answer within/.test(message)) {
    return { error: { code: "daemon.unresponsive", message } };
  }
  return {
    error: { code: "cli.failed", message: message === "" ? "the command failed" : message },
  };
}

/**
 * Runs `run` with `deps` whose stderr lines are kept; when it fails without printing anything on
 * stdout, prints the error object there. Without `json` it only runs `run`.
 */
export async function asJson(
  json: boolean,
  deps: OfficeCommandDeps,
  run: (deps: OfficeCommandDeps) => Promise<number>,
): Promise<number> {
  if (!json) return run(deps);
  const errors: string[] = [];
  let printed = false;
  const code = await run({
    ...deps,
    writeLine: (line) => {
      printed = true;
      deps.writeLine(line);
    },
    writeError: (line) => {
      errors.push(line);
      deps.writeError(line);
    },
  });
  if (code !== 0 && !printed) deps.writeLine(JSON.stringify(errorObject(errors, code)));
  return code;
}

/** The options of a new command: `--json`, `--office <id>` and the flags `values` names. */
export interface AppOptions {
  readonly json: boolean;
  readonly office: OfficeId | null;
  readonly values: ReadonlyMap<string, string>;
}

/** Parses `[--json] [--office <id>]` and each flag of `flags` with its value; a string is a usage error. */
export function parseAppOptions(
  args: readonly string[],
  flags: readonly string[] = [],
): AppOptions | string {
  const rest: string[] = [];
  const values = new Map<string, string>();
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--json") json = true;
    else if (flags.includes(arg)) {
      const value = args[i + 1];
      if (value === undefined || value.startsWith("--")) return `${arg} needs a value`;
      values.set(arg, value);
      i += 1;
    } else rest.push(arg);
  }
  const options = parseOptions(rest, false);
  if (typeof options === "string") return options;
  return { json, office: options.office, values };
}

const UNITS: Readonly<Record<string, number>> = { m: 60_000, h: 3_600_000, d: 86_400_000 };

/**
 * The time `--since` names, in ms: an epoch (seconds or milliseconds), `HH:MM` today on this
 * machine's clock (the day before when that is still to come), or a duration back from now (`9h`,
 * `30m`, `2d`). Null when it names none.
 */
export function parseSince(value: string, now: number): number | null {
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    return n < 1e12 ? n * 1000 : n;
  }
  const clock = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (clock !== null) {
    const hours = Number(clock[1]);
    const minutes = Number(clock[2]);
    if (hours > 23 || minutes > 59) return null;
    const at = new Date(now);
    at.setHours(hours, minutes, 0, 0);
    const ms = at.getTime();
    return ms > now ? ms - UNITS["d"]! : ms;
  }
  const back = /^(\d+)([mhd])$/.exec(value);
  if (back !== null) return now - Number(back[1]) * (UNITS[back[2] as string] ?? 0);
  return null;
}
