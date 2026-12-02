// `runTui` end to end over a fake terminal and the fake session (DIPO-53): no TTY, start, quit,
// SIGTERM, the alternate screen and `--inline`, and a failed connect.

import { describe, expect, it } from "bun:test";

import type { Event } from "@dipsaus-orchestrator/contract";

import { osc52 } from "./colour";
import { DEFAULT_VIEWER, memoryViewerStore } from "./viewer";
import { NO_TTY_MESSAGE, runTui, type TuiDeps, type TuiSession } from "./run";
import { FakeSession, goldenHello, OFFICES } from "../test/support/fake-session";
import { fakeTerminal, type FakeTerminal, stripAnsi } from "../test/support/harness";
import { TestClock } from "../test/support/setup";

/** The Desk's header: the loading screen says `opening dipsaus-orchestrator…` but has no header. */
const DESK = "dipo / dipsaus-orchestrator";
const ENTER_ALT = "\u001b[?1049h";
const LEAVE_ALT = "\u001b[?1049l";

function setup(options: { connect?: TuiDeps["connect"]; terminal?: FakeTerminal } = {}) {
  const terminal = options.terminal ?? fakeTerminal();
  const session = new FakeSession();
  const errors: string[] = [];
  const signals = new Map<string, () => void>();
  let connects = 0;
  const deps: TuiDeps = {
    stdin: terminal.stdin,
    stdout: terminal.stdout,
    env: {},
    clock: new TestClock(),
    writeError: (line) => errors.push(line),
    connect:
      options.connect ??
      (async () => {
        connects += 1;
        return session;
      }),
    currentOffice: async () => OFFICES.dipsaus,
    resolvePath: (path) => path,
    onSignal: (signal, handler) => {
      signals.set(signal, handler);
      return () => signals.delete(signal);
    },
    clientInfo: { name: "test", version: "0.1.0" },
  };
  const screen = () => stripAnsi(terminal.raw());
  const waitScreen = async (text: string) => {
    const limit = performance.now() + 1_000;
    while (!screen().includes(text)) {
      if (performance.now() > limit)
        throw new Error(`screen lacks ${JSON.stringify(text)}:\n${screen()}`);
      await Bun.sleep(5);
    }
  };
  return { terminal, session, errors, signals, deps, waitScreen, connects: () => connects };
}

