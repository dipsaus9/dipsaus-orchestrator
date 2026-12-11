// The chat's check tools (DIPO-603, 0025): `check_start` and `check_result` through a fake
// `CheckPort`; the limits (one running and one queued per office, two across the daemon, six starts
// per thread per hour, a repeat returns the running id), the deadline's `timed out`, no run slot,
// and the output kept in memory and a temp file, scrubbed, deleted with the record.

import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";

import type { OfficeId } from "@dipsaus-orchestrator/contract";
import { ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import type { CheckOutcome, CheckPort, CheckRequest, CheckStarted } from "../../src/box/check-port";
import type { GitObjectReader } from "../../src/git/objects";
import {
  CHECK_DAEMON_RUNNING,
  CHECK_KEEP,
  CHECK_KEEP_MS,
  CHECK_STARTS_PER_THREAD_HOUR,
  ChatChecks,
} from "../../src/run/chat-checks";
import { createChatTools } from "../../src/run/chat-tools";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState } from "../commands/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T603";
const SHA = "a".repeat(40);
const GITHUB = `ghp_${"a1B2".repeat(9)}`;

/** A port whose checks end when the test says. */
class FakePort implements CheckPort {
  readonly requests: CheckRequest[] = [];
  readonly ends: ((outcome: CheckOutcome) => void)[] = [];
  refuse: string | null = null;
  async start(request: CheckRequest): Promise<CheckStarted> {
    this.requests.push(request);
    if (this.refuse !== null) return { ok: false, reason: this.refuse };
    const done = new Promise<CheckOutcome>((resolve) => this.ends.push(resolve));
    return { ok: true, id: `chk_box${this.requests.length}`, done };
  }
}

const tick = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};
const verifyAt = (ref: string, file?: string): CheckRequest => ({
  check: file === undefined ? "verify" : "test",
  ref,
  ...(file === undefined ? {} : { file }),
});
const sha = (n: number): string => n.toString(16).padStart(40, "0");

