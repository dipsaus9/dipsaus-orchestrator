// A planning session (DIPO-447) on a fixture-built test database, with the real Claude worker port
// and a scripted worker host whose event file holds Claude stream lines: no `claude` and no box
// start. Each message the session gets on stdin appends one answer to the event file, and the
// model proxy's ledger counts each answer's tokens, as the proxy does for the session's box.

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type DeskItem,
  OfficeId,
  type PlanningProposal,
  type PlanningBrief,
  type PlanningSummary,
  RequestId,
  type RunId,
} from "@dipsaus-orchestrator/contract";

import type { BacklogCli } from "../../src/backlog/runner";
import { backlogStoryStore } from "../../src/backlog/store";
import { REVIEW_SESSION_DIR } from "../../src/box/review-box";
import type { BoxSession } from "../../src/box/workers";
import type { AsyncCommandContext } from "../../src/commands/registry";
import { OFFICE_DEFAULTS, type OfficeConfig } from "../../src/config";
import type { OfficeHandle } from "../../src/db/office";
import { GateStore } from "../../src/gate-decisions";
import type { OfficeGit } from "../../src/git/office";
import { HOST_LAUNCH_DEADLINE_MS } from "../../src/run/hosts";
import type { HostStarter } from "../../src/run/launch";
import type { PlanningGate } from "../../src/run/ready-stories";
import { PLANNING_DIPO_TOOLS } from "../../src/workers/claude-cli/tools";
import { PlanningSessions, type PlanningSessionsDeps } from "../../src/run/planning-session";
import { AdapterPauses } from "../../src/run/starts-paused";
import { proxiedUsageLedger } from "../../src/records/proxied-usage";
import { type LaunchedHost, recordWorkerHost } from "../../src/records/worker-hosts";
import { claudeWorkerPort } from "../../src/workers/claude-cli/adapter";
import type { HostOp, LaunchPlan } from "../../src/workers/types";
import { renderRoleFile } from "../../src/roles/file";
import { FakeBoxes } from "../box/fake-boxes";
import { rosterHash } from "../../src/gate/hash";
import type { GateRole } from "../../src/gate/types";
import { addOffice, type TestState } from "../commands/helpers";

export const PLANNING_MODEL = "claude-opus-5-5";
export const BASE_COMMIT = "b".repeat(40);
const BOX = "dipo-planning-test";

const line = (data: unknown) =>
  `${JSON.stringify({ t: 0, ch: "stdout", data: JSON.stringify(data) })}\n`;
export const exitLine = (code: number) =>
  `${JSON.stringify({ t: 0, ch: "exit", data: JSON.stringify({ code, signal: null }) })}\n`;

export const initLine = line({
  type: "system",
  subtype: "init",
  session_id: "session-p",
  model: PLANNING_MODEL,
  claude_code_version: "2.1.301",
  permissionMode: "bypassPermissions",
  // The planning tools and dipo's, from its one server (0025).
  tools: ["Read", "Glob", "Grep", "WebSearch", "WebFetch", ...PLANNING_DIPO_TOOLS],
  apiKeySource: "none",
  cwd: REVIEW_SESSION_DIR,
  plugins: [],
  skills: [],
  mcp_servers: [{ name: "dipo", status: "connected" }],
});

/** The tokens of answer `n` (from 1), as the proxy reads them from the answer's usage. */
export const answerTokens = (n: number) => ({ input: 1_000 * n, output: 100 * n });

/** The usage of one assistant message, as the model proxy and the stream count it. */
export interface MessageUsage {
  readonly input: number;
  readonly output: number;
  readonly cacheCreate: number;
  readonly cacheRead: number;
}

