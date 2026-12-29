// The `dipo` command line: `--version`, `--help`, the daemon-side forms, the daemon subcommands and
// the hidden `self-check`; later stories add subcommands. Daemon-side forms go through `runDaemon`
// (0004, 0005); every other subcommand goes through `client`.

import {
  autostartReport,
  connectOrStart,
  connectRunning,
  dirRefusal,
  inspectDaemon,
  installDaemon,
  logsDir,
  readSoftwareConfig,
  restartDaemon,
  startDaemon,
  stateDir,
  stopDaemon,
  systemClock,
  systemLifecycleDeps,
  uninstallDaemon,
} from "@dipsaus-orchestrator/client/node";
import { type Clock, EXIT_CONFIG } from "@dipsaus-orchestrator/contract";

import { answerCommand } from "./answer-command";
import { APP_COMMANDS } from "./app-commands";
import { approveCommand, rejectCommand } from "./approve-commands";
import {
  type ConnectDaemon,
  type ConnectMode,
  DAEMON_SUBCOMMANDS,
  type DaemonControl,
} from "./daemon-commands";
import { deskCommand } from "./desk-command";
import { storyCommand, whyCommand } from "./story-page-command";
import { storyLogsCommand } from "./story-logs-command";
import { ideasCommand } from "./ideas-command";
import { gateCommand } from "./gate-command";
import type { DaemonLogsDeps } from "./logs-command";
import { OFFICE_SUBCOMMANDS } from "./office-commands";
import { PROFILE_SUBCOMMANDS } from "./profile-commands";
import { nextCommand } from "./next-command";
import { readyCommand } from "./ready-command";
import { ideaCommand, noteCommand } from "./idea-command";
import { runCommand } from "./run-command";
import { steerCommand } from "./intervene-commands";
import { resumeCommand } from "./resume-command";
import { discardCommand, dropCommand, parkCommand } from "./story-commands";
import { statsCommand } from "./stats-command";
import { testCommand } from "./test-commands";
import { systemTui } from "./tui-command";
import { updateCommand } from "./update-command";
import { watchCommand } from "./watch-command";
import { watchlistCommand } from "./watchlist-command";
import {
  compiledStamp,
  currentRuntime,
  formatVersion,
  formatVersionJson,
  versionInfo,
  type BuildStamp,
  type Runtime,
} from "./version";
import { systemWorkspace, type Workspace } from "./workspace";

export const packageName = "@dipsaus-orchestrator/cli";

export type ClientCheck = { readonly name: string; readonly run: () => Promise<void> | void };

export type CliDeps = {
  readonly writeLine: (line: string) => void;
  readonly writeError: (line: string) => void;
  readonly runDaemon: (argv: readonly string[]) => Promise<number>;
  readonly connectDaemon: ConnectDaemon;
  readonly daemon: DaemonControl;
  readonly clock: Clock;
  readonly clientChecks: readonly ClientCheck[];
  readonly stamp: BuildStamp | undefined;
  readonly runtime: Runtime;
  /** The current directory, the terminal and git around it (`dipo office`, DIPO-27). */
  readonly workspace: Workspace;
  /** Where `dipo daemon logs` reads; defaults to `<logs>` of this user (DIPO-64). */
  readonly logs?: DaemonLogsDeps;
  /** `dipo tui` (DIPO-53); absent in tests that do not need it. */
  readonly tui?: (args: readonly string[]) => Promise<number>;
  /**
   * The refusal of a `DIPO_HOME` or `DIPO_RUNTIME_DIR` dipo cannot use (DIPO-316), checked before
   * every command but `--help`, `--version` and the daemon's own forms; absent, nothing is checked.
   */
  readonly dirRefusal?: () => { readonly code: string; readonly message: string } | null;
};

