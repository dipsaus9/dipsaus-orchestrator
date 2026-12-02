// The adapter-neutral Worker contract (0008). An adapter has a launch half (`plan`,
// `encode`), run by the worker host, and an interpret half (`interpret`, `result`), a pure parser
// the engine runs over `events.ndjson`. Nothing here names a CLI flag or a stream format; those
// stay inside the adapter's own directory (for Claude, `workers/claude-cli/`).

import type { OpenEnum, ParkReason } from "@dipsaus-orchestrator/contract";

/** Run kinds an adapter may know (0008). */
export const KNOWN_WORKER_KINDS = ["implement", "review", "session", "planning", "audit"] as const;
/** An open string: a later kind needs no contract change; an adapter refuses kinds it cannot plan. */
export type WorkerKind = OpenEnum<(typeof KNOWN_WORKER_KINDS)[number]>;
/**
 * The kinds whose turn ends in a structured report (0008, DIPO-131), and
 * `session` (DIPO-310): a model session outside a story run, whose structured output the engine
 * checks against the schema its spec carries (the scan fallback's answer). A `planning` session
 * (DIPO-447) is the maintainer's: each of its turns ends in plain text, never in a report. An
 * `audit` session (DIPO-452) answers once, in structured output the engine checks as a
 * `session`'s, and has the planning session's tools.
 */
export type ReportKind = "implement" | "review" | "session" | "planning" | "audit";
/**
 * The kinds whose schema the worker port carries (`WorkerPort.reportSchema`). For `planning` it is
 * the schema of a proposal block the session writes in its text answers (DIPO-450), which its first
 * message gives it; its turns still end in no report.
 */
export type SchemaKind = Exclude<ReportKind, "session" | "audit">;

/** The start of the output line a web call shows as: `[web] <tool> <query or URL>`. */
export const WEB_LINE_PREFIX = "[web] ";

/** Caps per run, from the tier (0008). Loops stay in the engine. */
export interface Caps {
  /** Input plus output plus cache-creation tokens (0008). */
  readonly budgetTokens: number;
  readonly maxTurns: number;
  readonly maxMinutes: number;
}

/** A JSON Schema document, passed to the adapter as data. */
export type JsonSchema = Readonly<Record<string, unknown>>;

export interface WorkerSpec {
  /** Run id (`run-...`). */
  readonly run: string;
  /** Agent id (`agt-...`). */
  readonly agent: string;
  readonly kind: WorkerKind;
  /**
   * Absolute working directory on the Mac: the story worktree for `implement` and `review`, whose
   * sessions run in a box (0008); for `session` an empty folder dipo made, with nothing of any
   * repository in it (DIPO-310); for `planning` and `audit` the run directory, since their sessions run in a
   * read-only box of their own (DIPO-447, DIPO-452).
   */
  readonly workdir: string;
  readonly model: string;
  readonly effort: string;
  readonly caps: Caps;
  /** Absolute path of the rendered L1+L2 system file (0014). */
  readonly systemFile: string;
  /** The L4 task message (0014); the first user message, never on argv. */
  readonly taskMessage: string;
  /**
   * Whether the developer may search and fetch the web (0020); false for every other
   * kind, which the adapter refuses otherwise. The reviewer's and the planner's web tools come with
   * their kind. The adapter names the tools of each kind; the engine names none (DIPO-318), and a
   * spec that tries to (`TOOL_REQUEST_KEYS`) is refused.
   */
  readonly web: boolean;
  /** Engine-made session id: every session is a new one (0008). */
  readonly session: { readonly id: string };
  /**
   * The schema the worker's report must follow (`WorkerReport`, or `ReviewReport` for `review`). A
   * `planning` session answers in plain text, so its plan passes no schema (DIPO-447).
   */
  readonly reportSchema: JsonSchema;
}

