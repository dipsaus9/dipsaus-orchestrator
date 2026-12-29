// The `history`, `run`, `run_tail` and `background` tools of the chat and the rest of the `office`
// tool (DIPO-586, 0025), on a real state database file: each returns the facts its view gives with
// a first line and its time, the box parts show by name and never content, a stream is cut to its
// tail, and a line count out of range is refused as a bad input.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { BackgroundItem, OfficeId, RunId } from "@dipsaus-orchestrator/contract";
import { withTempDir } from "@dipsaus-orchestrator/testkit";

import type { McpCallOutcome } from "../../src/box/mcp";
import type { ProxyOwner } from "../../src/box/model-proxy";
import type { OfficeHandle } from "../../src/db/office";
import { deriveOfficeSummary } from "../../src/overview/summary";
import { appendRunStep, insertRun } from "../../src/records/run-records";
import { createChatTools, CHAT_TOOLS } from "../../src/run/chat-tools";
import { initToolsProblem, PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { addOffice, openTestState, type TestState } from "../commands/helpers";
import { keyOf, pass, task } from "../stories/helpers";

const THREAD = "run_01J9ZK5Q8W3V4X6Y7Z0000T586";
const RUN = "run_01J9ZK5Q8W3V4X6Y7Z0000R586";
const AGENT = "agt_01J9ZK5Q8W3V4X6Y7Z0000A586";
const AGENT_B = "agt_01J9ZK5Q8W3V4X6Y7Z0000B586";
const SESSION = "run_01J9ZK5Q8W3V4X6Y7Z0000S586";
const NO_RUN = "run_01J9ZK5Q8W3V4X6Y7Z0000N586";
const PROMPT_TEXT = "PROMPT-BODY-NOT-FOR-THE-CHAT";

const newRun = (office: OfficeHandle, runId: string, startedAt: number): void =>
  insertRun(office, {
    runId: runId as RunId,
    kind: "story",
    key: keyOf(office, "TASK-1") as never,
    story: "TASK-1",
    tier: "M",
    role: "developer",
    model: "sonnet",
    startSha: "b".repeat(40),
    branch: "TASK-1/first",
    budgetUnit: "tokens",
    budgetLimit: 300_000,
    loopCap: 3,
    reviewRoundCap: 3,
    configHash: "h",
    overrideKeys: null,
    runProfileId: null,
    startedAt,
  });

function fixture(office: OfficeHandle, now: number): void {
  office.immediate(() => {
    newRun(office, RUN, now - 60 * 60_000);
    appendRunStep(office, RUN as RunId, "phase", "work", now - 59 * 60_000);
    appendRunStep(office, RUN as RunId, "part", "c".repeat(40), now - 50 * 60_000);
    office.run(
      `update runs set ended_at = $at, end_kind = 'parked' where office_id = $office_id and run_id = $run`,
      { at: now - 30 * 60_000, run: RUN },
    );
    const key = keyOf(office, "TASK-1");
    office.run(
      `insert into parks (office_id, park_id, key, story_id, run_id, reason, detail, at,
                          resolved_at, resolved_how, resolved_note)
       values ($office_id, 1, $key, 'TASK-1', $run, 'loop-cap', 'verify failed three times', $at,
               $res, 'resume', 'try the other fix')`,
      { key, run: RUN, at: now - 30 * 60_000, res: now - 20 * 60_000 },
    );
    for (const [agent, started] of [
      [AGENT, now - 60 * 60_000],
      [AGENT_B, now - 5 * 60_000],
    ] as const) {
      office.run(
        `insert into agents (office_id, agent_id, run_id, role, model, started_at)
         values ($office_id, $agent, $run, 'developer', 'sonnet', $at)`,
        { agent, run: RUN, at: started },
      );
      office.run(
        `insert into worker_hosts (office_id, run_id, agent_id, pid, start_time_ms, socket_path,
           protocol_version, run_dir, event_file, started_at, pending, ended_at, exit_code)
         values ($office_id, $run, $agent, 1, 1, '/s', 3, '/d', '/e', $at, $pending, $ended, $code)`,
        {
          agent,
          run: RUN,
          at: started,
          pending: agent === AGENT_B ? 1 : 0,
          ended: agent === AGENT_B ? null : now - 30 * 60_000,
          code: agent === AGENT_B ? null : 0,
        },
      );
    }
    office.run(
      `insert into prompt_parts (office_id, run_id, agent_id, part, sha256, bytes, est_tokens, recorded_at)
       values ($office_id, $run, $agent, 'system', 'abc', 1200, 300, $at)`,
      { run: RUN, agent: AGENT, at: now },
    );
    office.run(
      `insert into prompt_texts (office_id, run_id, agent_id, part, text, recorded_at)
       values ($office_id, $run, $agent, 'system', $text, $at)`,
      { run: RUN, agent: AGENT, text: PROMPT_TEXT, at: now },
    );
    const lines = Array.from({ length: 300 }, (_, n) => `stream line ${n + 1}`).join("\n");
    office.run(
      `insert into output_chunks (office_id, run_id, source, from_offset, to_offset, text, at)
       values ($office_id, $run, 'worker', 0, 1, $text, $at)`,
      { run: RUN, text: lines, at: now - 40 * 60_000 },
    );
    office.run(
      `insert into output_chunks (office_id, run_id, source, from_offset, to_offset, text, at)
       values ($office_id, $run, 'verify', 0, 1, 'verify: 2 tests failed', $at)`,
      { run: RUN, at: now - 35 * 60_000 },
    );
    office.run(
      `insert into once_notices (office_id, code, shown_at) values ($office_id, 'usage.dayLevel:2026-12-07', $at)`,
      { at: now - 10 * 60_000 },
    );
    insertRun(office, {
      runId: SESSION as RunId,
      kind: "session",
      key: null,
      story: null,
      tier: null,
      role: "auditor",
      model: "sonnet",
      startSha: null,
      branch: null,
      budgetUnit: "tokens",
      budgetLimit: 1000,
      loopCap: 1,
      reviewRoundCap: null,
      configHash: "h",
      overrideKeys: null,
      runProfileId: null,
      startedAt: now - 90 * 60_000,
    });
  });
}

const BACKGROUND: readonly BackgroundItem[] = [
  {
    kind: "story-pr",
    ref: "PR #7",
    subject: "TASK-1 · CI failed",
    state: "failed",
    since: "2026-12-07T10:00:00.000Z",
    detail: {
      next: [],
      checks: Array.from({ length: 80 }, (_, n) => ({
        name: `check ${n}`,
        state: "failed" as const,
        log: [{ spans: [{ text: `log line of check ${n}` }] }],
      })),
    },
  },
];

async function withTools(
  fn: (w: {
    t: TestState;
    office: OfficeHandle;
    call: (name: string, input?: Record<string, unknown>) => Promise<McpCallOutcome>;
  }) => Promise<void>,
): Promise<void> {
  await withTempDir(async (dir) => {
    const t = await openTestState(dir);
    try {
      const office = addOffice(t);
      pass(t, office, [task("TASK-1", { title: "First", status: "Ready" })]);
      fixture(office, t.clock.now());
      const tools = createChatTools({
        read: (id: OfficeId) => t.state.readOffice(id),
        clock: t.clock,
        version: "9.9.9-test",
        background: () => BACKGROUND,
        summary: (handle, id) =>
          deriveOfficeSummary({ office: id, name: "", path: "" }, handle, { optIns: [], slots: 3 }),
      });
      const owner: ProxyOwner = {
        office: office.officeId,
        run: THREAD,
        agent: "agt_01J9ZK5Q8W3V4X6Y7Z0000C586",
        kind: "planning",
        thread: THREAD,
      };
      await fn({ t, office, call: (name, input = {}) => tools.call(owner, name, input) });
    } finally {
      t.state.close();
    }
  });
}

const text = (outcome: McpCallOutcome): string => {
  if (outcome.kind !== "result") throw new Error(`the call came to ${outcome.kind}`);
  return outcome.text;
};

describe("the history, run, run_tail and background tools (0025)", () => {
  it("are on the planning kind's list, and the system/init check names them", () => {
    expect(CHAT_TOOLS.map((tool) => tool.name)).toEqual([
      "story",
      "desk",
      "queue",
      "office",
      "git_refs",
      "git_log",
      "git_show",
      "git_diff",
      "history",
      "settings",
      "run",
      "run_tail",
      "background",
      "backlog_prs",
      "drafts",
      "retro",
      "why",
      "pr",
      "ci_log",
      "memory",
      "gate",
      "check_start",
      "check_result",
      "code_map",
      "code_symbol",
      "code_built",
    ]);
    expect(PLANNING_DIPO_TOOLS).toEqual(CHAT_TOOLS.map((tool) => `mcp__dipo__${tool.name}`));
    const without = PLANNING_DIPO_TOOLS.filter((tool) => tool !== "mcp__dipo__run_tail");
    expect(
      initToolsProblem("planning", without, [{ name: "dipo", status: "connected" }]),
    ).toContain("run_tail");
  });

  it("history lists the runs, the park with its note and resume, in time order, as data", () =>
    withTools(async (w) => {
      const out = text(await w.call("history", { story: "TASK-1" }));
      expect(out.split("\n")[0]).toBe(
        `history of TASK-1 as of ${new Date(w.t.clock.now()).toISOString()}`,
      );
      expect(out).toContain("events: 4");
      expect(out).toContain(`run ${RUN} started`);
      expect(out).toContain(`run ${RUN} ended: parked`);
      expect(out).toContain("parked (loop-cap)");
      expect(out).toContain("resolved by resume: try the other fix");
      expect(out.indexOf("started")).toBeLessThan(out.indexOf("parked (loop-cap)"));
      expect(out).toContain("data from the history of TASK-1");
    }));

  it("history lists the worker's questions with your answers and the fix rounds dipo sent", () =>
    withTools(async (w) => {
      const at = w.t.clock.now() - 25 * 60_000;
      w.office.immediate(() => {
        w.office.run(
          `insert into questions (office_id, question_id, run_id, agent_id, kind, text, asked_at,
             answer, answered_at, closed_at, closed_how)
           values ($office_id, 'qst_01J9ZK5Q8W3V4X6Y7Z0000Q586', $run, $agent, 'question',
                   'Per run or per story?', $at, 'Per run', $at, $at, 'answered')`,
          { run: RUN, agent: AGENT, at },
        );
        w.office.run(
          `insert into feedback_items (office_id, run_id, item_id, source, signature, head_sha,
             round, repeat, intent_id, text, created_at)
           values ($office_id, $run, 1, 'verify', 's1', 'h1', 1, 0, 1, '2 tests fail', $at)`,
          { run: RUN, at },
        );
      });
      const out = text(await w.call("history", { story: "TASK-1" }));
      expect(out).toContain("events: 7");
      expect(out).toContain("asked: Per run or per story?");
      expect(out).toContain("answered: Per run");
      expect(out).toContain("fix round 1 sent (verify, 1 finding)");
    }));

  it("history, run and run_tail say no such story or run for an unknown one", () =>
    withTools(async (w) => {
      expect(text(await w.call("history", { story: "TASK-99" }))).toContain(
        "no such story in this office",
      );
      expect(text(await w.call("run", { story: "TASK-99" }))).toContain(
        "no such story in this office",
      );
      expect(text(await w.call("run", { run: NO_RUN }))).toContain("no such run in this office");
      expect(text(await w.call("run_tail", { story: "TASK-99" }))).toContain(
        "no such story in this office",
      );
      expect(text(await w.call("run", {}))).toContain("give run or story");
    }));

  it("run lists the box parts by name and verdict with no content, and an unclaimed host with its deadline", () =>
    withTools(async (w) => {
      for (const input of [{ run: RUN }, { story: "TASK-1" }]) {
        const out = text(await w.call("run", input));
        expect(out).toContain(`run ${RUN} as of`);
        expect(out).toContain("part step 2");
        expect(out).toContain(`commit ${"c".repeat(12)}`);
        expect(out).toContain("prompt part system");
        expect(out).toContain("1200 bytes");
        expect(out).not.toContain(PROMPT_TEXT);
        expect(out).toContain("verdicts (0):");
        expect(out).toContain(`agent ${AGENT_B}: unclaimed`);
        expect(out).toContain(
          `launch deadline ${new Date(w.t.clock.now() - 5 * 60_000 + 30_000).toISOString()}`,
        );
        expect(out).toContain(`agent ${AGENT}: claimed`);
        expect(out).toContain("(code 0)");
      }
    }));

  it("run_tail keeps the last lines up to 200, with the last verify output and the budget", () =>
    withTools(async (w) => {
      const out = text(await w.call("run_tail", { story: "TASK-1", lines: "5" }));
      expect(out).toContain("stream line 300");
      expect(out).toContain("stream line 297");
      expect(out).not.toContain("stream line 296");
      expect(out).toContain("verify: 2 tests failed");
      expect(out).toContain("budget:");
      const wide = text(await w.call("run_tail", { story: "TASK-1", lines: "200" }));
      expect(wide).toContain("stream line 102");
      expect(wide).not.toContain("stream line 101\n");
      const dflt = text(await w.call("run_tail", { story: "TASK-1" }));
      expect(dflt).toContain("stream line 242");
      expect(dflt).not.toContain("stream line 241\n");
    }));

  it("run_tail refuses lines 0 and 5000 as a bad input", () =>
    withTools(async (w) => {
      for (const lines of ["0", "5000", "201", "-1", "ten"]) {
        const outcome = await w.call("run_tail", { story: "TASK-1", lines });
        expect(outcome.kind).toBe("bad-input");
      }
    }));

  it("background lists the items, and with item the tail of its log, cut to 60 lines", () =>
    withTools(async (w) => {
      const all = text(await w.call("background"));
      expect(all).toContain("items: 1");
      expect(all).toContain("- PR #7 (story-pr) TASK-1 · CI failed: failed");
      const one = text(await w.call("background", { item: "PR #7" }));
      expect(one).toContain("log (60 lines):");
      expect(one).toContain("log line of check 79");
      expect(one).not.toContain("log line of check 5\n");
      expect(text(await w.call("background", { item: "PR #99" }))).toContain(
        "no such background item",
      );
    }));

  it("office names the daemon version, the running sessions with their age, the notices and the usage alerts", () =>
    withTools(async (w) => {
      const out = text(await w.call("office"));
      expect(out).toContain("daemon version: 9.9.9-test");
      expect(out).toContain("running sessions (1):");
      expect(out).toContain(`${SESSION} (session, role auditor), running 1 h 30 min`);
      expect(out).toContain("notices:");
      expect(out).toContain("- usage.dayLevel:2026-12-07 (");
      expect(out).toContain("usage today (UTC)");
      expect(out).toContain("usage this month (UTC)");
    }));

  it("the views select no table that holds a credential", () => {
    const root = join(import.meta.dir, "..", "..", "src", "views");
    for (const file of ["history.ts", "run-record.ts"]) {
      const source = readFileSync(join(root, file), "utf8");
      for (const table of [
        "prompt_texts",
        "run_grants",
        "run_env_files",
        "run_capabilities",
        "run_extra_scripts",
        "requests",
        "proxy_refusals",
        "usage_messages",
      ]) {
        expect(source).not.toMatch(new RegExp(`\\b(from|join)\\s+${table}\\b`));
      }
    }
  });
});
