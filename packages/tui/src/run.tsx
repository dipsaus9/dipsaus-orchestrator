// `dipo tui` (0009): checks for a terminal, draws the loading screen (`loading.tsx`) while the
// client connects (the connect function starts the daemon when autostart allows, 0005, and says so),
// feeds an `OfficeStore` and hands the App the office of the current directory; the App opens it,
// else the first registered one, else the switcher, once the daemon runs (DIPO-555). Quitting, Ctrl+C and SIGTERM unmount Ink, which leaves the alternate screen
// and raw mode, so the shell gets its terminal back. Mouse reporting (`mouse.ts`, DIPO-515) is on
// from the start unless `--no-mouse` or `--inline`, and off again on every way out.

import {
  type DipoClient,
  OfficeStore,
  type StoreClient,
  ulidRequestIds,
} from "@dipsaus-orchestrator/client";
import {
  type Clock,
  type EngineError,
  findCommand,
  officeChain,
  officeMilestones,
  officeDesk,
  officeDigest,
  officeRetro,
  chatHistory,
  chatThreads,
  officeMemory,
  officeRoles,
  type OfficeId,
  officeOpen,
  officeSetPrivacy,
  storyDetail,
  storyDiff,
  storyGate,
  storyLosses,
  workOutputRange,
  workPrompt,
  workRun,
} from "@dipsaus-orchestrator/contract";
import { render, useInput } from "ink";
import { useState } from "react";

import { App, type TuiActions } from "./app";
import { Loading } from "./loading";
import { copyToClipboard } from "./clipboard";
import { ALTERNATE_SCROLL_OFF, MOUSE_OFF, MOUSE_ON } from "./colour";
import { QUIT_WINDOW_MS } from "./input";
import { type Display, parseTuiArgs } from "./options";
import { memoryQueueView, type QueueViewStore } from "./queue-view";
import { ansi16Env, classicalEnv, detectTone } from "./theme";
import type { ViewerStore } from "./viewer";

/**
 * Mouse reporting on the terminal: `off` writes only while it is on. Reporting is off exactly while
 * the chat has the keyboard, so the terminal selects text by a drag (DIPO-562): `chat` says whether
 * it does, and `on` (the start, SIGCONT) leaves reporting off then.
 */
interface Mouse {
  readonly on: () => void;
  readonly off: () => void;
  readonly chat: (keys: boolean) => void;
}

/** What the TUI needs from a connected client. `DipoClient` is one. */
export type TuiSession = StoreClient & Pick<DipoClient, "command" | "close">;

/** The streams Ink reads and writes; `process.stdin` and `process.stdout` in the binary. */
export interface TuiStreams {
  readonly stdin: NodeJS.ReadStream;
  readonly stdout: NodeJS.WriteStream;
}

export interface TuiDeps extends TuiStreams {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly clock: Clock;
  /** Writes one line to stderr, outside Ink. */
  readonly writeError: (line: string) => void;
  /**
   * Connects to the daemon, starting it first when autostart allows; throws a readable Error.
   * `onStarting` is called when it starts the daemon, for the loading screen to say so.
   */
  readonly connect: (onStarting?: () => void) => Promise<TuiSession>;
  /** The office of the current directory, when it is one. */
  readonly currentOffice: () => Promise<OfficeId | null>;
  /** An absolute path for what the maintainer typed (`~` and relative paths). */
  readonly resolvePath: (path: string) => string;
  /** Calls `handler` on the signal; returns a function that stops it. */
  readonly onSignal: (
    signal: "SIGTERM" | "SIGHUP" | "SIGTSTP" | "SIGCONT",
    handler: () => void,
  ) => () => void;
  /** Calls `handler` when the process exits, a crash included; returns a function that stops it. */
  readonly onExit?: (handler: () => void) => () => void;
  /** Stops the process as Ctrl-Z does, after the TUI gave the terminal back (SIGTSTP's default). */
  readonly suspend?: () => void;
  readonly clientInfo: { readonly name: string; readonly version: string };
  /** Asks the terminal for its background colour (OSC 11); the theme falls back to `COLORFGBG`. */
  readonly queryBackground?: () => Promise<string | null>;
  /** Starts the daemon after it stopped (`r`); resolves to why it did not start, or null. */
  readonly restartDaemon?: () => Promise<string | null>;
  /** Opens the daemon log outside the TUI (`l`); resolves to why it did not open, or null. */
  readonly openLog?: () => Promise<string | null>;
  /** Opens an https URL in the browser (`o`, a PR); resolves to why it did not open, or null. */
  readonly openUrl?: (url: string) => Promise<string | null>;
  /** Puts text on the macOS clipboard with pbcopy (`/copy`, `2`, `c`); true when it took it. Without it, or over ssh, the terminal gets OSC 52. */
  readonly pbcopy?: (text: string) => Promise<boolean>;
  /** What this viewer keeps between runs: the chat's setting and its drafts (DIPO-526); in memory without it. */
  readonly viewer?: ViewerStore;
  /** Keeps the Queue's view between runs (DIPO-532); in memory when absent. */
  readonly queueView?: QueueViewStore;
}