/** A file the worker host writes into the run directory before it starts the worker. */
export interface LaunchFile {
  /** File name relative to the run directory; it may hold one subdirectory (`safe-chain/zsh`). */
  readonly name: string;
  readonly content: string;
  /** Written with mode 0700 instead of 0600 (the Safe-Chain shell wrapper, DIPO-82). */
  readonly executable?: boolean;
}

/** Everything the worker host needs to start one worker (0008, 0005). */
export interface LaunchPlan {
  /** Program and arguments; `argv[0]` is an absolute path, never looked up on `PATH`. */
  readonly argv: readonly [string, ...string[]];
  /** The complete environment of the worker; nothing else is inherited. */
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  /** Files written into the run directory before the spawn. */
  readonly files: readonly LaunchFile[];
  /** Lines written to the worker's stdin right after the spawn, each ending in a newline. */
  readonly stdin: readonly string[];
  /** What the host removes from each stdout line before it appends it (DIPO-105). */
  readonly lineScrub?: LineScrub;
  /**
   * A command that ends what the worker runs where a signal to its process cannot reach (DIPO-271:
   * a box worker's `container stop`, since a killed `container exec` client leaves its process
   * running in the box). The host runs it when it sends the worker SIGTERM or SIGKILL and after the
   * worker exits, with the plan's environment; `argv[0]` is an absolute path.
   */
  readonly stopCommand?: readonly [string, ...string[]];
}

/**
 * Fields the host removes from the objects of a stdout line (DIPO-105). Any object at any depth
 * whose `type` is in `blockTypes` loses the fields in `fields`; the rest of the line stays. The
 * rule is data, so the host applies it without knowing what the types mean.
 */
export interface LineScrub {
  readonly blockTypes: readonly string[];
  readonly fields: readonly string[];
}

/** What the engine asks of a running worker (0008). */
export type SteerOp =
  | { readonly kind: "steer" | "answer"; readonly text: string }
  | { readonly kind: "stop" | "kill" };

export type HostSignal = "SIGINT" | "SIGTERM" | "SIGKILL";

/**
 * One action of the worker host. The ops of one `encode` call run in order; a signal with
 * `afterMs` is sent that many milliseconds after the first op of the call, and only while the
 * worker still runs.
 */
export type HostOp =
  | { readonly write: string }
  | { readonly signal: HostSignal; readonly afterMs?: number }
  | { readonly closeStdin: true };

/** Tokens of one model, cumulative over the run. */
export interface ModelUsageTotals {
  readonly input: number;
  readonly output: number;
  readonly cacheCreate: number;
  readonly cacheRead: number;
}
/** Keyed by the model id the adapter reports. */
export type UsageTotalsByModel = Readonly<Record<string, ModelUsageTotals>>;

export interface WorkerReportCriterion {
  /** The criterion number as in Backlog.md. */
  readonly n: number;
  /**
   * `met`: shown by the work in the box; `unmet`: not shown; `ci`: only CI on the story PR can show
   * it, and the evidence names the CI-only test or the CI job (0008).
   */
  readonly status: "met" | "unmet" | "ci";
  readonly evidence: string;
}

/**
 * A worker's proposal (0008, W5): a follow-up story, a spike, or a tool the box lacks.
 * Data shown to the maintainer; nothing happens on its own.
 */
export interface WorkerProposal {
  readonly kind: "follow-up" | "spike" | "tool";
  readonly title: string;
  /** One story line of the Ready gate's shape (0012 R05), without the `Story:` prefix. */
  readonly story: string;
  readonly why: string;
  readonly paths?: readonly string[];
}

/**
 * One test-plan entry as the worker reports it (0014, DIPO-254): its number in
 * the story's test plan (field block order, from 1), whether it is done, and the evidence.
 */
export interface WorkerTestPlanEntry {
  readonly n: number;
  readonly status: "done" | "not-done" | "manual" | "ci";
  readonly evidence: string;
}