/** A line of the stream: a message of a subagent (`parent_tool_use_id`), with `usage` (DIPO-489). */
export const subagentLine = (id: string, usage: MessageUsage): string =>
  line({
    type: "assistant",
    message: {
      model: PLANNING_MODEL,
      id,
      type: "message",
      role: "assistant",
      content: [{ type: "text", text: "A subagent's note." }],
      usage: {
        input_tokens: usage.input,
        cache_creation_input_tokens: usage.cacheCreate,
        cache_read_input_tokens: usage.cacheRead,
        output_tokens: usage.output,
      },
    },
    parent_tool_use_id: "toolu_sub",
    session_id: "session-p",
  });

/** A `compact_boundary` line of the stream. */
export const compactLine = line({
  type: "system",
  subtype: "compact_boundary",
  session_id: "session-p",
  uuid: "uuid-compact-1",
  compact_metadata: { trigger: "auto", pre_tokens: 150_000 },
});

/** One answer of the session: its text and the turn's result. */
export function answerLines(
  n: number,
  text = `Answer ${n}.`,
  usage: MessageUsage = { ...answerTokens(n), cacheCreate: 0, cacheRead: 0 },
  before = "",
): string {
  const { input, output, cacheCreate, cacheRead } = usage;
  return (
    before +
    line({
      type: "assistant",
      message: {
        model: PLANNING_MODEL,
        id: `msg-${n}`,
        type: "message",
        role: "assistant",
        content: [{ type: "text", text }],
        usage: {
          input_tokens: input,
          cache_creation_input_tokens: cacheCreate,
          cache_read_input_tokens: cacheRead,
          output_tokens: output,
        },
      },
      parent_tool_use_id: null,
      session_id: "session-p",
    }) +
    line({
      type: "result",
      subtype: "success",
      session_id: "session-p",
      is_error: false,
      num_turns: 1,
      terminal_reason: "completed",
      permission_denials: [],
      modelUsage: {
        [PLANNING_MODEL]: {
          inputTokens: input,
          outputTokens: output,
          cacheCreationInputTokens: cacheCreate,
          cacheReadInputTokens: cacheRead,
        },
      },
    })
  );
}

export interface PlanningWorld {
  readonly t: TestState;
  readonly office: OfficeHandle;
  readonly sessions: PlanningSessions;
  readonly plans: LaunchPlan[];
  /** Every op list sent to the session's host, in order. */
  readonly sent: HostOp[][];
  /** The planning boxes made, by their input, and the agents whose box was deleted. */
  readonly boxes: { readonly made: { commit: string; runId: string }[]; readonly ended: string[] };
  /** The answers the scripted worker gave. */
  answers: number;
  /** The office configuration in force. */
  config: OfficeConfig;
  /** The desk the first message lists. */
  desk: DeskItem[];
  eventFile: string;
  /** What the scripted host writes at its start: the init line and the first answer. */
  startLines: string;
  /** True while the scripted worker holds back its answers to messages. */
  holdAnswers: boolean;
  /** While set, making a session's box waits for it (DIPO-558): the start stays slow. */
  boxWait: Promise<void> | null;
  /** While set, making a session's box fails with it (DIPO-558). */
  boxFailure: string | null;
  /** Takes the place of the scripted host when set (DIPO-564). */
  failing?: HostStarter;
  /** Gives the answer to the last message it held back. */
  release(): void;
  /** Resolves once no proposal of the open session is still being filed. */
  flushed(): Promise<void>;
  /** The usage of answer `n` (from 1); the default one unless a test sets it (DIPO-489). */
  answerUsage: (n: number) => MessageUsage | undefined;
  /** Stream lines that go before answer `n`, such as a subagent's message or a compaction. */
  before: (n: number) => string;
  /** The text of answer `n` (from 1); `Answer n.` unless a test sets it (DIPO-450). */
  answerText: (n: number) => string;
  /** The offices the session held an aside of, in order (DIPO-452). */
  readonly ideas: string[];
  /** The INFO lines the sessions logged (DIPO-489). */
  readonly infos: {
    readonly message: string;
    readonly fields: Readonly<Record<string, unknown>>;
  }[];
}

