// The commands the Mac app reads (0030, cli-json.md), each a read the engine computes, printed as
// one JSON object with `--json` and as a few plain lines without: `dipo offices` (every office with
// its pulse), `dipo pulse` (the office's one line), `dipo board`, `dipo briefing --since <time>`,
// `dipo insights [--days <n>]` and `dipo plan`. They are read only: they never start the daemon
// and never offer to open a folder. `dipo pulse` also answers while the daemon is stopped or does
// not answer, with nothing counted.

import { basename } from "node:path";

import {
  type DaemonState,
  type EngineError,
  type OfficeId,
  officeBoard,
  officeBriefing,
  officeInsights,
  officePlan,
  officePulse,
  type OfficesOutput,
  type PulseOutput,
  type BoardResult,
  type BriefingResult,
  type InsightsResult,
  type PlanResult,
  usageToday,
} from "@dipsaus-orchestrator/contract";
import type { ReadOutcome } from "@dipsaus-orchestrator/client";

import { asJson, parseAppOptions, parseSince } from "./app-json";
import { type DaemonSession, engineFailure, usage, withDaemon } from "./daemon-commands";
import { doctorCommand } from "./doctor-command";
import { type OfficeCommandDeps, withOffice } from "./office-commands";

type Command = (args: readonly string[], deps: OfficeCommandDeps) => Promise<number>;

const dollars = (usd: number | null | undefined): string =>
  usd === null || usd === undefined ? "no spend reported" : `$${usd.toFixed(2)} today`;

/** Reads one read for the office of `--office` or the current directory and prints its result. */
async function officeRead<T>(
  spec: { readonly name: string; readonly flags?: readonly string[] },
  args: readonly string[],
  deps: OfficeCommandDeps,
  request: (
    session: DaemonSession,
    office: OfficeId,
    values: ReadonlyMap<string, string>,
    now: number,
  ) => Promise<ReadOutcome<T>> | string,
  plain: (result: T) => readonly string[],
): Promise<number> {
  const { name } = spec;
  const options = parseAppOptions(args, spec.flags ?? []);
  if (typeof options === "string") {
    return asJson(args.includes("--json"), deps, async (out) => usage(out, `${name}: ${options}`));
  }
  return asJson(options.json, deps, (out) =>
    withOffice(
      out,
      options.office,
      async (session, office) => {
        const pending = request(session, office, options.values, out.clock.now());
        if (typeof pending === "string") return usage(out, `${name}: ${pending}`);
        const outcome = await pending;
        if (!outcome.ok) {
          return outcome.error.code === "office.unknown"
            ? "unknown"
            : engineFailure(out, outcome.error);
        }
        if (options.json) out.writeLine(JSON.stringify(outcome.result));
        else for (const line of plain(outcome.result)) out.writeLine(line);
        return 0;
      },
      undefined,
      undefined,
      "running",
      false,
    ),
  );
}

/** The plain line of a pulse. */
export function pulseLine(pulse: PulseOutput): string {
  if (pulse.forYou === null) return `${pulse.office} · dipo ${pulse.daemon} · ${pulse.calm}`;
  return [
    pulse.office,
    `${pulse.forYou} for you`,
    `${pulse.running ?? 0} running`,
    ...(pulse.paused === null ? [] : [`starts paused: ${pulse.paused.reason}`]),
    dollars(pulse.spendToday),
    pulse.calm,
    ...(pulse.later === null || pulse.later.count === 0 ? [] : [pulse.later.text]),
  ].join(" · ");
}

const NOT_COUNTED: Record<"stopped" | "unresponsive", string> = {
  stopped: "dipo's daemon is not running; start it with `dipo daemon start`",
  unresponsive:
    "dipo's daemon does not answer; `dipo daemon stop --force`, then `dipo daemon start`",
};

/** `dipo pulse [--office <id>] [--json]`. */
export const pulseCommand: Command = async (args, deps) => {
  const options = parseAppOptions(args);
  if (typeof options === "string") {
    return asJson(args.includes("--json"), deps, async (out) => usage(out, `pulse: ${options}`));
  }
  const print = (pulse: PulseOutput) =>
    deps.writeLine(options.json ? JSON.stringify(pulse) : pulseLine(pulse));
  const observed = await deps.daemon.inspect();
  if (observed.kind === "not running" || observed.kind === "unresponsive") {
    const daemon = observed.kind === "not running" ? "stopped" : "unresponsive";
    print({
      at: deps.clock.now(),
      office: options.office ?? basename(deps.workspace.cwd),
      daemon,
      forYou: null,
      running: null,
      held: null,
      paused: null,
      spendToday: null,
      calm: NOT_COUNTED[daemon],
      later: null,
    });
    return 0;
  }
  const state: DaemonState = observed.kind === "running" ? observed.status.state : "running";
  return asJson(options.json, deps, (out) =>
    withOffice(
      out,
      options.office,
      async (session, office) => {
        const outcome = await session.read(officePulse, { office });
        if (!outcome.ok) {
          return outcome.error.code === "office.unknown"
            ? "unknown"
            : engineFailure(out, outcome.error);
        }
        const pulse: PulseOutput = { ...outcome.result, daemon: state };
        out.writeLine(options.json ? JSON.stringify(pulse) : pulseLine(pulse));
        return 0;
      },
      undefined,
      undefined,
      "running",
      false,
    ),
  );
};

/**
 * Every office of the hello with the counts of its pulse, null when its pulse cannot be read; the
 * total spend is the engine's (`usage.today`), never summed here.
 */