describe("runTui", () => {
  it("exits non-zero with one line when stdin is not a terminal", async () => {
    const { deps, errors, connects } = setup();
    const piped = Object.assign(Object.create(deps.stdin) as object, { isTTY: false });
    const code = await runTui([], { ...deps, stdin: piped as NodeJS.ReadStream });
    expect(code).toBe(1);
    expect(errors).toEqual([NO_TTY_MESSAGE]);
    expect(NO_TTY_MESSAGE).not.toContain("\n");
    expect(connects()).toBe(0);
  });

  it("opens the office of the current directory and quits on q twice, restoring the terminal", async () => {
    const { terminal, session, deps, waitScreen } = setup();
    const running = runTui([], deps);
    await waitScreen(DESK);
    await terminal.press("q");
    await terminal.press("q");
    expect(await running).toBe(0);
    const raw = terminal.raw();
    expect(raw).toContain(ENTER_ALT);
    expect(raw.lastIndexOf(LEAVE_ALT)).toBeGreaterThan(raw.lastIndexOf(ENTER_ALT));
    expect(terminal.rawMode.at(-1)).toBe(false);
    expect(session.closed).toBe(true);
  });

  it("restores the terminal on SIGTERM", async () => {
    const { terminal, session, signals, deps, waitScreen } = setup();
    const running = runTui([], deps);
    await waitScreen(DESK);
    signals.get("SIGTERM")?.();
    expect(await running).toBe(143);
    expect(terminal.raw()).toContain(LEAVE_ALT);
    expect(terminal.rawMode.at(-1)).toBe(false);
    expect(session.closed).toBe(true);
    expect(signals.size).toBe(0);
  });

  it("restores the terminal on Ctrl+C", async () => {
    const { terminal, deps, waitScreen } = setup();
    const running = runTui([], deps);
    await waitScreen(DESK);
    await terminal.press("ctrl-c");
    expect(await running).toBe(0);
    expect(terminal.raw()).toContain(LEAVE_ALT);
    expect(terminal.rawMode.at(-1)).toBe(false);
  });

  it("--inline stays out of the alternate screen", async () => {
    const { terminal, deps, waitScreen } = setup();
    const running = runTui(["--inline", "--ascii"], deps);
    await waitScreen(DESK);
    await terminal.press("ctrl-c");
    expect(await running).toBe(0);
    expect(terminal.raw()).not.toContain(ENTER_ALT);
  });

  it("shows starting… while connecting and prints a failed connect after leaving the screen", async () => {
    const connecting = Promise.withResolvers<TuiSession>();
    const { terminal, deps, errors, waitScreen } = setup({ connect: () => connecting.promise });
    const running = runTui([], deps);
    await waitScreen("starting…");
    connecting.reject(new Error("autostart is off in config.yaml"));
    expect(await running).toBe(1);
    expect(errors).toEqual(["dipo: autostart is off in config.yaml"]);
    expect(terminal.raw()).toContain(LEAVE_ALT);
  });

  it("refuses unknown arguments", async () => {
    const { deps, errors } = setup();
    expect(await runTui(["--wide"], deps)).toBe(2);
    expect(errors[0]).toContain('unknown argument "--wide"');
  });

  it("needs q twice on the starting screen too", async () => {
    const connecting = Promise.withResolvers<TuiSession>();
    const { terminal, deps, waitScreen } = setup({ connect: () => connecting.promise });
    let code: number | null = null;
    const running = runTui([], deps).then((value) => (code = value));
    await waitScreen("starting…");
    await terminal.press("q");
    await waitScreen("press q again to quit");
    expect(code).toBeNull();
    await terminal.press("q");
    expect(await running).toBe(0);
    // A session that arrives after quitting is closed.
    const late = new FakeSession();
    connecting.resolve(late);
    await Bun.sleep(10);
    expect(late.closed).toBe(true);
  });

  it("renders and opens nothing when it quits while looking up the current office", async () => {
    const lookup = Promise.withResolvers<null>();
    const { terminal, session, signals, deps, waitScreen } = setup();
    const looking = Promise.withResolvers<void>();
    const running = runTui([], {
      ...deps,
      currentOffice: () => {
        looking.resolve();
        return lookup.promise;
      },
    });
    await waitScreen("starting…");
    await looking.promise;
    signals.get("SIGTERM")?.();
    expect(await running).toBe(143);
    lookup.resolve(null);
    await Bun.sleep(20);
    expect(session.reads.map((read) => read.name)).toEqual([]);
    expect(Bun.stripANSI(terminal.raw())).not.toContain("Offices");
  });
});

const countIn = (raw: string, text: string) => raw.split(text).length - 1;