/** What a test may give the world instead of its defaults. */
export interface PlanningWorldOptions {
  /** The office the session runs in; a new one by default. */
  readonly office?: OfficeHandle;
  /** The office's planning lane (DIPO-450); none by default. */
  readonly lane?: PlanningSessionsDeps["lane"];
  /** The Ready gate the lane's stories are checked with (DIPO-495); the office's own by default. */
  readonly gate?: PlanningGate;
  /** The role files on the office's base (DIPO-474); none by default. */
  readonly roleFiles?: PlanningSessionsDeps["roleFiles"];
  readonly decisionFiles?: PlanningSessionsDeps["decisionFiles"];
  /** The base's CODEOWNERS text for a fix's limits (0026); `CODEOWNERS_TEXT` by default. */
  readonly codeowners?: (office: OfficeId) => string | null;
  /** The office's open milestones for the tier and milestone question (DIPO-596); none by default. */
  readonly milestones?: PlanningSessionsDeps["milestones"];
  /** The filing review's runner (DIPO-596); none by default, so each review ends not done. */
  readonly reviewer?: PlanningSessionsDeps["reviewer"];
  /** The context size at which the session continues in a fresh model session (DIPO-448). */
  readonly contextTokens?: number;
  /** The office's `.dipo/planning.md` at the base commit (DIPO-455); none by default. */
  readonly planningFile?: string;
}

/** The session's box as `BoxWorkers.planning` returns it. */
function planningBox(): BoxSession {
  const boxes = new FakeBoxes();
  return {
    box: BOX,
    workdir: REVIEW_SESSION_DIR,
    env: { ANTHROPIC_BASE_URL: "http://192.0.2.10:4000" },
    systemFile: "/dipo/system.md",
    exec: (command, env) => boxes.execLiveCommand(BOX, command, { cwd: REVIEW_SESSION_DIR, env }),
    stop: boxes.stopCommand(BOX),
  };
}

