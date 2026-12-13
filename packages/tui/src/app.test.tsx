// Render tests of the TUI (DIPO-53 test plan): the switcher from the golden event log, switching
// with `office.snapshot`, the offline and daemon banners, quitting, narrow terminals, `--ascii` and
// colour, and `n` through `office.open`. Frames are asserted with ANSI stripped.

import { afterEach, describe, expect, it } from "bun:test";

import { RELOADED_NOTICE } from "@dipsaus-orchestrator/client";
import type { Event } from "@dipsaus-orchestrator/contract";

import { goldenHello, OFFICES } from "../test/support/fake-session";
import { expectScreen } from "../test/support/mock-screens";
import { mount } from "../test/support/setup";

const mounted: { unmount(): Promise<void> }[] = [];

async function open(options: Parameters<typeof mount>[0] = {}) {
  const view = await mount(options);
  mounted.push(view.ui);
  return view;
}

afterEach(async () => {
  for (const ui of mounted.splice(0)) await ui.unmount();
});

/** As the daemon serves the office stream again after a reconnect: the store is live. */
function serveAgain(session: Awaited<ReturnType<typeof open>>["session"]) {
  session.active(`office:${OFFICES.dipsaus}`)?.options.onCaughtUp?.({
    stream: `office:${OFFICES.dipsaus}`,
    seq: 1,
  } as never);
}

function daemonState(to: string, seq: number): Event {
  return {
    cursor: { stream: "software", seq },
    at: "2026-10-14T10:05:00.000Z",
    type: "daemon.state",
    data: { from: "running", to },
  } as Event;
}