/** The one line printed when stdin is not a terminal (0009). */
export const NO_TTY_MESSAGE =
  "dipo tui: needs an interactive terminal (stdin is not a TTY); use `dipo watch` for plain text";

/** True when Ink can put stdin in raw mode. */
export function isRawModeSupported(stdin: NodeJS.ReadStream): boolean {
  return stdin.isTTY === true && typeof stdin.setRawMode === "function";
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function engineMessage(error: EngineError): string {
  return `${error.code}: ${error.message}`;
}

/** Runs the TUI until the maintainer quits; resolves to the exit code. */
export async function runTui(args: readonly string[], deps: TuiDeps): Promise<number> {
  // Mouse reporting is off again on every way out: a quit, a signal, a suspend and a crash
  // (DIPO-515). Writing the off codes twice does no harm.
  let enabled = false;
  let reporting = false;
  let inChat = false;
  const mouse: Mouse = {
    on: () => {
      if (!enabled) deps.stdout.write(ALTERNATE_SCROLL_OFF);
      enabled = true;
      if (inChat || reporting) return;
      reporting = true;
      deps.stdout.write(MOUSE_ON);
    },
    off: () => {
      if (!reporting) return;
      reporting = false;
      deps.stdout.write(MOUSE_OFF);
    },
    chat: (keys) => {
      inChat = keys;
      if (!enabled) return;
      if (keys) mouse.off();
      else mouse.on();
    },
  };
  const stopExit = deps.onExit?.(mouse.off);
  try {
    return await runTuiScreen(args, deps, mouse);
  } finally {
    mouse.off();
    stopExit?.();
  }
}

async function runTuiScreen(args: readonly string[], deps: TuiDeps, mouse: Mouse): Promise<number> {
  const options = parseTuiArgs(args, deps.env);
  if (typeof options === "string") {
    deps.writeError(`dipo: tui: ${options}\nRun \`dipo --help\` for usage.`);
    return 2;
  }
  if (!isRawModeSupported(deps.stdin)) {
    deps.writeError(NO_TTY_MESSAGE);
    return 1;
  }
  const tone = detectTone(
    options.color && deps.queryBackground !== undefined ? await deps.queryBackground() : null,
    deps.env,
  );
  const display = {
    color: options.color,
    ascii: options.ascii,
    tone,
    classical: classicalEnv(deps.env),
    ansi16: ansi16Env(deps.env),
  };

  const finished = Promise.withResolvers<number>();
  let done = false;
  const end = (code: number) => {
    if (done) return;
    done = true;
    finished.resolve(code);
  };

  const starting = (daemonStarts: boolean) => (
    <Starting display={display} clock={deps.clock} starts={daemonStarts} onQuit={() => end(0)} />
  );
  const instance = render(starting(false), {
    stdin: deps.stdin,
    stdout: deps.stdout,
    exitOnCtrlC: false,
    patchConsole: false,
    // Ink takes CI=true for a non-interactive terminal (no alternate screen, only the last frame);
    // stdin was checked to be a terminal above (DIPO-53 prototype).
    interactive: true,
    alternateScreen: !options.inline,
    // The prototype measured it as good as full redraws in CPU, with fewer bytes written.
    incrementalRendering: true,
  });
  const stopSignals = [
    deps.onSignal("SIGTERM", () => end(143)),
    deps.onSignal("SIGHUP", () => end(129)),
  ];
  if (options.mouse) {
    mouse.on();
    stopSignals.push(watchSuspend(deps, mouse, () => done));
  }

  let session: TuiSession | null = null;
  let store: OfficeStore | null = null;
  let failure: string | null = null;
  const started = (async () => {
    try {
      session = await deps.connect(() => {
        if (!done) instance.rerender(starting(true));
      });
    } catch (error) {
      failure = `dipo: ${errorText(error)}`;
      end(1);
      return;
    }
    // Quit or a signal while connecting: nothing waits for this session any more.
    if (done) {
      session.close();
      return;
    }
    const connected = session;
    const requestIds = ulidRequestIds(deps.clock);
    store = new OfficeStore({ client: connected, clock: deps.clock, clientInfo: deps.clientInfo });
    store.start();
    const here = options.office ?? (await deps.currentOffice().catch(() => null));
    // Quit or a signal during the lookup: Ink is unmounted, so render and open nothing.
    if (done) return;
    const queueViewStore = deps.queueView ?? memoryQueueView();
    // A command that fails on the client side (the client closed) is a message, never a rejection.
    const actions: TuiActions = {
      openPath: async (path) => {
        try {
          const outcome = await connected.command(officeOpen, { path: deps.resolvePath(path) });
          if (!outcome.ok) return { ok: false, message: engineMessage(outcome.error) };
          return { ok: true, value: outcome.result.office };
        } catch (error) {
          return { ok: false, message: errorText(error) };
        }
      },
      setPrivacy: async (request) => {
        try {
          const outcome = await connected.command(
            officeSetPrivacy,
            { office: request.office, key: request.key, value: request.value },
            // The App asked first when the definition says `confirm` (DIPO-320).
            { requestId: request.requestId, confirmed: officeSetPrivacy.confirm },
          );
          if (!outcome.ok) return { ok: false, message: engineMessage(outcome.error) };
          if (!outcome.result.valid) {
            const errors = outcome.result.errors.map((error) => error.message).join("; ");
            return { ok: false, message: `written, but the configuration is invalid: ${errors}` };
          }
          return { ok: true, value: null };
        } catch (error) {
          return { ok: false, message: errorText(error) };
        }
      },
      runStories: async (request) => {
        try {
          // No deadline: `work.run` answers at its decision (DIPO-456), once its office loaded.
          return await connected.command(
            workRun,
            request.stories === undefined ? {} : { stories: [...request.stories] },
            { office: request.office, requestId: request.requestId },
          );
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readOutput: async (request) => {
        try {
          const outcome = await connected.read(workOutputRange, {
            office: request.office,
            run: request.run,
            source: request.source,
            from: request.from,
            ...(request.to === undefined ? {} : { to: request.to }),
          });
          return outcome.ok ? { ok: true, result: outcome.result } : outcome;
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readPrompt: async (request) => {
        try {
          const outcome = await connected.read(workPrompt, {
            office: request.office,
            run: request.run,
            agent: request.agent,
          });
          return outcome.ok ? { ok: true, result: outcome.result } : outcome;
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readStory: async (request) => {
        try {
          const outcome = await connected.read(storyDetail, {
            office: request.office,
            story: request.story,
          });
          return outcome.ok
            ? {
                ok: true,
                result: {
                  view: outcome.result.view,
                  runs: outcome.result.runs,
                  verdicts: outcome.result.verdicts,
                },
              }
            : outcome;
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readDiff: async (request) => {
        try {
          const outcome = await connected.read(storyDiff, {
            office: request.office,
            story: request.story,
          });
          return outcome.ok ? { ok: true, result: outcome.result } : outcome;
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      sendCommand: async (request) => {
        const definition = findCommand(request.command);
        if (definition === undefined) {
          return {
            ok: false,
            error: {
              code: "capability.missing",
              message: `This TUI knows no command ${request.command}.`,
              retryable: false,
            },
          };
        }
        try {
          // No deadline: `work.discard` and `work.resume` wait for git and the planning lane.
          return await connected.command(definition, request.args, {
            office: request.office,
            requestId: request.requestId,
            confirmed: request.confirmed,
            ...(request.origin === undefined ? {} : { origin: request.origin }),
          });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readLosses: async (request) => {
        try {
          return await connected.read(storyLosses, {
            office: request.office,
            story: request.story,
            command: request.command,
          });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readDesk: async (office) => {
        try {
          return await connected.read(officeDesk, { office });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readChain: async (office) => {
        try {
          return await connected.read(officeChain, { office });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readMilestones: async (office) => {
        try {
          return await connected.read(officeMilestones, { office });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      queueView: queueViewStore,
      readGate: async (office, story) => {
        try {
          return await connected.read(storyGate, { office, story });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readDigest: async (office, since) => {
        try {
          return await connected.read(officeDigest, { office, since });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readRetro: async (office, period) => {
        try {
          return await connected.read(officeRetro, { office, period });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readHistory: async (office) => {
        try {
          return await connected.read(chatHistory, { office });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readThreads: async (office) => {
        try {
          return await connected.read(chatThreads, { office });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readMemory: async (office) => {
        try {
          return await connected.read(officeMemory, { office });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      readRoles: async (office) => {
        try {
          return await connected.read(officeRoles, { office });
        } catch (error) {
          return {
            ok: false,
            error: { code: "client.failed", message: errorText(error), retryable: false },
          };
        }
      },
      ...(deps.viewer === undefined ? {} : { viewer: deps.viewer }),
      newRequestId: requestIds,
      mouse: mouse.chat,
      copy: (text) =>
        copyToClipboard(text, {
          env: deps.env,
          write: (data) => void deps.stdout.write(data),
          ...(deps.pbcopy === undefined ? {} : { pbcopy: deps.pbcopy }),
        }),
      restartDaemon: async () =>
        deps.restartDaemon === undefined
          ? "this dipo cannot start the daemon; run dipo daemon start"
          : deps.restartDaemon().catch((error: unknown) => errorText(error)),
      openLog: async () =>
        deps.openLog === undefined
          ? "run dipo daemon logs"
          : deps.openLog().catch((error: unknown) => errorText(error)),
      openUrl: async (url) =>
        deps.openUrl === undefined
          ? `open ${url} in your browser`
          : deps.openUrl(url).catch((error: unknown) => errorText(error)),
    };
    instance.rerender(
      <App
        store={store}
        clock={deps.clock}
        display={display}
        actions={actions}
        onQuit={() => end(0)}
        open={{ office: here }}
        version={deps.clientInfo.version}
      />,
    );
  })();

  const code = await finished.promise;
  mouse.off();
  instance.unmount();
  await instance.waitUntilExit().catch(() => undefined);
  for (const stop of stopSignals) stop();
  // A connect or lookup still running is not waited for; it closes its own session when it ends.
  void started;
  (store as OfficeStore | null)?.close();
  (session as TuiSession | null)?.close();
  if (failure !== null) deps.writeError(failure);
  return code;
}

/**
 * Ctrl-Z as a signal: the terminal is given back (mouse off), then the process stops; `fg` turns
 * the mouse on again. Returns a function that stops watching.
 */
function watchSuspend(deps: TuiDeps, mouse: Mouse, ended: () => boolean): () => void {
  let stop: (() => void) | null = null;
  const arm = () => {
    stop = deps.onSignal("SIGTSTP", () => {
      mouse.off();
      stop?.();
      deps.suspend?.();
    });
  };
  arm();
  const stopCont = deps.onSignal("SIGCONT", () => {
    if (ended()) return;
    mouse.on();
    stop?.();
    arm();
  });
  return () => {
    stop?.();
    stopCont();
  };
}

/** The loading screen while the client connects and, when needed, starts the daemon. */
function Starting(props: { display: Display; clock: Clock; starts: boolean; onQuit: () => void }) {
  const [quitArmedAt, setQuitArmedAt] = useState<number | null>(null);
  useInput((input, key) => {
    if (key.ctrl && input === "c") {
      props.onQuit();
      return;
    }
    if (input !== "q") return;
    // The same rule as the App: a second `q` within 2 s quits (0009).
    const now = props.clock.now();
    if (quitArmedAt !== null && now - quitArmedAt <= QUIT_WINDOW_MS) props.onQuit();
    else setQuitArmedAt(now);
  });
  return (
    <Loading
      display={props.display}
      body={{ step: { kind: props.starts ? "starting" : "connecting" } }}
      message={quitArmedAt === null ? null : "press q again to quit"}
    />
  );
}