/** Where and why the change differs from a criterion or the story's context (DIPO-254). */
export interface WorkerDeviation {
  readonly where: string;
  readonly what: string;
  readonly why: string;
}

/**
 * A note the worker proposes for a decision record (0008, 0014): the decision file, the section
 * heading and the text. dipo carries it as data, shows it to the maintainer, and never writes it to
 * the decision records.
 */
export interface WorkerDecisionNote {
  /** Repo-relative path of the decision file. */
  readonly file: string;
  readonly section: string;
  readonly text: string;
}

/**
 * The report a worker returns at the end of a turn (0008, 0014): story done (`done`),
 * a question (`blocked` with `question`), blocked with a reason (`blocked`, the reason in
 * `summary`) and proposals (0008, W2 to W5). Every text in it was cleaned at the door.
 */
export interface WorkerReport {
  readonly status: "done" | "blocked";
  readonly criteria: readonly WorkerReportCriterion[];
  readonly summary: string;
  readonly commitSubject: string;
  readonly question?: string;
  readonly notes?: string;
  /** At most three proposals (W5). */
  readonly proposals?: readonly WorkerProposal[];
  /** One entry per test-plan entry of the story (DIPO-254). */
  readonly testPlan?: readonly WorkerTestPlanEntry[];
  /** At most ten deviations (DIPO-254). */
  readonly deviations?: readonly WorkerDeviation[];
  /** At most three notes proposed for decision records (DIPO-186). */
  readonly decisionNotes?: readonly WorkerDecisionNote[];
}

/** The longest `ReviewReport.summary` (0002). */
export const REVIEW_SUMMARY_MAX = 1_500;

/** A criterion as the reviewer judged it (0002); exactly one per criterion. */
export interface ReviewCriterion {
  readonly n: number;
  /** `maintainer`: only the maintainer can check it; the merge waits for them. */
  readonly status: "met" | "unmet" | "maintainer";
  readonly evidence: string;
}

export type ReviewFindingKind =
  | "scope"
  | "test"
  | "correctness"
  | "security"
  | "maintainability"
  | "other";

/** One reviewer finding (0002); code checks its evidence before it may block. */
export interface ReviewFinding {
  readonly severity: "blocking" | "advisory";
  readonly kind: ReviewFindingKind;
  readonly criterion?: number;
  /** The number of an automated test-plan entry with no test (kind `test`). */
  readonly testEntry?: number;
  readonly file?: string;
  readonly line?: number;
  /** The changed line at `file:line`, as the reviewer quotes it. */
  readonly quote?: string;
  readonly text: string;
}

/**
 * The report a reviewer returns (0002): per-criterion results and findings. Code, not
 * the reviewer, computes the verdict from them.
 */
export interface ReviewReport {
  readonly criteria: readonly ReviewCriterion[];
  readonly findings: readonly ReviewFinding[];
  /** At most `REVIEW_SUMMARY_MAX` characters. */
  readonly summary: string;
}

export type WaitingOn = "question" | "plan-limit" | "retry" | "auth";

/** The check a rejected `system/init` failed (0008): the key source, the model or the tools. */
export type InitRejectKind = "model" | "api-key" | "tools";

/** The `initRejected` event of a worker (0008). */
export type InitRejectedEvent = Extract<WorkerEvent, { readonly t: "initRejected" }>;