describe("office switcher", () => {
  it("switching offices after the first open reaches the frame (DIPO-632)", async () => {
    const { ui } = await open({ openByApp: true });
    await ui.waitFor("dipo / dipsaus-orchestrator");
    await ui.press("O");
    await ui.waitFor("slaydoku");
    await ui.press("down");
    await ui.press("down");
    await ui.press("enter");
    const opened = await ui.waitFor("dipo / slaydoku");
    expect(opened).not.toContain("starting…");
  });

  it("the loading step names the office being opened, not the start office (DIPO-632)", async () => {
    const { ui, session } = await open({ openByApp: true });
    await ui.waitFor("dipo / dipsaus-orchestrator");
    await ui.press("O");
    await ui.waitFor("slaydoku");
    await ui.press("down");
    await ui.press("down");
    await ui.press("enter");
    await ui.waitFor("dipo / slaydoku");
    // A restart after the switch: the step names the office open now, not the start office.
    session.setState("reconnecting");
    await ui.waitFor("lost the daemon, reconnecting…");
    session.setState("open");
    session.active("software")?.options.onEvent(daemonState("recovering", 50));
    await ui.waitFor("the daemon is recovering its offices…");
    session.active("software")?.options.onEvent(daemonState("running", 51));
    const step = await ui.waitFor("opening ");
    expect(step).toContain(`opening ${OFFICES.slaydoku}…`);
  });

  it("/ narrows the offices, n N step between the matches and esc clears it (DIPO-530)", async () => {
    const { ui } = await open();
    await ui.waitFor("dipo / dipsaus-orchestrator");
    await ui.press("O");
    await ui.waitFor("slaydoku");
    await ui.press("/");
    await ui.press("c");
    const narrowed = await ui.waitFor("/ c▍");
    expect(narrowed).toContain("couchcade");
    expect(narrowed).not.toContain("slaydoku");
    await ui.press("enter");
    await ui.waitFor("n N next, previous");
    await ui.waitFor("▌ ● dipsaus-orchestrator");
    await ui.press("n");
    await ui.waitFor("▌ ● couchcade");
    await ui.press("N");
    await ui.waitFor("▌ ● dipsaus-orchestrator");
    await ui.press("escape");
    expect(await ui.waitFor("slaydoku")).not.toContain("n N next, previous");
  });

  it("lists the three offices of the golden event log; arrows and Enter select one", async () => {
    const { ui, session, store } = await open();
    await ui.waitFor("dipo / dipsaus-orchestrator");
    await ui.press("O");
    const frame = await ui.waitFor("slaydoku");
    expect(frame).toContain("dipo / Offices");
    // Offices (S2e): NEEDS YOU first after the name, RUNNING, READY and the TODAY bar.
    const lines = frame.split("\n").map((line) => line.trimEnd());
    const at = lines.findIndex((line) => line.startsWith("    OFFICE"));
    expect(lines.slice(at, at + 6)).toEqual([
      `    ${"OFFICE".padEnd(43)}NEEDS YOU   RUNNING   READY   TODAY`,
      `▌ ● ${"dipsaus-orchestrator · open".padEnd(43)}2           3         2`,
      `  ● ${"couchcade".padEnd(43)}0           0         1`,
      `  ● ${"slaydoku".padEnd(43)}1           1         0       ${"━".repeat(12)} 84% ALERT`,
      "",
      "  + a  open a repository path…",
    ]);
    expect(lines.at(-1)).toMatch(/^↑↓ move {3}⏎ open {3}a new path +esc back {3}q q quit$/);

    await ui.press("down");
    await ui.press("down");
    await ui.waitFor("▌ ● slaydoku");
    await ui.press("up");
    await ui.waitFor("▌ ● couchcade");
    await ui.press("down");
    await ui.press("enter");
    const opened = await ui.waitFor("dipo / slaydoku");
    expect(opened).toContain("SLAY-9");
    expect(opened).toContain("looping @");

    // Enter sent the read office.snapshot; the store left the old stream and follows the new one
    // after the cursor the read returned (0005).
    // The overview reads the new office's output tails, its digest and its chain after it
    // (DIPO-81, DIPO-460).
    const reads = session.reads.filter(
      (read) =>
        read.name !== "work.outputRange" &&
        read.name !== "office.digest" &&
        read.name !== "office.chain",
    );
    expect(reads.at(-1)).toEqual({
      name: "office.snapshot",
      args: { office: OFFICES.slaydoku },
    });
    expect(session.active(`office:${OFFICES.dipsaus}`)).toBeUndefined();
    expect(session.active(`office:${OFFICES.slaydoku}`)?.after).toEqual({
      stream: `office:${OFFICES.slaydoku}`,
      seq: 12,
    });
    expect(store.state.office).toBe(OFFICES.slaydoku);
    expect(store.state.stories.map((view) => String(view.story))).toEqual(["SLAY-9"]);
  });

  it("marks the focused office only by the focus bar under NO_COLOR, and by > under --ascii", async () => {
    for (const [display, bar] of [
      [{ color: false, ascii: false }, "▌"],
      [{ color: false, ascii: true }, ">"],
    ] as const) {
      const { ui } = await open({ display });
      await ui.waitFor("daemon live");
      await ui.press("O");
      const frame = await ui.waitFor("slaydoku");
      const rows = frame
        .split("\n")
        .filter((line) =>
          /(orchestrator · open|orchestrator - open|couchcade|slaydoku) +\d/.test(line),
        );
      expect(rows.map((line) => line.slice(0, 2))).toEqual([`${bar} `, "  ", "  "]);
    }
  });

  it("narrows the office column on a narrow terminal and keeps the TODAY bar with its alert (DIPO-81)", async () => {
    const { ui } = await open({ columns: 100, rows: 30 });
    await ui.waitFor("daemon live");
    await ui.press("O");
    const frame = await ui.waitFor("slaydoku");
    expect(frame).toContain(
      `  ● ${"slaydoku".padEnd(43)}1           1         0       ${"━".repeat(12)} 84% ALERT`,
    );
    for (const line of frame.split("\n")) expect(line.length).toBeLessThanOrEqual(100);
  });

  it("shows READY as ? for a summary without it, and q q quit at every width", async () => {
    for (const columns of [120, 80, 70, 60]) {
      const { ui, session } = await open({ columns, rows: 30 });
      await ui.waitFor("daemon live");
      session.active("software")?.options.onEvent({
        cursor: { stream: "software", seq: 60 },
        at: "2026-10-14T10:05:00.000Z",
        type: "office.summary",
        data: {
          office: OFFICES.couchcade,
          name: "couchcade",
          path: "/work/couchcade",
          running: 0,
          parked: 0,
          waitingOnMaintainer: 0,
        },
      } as Event);
      await ui.press("O");
      await ui.waitFor("couchcade");
      const deadline = performance.now() + 1_000;
      while (!/couchcade +0 +0 +\?/.test(ui.frame()) && performance.now() < deadline) {
        await Bun.sleep(5);
      }
      const frame = ui.frame();
      expect(frame).toMatch(/couchcade +0 +0 +\?/);
      expect(frame.split("\n").at(-1)).toContain("q q quit");
      for (const line of frame.split("\n")) expect(line.length).toBeLessThanOrEqual(columns);
    }
  });

  it("starts in the switcher when no office is open, and Esc does not leave it", async () => {
    const { ui } = await open({ office: null });
    await ui.waitFor("slaydoku");
    await ui.press("escape");
    expect(ui.frame()).toContain("Offices");
  });

  it("opens a new repository path with a through office.open, then switches to it", async () => {
    const { ui, session } = await open();
    session.opened.set("/work/slaydoku", OFFICES.slaydoku);
    await ui.press("O");
    await ui.waitFor("Offices");
    await ui.press("a");
    await ui.waitFor("+ path: _");
    await ui.press("/work/slaydokx");
    await ui.press("backspace");
    await ui.press("u");
    await ui.waitFor("+ path: /work/slaydoku_");
    await ui.press("enter");
    await ui.waitFor("dipo / slaydoku");
    expect(session.commands).toEqual([{ name: "office.open", args: { path: "/work/slaydoku" } }]);
  });

  it("shows why office.open failed and returns to the list", async () => {
    const { ui } = await open();
    await ui.press("O");
    await ui.press("a");
    await ui.press("/nowhere");
    await ui.press("enter");
    const frame = await ui.waitFor("office.notFound: not a repository");
    expect(frame).toContain("Offices");
  });
});

