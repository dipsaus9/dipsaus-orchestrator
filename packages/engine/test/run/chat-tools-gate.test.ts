// The chat's `gate` tool and its checks in the office views (DIPO-591, 0025): the Ready gate at a
// ref names the ref and its sha and records nothing; a running check shows in background and
// office, holds no run slot, and the retro counts only the checks the memory holds.

import { describe, expect, it } from "bun:test";

import type { OfficeId } from "@dipsaus-orchestrator/contract";
import { ManualClock, withTempDir } from "@dipsaus-orchestrator/testkit";

import type { CheckOutcome, CheckPort, CheckRequest, CheckStarted } from "../../src/box/check-port";
import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import type { GatePort } from "../../src/gate-decisions/ref-gate";
import type { GitObjectReader } from "../../src/git/objects";
import { CHECK_KEEP, ChatChecks, type CheckSummary } from "../../src/run/chat-checks";
import { createChatTools } from "../../src/run/chat-tools";
import { backgroundItems, syncCheckItems } from "../../src/views/background";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState } from "../commands/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T591";
const SHA = "b".repeat(40);

class FakePort implements CheckPort {
  readonly ends: ((outcome: CheckOutcome) => void)[] = [];
  async start(_request: CheckRequest): Promise<CheckStarted> {
    const done = new Promise<CheckOutcome>((resolve) => this.ends.push(resolve));
    return { ok: true, id: `chk_box${this.ends.length}`, done };
  }
}

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

async function withTools(
  fn: (args: {
    call: (tool: string, input: Record<string, unknown>) => Promise<McpCallOutcome>;
    port: FakePort;
    asked: { sha: string; story: string }[];
    rows: () => number;
    background: () => ReturnType<typeof backgroundItems>;
    clock: ManualClock;
  }) => Promise<void>,
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      const port = new FakePort();
      const asked: { sha: string; story: string }[] = [];
      const gate: GatePort = {
        evaluate: async (sha, story) => {
          asked.push({ sha, story });
          return {
            mode: "ready",
            passed: false,
            failures: [{ rule: "R1" as never, message: `ready ${story} failed R1: no story line` }],
          };
        },
      };
      const git = {
        fetchedAt: () => null,
        resolve: async (ref: string) =>
          ref === "nope"
            ? { ok: false, reason: "no such ref" }
            : { ok: true, sha: SHA, label: ref },
      } as unknown as GitObjectReader;
      const clock = new ManualClock();
      const handle = t.state.office(office.officeId);
      if (handle === undefined) throw new Error("no office handle");
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock,
        git: () => git,
        check: () => port,
        gate: () => gate,
        checksChanged: (_office, checks) =>
          syncCheckItems(
            handle,
            checks.map((check: CheckSummary) => ({
              id: check.id,
              name: check.check,
              state: check.state,
              since: check.endedAt ?? check.startedAt ?? check.queuedAt,
            })),
          ),
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000A591",
        kind: "planning",
        thread: THREAD,
      };
      await fn({
        call: (tool, input) => tools.call(owner, tool, input),
        port,
        asked,
        rows: () =>
          handle.get<{ n: number }>(
            "select count(*) as n from gate_decisions where office_id = $office_id",
          )?.n ?? 0,
        background: () => backgroundItems(handle, clock.now(), null),
        clock,
      });
    } finally {
      t.state.close();
    }
  });
}

const slotLine = (s: string) => /run slots: .*/.exec(s)?.[0];
const tick = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe("the gate tool (0025)", () => {
  it("is on the planning kind's list", () => {
    expect(PLANNING_DIPO_TOOLS).toContain("mcp__dipo__gate");
  });

  it("evaluates the story at the ref's sha, names both and stores no decision", () =>
    withTools(async ({ call, asked, rows }) => {
      const before = rows();
      const out = text(await call("gate", { story: "DIPO-7", ref: "story:DIPO-7" }));
      expect(asked).toEqual([{ sha: SHA, story: "DIPO-7" }]);
      expect(out).toContain("ref: story:DIPO-7");
      expect(out).toContain(`sha: ${SHA}`);
      expect(out).toContain("result: failed (nothing recorded)");
      expect(out).toContain("failed R1: no story line");
      expect(rows()).toBe(before);
    }));

  it("reads main when no ref is given and the resolver's refusal as it is", () =>
    withTools(async ({ call }) => {
      expect(text(await call("gate", { story: "DIPO-7" }))).toContain("ref: main");
      expect(text(await call("gate", { story: "DIPO-7", ref: "nope" }))).toContain("no such ref");
    }));
});

describe("a running check in the office's views (0025)", () => {
  it("shows in background and office with its state, holds no run slot, and ends as done", () =>
    withTools(async ({ call, port, background, clock }) => {
      const slots = (await call("office", {})) as McpCallOutcome;
      const before = slotLine(text(slots));
      text(await call("check_start", { check: "verify", ref: "main" }));
      const running = background().find((item) => item.kind === "chat");
      expect(running).toMatchObject({ state: "running", subject: "check verify · running" });
      const office = text(await call("office", {}));
      expect(office).toContain("running checks (1; they hold no run slot and are no run):");
      expect(slotLine(office)).toBe(before);
      expect(office).toContain("running sessions (0):");
      port.ends[0]?.({ kind: "green", command: "bun run verify" });
      await tick();
      expect(background().find((item) => item.kind === "chat")).toMatchObject({ state: "done" });
      clock.advance(11 * 60_000);
      expect(background().find((item) => item.kind === "chat")).toBeUndefined();
    }));

  it("shows in the retro only the checks kept, and says none when none is kept", () =>
    withTools(async ({ call, port }) => {
      expect(text(await call("retro", {}))).toContain("Checks: none kept in memory");
      text(await call("check_start", { check: "verify", ref: "main" }));
      port.ends[0]?.({ kind: "green", command: "x" });
      await tick();
      const retro = text(await call("retro", {}));
      expect(retro).toContain(`the last ${CHECK_KEEP} for 1 hour; never counted as runs`);
      expect(retro).toMatch(/- chk_\w+ \(verify at bbbbbbbb\): green/);
      expect(retro).toContain("No story run has ended yet.");
    }));

  it("keeps no more than the last five ended checks in its summaries", async () => {
    const clock = new ManualClock();
    const book = new ChatChecks({ clock });
    const port = new FakePort();
    for (let n = 1; n <= 7; n += 1) {
      await book.start("o1", `t${n}`, port, {
        check: "verify",
        ref: n.toString(16).padStart(40, "0"),
      });
      port.ends.at(-1)?.({ kind: "green", command: "x" });
      await tick();
    }
    expect(book.summaries("o1")).toHaveLength(CHECK_KEEP);
    expect(book.summaries("o2")).toEqual([]);
  });
});