/** Facts an adapter reads from a worker's output (0008). */
export type WorkerEvent =
  | {
      readonly t: "started";
      readonly sessionId: string;
      readonly model: string;
      readonly version: string;
      readonly permissionMode: string;
      readonly tools: readonly string[];
    }
  | {
      readonly t: "activity";
      readonly kind: "text" | "tool" | "subagent" | "thinking";
      readonly tool?: string;
      readonly path?: string;
      /**
       * The tool call's input beyond its path, as the adapter reads it (a shell command, a search
       * pattern, a URL). It may hold secrets: ingestion stores it only with the machine-local
       * opt-in `privacy.storeCommandBodies` (0007, DIPO-83).
       */
      readonly input?: string;
      /** `tool` only: the web call the tool makes, which the run counts (DIPO-164). */
      readonly web?: "search" | "fetch";
      /**
       * `thinking` only (DIPO-96): how long one finished thinking block took, in milliseconds, when
       * the adapter knows it. Counts only: no thinking text or signature ever travels.
       */
      readonly ms?: number;
      /** `thinking` only: the adapter's estimate of the block's thinking tokens, when it has one. */
      readonly tokens?: number;
      readonly agentId?: string;
    }
  | { readonly t: "output"; readonly text: string }
  /**
   * A main-agent tool call began and ended (DIPO-545): `id` pairs them. `input` is what the
   * call looks at (a path, a pattern, a URL), scrubbed and cut; `summary` is a one-line result
   * summary built by code (`Read 92 lines`), never the result itself.
   */
  | {
      readonly t: "toolStart";
      readonly id: string;
      readonly tool: string;
      readonly input?: string;
    }
  | {
      readonly t: "toolEnd";
      readonly id: string;
      readonly tool: string;
      readonly summary: string;
      readonly ok: boolean;
    }
  /**
   * The session read a message dipo wrote to its stdin (DIPO-412): `text` is the message as the
   * session read it, so the engine can tell which steer it was. A message the session reads only
   * after its turn ended starts a new turn.
   */
  | { readonly t: "messageRead"; readonly text: string }
  | {
      readonly t: "usage";
      readonly messageId: string;
      readonly model: string;
      readonly agentId?: string;
      readonly input: number;
      /**
       * Output as the message reports it. It may be a placeholder until the turn ends, so run
       * totals take output only from `turn`; the per-message number is stored as reported.
       */
      readonly output: number;
      /** Cache creation, the sum of the two parts below (0008). */
      readonly cacheCreate: number;
      /** Cache creation for the 5 minute cache; all of it when the source gives no split. */
      readonly cacheCreate5m: number;
      /** Cache creation for the 1 hour cache. */
      readonly cacheCreate1h: number;
      readonly cacheRead: number;
      /**
       * Set for a session whose model requests go through dipo's model proxy (a box, DIPO-425):
       * the proxy's count is the token total, so this event adds no tokens; the caps are still
       * checked at it.
       */
      readonly proxied?: true;
    }
  | {
      /**
       * The turn in progress as the adapter counts it so far (DIPO-296), since the agent's last
       * turn end: the main agent's model turns, and the output of the messages whose final count
       * the stream reported. For the live view only: `turn` replaces both, and the caps and the
       * budget never count them (0008).
       */
      readonly t: "liveUsage";
      readonly turns: number;
      readonly output: number;
    }
  | {
      readonly t: "turn";
      /** The worker's report; always null in a `review` session, whose report is `review`. */
      readonly report: WorkerReport | null;
      /** A `review` session's valid report (0002); absent in other kinds. */
      readonly review?: ReviewReport;
      /**
       * A `session` or `audit` kind's structured output, cleaned at the door and held to its size cap, for
       * the engine to check against its own schema (DIPO-310); absent in other kinds.
       */
      readonly answer?: unknown;
      readonly totals: UsageTotalsByModel;
      /**
       * The cost the worker CLI reports in USD per model, run totals as of this turn end, when it
       * reports one; the engine stores it as reported (0008).
       */
      readonly costUsd?: Readonly<Record<string, number>>;
      /**
       * Set for a session whose model requests go through dipo's model proxy (DIPO-425): `totals`
       * add no tokens; the turn keeps `costUsd` and adds `numTurns`.
       */
      readonly proxied?: true;
      readonly numTurns: number;
      readonly terminal: string;
      /**
       * Set when this turn ended at the adapter's own turn cap (the CLI backstop, 0008):
       * what fired, for the park detail. The engine stops the worker at this turn (DIPO-50).
       */
      readonly capped?: string;
      /**
       * Set when the turn ended without what the engine needs from it (DIPO-51, 0008):
       * no valid report, a full context, an execution error, a start failure or a plan limit.
       * Adapter-neutral; the engine decides what follows.
       */
      readonly problem?: TurnProblem;
    }
  | {
      readonly t: "waiting";
      readonly on: WaitingOn;
      readonly detail: string;
      readonly until?: string;
    }
  | { readonly t: "denied"; readonly tool: string; readonly reason: string }
  | {
      readonly t: "limit";
      readonly status: string;
      readonly utilization?: number;
      readonly resetsAt?: string;
      readonly creditsRequired?: boolean;
      /**
       * Which plan limit the event is about, when the adapter can tell (0008, DIPO-61):
       * `session`, `weekly` or `model:<family>`; absent when it cannot.
       */
      readonly scope?: PlanLimitScope;
      /** True when the limit is a turn that ended by an HTTP 429, which dipo's own model proxy also sends (DIPO-484). */
      readonly http429?: true;
    }
  /**
   * One context compaction. `preTokens` is the context size before it; absent when the adapter
   * had no count for it (DIPO-106).
   */
  | { readonly t: "compacted"; readonly preTokens?: number }
  | { readonly t: "modelSwitched"; readonly from: string; readonly to: string }
  /**
   * The worker failed its start checks (0008: key source, model). Emitted once, before
   * any `started` of that init, so the engine can stop the worker at once instead of treating it
   * as a live start; the result is `initRejected`.
   */
  | {
      readonly t: "initRejected";
      readonly reason: string;
      /** What failed the check (0008); a model mismatch at init may be retried once (DIPO-571). */
      readonly kind: InitRejectKind;
      /** What the adapter saw at the init, as opaque text: the engine stores it as a run step. */
      readonly evidence: string;
    }
  /**
   * The worker started in a state it must not run in, and the start is refused without blaming the
   * story (0008: a plugin the office does not allow). Emitted
   * once, before any `started` of that init, so the engine stops the worker at once; the result
   * is `startFailed`, and the story stays Ready when the worktree holds no work.
   */
  | { readonly t: "startRefused"; readonly reason: string }
  /**
   * A stream line the adapter could not read (DIPO-315): `schema` for a known line that failed its
   * schema or did not parse, `dropped` for a line of a message type the adapter does not know and
   * drops, `usage` for a completed turn whose token usage cannot be read or that reports none at
   * all. `worker` names the worker and its version as the adapter knows them (for example
   * `Claude Code 2.1.303`). Adapter-neutral: the ingestor counts `schema` and `dropped` lines per
   * run, and the run parks `worker-failed` ("stream drift") at the threshold or at any `usage` drift.
   */
  | {
      readonly t: "streamDrift";
      readonly kind: StreamDriftKind;
      readonly detail: string;
      readonly worker: string;
    }
  /**
   * The worker runs a newer version than the newest one the adapter's recordings and the box
   * image were checked with (DIPO-315). Emitted at the worker's start; the engine posts one
   * `engine.notice` per office and version.
   */
  | {
      readonly t: "newerVersion";
      readonly worker: string;
      readonly version: string;
      readonly checked: string;
    };