export function planningWorld(
  t: TestState,
  dir: string,
  options: PlanningWorldOptions = {},
): PlanningWorld {
  const office = options.office ?? addOffice(t);
  const officeId = OfficeId.parse(office.officeId);
  const home = join(dir, "home");
  const git = {
    commonDir: join(dir, "repo", ".git"),
    mainWorktree: join(dir, "repo"),
  } as unknown as OfficeGit;
  const w = {
    t,
    office,
    plans: [] as LaunchPlan[],
    sent: [] as HostOp[][],
    boxes: { made: [], ended: [] },
    answers: 0,
    config: OFFICE_DEFAULTS,
    desk: [],
    eventFile: "",
    startLines: "",
    holdAnswers: false,
    boxWait: null,
    boxFailure: null,
    answerText: (n: number) => `Answer ${n}.`,
    answerUsage: () => undefined,
    before: () => "",
    ideas: [],
    infos: [],
  } as unknown as PlanningWorld;
  w.flushed = () =>
    until(() => {
      const view = w.sessions.view(w.office.officeId as never);
      return view?.proposals?.every((item) => item.state !== "filing") ?? true;
    });
  let held: (() => void) | null = null;
  w.release = () => {
    held?.();
    held = null;
  };
  const holds = new AdapterPauses({ clock: t.clock, notify: () => {} });
  const worker = claudeWorkerPort({
    claudePath: join(home, ".local/bin/claude"),
    home,
    env: { PATH: "/usr/bin:/bin", HOME: home },
    spawn: () => {
      throw new Error("no process starts in this test");
    },
    clock: t.clock,
    holds,
    pluginFiles: { read: () => undefined, dirs: () => [] },
  });
  // The model proxy's ledger: each answer's tokens count against the session's run, as its box's
  // requests would.
  const ledger = proxiedUsageLedger({ owner: () => null, office: () => office, clock: t.clock });
  const answer = (run: string, agent: string) => {
    w.answers += 1;
    const usage = w.answerUsage(w.answers);
    const { input, output } = usage ?? answerTokens(w.answers);
    ledger.open(
      { office: officeId, run, agent, kind: "planning" },
      "opus",
    )({
      model: PLANNING_MODEL,
      input,
      output,
      cacheCreate: usage?.cacheCreate ?? 0,
      cacheCreate5m: usage?.cacheCreate ?? 0,
      cacheCreate1h: 0,
      cacheRead: usage?.cacheRead ?? 0,
    });
    return answerLines(w.answers, w.answerText(w.answers), usage ?? undefined, w.before(w.answers));
  };
  (w as { sessions: PlanningSessions }).sessions = new PlanningSessions({
    clock: t.clock,
    ids: t.ids,
    offices: {
      get: () => office,
      config: () => w.config,
    },
    worker,
    git: () => git,
    boxes: {
      planning: async (input) => {
        if (w.boxWait !== null) await w.boxWait;
        if (w.boxFailure !== null) throw new Error(w.boxFailure);
        w.boxes.made.push({ commit: input.commit, runId: input.runId });
        return planningBox();
      },
      endPlanning: async (agent) => {
        w.boxes.ended.push(agent);
      },
    },
    hosts: {
      start: async (handle, started) => {
        if (w.failing !== undefined) return w.failing.start(handle, started);
        w.plans.push(started.plan);
        const runDir = join(started.officeDir, "runs", started.runId);
        const eventFile = join(runDir, "events.ndjson");
        mkdirSync(dirname(eventFile), { recursive: true });
        handle.immediate(() => started.record?.());
        writeFileSync(
          eventFile,
          w.startLines === "" ? initLine + answer(started.runId, started.agentId) : w.startLines,
        );
        w.eventFile = eventFile;
        const host: LaunchedHost = {
          pid: 4242,
          startTimeMs: 0,
          runId: started.runId,
          agentId: started.agentId,
          socketPath: join(dir, "host.sock"),
          protocolVersion: 1,
          runDir,
          eventFile,
          launchDeadline: t.clock.now() + HOST_LAUNCH_DEADLINE_MS,
        };
        recordWorkerHost(handle, host, t.clock);
        return host;
      },
    },
    steering: {
      send: async (_office, run, ops) => {
        w.sent.push([...ops]);
        const agent =
          office.get<{ agent_id: string }>(
            "select agent_id from agents where office_id = $office_id and run_id = $run",
            { run },
          )?.agent_id ?? "";
        if (ops.some((op) => "closeStdin" in op)) appendFileSync(w.eventFile, exitLine(0));
        else if (ops.some((op) => "write" in op)) {
          const give = () => appendFileSync(w.eventFile, answer(run, agent));
          if (w.holdAnswers) held = give;
          else give();
        }
        return { ok: true };
      },
    },
    desk: () => w.desk,
    ...(options.lane === undefined ? {} : { lane: options.lane }),
    ...(options.gate === undefined ? {} : { gate: options.gate }),
    roleFiles: options.roleFiles ?? (() => ROSTER_FILES),
    decisionFiles: options.decisionFiles ?? (() => DECISION_FILES),
    fixBase: (fixOffice) => ({
      codeowners:
        options.codeowners === undefined ? CODEOWNERS_TEXT : options.codeowners(fixOffice),
      storyFolders: ["backlog"],
    }),
    ...(options.milestones === undefined ? {} : { milestones: options.milestones }),
    ...(options.reviewer === undefined ? {} : { reviewer: options.reviewer }),
    onIdea: (id) => w.ideas.push(id),
    info: (message, fields) => w.infos.push({ message, fields }),
    baseCommit: async () => BASE_COMMIT,
    planningFile: async () => options.planningFile ?? null,
    ...(options.contextTokens === undefined ? {} : { contextTokens: options.contextTokens }),
    runtimeDir: join(dir, "runtime"),
    tmpRoot: join(dir, "tmp"),
  });
  mkdirSync(join(dir, "tmp"), { recursive: true });
  return w;
}