describe("connection and daemon states", () => {
  it("a lost connection draws the loading screen, and the same room shows again once live (DIPO-556)", async () => {
    const { ui, session } = await open();
    await ui.waitFor("daemon live");
    await ui.press("3");
    await ui.waitFor("CAN START NOW");
    session.setState("reconnecting");
    const frame = await ui.waitFor("lost the daemon, reconnecting…");
    const lines = frame.split("\n").map((line) => line.trimEnd());
    expect(lines[0]).toBe(" dipo · starting…");
    // In place of the whole frame: no header, body, shade or offline lines.
    expect(frame).not.toContain("dipsaus-orchestrator");
    expect(frame).not.toContain("offline since");
    expect(frame).not.toContain("DIPO-21");
    // Only quit works; nothing reaches the office.
    await ui.press("O");
    await ui.press("a");
    expect(ui.frame()).not.toContain("+ path:");
    session.setState("open");
    await ui.waitFor("opening dipsaus-orchestrator…");
    serveAgain(session);
    await ui.waitFor("CAN START NOW");
    expect(ui.frame()).toContain("dipo / dipsaus-orchestrator");
  });

  it("a restart into a recovering daemon shows the recovering step, then the room (DIPO-556)", async () => {
    const { ui, session } = await open();
    await ui.waitFor("daemon live");
    session.setState("reconnecting");
    await ui.waitFor("lost the daemon, reconnecting…");
    session.setState("open");
    session.active("software")?.options.onEvent(daemonState("recovering", 50));
    await ui.waitFor("the daemon is recovering its offices…");
    session.active("software")?.options.onEvent(daemonState("running", 51));
    await ui.waitFor("opening dipsaus-orchestrator…");
    serveAgain(session);
    await ui.waitFor("daemon live");
    expect(ui.frame()).toContain("dipo / dipsaus-orchestrator");
  });

  it("keeps the text typed in the chat across the loading screen (DIPO-556)", async () => {
    const { ui, session } = await open();
    await ui.waitFor("daemon live");
    await ui.press("tab");
    await ui.press("half a thought");
    await ui.waitFor("half a thought");
    session.setState("reconnecting");
    await ui.waitFor("lost the daemon, reconnecting…");
    session.setState("open");
    serveAgain(session);
    await ui.waitFor("half a thought");
    expect(ui.frame()).toContain("dipo / dipsaus-orchestrator");
  });

  it("a daemon of another version shows the version step, where only quit works (DIPO-556)", async () => {
    const { ui, session, quits } = await open({ version: "0.1.0" });
    await ui.waitFor("daemon live");
    session.setState("reconnecting");
    await ui.waitFor("lost the daemon, reconnecting…");
    session.hello = { ...goldenHello, engine: "0.2.0" };
    session.setState("open");
    const frame = await ui.waitFor(
      "the daemon now runs v0.2.0, this TUI is v0.1.0: quit and run dipo tui again",
    );
    expect(frame).not.toContain("dipsaus-orchestrator");
    await ui.press("3");
    await ui.press("l");
    expect(ui.frame()).toContain("quit and run dipo tui again");
    await ui.press("q");
    await ui.press("q");
    expect(quits()).toBe(1);
  });

  it("a daemon that recovers shows the recovering step; one that starts to stop shows its chip", async () => {
    const { ui, session } = await open();
    await ui.waitFor("daemon live");
    const software = session.active("software");
    software?.options.onEvent(daemonState("recovering", 50));
    const recovering = await ui.waitFor("the daemon is recovering its offices…");
    expect(recovering).not.toContain("Database unavailable");
    software?.options.onEvent(daemonState("running", 51));
    await ui.waitFor("daemon live");
    software?.options.onEvent(daemonState("draining", 52));
    await ui.waitFor("◌ daemon stopping");
    expect(session.commands).toEqual([]);
  });

  it("shows the database problem on the loading screen while the daemon is held in recovering, with l and c", async () => {
    const { ui, session, copied, daemonRequests } = await open();
    await ui.waitFor("daemon live");
    session.active("software")?.options.onEvent(daemonState("recovering", 50));
    await ui.waitFor("the daemon is recovering its offices…");
    // The held daemon ends the office stream with database.unavailable (DIPO-111, DIPO-120).
    const stream = session.active(`office:${OFFICES.dipsaus}`);
    stream!.active = false;
    stream?.options.onEnded?.({
      code: "database.unavailable",
      message: "the state database is unavailable",
      retryable: true,
      details: { reason: "migration", backup: "/s/backups/pre-v4.db" },
    } as never);
    const frame = await ui.waitFor("Database unavailable");
    const lines = frame.split("\n").map((line) => line.trimEnd());
    const at = lines.findIndex((line) => line.includes("Database unavailable"));
    expect(lines.slice(at, at + 10)).toEqual([
      "  ! Database unavailable",
      "",
      "    reason  migration",
      "    backup  /s/backups/pre-v4.db",
      "",
      "    Stories and code are safe: they live in git.",
      "    Only run history is at stake.",
      "",
      "    l open daemon log   c copy the backup path",
      "    $ dipo daemon logs",
    ]);
    // The loading screen stands alone: no header, rooms or footer around it (DIPO-555).
    expect(lines[0]).toBe(" dipo · starting…");
    expect(frame).not.toContain("daemon recovering");
    expect(frame).not.toContain("▌ ● DIPO-21");
    await ui.press("l");
    await ui.press("c");
    await ui.waitFor("copied /s/backups/pre-v4.db");
    expect(daemonRequests).toEqual(["log"]);
    expect(copied).toEqual(["/s/backups/pre-v4.db"]);
    // Only the screen's keys work: no view key reaches the office.
    await ui.press("3");
    expect(ui.frame()).not.toContain("CAN START NOW");
  });

  it("after a draining daemon goes away, shows daemon stopped with its body and keys", async () => {
    const { ui, session, daemonRequests } = await open();
    await ui.waitFor("daemon live");
    session.active("software")?.options.onEvent(daemonState("draining", 51));
    await ui.waitFor("◌ daemon stopping");
    session.setState("reconnecting");
    const frame = await ui.waitFor("✗ daemon stopped");
    const lines = frame.split("\n").map((line) => line.trimEnd());
    const at = lines.findIndex((line) => line.includes("The office manager"));
    expect(lines.slice(at, at + 6)).toEqual([
      "    ✗ The office manager isn't running.",
      "",
      "      No work is lost. Boxes pause until it's back.",
      expect.stringMatching(/^ {6}Last seen \d\d:\d\d$/) as unknown as string,
      "",
      "      r restart daemon    l open its log",
    ]);
    expect(lines.at(-1)).toMatch(/^r restart daemon {3}l open its log +q q quit$/);
    expect(frame).not.toContain("▌ ● DIPO-21");
    await ui.press("r");
    await ui.waitFor("daemon started; reconnecting");
    expect(daemonRequests).toEqual(["restart"]);
    // Once it is back, the loading screen shows until the office is live, then the room (DIPO-556).
    session.setState("open");
    session.active("software")?.options.onEvent(daemonState("running", 52));
    await ui.waitFor("opening dipsaus-orchestrator…");
    expect(ui.frame()).not.toContain("daemon stopped");
    serveAgain(session);
    await ui.waitFor("daemon live");
  });

  it("shows view reloaded (history gap) once after stream.resetRequired", async () => {
    const { ui, session } = await open();
    await ui.waitFor("daemon live");
    const stream = session.active(`office:${OFFICES.dipsaus}`);
    stream!.active = false;
    stream?.options.onEnded?.({ code: "stream.resetRequired", message: "gap", retryable: false });
    await ui.waitFor(RELOADED_NOTICE);
    // Any key dismisses it; an unbound one changes nothing else, so the frame comes with the
    // store's next batch (at most 100 ms later).
    await ui.press("x");
    const deadline = performance.now() + 1_000;
    while (ui.frame().includes(RELOADED_NOTICE) && performance.now() < deadline) {
      await Bun.sleep(5);
    }
    expect(ui.frame()).not.toContain(RELOADED_NOTICE);
  });
});

