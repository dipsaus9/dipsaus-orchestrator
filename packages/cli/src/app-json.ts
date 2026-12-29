// The rules every new `--json` command of the Mac app follows (0030, cli-json.md): it prints one
// JSON object on stdout, and on failure an object with an `error` key, on stdout too, whose code is
// recorded where the failure is reported: the engine's error, the daemon's state or the usage. The
// text lines on stderr stay, for a person at a terminal. Existing `--json` commands keep their
// errors on stderr.

import { type AppError } from "@dipsaus-orchestrator/contract";

import type { OfficeId } from "@dipsaus-orchestrator/contract";

import type { OfficeCommandDeps } from "./office-commands";
import { parseOptions } from "./office-commands";

/**
 * The error object of a failed command: the code and message recorded where the failure was
 * reported (`DaemonCommandDeps.failed`), the last one when there were several; without one, the last
 * line it wrote to stderr as a `cli.failed` (or `cli.usage` for exit code 2).
 */
export function errorObject(
  recorded: { readonly code: string; readonly message: string } | null,
  lastLine: string | undefined,
  exitCode: number,
): AppError {
  if (recorded !== null) return { error: { code: recorded.code, message: recorded.message } };
  const message = (lastLine ?? "").replace(/^dipo: /, "").trim();
  return {
    error: {
      code: exitCode === 2 ? "cli.usage" : "cli.failed",
      message: message === "" ? "the command failed" : message,
    },
  };
}

/**
 * Runs `run` with `deps` that record each failure's code; when it fails without printing anything
 * on stdout, prints the error object there. Without `json` it only runs `run`.
 */
export async function asJson(
  json: boolean,
  deps: OfficeCommandDeps,
  run: (deps: OfficeCommandDeps) => Promise<number>,
): Promise<number> {
  if (!json) return run(deps);
  let recorded: { code: string; message: string } | null = null;
  let lastLine: string | undefined;
  let printed = false;
  const code = await run({
    ...deps,
    writeLine: (line) => {
      printed = true;
      deps.writeLine(line);
    },
    writeError: (line) => {
      lastLine = line.split("\n")[0];
      deps.writeError(line);
    },
    failed: (failure, message) => {
      recorded = { code: failure, message };
      deps.failed?.(failure, message);
    },
  });
  if (code !== 0 && !printed) deps.writeLine(JSON.stringify(errorObject(recorded, lastLine, code)));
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

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const UNITS: Readonly<Record<string, number>> = { m: MINUTE_MS, h: 3_600_000, d: DAY_MS };

/**
 * The time `--since` names, in ms: an epoch (seconds or milliseconds), `HH:MM` today on this
 * machine's clock (the day before when that is still to come), or a duration back from now (`9h`,
 * `30m`, `2d`). Null when it names none.
 */
export function parseSince(
  value: string,
  now: number,
  offsetMinutes: (ms: number) => number = (ms) => new Date(ms).getTimezoneOffset(),
): number | null {
  if (/^\d+$/.test(value)) {
    const n = Number(value);
    return n < 1e12 ? n * 1000 : n;
  }
  const clock = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (clock !== null) {
    const hours = Number(clock[1]);
    const minutes = Number(clock[2]);
    if (hours > 23 || minutes > 59) return null;
    // The local day of `now`, as a UTC date, at HH:MM; then back to UTC by the local offset.
    const offset = offsetMinutes(now) * MINUTE_MS;
    const local = new Date(now - offset);
    const ms =
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hours, minutes) +
      offset;
    return ms > now ? ms - DAY_MS : ms;
  }
  const back = /^(\d+)([mhd])$/.exec(value);
  if (back !== null) return now - Number(back[1]) * (UNITS[back[2] as string] ?? 0);
  return null;
}