/** An async command context of `office`, as the executor hands one to a waiting handler. */
export function commandContext(w: PlanningWorld): AsyncCommandContext {
  return {
    office: w.office,
    clock: w.t.clock,
    ids: w.t.ids,
    requestId: RequestId.parse("01J9ZK5Q8W3V4X6Y7Z8A9B0C1D"),
    origin: "cli",
    now: w.t.clock.now(),
    stories: new Map(),
    commit: () => undefined,
  };
}

/** Waits, on the real clock, until `done` holds: the start does file I/O. */
export async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 2_000 && !done(); i++) await Bun.sleep(1);
  if (!done()) throw new Error("the condition never held");
}

/** The planning run's row. */
export function planningRun(office: OfficeHandle, run: RunId | string) {
  return office.get<{
    kind: string;
    role: string;
    story_id: string | null;
    key: string | null;
    branch: string | null;
    budget_limit: number;
    max_minutes: number | null;
    end_kind: string | null;
  }>(
    `select kind, role, story_id, key, branch, budget_limit, max_minutes, end_kind from runs
      where office_id = $office_id and run_id = $run`,
    { run },
  );
}

/** The role files of a world's office unless a test gives its own: one developer role (DIPO-476). */
export const ROSTER_FILES: ReadonlyMap<string, string | undefined> = new Map([
  [
    ".dipo/roles/developer.md",
    renderRoleFile({ purpose: "Builds the story", instructions: "Build." }),
  ],
]);

/** The world's CODEOWNERS: the release path, as in the repository (0016). */
export const CODEOWNERS_TEXT =
  ".github/ @maintainer\ninstall.sh @maintainer\nrelease-please-config.json @maintainer\n";

/** The brief every proposal's summary carries (DIPO-615). */
export const BRIEF: PlanningBrief = {
  change: "bug",
  problem: "The probe fails on a short file",
  cause: "src/probe.ts:12 reads one line past the end",
  seen: "2026-12-11, the maintainer, in the office chat",
  origin: "DIPO-100 wrote the loop without a bound",
  fix: "Stop the probe at the last line",
  how: "Bound the loop by the line count.\nAdd a test for a short file.",
  effort: "One loop and one test, so tier S fits",
  architecture: "none",
};

/** A fix proposal the limits pass (0026): a story's fields without a tier, and its cause. */
export const FIX_PROPOSAL = {
  kind: "fix",
  title: "Stop the probe from reading past its file",
  type: "bug",
  milestone: "m-3",
  role: "developer",
  storyLine:
    "As maintainer I want the probe to stop at the end of its file so that it never fails on a short one.",
  cause: "src/probe.ts:12 reads one line past the end of the file",
  criteria: ["The probe stops at the last line of a short file"],
  references: ["src/probe.ts"],
  summary: { brief: BRIEF, notDoing: [], adrLines: [], risks: [] },
  testPlan: { entries: [{ kind: "automated", check: "(unit) a short file ends the probe" }] },
  why: "One line in one place.",
} as const satisfies PlanningProposal;

/** A summary with the three lists empty: the planner says none on purpose (DIPO-505). */
export const NO_SUMMARY: PlanningSummary = { brief: BRIEF, notDoing: [], adrLines: [], risks: [] };

/** A summary whose one ADR line quotes a decision file the world holds on its base. */
export const ADR_FILE = "docs/decisions/0022-planning-sessions.md";
export const ADR_QUOTE = "A new story is filed to the story standard (0012)";
export const DECISION_FILES: ReadonlyMap<string, string | undefined> = new Map([
  [ADR_FILE, `# 0022\n\n- ${ADR_QUOTE}, with a proposed tier and one line of why.\n`],
]);
export const SUMMARY: PlanningSummary = {
  brief: BRIEF,
  notDoing: ["It does not change the box"],
  adrLines: [
    {
      file: ADR_FILE,
      section: "2",
      quote: ADR_QUOTE,
      becomes: "A new story is filed with its summary",
    },
  ],
  risks: [{ kind: "spend", text: "One more model call per proposal" }],
};