/** What a `streamDrift` event is about (DIPO-315). */
export type StreamDriftKind = "schema" | "dropped" | "usage";

/**
 * The scope of a plan limit an adapter can name (0008): `session` and `weekly` cover
 * every model, `model:<family>` only that family. The engine's wait facts add `credits` and
 * `unknown` (treated as `session`).
 */
export type PlanLimitScope = "session" | "weekly" | `model:${string}`;

/** What was wrong with a turn (0008); `detail` is one line for a park or a notice. */
export interface TurnProblem {
  readonly kind: TurnProblemKind;
  readonly detail: string;
  /** A `planLimit` problem that is a turn ended by an HTTP 429 (DIPO-484). */
  readonly http429?: true;
}

export type TurnProblemKind = "report" | "contextFull" | "error" | "startFailed" | "planLimit";

export type WorkerOutcome =
  | "done"
  | "blocked"
  | "capped"
  | "plan-limit"
  | "stopped"
  | "reassigned"
  | "crashed"
  | "startFailed"
  | "initRejected";

/** How a run ended, as the adapter reads it; the engine decides what follows (0008). */
export interface WorkerResult {
  readonly outcome: WorkerOutcome;
  readonly report: WorkerReport | null;
  /** A `plan-limit` outcome that is an HTTP 429: dipo's own model proxy sends that too (DIPO-484). */
  readonly http429?: true;
  /** A `review` session's valid report; absent in other kinds. */
  readonly review?: ReviewReport;
  /** A `session` or `audit` kind's structured output, for the engine to check (DIPO-310). */
  readonly answer?: unknown;
  readonly usage: UsageTotalsByModel;
  readonly sessionId: string;
  /** A proposed park; the engine decides. */
  readonly park?: { readonly reason: ParkReason; readonly detail: string };
  /**
   * The one recovery step 0008 asks for before the proposed park: `handoff` starts a
   * new session with a handoff, `report-feedback` sends one turn asking for a valid report.
   */
  readonly retry?: WorkerRetry;
  /** What failed, for a start failure that proposes no park (DIPO-51). */
  readonly detail?: string;
}

