// `dipo watchlist add|seen|drop|file` (0028, DIPO-600): each sends its command for the office,
// without asking, and says what it did; a mistyped line is a usage error that sends nothing.
// `dipo watch` is another command and is tested with its own.

import { describe, expect, it } from "bun:test";

import { type OfficeId } from "@dipsaus-orchestrator/contract";
import { ManualClock } from "@dipsaus-orchestrator/testkit";

import { fakeWorkspace } from "../test/support/fake-workspace";
import type { DaemonControl, DaemonSession } from "./daemon-commands";
import { HELP, main, type CliDeps } from "./index";

const OFFICE = "off_01J9ZK5Q8W3V4X6Y7Z8A9B0C1D" as OfficeId;
const ITEM = "3f".repeat(32);
const EVIDENCE = "packages/engine/src/scan/index.ts:1 slow";

const NO_LIFECYCLE: DaemonControl = {
  inspect: () => Promise.reject(new Error("inspect must not be called")),
  start: () => Promise.reject(new Error("start must not be called")),
  stop: () => Promise.reject(new Error("stop must not be called")),
  restart: () => Promise.reject(new Error("restart must not be called")),
};

type Sent = { name: string; args: unknown; office: unknown };

function fake(reply: (sent: Sent) => unknown) {
  const out: string[] = [];
  const err: string[] = [];
  const sent: Sent[] = [];
  const deps: CliDeps = {
    writeLine: (line) => out.push(line),
    writeError: (line) => err.push(line),
    runDaemon: async () => {
      throw new Error("runDaemon must not be called");
    },
    connectDaemon: async () =>
      ({
        command: (async (definition: { name: string }, args: unknown, options: unknown) => {
          const message = {
            name: definition.name,
            args,
            office: (options as { office?: unknown } | undefined)?.office,
          };
          sent.push(message);
          return reply(message);
        }) as DaemonSession["command"],
        close: () => undefined,
      }) as unknown as DaemonSession,
    daemon: NO_LIFECYCLE,
    clock: new ManualClock(),
    clientChecks: [],
    stamp: undefined,
    runtime: { bun: "1.4.2", os: "linux", arch: "arm64" },
    workspace: fakeWorkspace({
      cwd: "/work/app",
      repository: {
        mainWorktree: "/work/app",
        commonDir: "/work/app/.git",
        office: OFFICE,
        backlog: true,
      },
    }),
  };
  return { deps, out, err, sent };
}

const ok = (result: unknown) => () => ({ ok: true, changed: true, result });

describe("dipo watchlist", () => {
  it("add sends watchlist.add with the title and the evidence, and says how often it was seen", async () => {
    const ctx = fake(ok({ idea: ITEM, sightings: 1, due: false }));
    expect(await main(["watchlist", "add", "Slow scan", "--evidence", EVIDENCE], ctx.deps)).toBe(0);
    expect(ctx.sent).toEqual([
      {
        name: "watchlist.add",
        args: { title: "Slow scan", evidence: EVIDENCE },
        office: OFFICE,
      },
    ]);
    expect(ctx.out).toEqual(["listed 3f3f3f3f3f3f on the watch list, seen 1 time"]);
  });

  it("add names the limit and the ways out when the list is full", async () => {
    const ctx = fake(() => ({
      ok: false,
      error: {
        code: "watch.full",
        message: "The watch list holds 20 items, the most it keeps. Drop one or file one.",
        retryable: false,
      },
    }));
    expect(await main(["watchlist", "add", "Gap", "--evidence", EVIDENCE], ctx.deps)).toBe(1);
    expect(ctx.err[0]).toContain("watch.full");
    expect(ctx.err[0]).toContain("20 items");
  });

  it("seen sends watchlist.seen and says when the item is due for a story", async () => {
    const ctx = fake(ok({ idea: ITEM, sightings: 3, due: true }));
    expect(await main(["watchlist", "seen", ITEM.slice(0, 8)], ctx.deps)).toBe(0);
    expect(ctx.sent).toEqual([
      { name: "watchlist.seen", args: { idea: ITEM.slice(0, 8) }, office: OFFICE },
    ]);
    expect(ctx.out).toEqual([
      "watch item 3f3f3f3f3f3f seen 3 times; due for a story, `dipo watchlist file` sends it through the audit",
    ]);
  });

  it("drop and file send their commands", async () => {
    const drop = fake(ok({ idea: ITEM, dropped: true }));
    expect(await main(["watchlist", "drop", ITEM], drop.deps)).toBe(0);
    expect(drop.sent[0]).toMatchObject({ name: "watchlist.drop", args: { idea: ITEM } });
    expect(drop.out).toEqual(["dropped watch item 3f3f3f3f3f3f"]);
    const file = fake(ok({ idea: ITEM, state: "held" }));
    expect(await main(["watchlist", "file", ITEM], file.deps)).toBe(0);
    expect(file.sent[0]).toMatchObject({ name: "watchlist.file", args: { idea: ITEM } });
    expect(file.out[0]).toContain("is held for dipo's audit");
  });

  it("sends nothing for a mistyped line", async () => {
    for (const args of [
      ["watchlist"],
      ["watchlist", "list"],
      ["watchlist", "add"],
      ["watchlist", "add", "Gap"],
      ["watchlist", "add", "Gap", "--evidence", "slow"],
      ["watchlist", "add", "Gap", "--evidence", "a.ts:0 slow"],
      ["watchlist", "add", "Gap", "extra", "--evidence", EVIDENCE],
      ["watchlist", "seen"],
      ["watchlist", "seen", "nope"],
      ["watchlist", "seen", ITEM, ITEM],
      ["watchlist", "drop", ITEM, "--evidence", EVIDENCE],
      ["watchlist", "file", ITEM, "--yes"],
    ]) {
      const ctx = fake(ok({}));
      expect(await main(args, ctx.deps)).toBe(2);
      expect(ctx.sent).toEqual([]);
    }
  });

  it("is in the usage text beside dipo watch", () => {
    expect(HELP).toContain('dipo watchlist add "<title>" --evidence "<file:line> <text>"');
    expect(HELP).toContain("dipo watchlist seen|drop|file <id>");
    expect(HELP).toContain("dipo watch [<id>] [--office <id>]");
    expect(HELP).toContain("rejected|watching");
  });
});