export const HELP = `dipo: run your software products with a model as your team

Usage:
  dipo [options]
  dipo daemon start [--log-level <level>]
                    start the daemon in the background and wait up to 5 s for it
  dipo daemon stop [--force]
                    stop the daemon; --force signals an unresponsive one
                    (SIGTERM, then SIGKILL after 10 s)
  dipo daemon restart [--log-level <level>]
                    stop the daemon and start this binary's version
  dipo daemon status [--json]
                    running (exit 0), unresponsive (exit 1), not running or
                    stale (exit 3); also whether autostart is installed
  dipo daemon install
                    run the daemon under launchd: started at login, restarted
                    after a crash; start, stop and restart then go through
                    launchd
  dipo daemon uninstall
                    stop the supervised daemon and remove the launchd agent
  dipo daemon --foreground [--log-level <level>]
                    run the daemon in this terminal; logs also go to stderr
  dipo daemon logs [-f] [--office <id>] [--run <id>] [--level <level>]
                    print daemon.log and its rotated files, also with the daemon
                    stopped; -f keeps following, --level keeps that level and
                    the more severe ones
  dipo daemon logs --story <id> [--around-stop] [--lines <n>] [--office <id>] [--json]
                    the lines of the story's runs (asked of a running daemon;
                    with none, the lines that name the story); --around-stop
                    keeps the lines around its last stop, --lines the last n
  dipo daemon log-level <level>
                    set the running daemon's log level until it restarts
                    (error, warn, info, debug or trace)
  dipo daemon resume-starts
                    lift every office's starts paused, so the daemon starts
                    work again
  dipo update [--office <id>] [--yes]
                    when nothing runs, build the base of the office (default: the
                    current directory), replace this binary and restart the daemon
                    on it; a failed build keeps the old binary
  dipo office open [path]
                    register the git repository with Backlog.md at path (default:
                    the current directory) as an office
  dipo office forget [--office <id>] [--yes]
                    remove the office from the list; its repository and history
                    are kept
  dipo office init [--office <id>]
                    prepare the office's Backlog.md settings for dipo's lifecycle
                    and move To Do stories to Refined, through one backlog PR
                    that dipo opens and merges once its checks pass
  dipo office reload-config [--office <id>]
                    read the office configuration again; an invalid file keeps
                    the previous one and refuses new runs
  dipo config migrate
                    rewrite .dipo/office.yaml and .dipo/office.local.yaml of
                    this repository at the newest configuration version,
                    keeping their comments, and name each key it moved or
                    deleted
  dipo gate <id> [--office <id>]
                    check a story against the Ready gate on the office's base
                    branch without storing anything; prints "ready <ID> passed"
                    or each failure, and exits 1 when any rule fails
  dipo run [<id>...] [--box] [--office <id>]
                    pick the first Ready story on the office's base branch (or
                    the named ones), claim it and start its run; prints each
                    started story and each skipped one with its reason, and
                    exits 1 when none started; the worker always runs in the
                    story's own box (--box is accepted and changes nothing)
  dipo run --dry-run [<id>...] [--office <id>]
                    show what dipo run would do without doing it: the branch and
                    worktree it would create, the full worker launch (program,
                    arguments, model, effort, caps, run settings, variable
                    names) and the system file and task message the worker
                    would get; claims, creates and starts nothing
  dipo park <id> --note <text> [--office <id>]
                    park a Refined, Ready, In Progress or In Review story as
                    by-maintainer with your note: a running worker is stopped
                    first, and branch and box are kept; nothing picks it up
                    until you resume it
  dipo ready <id>... [--office <id>]
                    set Refined stories Ready: each one that passes the Ready
                    gate goes into a backlog PR and prints the PR it waits on;
                    each one refused prints the gate's messages (exit 1)
  dipo resume <id> [--note <text>] [--budget +<n>%|+<tokens>] [--yes] [--office <id>]
                    resume a parked story as its park reason says: a question
                    needs its answer as the note, review-blocked a note with a
                    direction, budget-exceeded --budget with a note (dipo shows
                    the caps before and after and asks first; --yes answers for
                    a script); scope-violation is not resumable
  dipo drop <id> [--delete-branch] [--yes] [--office <id>]
                    archive a Draft, Refined, Ready or Parked story after asking,
                    and close its open PR; its branch is kept unless
                    --delete-branch, which deletes the branch locally and on
                    the remote after you type the story id
  dipo approve <id> [--note <text>] [--office <id>]
                    approve the story's merge that waits for you: dipo turns
                    GitHub's auto-merge on; past a blocked review the note is
                    required and recorded as your override; exits 1 when
                    nothing waits
  dipo reject <id> --note <text> [--yes] [--office <id>]
                    reject the story's merge that waits for you after asking:
                    your note goes to its worker in a fix round; exits 1 when
                    nothing waits
  dipo test <id> [--office <id>]
                    run the story's pushed head in a new test box and print the
                    URL, the box, the numbered manual steps and the test id
  dipo test pass <id> [--note <text>] [--office <id>]
  dipo test fail <id> --note <text> [--office <id>]
                    record the story's open test: a pass decides its test gate
                    for that head; a fail sends your note to its worker
  dipo test shell <id> [--office <id>]
                    open a shell in the story's test box, for a product with
                    nothing to start
  dipo discard <id> --note <text> [--office <id>]
                    throw a story's work away after listing what is lost and
                    asking for the story id typed out: stop its worker, close
                    its open PR, delete its box and its branch locally and on
                    the remote, and return it to Refined; for a
                    story Done on the base it removes the leftovers only
  dipo steer <id> <text> [--office <id>]
                    send the story's worker your text as its next message; a
                    parked story gets it with the first message on resume; a
                    reviewer session cannot be steered
  dipo answer <question> --text <answer> [--office <id>]
                    answer a worker's question: a worker waiting on it gets the
                    answer now; a story parked on it resumes with it, and dipo
                    writes that answer to the story as a resolved unknown; put
                    the whole answer in quotes after --text
  dipo desk [--office <id>] [--json]
                    list what waits on you, in the order to handle it: questions
                    a worker waits on, merges, parked stories, hand actions,
                    proposed stories and decision notes, the stories you hold and the stories next up for
                    a free run slot, each with the command to type; --json
                    prints the engine's list as it is
  dipo story <id> [--office <id>] [--json]
                    one story's page: its text, where it stands now, its
                    timeline, criteria with what proves them, rounds against
                    their caps, steers, history, cost per role, live lines, its
                    diagnosis when it is stopped or not starting, and the
                    commands to type; it never starts the daemon
  dipo why <id> [--office <id>] [--json]
                    the story's one diagnosis: the cause from dipo's fixed
                    table of causes with what it checked, the run's pattern,
                    what was tried and a recommendation where a rule makes one;
                    it never starts the daemon
  dipo ideas [--state held|passed|rejected|watching] [--office <id>] [--json]
                    list the incoming ideas dipo audits before they reach you:
                    each held one with what it waits for, each passed one with
                    its proposed user story, each rejected one with its
                    reason, and each watching one with its sightings and age;
                    it never starts the daemon
  dipo idea "<text>" [--story <id>] [--office <id>]
                    hand a quick idea to dipo's audit: its first line is its
                    title; --story names the story it is about; if it passes,
                    it reaches your desk as a proposed story
  dipo idea accept|dismiss <idea> [--office <id>]
                    decide a proposed story from dipo desk: accept files it as
                    a Backlog draft with its origin through the backlog PR (a
                    tech-debt one with no milestone and the label tech-debt)
                    and says which PR took it or why it waits; dismiss closes
                    it, files nothing and keeps it as dismissed by you
  dipo watchlist add "<title>" --evidence "<file:line> <text>" [--office <id>]
  dipo watchlist seen|drop|file <id> [--office <id>]
                    the watch list: gaps you chose not to file yet, at most 20.
                    add lists one with its first sighting; seen adds today's
                    sighting, and from the third it is due for a story; drop
                    removes it; file sends it through the audit like any idea,
                    so it can reach your desk as a proposed story
  dipo note dismiss <note> [--office <id>]
                    close a worker's decision note from dipo desk; dipo never
                    writes decision records, so add it by hand if you agree
  dipo next confirm|decline <id> [--office <id>]
                    decide a story dipo desk offers as next up for a free run
                    slot: confirm starts it as dipo run <id> does; decline
                    offers the next story instead, and the declined one is not
                    offered again until its task file changes or you start it
  dipo watch [<id>] [--office <id>]
                    follow the office, or one story, in plain text until Ctrl-C:
                    each running story's phase, health, loop, criteria
                    and budget share, then one line per event as it happens
                    (run start and end, phases, worker output, usage and turns,
                    health changes, notices and parks)
  dipo office rescan [--office <id>]
                    scan the office's run profile again and print what changed,
                    its conformance level and each deviation
  dipo office profile [--office <id>] [--json]
                    print the run profile: each capability with its command,
                    source, confidence and whether it is confirmed, pending or
                    stale, the run and test refusals, and each deviation with
                    the standard script that would remove it
  dipo office infer [--office <id>]
                    have a model propose a command for each capability code
                    left unresolved or in conflict; it runs no tool and nothing
                    it proposes runs until you confirm it
  dipo office confirm accept|edit|reject|set|pick|keep <capability> [...]
                    confirm the run profile: accept, edit (-- <command>) or
                    reject a proposal, set a capability by hand (-- <command>,
                    --cwd <dir>), pick a conflict candidate (<n>), or keep a
                    stale confirmation; nothing-to-start [--undo] marks a
                    product with nothing to start
  dipo stats [--office <id>]
                    print the rows and approximate bytes of each table of the
                    office, to tune retention.days
  dipo login box
                    set or replace the subscription token that boxes reach the
                    model with: paste a token from claude setup-token at the
                    Keychain prompt; dipo never sees it typed and never shows it
  dipo tui [--office <id>] [--no-color] [--ascii] [--inline] [--no-mouse]
                    open the full-screen client: the office of the current
                    directory (else the first registered one), with o to switch
                    offices and q twice to quit; needs a terminal. NO_COLOR is
                    honoured, --ascii draws only ASCII, --inline keeps the
                    normal scrollback instead of the alternate screen; the Desk
                    answers the mouse (click, double-click, wheel) unless
                    --no-mouse or --inline is given
  dipo offices [--json]
                    every office with what waits on you, what runs and today's spend
  dipo pulse [--office <id>] [--json]
                    the office's one line: for you, running, paused, spend, calm
  dipo board [--office <id>] [--json]
                    the stories in flight, ready to start and not ready, with why
  dipo briefing --since <time> [--office <id>] [--json]
                    what happened since an epoch, HH:MM or a duration (9h)
  dipo doctor [--json]
                    dipo's own health in five parts, also with the daemon stopped
  dipo insights [--days <n>] [--office <id>] [--json]
                    stage times, review rounds and stops of the last days
  dipo plan [--office <id>] [--json]
                    milestones, roles with their outcomes, and the office's rules

Office commands use --office, else the office of the current directory.

With DIPO_NO_DAEMON_START=1 this process starts no daemon, as with daemon.autostart
false (dipo tui keeps its own autostart): a command that would start one fails,
and the new --json reads print the error daemon.stopped.

Commands that need the daemon start it unless daemon.autostart is false in
<state>/config.yaml. Read-only commands never start it: dipo gate, dipo run
--dry-run, dipo stats, dipo desk, dipo story, dipo why and dipo watch say when
no daemon is running.

Options:
  --version         print the version, commit, Bun version and platform
  --version --json  print the same fields as JSON
  -h, --help        print this help`;