/** A recovery step the engine tries once before the proposed park (0008). */
export type WorkerRetry = "handoff" | "report-feedback";

/** Result of `probe`: version and login kind (0008). */
export interface AdapterStatus {
  readonly ok: boolean;
  readonly version: string | null;
  readonly login: string | null;
  /** Why the adapter refuses to run, when `ok` is false. */
  readonly reason?: string;
}

/** One line of `events.ndjson` as the worker host wrote it (0017 format). */
export interface HostLine {
  readonly t: number;
  readonly ch: string;
  readonly data: string;
}

/** Parser state an adapter threads through `interpret`; opaque to the engine. */
export type ParseState = Readonly<Record<string, unknown>>;

/** What `exit.json` records when the worker ends. */
export interface ExitRecord {
  readonly code: number | null;
  readonly signal: string | null;
  /** True when the host inferred `signal` from the one it sent last (DIPO-88). */
  readonly signalInferred?: boolean;
}

export interface WorkerAdapter {
  /** For example `claude-cli`. */
  readonly id: string;
  /** Version and login kind; refuses below the minimum. */
  probe(): Promise<AdapterStatus>;
  /** Pure: argv, env, files for the run dir, first stdin lines. */
  plan(spec: WorkerSpec): LaunchPlan;
  /** Pure: steer, answer, pause, stop, kill to stdin writes and signals. */
  encode(op: SteerOp): HostOp[];
  /** Pure parser over one host line. */
  interpret(
    line: HostLine,
    state: ParseState,
  ): { readonly events: WorkerEvent[]; readonly state: ParseState };
  /** Pure: the run's result once `exit.json` exists. */
  result(state: ParseState, exit: ExitRecord): WorkerResult;
}

/** What a refused path is about, when `plan` refused a path (DIPO-74 AC #7). */
export interface PlanErrorPath {
  /** The refused absolute path. */
  readonly path: string;
  /** The character it refused, when a character was the reason. */
  readonly character?: string;
}

/** Thrown by `plan` when a spec or its launch context cannot be planned safely. */
export class PlanError extends Error {
  override readonly name = "PlanError";
  /** The refused path, when a path was the reason. */
  readonly refused: PlanErrorPath | undefined;

  constructor(message: string, refused?: PlanErrorPath) {
    super(message);
    this.refused = refused;
  }
}