describe("runTui mouse reporting (DIPO-515)", () => {
  const ON = "\u001b[?1000h\u001b[?1006h";
  const OFF = "\u001b[?1006l\u001b[?1000l";

  it("turns SGR press and wheel reporting on at start and off after q twice", async () => {
    const { terminal, deps, waitScreen } = setup();
    const running = runTui([], deps);
    await waitScreen(DESK);
    expect(terminal.raw()).toContain(ON);
    expect(terminal.raw()).not.toContain(OFF);
    await terminal.press("q");
    await terminal.press("q");
    expect(await running).toBe(0);
    expect(terminal.raw().lastIndexOf(OFF)).toBeGreaterThan(terminal.raw().lastIndexOf(ON));
  });

  it("turns it off on Ctrl+C and on SIGTERM", async () => {
    const first = setup();
    const ctrlC = runTui([], first.deps);
    await first.waitScreen(DESK);
    await first.terminal.press("ctrl-c");
    await ctrlC;
    expect(first.terminal.raw()).toContain(OFF);
    const second = setup();
    const term = runTui([], second.deps);
    await second.waitScreen(DESK);
    second.signals.get("SIGTERM")?.();
    await term;
    expect(second.terminal.raw()).toContain(OFF);
  });

  it("turns it off on a crash (the process exit event) and takes the handler away after", async () => {
    const { terminal, deps, waitScreen } = setup();
    const exits = new Set<() => void>();
    const running = runTui([], {
      ...deps,
      onExit: (handler) => {
        exits.add(handler);
        return () => exits.delete(handler);
      },
    });
    await waitScreen(DESK);
    expect(exits.size).toBe(1);
    for (const handler of exits) handler();
    expect(terminal.raw()).toContain(OFF);
    await terminal.press("ctrl-c");
    await running;
    expect(exits.size).toBe(0);
  });

  it("turns it off before a suspend and on again after the process continues", async () => {
    const { terminal, signals, deps, waitScreen } = setup();
    let suspended = 0;
    const running = runTui([], {
      ...deps,
      suspend: () => {
        suspended += 1;
      },
    });
    await waitScreen(DESK);
    const count = (text: string) => terminal.raw().split(text).length - 1;
    expect(count(ON)).toBe(1);
    signals.get("SIGTSTP")?.();
    expect(suspended).toBe(1);
    expect(count(OFF)).toBe(1);
    // The stop handler is gone, so the next stop is the default one until the process continues.
    expect(signals.has("SIGTSTP")).toBe(false);
    signals.get("SIGCONT")?.();
    expect(count(ON)).toBe(2);
    expect(signals.has("SIGTSTP")).toBe(true);
    await terminal.press("ctrl-c");
    await running;
  });

  it("never turns it on with --no-mouse or --inline", async () => {
    for (const flag of ["--no-mouse", "--inline"]) {
      const { terminal, signals, deps, waitScreen } = setup();
      const running = runTui([flag], deps);
      await waitScreen(DESK);
      expect(signals.has("SIGTSTP")).toBe(false);
      await terminal.press("ctrl-c");
      await running;
      expect(terminal.raw()).not.toContain("\u001b[?1000h");
      expect(terminal.raw()).not.toContain("\u001b[?1006h");
      expect(terminal.raw()).not.toContain(OFF);
    }
  });

  describe("while the chat has the keyboard (DIPO-562)", () => {
    const SCROLL_OFF = "\u001b[?1007l";

    it("writes ?1007l once, reporting off when the chat takes the keyboard and on when it gives it back", async () => {
      const { terminal, deps, waitScreen } = setup();
      const running = runTui([], deps);
      await waitScreen(DESK);
      expect(countIn(terminal.raw(), SCROLL_OFF)).toBe(1);
      expect(countIn(terminal.raw(), OFF)).toBe(0);
      await terminal.press("tab");
      await Bun.sleep(50);
      expect(countIn(terminal.raw(), OFF)).toBe(1);
      expect(terminal.raw().lastIndexOf(OFF)).toBeGreaterThan(terminal.raw().lastIndexOf(ON));
      await terminal.press("1");
      await Bun.sleep(100);
      expect(countIn(terminal.raw(), ON)).toBe(2);
      expect(countIn(terminal.raw(), SCROLL_OFF)).toBe(1);
      await terminal.press("ctrl-c");
      await running;
    });

    it("writes off right after on when the dock focus is restored, and SIGCONT keeps it off", async () => {
      const { terminal, signals, deps, waitScreen } = setup();
      const running = runTui([], {
        ...deps,
        viewer: memoryViewerStore({ ...DEFAULT_VIEWER, dock: true }),
        suspend: () => undefined,
      });
      await waitScreen(DESK);
      await Bun.sleep(50);
      const raw = terminal.raw();
      expect(raw.lastIndexOf(OFF)).toBeGreaterThan(raw.lastIndexOf(ON));
      signals.get("SIGTSTP")?.();
      signals.get("SIGCONT")?.();
      expect(countIn(terminal.raw(), ON)).toBe(1);
      await terminal.press("ctrl-c");
      await running;
    });

    it("writes neither ?1007l nor the chat's off with --no-mouse or --inline", async () => {
      for (const flag of ["--no-mouse", "--inline"]) {
        const { terminal, deps, waitScreen } = setup();
        const running = runTui([flag], deps);
        await waitScreen(DESK);
        await terminal.press("tab");
        await Bun.sleep(50);
        await terminal.press("escape");
        await Bun.sleep(50);
        expect(terminal.raw()).not.toContain(SCROLL_OFF);
        expect(terminal.raw()).not.toContain(OFF);
        expect(terminal.raw()).not.toContain("\u001b[?1000h");
        await terminal.press("ctrl-c");
        await running;
      }
    });
  });
});

// The loading screen (DIPO-555): one screen that names its step until the daemon runs and the office
// is open; it is the only thing drawn until then.

const NO_OFFICE = "No office selected";
const SNAPSHOT = "office.snapshot";

/** A software stream event of the daemon, with a cursor past what the fixture sent. */
function softwareEvent(seq: number, type: string, data: unknown): Event {
  return {
    cursor: { stream: "software", seq },
    at: "2026-10-14T10:05:00.000Z",
    type,
    data,
  } as unknown as Event;
}

