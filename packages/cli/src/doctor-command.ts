// `dipo doctor [--json]` (spec 6.13, cli-json.md): dipo's own health in five parts, each a state, a
// word, a sentence and the fix. It is built on what `dipo daemon status` observes (the daemon part
// reads that observation and does not repeat it), what the running daemon reports (its offices,
// the stories holding a box, the offices whose starts are paused) and the machine's load from the
// OS. It works with the daemon stopped: then the daemon part says so with the fix `daemon start`,
// and the parts only the daemon knows say they are not known. Not an office command; it never
// starts the daemon. It exits 1 when a part is down.

import { cpus, freemem, loadavg, totalmem } from "node:os";

import type { DaemonStatusResult } from "@dipsaus-orchestrator/client/node";
import {
  type AppAction,
  type DoctorOutput,
  type DoctorPart,
  type DoctorState,
  officePulse,
  type OfficeSummary,
} from "@dipsaus-orchestrator/contract";

import { asJson } from "./app-json";
import { formatUptime, usage, withDaemon } from "./daemon-commands";
import type { OfficeCommandDeps } from "./office-commands";

/** The machine's load, from the OS. */
export interface MachineLoad {
  /** The one-minute load average. */
  readonly load: number;
  readonly cores: number;
  readonly freeBytes: number;
  readonly totalBytes: number;
}

export const systemMachine = (): MachineLoad => ({
  load: loadavg()[0] ?? 0,
  cores: cpus().length,
  freeBytes: freemem(),
  totalBytes: totalmem(),
});

export interface DoctorDeps extends OfficeCommandDeps {
  readonly machine?: () => MachineLoad;
}

const RANK: Readonly<Record<DoctorState, number>> = { ok: 0, warn: 1, down: 2 };

const GB = 1024 ** 3;
const gb = (bytes: number): string => `${(bytes / GB).toFixed(1)} GB`;

/** What only the running daemon tells: its status, its offices and their paused starts. */
interface Reported {
  readonly status: DaemonStatusResult;
  readonly offices: readonly OfficeSummary[];
  readonly paused: readonly { readonly name: string; readonly reason: string }[];
}

/** A part's fix as the app's action; `confirm` where the command asks first (`update`). */
function fix(key: string, label: string, argv: readonly string[], confirm = false): AppAction {
  return {
    key,
    label,
    primary: true,
    argv: [...argv],
    text: null,
    ...(confirm ? { confirm: true as const } : {}),
  };
}

function unknown(name: DoctorPart["name"]): DoctorPart {
  return {
    name,
    state: "warn",
    word: "unknown",
    text: "Not known without a daemon that answers.",
    fix: null,
  };
}

/** The daemon part of a running daemon: its state, its build and an update when one is ready. */
function runningDaemon(status: DaemonStatusResult): DoctorPart {
  const build = status.buildCommit ?? status.version;
  if (status.databaseUnavailable !== undefined) {
    return {
      name: "daemon",
      state: "down",
      word: "database",
      text: status.stateReason ?? "The state database cannot be used.",
      fix: null,
    };
  }
  if (status.state !== "running") {
    return {
      name: "daemon",
      state: "warn",
      word: status.state,
      text: `${status.state}${status.stateReason === undefined ? "" : `: ${status.stateReason}`} · build ${build}`,
      fix: null,
    };
  }
  const behind = (status.engineBehind ?? []).find((entry) => entry.commits > 0);
  const text = `Running ${formatUptime(status.uptimeMs)} · build ${build}`;
  if (behind === undefined) return { name: "daemon", state: "ok", word: "ok", text, fix: null };
  return {
    name: "daemon",
    state: "warn",
    word: "update",
    text: `${text} · ${behind.commits} engine ${behind.commits === 1 ? "commit" : "commits"} behind the base${behind.name === undefined ? "" : ` of ${behind.name}`}`,
    fix: fix("U", "Update when no box runs", ["update", "--yes", "--office", behind.office], true),
  };
}

function officesPart(reported: Reported): DoctorPart {
  const loaded = new Set(reported.status.loadedOffices.map(String));
  const missing = reported.offices.filter((office) => !loaded.has(String(office.office)));
  const total = reported.offices.length;
  if (missing.length === 0) {
    return {
      name: "offices",
      state: "ok",
      word: "ok",
      text: total === 0 ? "No office yet." : `${total} of ${total} loaded`,
      fix: null,
    };
  }
  return {
    name: "offices",
    state: "warn",
    word: "not loaded",
    text: `${total - missing.length} of ${total} loaded; not loaded: ${missing.map((office) => office.name).join(", ")}`,
    fix: null,
  };
}

function boxesPart(status: DaemonStatusResult): DoctorPart {
  const sessions = status.sessions ?? 0;
  return {
    name: "boxes",
    state: "ok",
    word: "ok",
    text: `${status.runningStories} ${status.runningStories === 1 ? "story holds" : "stories hold"} a box${sessions === 0 ? "" : ` · ${sessions} scan ${sessions === 1 ? "session" : "sessions"}`}`,
    fix: null,
  };
}