describe("quitting", () => {
  it("quits on a second q within 2 s", async () => {
    const { ui, clock, quits } = await open();
    await ui.press("q");
    await ui.waitFor("press q again to quit");
    // One q alone never quits.
    expect(quits()).toBe(0);
    clock.advance(1_900);
    await ui.press("q");
    expect(quits()).toBe(1);
  });

  it("does not quit when the second q comes after 2 s", async () => {
    const { ui, clock, quits } = await open();
    await ui.press("q");
    clock.advance(2_100);
    await ui.press("q");
    expect(quits()).toBe(0);
    await ui.press("q");
    expect(quits()).toBe(1);
  });

  it("quits on Ctrl+C", async () => {
    const { ui, quits } = await open();
    await ui.press("ctrl-c");
    expect(quits()).toBe(1);
  });
});

describe("terminal size and display", () => {
  it("asks to widen the terminal below 60 columns instead of the layout", async () => {
    const { ui } = await open({ columns: 59, rows: 30 });
    const frame = await ui.waitFor("Widen the terminal to at least 60 columns");
    expect(frame).not.toContain("STORY");
    expect(frame).not.toContain("DIPO-21");
  });

  it("asks to widen below 16 rows and shows the full view after a resize", async () => {
    const { ui } = await open({ columns: 100, rows: 15 });
    await ui.waitFor("Widen the terminal to at least 60 columns");
    ui.resize(100, 30);
    const frame = await ui.waitFor("RUNNING");
    expect(frame).not.toContain("Widen the terminal");
  });

  it("--ascii writes only ASCII", async () => {
    const { ui, session } = await open({ display: { color: true, ascii: true } });
    await ui.waitFor("* daemon live");
    expect(ui.frame()).toMatch(/^[\x20-\x7e\n]*$/);
    session.setState("reconnecting");
    const frame = await ui.waitFor("lost the daemon, reconnecting...");
    expect(frame).toMatch(/^[\x20-\x7e\n]*$/);
  });
});

