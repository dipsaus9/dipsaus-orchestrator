// `dipo daemon logs --story <id> [--around-stop] [--lines <n>] [--office <id>] [--json]` (0030): the
// daemon log lines of one story's runs, for the Mac app's story page and a quick look at a stop. It
// reads the log files (`daemon.log` and its rotated files) itself. A running daemon names the
// story's runs (`story.detail`, never starting one); with no daemon running the lines are the ones
// that name the story, and `runs` is null. `--around-stop` keeps the lines from five minutes before
// the story's last stop to one minute after; `--lines` keeps the last n (200 by default with
// `--json`). With `--json` it prints one object, and a failure is one object with an `error` key.

import {
  type LogEntry,
  parseLogLine,
  readLogs,
  renderLogLine,
} from "@dipsaus-orchestrator/client/node";
import { storyRef } from "@dipsaus-orchestrator/client";
import {
  type StoryLogLines,
  type StoryRefValue,
  storyDetail,
} from "@dipsaus-orchestrator/contract";

import { engineFailure, usage } from "./daemon-commands";
import type { DaemonLogsDeps } from "./logs-command";
import { type OfficeCommandDeps, parseOptions, withOffice } from "./office-commands";
import { asJson } from "./app-json";

export interface StoryLogsDeps extends OfficeCommandDeps {
  readonly logs: DaemonLogsDeps;
}

/** The lines `--json` keeps without `--lines`. */
export const STORY_LOG_LINES = 200;
const BEFORE_STOP_MS = 5 * 60_000;
const AFTER_STOP_MS = 60_000;

export interface StoryLogsOptions {
  readonly story: StoryRefValue;
  readonly aroundStop: boolean;
  readonly lines: number | null;
  readonly json: boolean;
  readonly rest: string[];
}

export const STORY_LOGS_USAGE =
  "daemon logs --story <id> takes --around-stop, --lines <n>, --office <id> and --json";

/** Parses the options; a string is an error message. */
export function parseStoryLogsArgs(args: readonly string[]): StoryLogsOptions | string {
  let story: StoryRefValue | null = null;
  let aroundStop = false;
  let lines: number | null = null;
  let json = false;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = args[i + 1];
    if (arg === "--story" && story === null) {
      story = value === undefined ? null : storyRef(value);
      if (story === null) return STORY_LOGS_USAGE;
      i += 1;
    } else if (arg === "--around-stop" && !aroundStop) aroundStop = true;
    else if (arg === "--json" && !json) json = true;
    else if (arg === "--lines" && lines === null) {
      if (value === undefined || !/^[1-9]\d{0,4}$/.test(value)) return STORY_LOGS_USAGE;
      lines = Number(value);
      i += 1;
    } else if (arg === "--office") {
      if (value === undefined) return STORY_LOGS_USAGE;
      rest.push(arg, value);
      i += 1;
    } else return STORY_LOGS_USAGE;
  }
  if (story === null) return STORY_LOGS_USAGE;
  return { story, aroundStop, lines, json, rest };
}

/** What the daemon said of the story: its id, its runs and when it last stopped. */
interface Known {
  readonly story: string;
  readonly runs: readonly string[];
  readonly stoppedAt: number | null;
}

/** Pure: whether a parsed line belongs to the story. */
export function belongs(entry: LogEntry, story: string, runs: readonly string[] | null): boolean {
  if (entry.run !== undefined && runs?.includes(entry.run) === true) return true;
  if (entry.fields["story"] === story) return true;
  if (runs !== null) return false;
  const named = namesStory(story);
  return (
    named(entry.msg) ||
    Object.values(entry.fields).some((value) => typeof value === "string" && named(value))
  );
}

/** Pure: whether a text names the story id as a whole word: `DIPO-5` is not in `DIPO-55` or `DIPO-5.1`. */
export function namesStory(story: string): (text: string) => boolean {
  const escaped = story.replace(/[.*+?^${}()|[\]\\]/g, (char) => `\\${char}`);
  const pattern = new RegExp(`(^|[^A-Za-z0-9_-])${escaped}(?![0-9A-Za-z_]|\\.[0-9])`, "i");
  return (text) => pattern.test(text);
}