/** The session holds back its answers to `office.snapshot` until `release`. */
function holdSnapshot(session: FakeSession) {
  const gate = Promise.withResolvers<void>();
  const read = session.read;
  session.read = (async (definition: { name: string }, args: unknown) => {
    if (definition.name === SNAPSHOT) await gate.promise;
    return read(definition as never, args as never);
  }) as unknown as TuiSession["read"];
  return { release: () => gate.resolve() };
}

/** The session holds back the `caughtUp` of office streams until `release`. */
function holdLive(session: FakeSession) {
  const held: (() => void)[] = [];
  const subscribe = session.subscribe;
  session.subscribe = ((stream: string, options: Parameters<typeof subscribe>[1]) =>
    stream === "software"
      ? subscribe(stream as never, options)
      : subscribe(stream as never, {
          ...options,
          onCaughtUp: (cursor) => held.push(() => options.onCaughtUp?.(cursor)),
        })) as typeof subscribe;
  return { release: () => held.splice(0).forEach((caught) => caught()) };
}

/** The software stream sends no replay, so the offices are only the ones `engine.hello` lists. */
function quietSoftware(session: FakeSession) {
  const subscribe = session.subscribe;
  session.subscribe = ((stream: string, options: Parameters<typeof subscribe>[1]) =>
    subscribe(
      stream as never,
      stream === "software" ? { ...options, onEvent: () => {} } : options,
    )) as typeof subscribe;
}

/** A daemon held for its database: it lists an office, and every read of it is refused. */
function holdDatabase(session: FakeSession) {
  session.hello = { ...goldenHello, daemon: "recovering" };
  const read = session.read;
  session.read = (async (definition: { name: string }, args: unknown) =>
    definition.name === SNAPSHOT
      ? {
          ok: false,
          error: {
            code: "database.unavailable",
            message: "the state database is unavailable",
            retryable: false,
            details: { reason: "migration 0004 failed", backup: "/s/dipo.db.bak" },
          },
        }
      : read(definition as never, args as never)) as unknown as TuiSession["read"];
}