describe("the check book's limits (0025)", () => {
  it("queues a second check of an office, refuses a third, and runs the queued one at the first's end", async () => {
    const clock = new ManualClock();
    const book = new ChatChecks({ clock });
    const port = new FakePort();
    const a = await book.start("o1", "t", port, verifyAt(sha(1)));
    const b = await book.start("o1", "t", port, verifyAt(sha(2)));
    const c = await book.start("o1", "t", port, verifyAt(sha(3)));
    expect(a).toMatchObject({ ok: true, state: "running", repeat: false });
    expect(b).toMatchObject({ ok: true, state: "queued" });
    expect(c).toEqual({ ok: false, reason: "checks busy: 1 running" });
    expect(port.requests).toHaveLength(1);
    port.ends[0]?.({ kind: "green", command: "bun run verify" });
    await tick();
    expect(port.requests).toHaveLength(2);
    if (!b.ok) throw new Error("b");
    expect((await book.result("o1", b.id, 0))?.state).toBe("running");
  });

  it("gives a third check across the daemon `checks busy: N running`", async () => {
    const book = new ChatChecks({ clock: new ManualClock() });
    const port = new FakePort();
    expect(CHECK_DAEMON_RUNNING).toBe(2);
    expect(await book.start("o1", "t", port, verifyAt(sha(1)))).toMatchObject({ ok: true });
    expect(await book.start("o2", "t", port, verifyAt(sha(1)))).toMatchObject({ ok: true });
    expect(await book.start("o3", "t", port, verifyAt(sha(1)))).toEqual({
      ok: false,
      reason: "checks busy: 2 running",
    });
  });

  it("refuses the seventh start of a thread in an hour and counts again after it", async () => {
    const clock = new ManualClock();
    const book = new ChatChecks({ clock });
    const port = new FakePort();
    for (let n = 1; n <= CHECK_STARTS_PER_THREAD_HOUR; n += 1) {
      const started = await book.start("o1", "t", port, verifyAt(sha(n)));
      expect(started).toMatchObject({ ok: true });
      port.ends.at(-1)?.({ kind: "green", command: "x" });
      await tick();
    }
    const seventh = await book.start("o1", "t", port, verifyAt(sha(7)));
    expect(seventh.ok).toBe(false);
    expect(seventh.ok ? "" : seventh.reason).toContain("6 checks started in this thread");
    // Another thread is its own count.
    expect(await book.start("o1", "u", port, verifyAt(sha(7)))).toMatchObject({ ok: true });
    port.ends.at(-1)?.({ kind: "green", command: "x" });
    await tick();
    clock.advance(60 * 60_000 + 1);
    expect(await book.start("o1", "t", port, verifyAt(sha(8)))).toMatchObject({ ok: true });
  });

  it("returns the running id for a repeat, and the repeat does not count", async () => {
    const book = new ChatChecks({ clock: new ManualClock() });
    const port = new FakePort();
    const a = await book.start("o1", "t", port, verifyAt(sha(1)));
    const again = await book.start("o1", "t", port, verifyAt(sha(1)));
    expect(again).toMatchObject({ ok: true, repeat: true, state: "running" });
    expect(a.ok && again.ok && again.id === a.id).toBe(true);
    expect(port.requests).toHaveLength(1);
    // A test of another file is another check.
    const other = await book.start("o1", "t", port, verifyAt(sha(1), "a.test.ts"));
    expect(other).toMatchObject({ ok: true, state: "queued", repeat: false });
  });

  it("reports a check past its deadline as timed out, and a port refusal as it came", async () => {
    const book = new ChatChecks({ clock: new ManualClock() });
    const port = new FakePort();
    const a = await book.start("o1", "t", port, verifyAt(sha(1)));
    if (!a.ok) throw new Error("a");
    port.ends[0]?.({ kind: "timed out", minutes: 10 });
    await tick();
    const view = await book.result("o1", a.id, 0);
    expect(view?.state).toBe("timed out");
    expect(view?.detail).toContain("10 minutes");
    port.refuse = "the file is not a tracked file at the ref.";
    expect(await book.start("o1", "t", port, verifyAt(sha(2), "x.test.ts"))).toEqual({
      ok: false,
      reason: "the file is not a tracked file at the ref.",
    });
  });

  it("holds the wait at most the seconds asked", async () => {
    const clock = new ManualClock();
    const book = new ChatChecks({ clock });
    const port = new FakePort();
    const a = await book.start("o1", "t", port, verifyAt(sha(1)));
    if (!a.ok) throw new Error("a");
    let state = "";
    const waiting = book.result("o1", a.id, 5).then((view) => (state = view?.state ?? "none"));
    await tick();
    clock.advance(4_999);
    await tick();
    expect(state).toBe("");
    clock.advance(1);
    await waiting;
    expect(state).toBe("running");
    const second = book.result("o1", a.id, 20).then((view) => view?.state);
    await tick();
    port.ends[0]?.({ kind: "green", command: "x" });
    expect(await second).toBe("green");
  });

  it("keeps output in memory and a temp file only, scrubbed as kept, and deletes both with the record", async () => {
    await withTempDir(async (dir) => {
      const clock = new ManualClock();
      const book = new ChatChecks({ clock, root: `${dir}/checks` });
      const port = new FakePort();
      const a = await book.start("o1", "t", port, verifyAt(sha(1)));
      if (!a.ok) throw new Error("a");
      port.ends[0]?.({
        kind: "red",
        command: "bun test",
        exitCode: 1,
        signal: null,
        output: "one\n\u001b[31mred\u001b[0m\nfail",
      });
      await book.result("o1", a.id, 5);
      const file = `${dir}/checks/${a.id}.log`;
      expect(readFileSync(file, "utf8")).toBe("one\nred\nfail");
      const view = await book.result("o1", a.id, 0);
      expect(view).toMatchObject({ state: "red", exit: "1", sha: sha(1) });
      expect(view?.output).toEqual(["one", "red", "fail"]);
      clock.advance(CHECK_KEEP_MS);
      expect(await book.result("o1", a.id, 0)).toBeNull();
      expect(existsSync(file)).toBe(false);
    });
  });

  it("keeps an office's last five ended checks", async () => {
    await withTempDir(async (dir) => {
      const clock = new ManualClock();
      const book = new ChatChecks({ clock, root: `${dir}/checks` });
      const port = new FakePort();
      const ids: string[] = [];
      for (let n = 1; n <= CHECK_KEEP + 1; n += 1) {
        const a = await book.start("o1", `t${n}`, port, verifyAt(sha(n)));
        if (!a.ok) throw new Error(a.reason);
        ids.push(a.id);
        port.ends.at(-1)?.({
          kind: "red",
          command: "c",
          exitCode: 1,
          signal: null,
          output: `out ${n}`,
        });
        await book.result("o1", a.id, 5);
        clock.advance(1000);
      }
      expect(await book.result("o1", ids[0] ?? "", 0)).toBeNull();
      expect(await book.result("o1", ids[1] ?? "", 0)).not.toBeNull();
      expect(readdirSync(`${dir}/checks`)).toHaveLength(CHECK_KEEP);
    });
  });
});