/** `dipo daemon` forms that run daemon-side code; the lifecycle subcommands go through `client`. */
export const DAEMON_FORMS: ReadonlySet<string> = new Set(["--foreground", "worker-host"]);

/** The two ways to reach the daemon: only a running one, or one started when none runs. */
export interface ConnectWays<S> {
  readonly running: () => Promise<S>;
  readonly orStart: () => Promise<{
    readonly session: S;
    readonly started: { readonly pid: number; readonly version: string } | null;
  }>;
}

/**
 * Connects the way `mode` asks: read-only commands (`running`) never start the daemon (DIPO-187);
 * every other command may start it, and says so. A daemon of another version refuses the connect
 * (`OtherVersionError`, 0005).
 */
export async function connectFor<S>(
  mode: ConnectMode,
  ways: ConnectWays<S>,
  writeError: (line: string) => void,
  noStart = false,
): Promise<S> {
  // DIPO_NO_DAEMON_START=1 (0030): this process never starts the daemon, as if autostart were off.
  if (mode === "running" || noStart) return ways.running();
  const connected = await ways.orStart();
  if (connected.started !== null) {
    writeError(
      `dipo: started the daemon (pid ${connected.started.pid}, version ${connected.started.version})`,
    );
  }
  return connected.session;
}

/** True when `DIPO_NO_DAEMON_START=1` (0030): this process starts no daemon, as autostart off. */
export function noDaemonStart(env: Readonly<Record<string, string | undefined>>): boolean {
  return env["DIPO_NO_DAEMON_START"] === "1";
}