describe("runTui loading screen (DIPO-555)", () => {
  it("waits for a recovering daemon with no office, then opens the current folder's office with no key", async () => {
    const { terminal, session, deps, waitScreen } = setup();
    session.hello = { ...goldenHello, daemon: "recovering", offices: [] };
    const running = runTui([], deps);
    await waitScreen("the daemon is recovering its offices…");
    await Bun.sleep(30);
    // The fixture's software stream registers two other offices; none is opened while it recovers.
    expect(session.reads.map((read) => read.name)).not.toContain(SNAPSHOT);
    const software = session.active("software");
    software?.options.onEvent(
      softwareEvent(51, "office.registered", {
        office: OFFICES.dipsaus,
        path: "/work/dipsaus-orchestrator",
        name: "dipsaus-orchestrator",
      }),
    );
    software?.options.onEvent(
      softwareEvent(52, "daemon.state", { from: "recovering", to: "running" }),
    );
    await waitScreen(DESK);
    const opened = session.reads.filter((read) => read.name === SNAPSHOT);
    expect(opened.map((read) => read.args)).toEqual([{ office: OFFICES.dipsaus }]);
    expect(stripAnsi(terminal.raw())).not.toContain(NO_OFFICE);
    await terminal.press("ctrl-c");
    await running;
  });

  it("names the office while its snapshot is read and draws the Desk only after its stream is live", async () => {
    const { terminal, session, deps, waitScreen } = setup();
    const snapshot = holdSnapshot(session);
    const live = holdLive(session);
    const running = runTui([], deps);
    await waitScreen("opening dipsaus-orchestrator…");
    expect(stripAnsi(terminal.raw())).not.toContain(DESK);
    snapshot.release();
    await waitFor(() => session.active(`office:${OFFICES.dipsaus}`) !== undefined);
    await Bun.sleep(30);
    expect(stripAnsi(terminal.raw())).not.toContain(DESK);
    live.release();
    await waitScreen(DESK);
    expect(stripAnsi(terminal.raw())).not.toContain(NO_OFFICE);
    await terminal.press("ctrl-c");
    await running;
  });

  it("says it starts the daemon when the connect does", async () => {
    const connecting = Promise.withResolvers<TuiSession>();
    const { terminal, deps, waitScreen } = setup({
      connect: (onStarting) => {
        onStarting?.();
        return connecting.promise;
      },
    });
    const running = runTui([], deps);
    await waitScreen("starting the daemon…");
    connecting.reject(new Error("gone"));
    expect(await running).toBe(1);
    expect(terminal.raw()).toContain(LEAVE_ALT);
  });

  it("opens Offices when the daemon runs and no office is registered", async () => {
    const { terminal, session, deps, waitScreen } = setup();
    session.hello = { ...goldenHello, offices: [] };
    quietSoftware(session);
    const running = runTui([], deps);
    await waitScreen("Offices");
    expect(stripAnsi(terminal.raw())).not.toContain(NO_OFFICE);
    expect(session.reads.map((read) => read.name)).not.toContain(SNAPSHOT);
    await terminal.press("ctrl-c");
    await running;
  });

  it("copies with pbcopy when the dependency takes it, and writes no OSC 52", async () => {
    const { terminal, session, deps, waitScreen } = setup();
    holdDatabase(session);
    const piped: string[] = [];
    const running = runTui([], {
      ...deps,
      pbcopy: async (text) => {
        piped.push(text);
        return true;
      },
    });
    await waitScreen("Database unavailable");
    await terminal.press("c");
    await waitScreen("copied /s/dipo.db.bak");
    expect(piped).toEqual(["/s/dipo.db.bak"]);
    expect(terminal.raw()).not.toContain(osc52("/s/dipo.db.bak"));
    await terminal.press("q");
    await terminal.press("q");
    expect(await running).toBe(0);
  });

  it("shows the database lines for a held daemon, where only l, c and quit work", async () => {
    const { terminal, session, deps, waitScreen } = setup();
    holdDatabase(session);
    const requests: string[] = [];
    const running = runTui([], {
      ...deps,
      openLog: async () => {
        requests.push("log");
        return null;
      },
      restartDaemon: async () => {
        requests.push("restart");
        return null;
      },
    });
    await waitScreen("Database unavailable");
    const text = stripAnsi(terminal.raw());
    for (const line of [
      "reason  migration 0004 failed",
      "backup  /s/dipo.db.bak",
      "Stories and code are safe: they live in git.",
      "l open daemon log   c copy the backup path",
      "$ dipo daemon logs",
    ]) {
      expect(text).toContain(line);
    }
    expect(text).not.toContain(DESK);
    await terminal.press("l");
    expect(requests).toEqual(["log"]);
    await terminal.press("c");
    await waitScreen("sent to the terminal (OSC 52) /s/dipo.db.bak");
    expect(terminal.raw()).toContain(osc52("/s/dipo.db.bak"));
    for (const key of ["r", "1", "3", "O", "enter"]) await terminal.press(key);
    expect(requests).toEqual(["log"]);
    expect(stripAnsi(terminal.raw())).not.toContain(DESK);
    await terminal.press("q");
    await terminal.press("q");
    expect(await running).toBe(0);
  });

  /** Each step of the loading screen, set up and waited for. */
  const STEPS: Record<string, (t: ReturnType<typeof setup>) => Partial<TuiDeps>> = {
    starting: () => {
      const connecting = Promise.withResolvers<TuiSession>();
      return {
        connect: (onStarting) => {
          onStarting?.();
          return connecting.promise;
        },
      };
    },
    recovering: (t) => {
      t.session.hello = { ...goldenHello, daemon: "recovering", offices: [] };
      return {};
    },
    opening: (t) => {
      holdSnapshot(t.session);
      return {};
    },
    database: (t) => {
      holdDatabase(t.session);
      return {};
    },
  };
  const WAITS: Record<string, string> = {
    starting: "starting the daemon…",
    recovering: "the daemon is recovering its offices…",
    opening: "opening dipsaus-orchestrator…",
    database: "Database unavailable",
  };

  for (const step of Object.keys(STEPS)) {
    it(`quits on q twice and on Ctrl-C at the ${step} step`, async () => {
      for (const quit of ["q", "ctrl-c"]) {
        const t = setup();
        const running = runTui([], { ...t.deps, ...STEPS[step]!(t) });
        await t.waitScreen(WAITS[step]!);
        await t.terminal.press("q");
        if (quit === "q") {
          await t.waitScreen("press q again to quit");
          await t.terminal.press("q");
        } else await t.terminal.press("ctrl-c");
        expect(await running).toBe(0);
        expect(t.terminal.raw()).toContain(LEAVE_ALT);
      }
    });
  }
});

async function waitFor(done: () => boolean): Promise<void> {
  const limit = performance.now() + 1_000;
  while (!done()) {
    if (performance.now() > limit) throw new Error("condition not met");
    await Bun.sleep(5);
  }
}