/** The machine part: the load against the cores and the free memory. */
export function machinePart(load: MachineLoad): DoctorPart {
  const text = `Load ${load.load.toFixed(1)} on ${load.cores} cores · ${gb(load.freeBytes)} of ${gb(load.totalBytes)} free`;
  const busy = load.cores > 0 && load.load > load.cores;
  return busy
    ? { name: "machine", state: "warn", word: "load", text, fix: null }
    : { name: "machine", state: "ok", word: "ok", text, fix: null };
}

function outsidePart(paused: Reported["paused"]): DoctorPart {
  if (paused.length === 0) {
    return {
      name: "outside",
      state: "ok",
      word: "ok",
      text: "Starts run in every office.",
      fix: null,
    };
  }
  return {
    name: "outside",
    state: "warn",
    word: "paused",
    text: paused.map((entry) => `Starts paused in ${entry.name}: ${entry.reason}`).join(" · "),
    fix: fix("L", "Lift the pause, only if the cause is gone", ["daemon", "resume-starts"]),
  };
}

/** The five parts and the worst state, from what was observed. */
export function doctorOf(
  now: number,
  daemon: DoctorPart,
  reported: Reported | null,
  machine: MachineLoad,
): DoctorOutput {
  const parts: DoctorPart[] =
    reported === null
      ? [daemon, unknown("offices"), unknown("boxes"), machinePart(machine), unknown("outside")]
      : [
          daemon,
          officesPart(reported),
          boxesPart(reported.status),
          machinePart(machine),
          outsidePart(reported.paused),
        ];
  const worst = parts.reduce<DoctorState>(
    (sum, part) => (RANK[part.state] > RANK[sum] ? part.state : sum),
    "ok",
  );
  return { at: now, worst, parts };
}

/** The lines of `dipo doctor` without `--json`. */
export function formatDoctor(doctor: DoctorOutput): string[] {
  return doctor.parts.flatMap((part) => [
    `${part.name.padEnd(8)} ${part.word.padEnd(10)} ${part.text}`,
    ...(part.fix === null
      ? []
      : [`${" ".repeat(20)}${part.fix.label}: dipo ${part.fix.argv.join(" ")}`]),
  ]);
}

/** What the running daemon reports, or null when it cannot be reached. */
async function report(
  deps: OfficeCommandDeps,
  status: DaemonStatusResult,
): Promise<Reported | null> {
  let reported: Reported | null = null;
  const quiet = { ...deps, writeError: () => undefined };
  await withDaemon(
    quiet,
    async (session) => {
      const offices = session.hello?.offices ?? [];
      const paused: { name: string; reason: string }[] = [];
      for (const office of offices) {
        if (office.startsPaused !== true) continue;
        const pulse = await session.read(officePulse, { office: office.office });
        paused.push({
          name: office.name,
          reason:
            pulse.ok && pulse.result.paused !== null ? pulse.result.paused.reason : "starts paused",
        });
      }
      reported = { status, offices, paused };
      return 0;
    },
    undefined,
    "running",
  );
  return reported;
}

export async function doctorCommand(args: readonly string[], deps: DoctorDeps): Promise<number> {
  const json = args.includes("--json");
  const rest = args.filter((arg) => arg !== "--json");
  return asJson(json, deps, async (out) => {
    if (rest.length > 0) return usage(out, "doctor takes only --json");
    const machine = (deps.machine ?? systemMachine)();
    const observed = await out.daemon.inspect();
    let daemon: DoctorPart;
    let reported: Reported | null = null;
    switch (observed.kind) {
      case "running":
        daemon = runningDaemon(observed.status);
        reported = await report(out, observed.status);
        break;
      case "foreign":
        daemon = {
          name: "daemon",
          state: "warn",
          word: "other version",
          text: `The daemon runs dipo ${observed.version ?? "of another version"}, not this binary's.`,
          fix: fix("R", "Restart it on this binary", ["daemon", "restart"]),
        };
        break;
      case "unresponsive":
        daemon = {
          name: "daemon",
          state: "down",
          word: "unresponsive",
          text: `pid ${observed.record.pid} is a dipo daemon but does not answer.`,
          fix: fix("F", "Stop it, then start it again", ["daemon", "stop", "--force"]),
        };
        break;
      default: {
        const refused = out.daemon.configErrors?.() ?? [];
        daemon = {
          name: "daemon",
          state: "down",
          word: "stopped",
          text:
            refused.length === 0
              ? "dipo's daemon is not running."
              : `dipo's daemon is not running and refuses to start: ${refused.map((error) => error.message).join("; ")}`,
          fix: fix("S", "Start dipo", ["daemon", "start"]),
        };
      }
    }
    const doctor = doctorOf(out.clock.now(), daemon, reported, machine);
    if (json) out.writeLine(JSON.stringify(doctor));
    else for (const line of formatDoctor(doctor)) out.writeLine(line);
    return doctor.worst === "down" ? 1 : 0;
  });
}