/** A new story a planning session proposes (DIPO-450). */
export const STORY_PROPOSAL = {
  kind: "story",
  title: "Export the stories as CSV",
  type: "feature",
  milestone: "m-3",
  tier: "M",
  role: "developer",
  storyLine:
    "As maintainer I want to export the stories as a CSV file so that I can share the backlog with people outside dipo.",
  context: "The export reads the base, as the queue does.",
  criteria: ["The export writes one CSV row per active story", "A Done story is left out of it"],
  references: ["packages/cli/src/export-command.ts", "docs/export.md"],
  summary: SUMMARY,
  testPlan: {
    entries: [
      { kind: "automated", check: "(unit) one CSV row per active story" },
      {
        kind: "manual",
        check: "Export the scratch repository's stories",
        expect: "One row per story opens in a spreadsheet",
      },
    ],
  },
  why: "The maintainer shares the backlog every week by hand.",
} as const satisfies PlanningProposal;

/** An answer that holds `values` as proposal blocks. */
export const blocksOf = (...values: unknown[]): string =>
  [
    "Here is what I propose.",
    ...values.map((value) => `\`\`\`dipo-proposal\n${JSON.stringify(value, null, 2)}\n\`\`\``),
    "Confirm, edit or decline each.",
  ].join("\n\n");

/**
 * The office's real Ready gate over the lane's office git and Backlog CLI (DIPO-495), as the lane's
 * planning kinds run it on `_backlog`: `GateStore.recordLaneDecision` with the default office
 * configuration and the developer role in its roster. No index pass runs in it.
 */
export function laneGate(s: {
  readonly t: TestState;
  readonly office: OfficeHandle;
  readonly git: OfficeGit;
  readonly cli: BacklogCli;
}): GateStore {
  const roster: GateRole[] = [{ name: "developer", code: true, kind: "code" }];
  // The roster in force is the one the gate reads, so its decisions show (DIPO-516).
  s.office.run("update office_roster set roster_hash = $hash where office_id = $office_id", {
    hash: rosterHash(roster),
  });
  return new GateStore({
    git: { forOffice: () => s.git },
    stories: backlogStoryStore(s.cli),
    offices: {
      get: () => s.office,
      config: () => OFFICE_DEFAULTS,
      roster: () => roster,
    },
    clock: s.t.clock,
    ids: s.t.ids,
    index: {
      indexInSession: () => {
        throw new Error("the lane's gate runs no index pass");
      },
    },
  });
}

/**
 * Answers the tier and milestone questions code asks before a card (0026, DIPO-596) with Enter on
 * every recommended option, and waits until the reviews ended (the world has no review session, so
 * each ends at once as not done). Returns when every proposal of the view shows.
 */
export async function settleCards(w: PlanningWorld): Promise<void> {
  const officeId = OfficeId.parse(w.office.officeId);
  const ctx = commandContext(w);
  for (let round = 0; round < 10; round++) {
    const view = w.sessions.view(officeId);
    const thread = view?.session ?? view?.run;
    const asked = (view?.questions ?? []).filter((block) =>
      ["Tier", "Milestone"].includes(block.questions[0]?.header ?? ""),
    );
    if (thread === undefined || asked.length === 0) break;
    for (const block of asked) {
      await w.sessions.answer(ctx, {
        thread,
        block: block.id,
        answers: block.questions.map(() => ({ option: 0 })),
      });
    }
  }
  await until(() => {
    const view = w.sessions.view(officeId);
    return view?.state === "waiting" && (view.questions ?? []).length === 0;
  });
  await Bun.sleep(5);
}