export function defaultDeps(): CliDeps {
  const stamp = compiledStamp();
  const runtime = currentRuntime();
  const { version } = versionInfo(stamp, runtime);
  const lifecycle = systemLifecycleDeps({ client: { name: "dipo-cli", version }, origin: "cli" });
  const workspace = systemWorkspace();
  return {
    writeLine: (line) => process.stdout.write(`${line}\n`),
    writeError: (line) => process.stderr.write(`${line}\n`),
    // The daemon package loads only for a daemon-side form (DIPO-318).
    runDaemon: async (argv) => {
      const { runDaemon } = await import("@dipsaus-orchestrator/daemon");
      return runDaemon(argv, {
        version,
        ...(stamp === undefined ? {} : { buildCommit: stamp.commit }),
      });
    },
    connectDaemon: (mode) =>
      connectFor(
        mode,
        { running: () => connectRunning(lifecycle), orStart: () => connectOrStart(lifecycle) },
        (line) => process.stderr.write(`${line}\n`),
        noDaemonStart(process.env),
      ),
    daemon: {
      inspect: () => inspectDaemon(lifecycle),
      start: (options) => startDaemon(lifecycle, options),
      stop: (options) => stopDaemon(lifecycle, options),
      restart: (options) => restartDaemon(lifecycle, options),
      install: () => installDaemon(lifecycle),
      uninstall: () => uninstallDaemon(lifecycle),
      autostart: async () =>
        lifecycle.supervisor === undefined ? null : autostartReport(lifecycle.supervisor),
      configErrors: () => {
        const config = readSoftwareConfig(stateDir(lifecycle.env));
        return config.ok ? null : config.errors;
      },
    },
    clock: systemClock,
    workspace,
    tui: systemTui(version, workspace),
    // The TUI's check: Ink, React and yoga-layout load inside the binary; the TUI package loads
    // only when it runs (DIPO-318).
    clientChecks: [
      { name: "ink", run: async () => (await import("@dipsaus-orchestrator/tui")).checkInk() },
    ],
    stamp,
    runtime,
    dirRefusal: () => dirRefusal(process.env),
  };
}