describe("a check holds no run slot (0025)", () => {
  it("takes nothing but a clock, a folder and a warning: no slot, cap, usage or database", () => {
    const source = readFileSync(new URL("../../src/run/chat-checks.ts", import.meta.url), "utf8");
    const imports = [...source.matchAll(/^import .* from "(.*)";$/gm)].map((m) => m[1]);
    expect(imports.filter((from) => from?.startsWith("."))).toEqual([
      "../box/door",
      "../box/check-port",
    ]);
  });
});

async function withTools(
  fn: (
    call: (tool: string, input: Record<string, unknown>) => Promise<McpCallOutcome>,
    port: FakePort,
  ) => Promise<void>,
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      const port = new FakePort();
      const git = {
        fetchedAt: () => null,
        resolve: async (ref: string) =>
          ref === "nope"
            ? { ok: false, reason: "no such ref" }
            : { ok: true, sha: SHA, label: ref },
      } as unknown as GitObjectReader;
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock: t.clock,
        git: () => git,
        check: () => port,
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A603",
        kind: "planning",
        thread: THREAD,
      };
      await fn((tool, input) => tools.call(owner, tool, input), port);
    } finally {
      t.state.close();
    }
  });
}

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

describe("check_start and check_result (0025)", () => {
  it("is on the planning kind's list", () => {
    expect(PLANNING_DIPO_TOOLS).toContain("mcp__dipo__check_start");
    expect(PLANNING_DIPO_TOOLS).toContain("mcp__dipo__check_result");
  });

  it("starts a test with its file and a verify at once, and reads state, exit, duration, sha and tail", () =>
    withTools(async (call, port) => {
      const started = text(
        await call("check_start", { check: "test", ref: "main", file: "src/a.test.ts" }),
      );
      expect(started).toContain("state: running");
      expect(started).toContain(`sha: ${SHA}`);
      expect(port.requests[0]).toEqual({ check: "test", ref: SHA, file: "src/a.test.ts" });
      const id = /check: (chk_\w+)/.exec(started)?.[1] ?? "";
      const queued = text(await call("check_start", { check: "verify", ref: "main" }));
      expect(queued).toContain("state: queued");
      const running = text(await call("check_result", { check: id }));
      expect(running).toContain("state: running");
      expect(running).toContain("no output yet");
      port.ends[0]?.({
        kind: "red",
        command: "bun test src/a.test.ts",
        exitCode: 1,
        signal: null,
        output: `1 fail\ntoken ${GITHUB}`,
      });
      await tick();
      const ended = text(await call("check_result", { check: id, wait: 1 }));
      expect(ended).toContain("state: red");
      expect(ended).toContain("exit: 1");
      expect(ended).toContain("duration: 0s");
      expect(ended).toContain(`sha: ${SHA}`);
      expect(ended).toContain("1 fail");
      expect(ended).not.toContain(GITHUB);
    }));

  it("returns a refusal of the port and of the ref as they are", () =>
    withTools(async (call, port) => {
      port.refuse = "the file is not a tracked file at the ref.";
      expect(
        text(await call("check_start", { check: "test", ref: "main", file: "x.test.ts" })),
      ).toContain("the file is not a tracked file at the ref.");
      expect(text(await call("check_start", { check: "verify", ref: "nope" }))).toContain(
        "no such ref",
      );
      expect(text(await call("check_result", { check: "chk_zzz" }))).toContain("no such check");
    }));

  it("refuses the seventh start of the thread through the tool", () =>
    withTools(async (call, port) => {
      for (let n = 1; n <= 6; n += 1) {
        const out = text(await call("check_start", { check: "verify", ref: "main" }));
        expect(out).not.toContain("refused");
        port.ends.at(-1)?.({ kind: "green", command: "x" });
        await tick();
        // A repeat of an ended check starts a new one: the ref's sha is the same.
      }
      expect(text(await call("check_start", { check: "verify", ref: "main" }))).toContain(
        "refused",
      );
    }));

  it("rejects an input outside the strict schema", () =>
    withTools(async (call) => {
      expect((await call("check_start", { check: "rm", ref: "main" })).kind).toBe("bad-input");
      expect((await call("check_result", { check: "chk_a", wait: 21 })).kind).toBe("bad-input");
    }));
});