describe("the Offices room against its mock", () => {
  it("matches the mock of 08-offices.txt cell for cell (DIPO-539)", async () => {
    const { ui, session } = await open({ columns: 113, rows: 30, now: "2026-10-14T13:31:00.000Z" });
    await ui.waitFor("daemon live");
    // The mock's three offices: one open, one that starts paused, one idle for three days.
    const summary = (office: string, seq: number, fields: object) =>
      session.active("software")?.options.onEvent({
        cursor: { stream: "software", seq },
        at: "2026-10-14T13:00:00.000Z",
        type: "office.summary",
        data: { ...goldenHello.offices[0], office, ...fields },
      } as Event);
    summary(OFFICES.dipsaus, 90, {
      waitingOnMaintainer: 6,
      running: 2,
      ready: 1,
      dayUsage: { tokens: 1, alert: false, share: 0.62, estimatedCost: 17 },
    });
    summary(OFFICES.couchcade, 91, {
      name: "backlog-site",
      startsPaused: true,
      waitingOnMaintainer: 1,
      running: 0,
      ready: 2,
      dayUsage: { tokens: 1, alert: true, share: 0.96, estimatedCost: 10.1 },
    });
    summary(OFFICES.slaydoku, 92, {
      name: "notes-cli",
      waitingOnMaintainer: 0,
      running: 0,
      ready: 0,
      lastActivityAt: "2026-10-11T13:00:00.000Z",
      dayUsage: { tokens: 0, alert: false, share: 0, estimatedCost: 0 },
    });
    await ui.press("O");
    await ui.waitFor("notes-cli");
    expectScreen(ui, "08-offices.txt");
  });
});