/** Pure: the story's lines of `raw`, as the JSON prints them. */
export function storyLines(
  raw: readonly string[],
  known: Known | { readonly story: string; readonly runs: null; readonly stoppedAt: null },
  options: Pick<StoryLogsOptions, "aroundStop" | "lines" | "json">,
): StoryLogLines["lines"] {
  const picked: StoryLogLines["lines"] = [];
  for (const line of raw) {
    const entry = parseLogLine(line);
    if (entry === null || !belongs(entry, known.story, known.runs)) continue;
    const at = Date.parse(entry.ts);
    if (!Number.isFinite(at)) continue;
    if (
      options.aroundStop &&
      known.stoppedAt !== null &&
      (at < known.stoppedAt - BEFORE_STOP_MS || at > known.stoppedAt + AFTER_STOP_MS)
    ) {
      continue;
    }
    picked.push({ at, level: entry.level, text: renderLogLine(line, entry) });
  }
  const keep = options.lines ?? (options.json ? STORY_LOG_LINES : null);
  return keep === null ? picked : picked.slice(-keep);
}

/** The story's runs and last stop as a running daemon knows them; "stopped" with none; a number on failure. */
async function knownOf(
  deps: StoryLogsDeps,
  options: StoryLogsOptions,
  office: ReturnType<typeof parseOptions>,
): Promise<Known | "stopped" | number> {
  if (typeof office === "string") return usage(deps, `daemon logs: ${office}`);
  const errors: string[] = [];
  const failures: { code: string; message: string }[] = [];
  let known: Known | null = null;
  const code = await withOffice(
    {
      ...deps,
      writeError: (line) => errors.push(line),
      failed: (failure, message) => failures.push({ code: failure, message }),
    },
    office.office,
    async (session, id) => {
      const outcome = await session.read(storyDetail, { office: id, story: options.story });
      if (!outcome.ok) {
        return outcome.error.code === "office.unknown"
          ? "unknown"
          : engineFailure(deps, outcome.error);
      }
      const { view, runs } = outcome.result;
      const parked = runs.findLast((run) => run.outcome === "parked" && run.endedAt !== undefined);
      const stopped = view.parked?.since ?? parked?.endedAt;
      known = {
        story: view.story,
        runs: runs.map((run) => run.run),
        stoppedAt: stopped === undefined ? null : Date.parse(stopped),
      };
      return 0;
    },
    undefined,
    undefined,
    "running",
    false,
  );
  if (known !== null) return known;
  // No daemon runs: the log files are read without it.
  if (failures.some((failure) => failure.code === "daemon.stopped")) return "stopped";
  for (const line of errors) deps.writeError(line);
  for (const failure of failures) deps.failed?.(failure.code, failure.message);
  return code === 0 ? 1 : code;
}

export function storyLogsCommand(args: readonly string[], deps: StoryLogsDeps): Promise<number> {
  return asJson(args.includes("--json"), deps, async (out) => {
    const options = parseStoryLogsArgs(args);
    if (typeof options === "string") return usage(out, options);
    const known = await knownOf({ ...deps, ...out }, options, parseOptions(options.rest, false));
    if (typeof known === "number") return known;
    const { lines: raw, found } = readLogs(deps.logs.dir);
    if (!found) {
      out.writeError(`dipo: no daemon log in ${deps.logs.dir} yet.`);
      if (!options.json) return 0;
    }
    if (known === "stopped" && options.story.startsWith("sto_")) {
      out.failed?.("daemon.stopped", "no daemon is running, and a story key names no log line");
      out.writeError(
        "dipo: no daemon is running, and a story key names no log line; give the story's id, such as DIPO-12.",
      );
      return 1;
    }
    const story = known === "stopped" ? options.story : known.story;
    const facts = known === "stopped" ? { story, runs: null, stoppedAt: null } : known;
    if (known === "stopped") {
      out.writeError("dipo: no daemon is running, so these are the lines that name the story.");
    }
    if (options.aroundStop && facts.stoppedAt === null) {
      out.writeError(
        `dipo: --around-stop is ignored: ${known === "stopped" ? "without a daemon dipo cannot tell" : "dipo knows"} no stop of ${story}, so every line of it is shown.`,
      );
    }
    const lines = storyLines(raw, facts, options);
    if (options.json) {
      const result: StoryLogLines = {
        at: deps.clock.now(),
        story,
        runs: facts.runs === null ? null : [...facts.runs],
        lines,
      };
      out.writeLine(JSON.stringify(result));
      return 0;
    }
    for (const line of lines) out.writeLine(line.text);
    return 0;
  });
}