/** `dipo config migrate`: the main worktree of the repository around the current directory. */
async function configMigrate(args: readonly string[], deps: CliDeps): Promise<number> {
  if (args.length !== 1 || args[0] !== "migrate") {
    deps.writeError("dipo: config has one subcommand\nusage: dipo config migrate");
    return 2;
  }
  const location = await deps.workspace.locate(deps.workspace.cwd);
  if (location === null) {
    deps.writeError(`dipo: ${deps.workspace.cwd} is not inside a git repository`);
    return 2;
  }
  return deps.runDaemon(["config-migrate", location.mainWorktree]);
}

/** Runs the command line and resolves to the process exit code. */
export async function main(argv: readonly string[], deps: CliDeps): Promise<number> {
  const args = [...argv];
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    deps.writeLine(HELP);
    return 0;
  }
  if (args[0] === "--version") {
    const rest = args.slice(1);
    const info = versionInfo(deps.stamp, deps.runtime);
    if (rest.length === 0) {
      deps.writeLine(formatVersion(info));
      return 0;
    }
    if (rest.length === 1 && rest[0] === "--json") {
      deps.writeLine(formatVersionJson(info));
      return 0;
    }
  }
  if (args[0] === "daemon" && DAEMON_FORMS.has(args[1] ?? "")) {
    return deps.runDaemon(args.slice(1));
  }
  // An unusable state or runtime folder override stops every command (DIPO-316); the daemon's own
  // forms above check it themselves.
  const refused = deps.dirRefusal?.() ?? null;
  if (refused !== null) {
    deps.writeError(`dipo: ${refused.message}`);
    return EXIT_CONFIG;
  }
  // The box login in the Keychain (DIPO-269): daemon-side code on this terminal, no daemon needed.
  if (args[0] === "login") return deps.runDaemon(args);
  // Rewrites the office files of this repository at the current version (0017): daemon-side code, no
  // daemon.
  if (args[0] === "config") return configMigrate(args.slice(1), deps);
  // The log lines of one story's runs (0030): an office read first, so it is routed apart.
  if (args[0] === "daemon" && args[1] === "logs" && args.includes("--story")) {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return storyLogsCommand(args.slice(2), {
      ...deps,
      version,
      logs: deps.logs ?? { dir: logsDir() },
    });
  }
  const subcommand = args[0] === "daemon" ? DAEMON_SUBCOMMANDS.get(args[1] ?? "") : undefined;
  if (subcommand !== undefined) {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return subcommand(args.slice(2), { ...deps, version });
  }
  const office =
    args[0] === "office"
      ? (OFFICE_SUBCOMMANDS.get(args[1] ?? "") ?? PROFILE_SUBCOMMANDS.get(args[1] ?? ""))
      : undefined;
  if (office !== undefined) {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return office(args.slice(2), { ...deps, version });
  }
  if (args[0] === "gate") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return gateCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "run") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return runCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "park") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return parkCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "ready") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return readyCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "drop") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return dropCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "approve") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return approveCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "reject") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return rejectCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "test") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return testCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "resume") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return resumeCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "discard") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return discardCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "steer") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return steerCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "answer") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return answerCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "desk") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return deskCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "story") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return storyCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "why") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return whyCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "ideas") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return ideasCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "idea") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return ideaCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "note") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return noteCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "next") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return nextCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "update") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return updateCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "watchlist") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return watchlistCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "watch") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return watchCommand(args.slice(1), { ...deps, version });
  }
  if (args[0] === "tui" && deps.tui !== undefined) {
    return deps.tui(args.slice(1));
  }
  if (args[0] === "stats") {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return statsCommand(args.slice(1), { ...deps, version });
  }
  // The reads of the Mac app (0030, cli-json.md).
  const app = APP_COMMANDS.get(args[0] ?? "");
  if (app !== undefined) {
    const { version } = versionInfo(deps.stamp, deps.runtime);
    return app(args.slice(1), { ...deps, version });
  }
  if (args[0] === "self-check" && args.length === 1) {
    return selfCheck(deps);
  }
  deps.writeError(`dipo: unknown arguments: ${args.join(" ")}\nRun \`dipo --help\` for usage.`);
  return 2;
}

// Hidden: probes the runtime features the daemon (through `runDaemon`) and the TUI rely on inside the
// compiled binary. One line per check; stops with a non-zero code at the first failure.
async function selfCheck(deps: CliDeps): Promise<number> {
  const daemonCode = await deps.runDaemon(["self-check"]);
  if (daemonCode !== 0) return daemonCode;
  for (const check of deps.clientChecks) {
    try {
      await check.run();
    } catch (error) {
      deps.writeLine(
        `fail ${check.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 1;
    }
    deps.writeLine(`ok   ${check.name}`);
  }
  return 0;
}