async function officesOf(
  session: DaemonSession,
  now: number,
): Promise<OfficesOutput | EngineError> {
  const spend = await session.read(usageToday, {});
  if (!spend.ok) return spend.error;
  const offices: OfficesOutput["offices"] = [];
  for (const summary of session.hello?.offices ?? []) {
    const pulse = await session.read(officePulse, { office: summary.office });
    offices.push({
      id: summary.office,
      name: summary.name,
      path: summary.path,
      forYou: pulse.ok ? pulse.result.forYou : null,
      running: pulse.ok ? pulse.result.running : null,
      spendToday: pulse.ok ? pulse.result.spendToday : null,
    });
  }
  return { at: now, spendTodayAll: spend.result.spendToday, offices };
}

/** `dipo offices [--json]`: not an office command. */
export const officesCommand: Command = async (args, deps) => {
  const json = args.includes("--json");
  const rest = args.filter((arg) => arg !== "--json");
  return asJson(json, deps, async (out) => {
    if (rest.length > 0) return usage(out, "offices takes only --json");
    return withDaemon(
      out,
      async (session) => {
        const result = await officesOf(session, out.clock.now());
        if ("code" in result) return engineFailure(out, result);
        if (json) {
          out.writeLine(JSON.stringify(result));
          return 0;
        }
        if (result.offices.length === 0)
          out.writeLine("No office yet: `dipo office open` opens one.");
        for (const office of result.offices) {
          out.writeLine(
            `${office.name} (${office.id}) · ${office.forYou ?? "?"} for you · ${office.running ?? "?"} running · ${dollars(office.spendToday)}`,
          );
        }
        return 0;
      },
      undefined,
      "running",
    );
  });
};

/** `dipo board [--office <id>] [--json]`. */
export const boardCommand: Command = (args, deps) =>
  officeRead(
    { name: "board" },
    args,
    deps,
    (session, office) => session.read(officeBoard, { office }),
    (board: BoardResult) => [
      `slots ${board.slots.used} of ${board.slots.total ?? "?"}${board.paused === null ? "" : ` · starts paused: ${board.paused.reason}`}`,
      ...board.inFlight.map(
        (row) => `${row.story}  ${row.title}  · waiting on ${row.waitingOn.text}`,
      ),
      ...board.ready.map((row) => `${row.story}  ${row.state}  ${row.reason}`),
      ...board.notReady.map((row) => `${row.story}  ${row.state}  ${row.reason}`),
    ],
  );

/** `dipo briefing --since <time> [--office <id>] [--json]`. */
export const briefingCommand: Command = (args, deps) =>
  officeRead(
    { name: "briefing", flags: ["--since"] },
    args,
    deps,
    (session, office, values, now) => {
      const value = values.get("--since");
      if (value === undefined) return "--since <time> is required (an epoch, HH:MM or 9h)";
      const since = parseSince(value, now);
      if (since === null) return `--since ${JSON.stringify(value)} is no epoch, HH:MM or duration`;
      return session.read(officeBriefing, { office, since });
    },
    (briefing: BriefingResult) => [
      ...briefing.merged.map((entry) => `merged ${entry.story} ${entry.title} (by ${entry.by})`),
      ...briefing.stopped.map(
        (entry) =>
          `stopped ${entry.story}: ${entry.cause}${entry.resolved === null ? "" : ` · ${entry.resolved}`}`,
      ),
      ...briefing.byRule,
      ...(briefing.spent === null ? [] : [`spent $${briefing.spent.toFixed(2)}`]),
      ...briefing.order.map((index) => {
        const group = briefing.groups[index];
        return group === undefined ? "" : `${group.title} (${group.count}): ${group.detail}`;
      }),
      briefing.orderReason,
    ],
  );

/** `dipo insights [--days <n>] [--office <id>] [--json]`. */
export const insightsCommand: Command = (args, deps) =>
  officeRead(
    { name: "insights", flags: ["--days"] },
    args,
    deps,
    (session, office, values) => {
      const value = values.get("--days");
      if (value === undefined) return session.read(officeInsights, { office });
      const days = Number(value);
      if (!Number.isInteger(days) || days < 1) return "--days needs a whole number of days";
      return session.read(officeInsights, { office, days });
    },
    (insights: InsightsResult) => [
      `last ${insights.days} days · ${insights.stages.length} merged`,
      ...insights.rounds.map((entry) => `${entry.label}: ${entry.count}`),
      ...insights.patterns.map((entry) => `stopped ${entry.name}: ${entry.count}`),
      ...insights.findings.map((entry) => entry.text),
    ],
  );

/** `dipo plan [--office <id>] [--json]`. */
export const planCommand: Command = (args, deps) =>
  officeRead(
    { name: "plan" },
    args,
    deps,
    (session, office) => session.read(officePlan, { office }),
    (plan: PlanResult) => [
      ...plan.milestones.map(
        (m) =>
          `${m.id ?? "-"} ${m.title}: ${m.done} done, ${m.inFlight} in flight, ${m.left} left${m.blockedBy.length === 0 ? "" : ` · ${m.blockedBy.join("; ")}`}`,
      ),
      ...plan.roles.map((role) => `role ${role.name}: ${role.done} done, ${role.parked} parked`),
      ...plan.rules.map((rule) => `rule: ${rule.text}`),
    ],
  );

/** The app's commands by name, as `main` dispatches them. */
export const APP_COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  ["offices", officesCommand],
  ["pulse", pulseCommand],
  ["board", boardCommand],
  ["briefing", briefingCommand],
  ["doctor", doctorCommand],
  ["insights", insightsCommand],
  ["plan", planCommand],
]);
