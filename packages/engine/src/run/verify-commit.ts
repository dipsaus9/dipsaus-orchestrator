// The end of a developer's turn and In Review (0007, 0010, 0013, 0008). Run control
// (DIPO-50) calls `afterTurn` once per worker turn, one at a time per run, unless the turn already
// ended the run (a cap or a blocked report). Only a turn whose report is `done` goes on.
//
// Every developer works in its story's box (DIPO-240): dipo runs no backstop and no scope check,
// and the only check of what a part changes is the protected-file and secret scan of each part
// (`box/parts.ts`). dipo runs the office's verify in the box at done (0002, DIPO-346), and CI on
// the story PR is the final gate. A run without a box record, or a daemon without a box backend,
// that reports done parks `worker-failed`: a developer session never starts without its box, so
// this only holds the line.
//
// At done, in one held turn of the run's parts (`BoxParts.finishLast`), so no part moves the branch
// meanwhile: the last part is delivered (a hit, a refused part or a rejected push parks; one dipo
// cannot take out is tried again at the door's pace, `DOOR_POLL_MS`, for up to `PART_STUCK_MIN_MS`
// before the story parks `worker-failed`, DIPO-290), the office's verify runs in the box as the box
// user with its deadline (`VerifyCommitDeps.verify`, DIPO-346): red is one feedback item with its
// command, exit and output tail as evidence (`verifyFeedback`), counted as one loop as a report
// gate refusal is, and the refusal that reaches the run's loop cap parks `verify-failing` (0002); a
// verify dipo cannot run parks `worker-failed`. Then the gate changes of the branch are recorded for
// the review, and the run's end is claimed while the parts are still held, so a part or catch-up
// queued meanwhile finds the run not live and stays in the box. Before the end is claimed, in the
// same held turn, the conflict check (DIPO-149, `run/conflicts.ts`): what dipo's conflicted merges
// left unresolved (markers, untouched binary or delete conflicts) is a report gate refusal (0002,
// see below), then the fetch and the sync with the base: a riskier story merges the base, any
// other only on a conflict, which goes to the worker as one `conflict` message of the one feedback
// path (`feedback.ts`); a clean merge moves the commit In Review is written at. Just before In Review the
// branch must still be at that commit, else the story parks (`BOX_TIP_MOVED`). Then:
//
// - The code tree key is recorded, the Backlog CLI checks off the criteria the report marks met and
//   sets In Review, committed alone as `<ID>: status In Review`; the branch is pushed without
//   force. In one transaction the run ends at In Review with its outcome row (`endRun`) and
//   summary, a push that reached the remote is recorded on the claim (`claims.pushed_at`), and
//   `story.state` moves the story to In Review. A non-fast-forward push rejection parks `conflict`
//   (0010); any other push failure is a notice and the story stays In Review with the branch local.
//   A failure in the commit steps parks `worker-failed` with the error. Dependency files the parts
//   changed (manifests, lockfiles, `requirements*.txt`) raise `verify.dependenciesChanged`.
// - The story PR (DIPO-144; 0002): after a push that reached the remote, `storyPr.sync`
//   opens the story's ready PR, or updates the one it has; the review (a pending review of the
//   reviewer place) and CI (the PR poll's watch of the pushed head) start together on that head
//   (0002). Red CI goes back to the worker through the CI loop of 0002.
//
// The report gate (DIPO-186; 0002, 0014), for every done report before the steps above: the
// report's test-plan entries and deviations are stored for the run (`done_reports`). The report is
// valid already: one that does not parse or match the schema never gets here (0008, worker
// outcomes). Then code checks two things, and one `report-gate` message of the one feedback path
// (`feedback.ts`) that names each miss goes back to the worker, with no commit and the run going on:
// - an automated entry of the story's test plan (read on the office base) that the report does not
//   mark done, or gives no entry; every such report is refused, manual entries never block, and a
//   story without a test plan is unchanged;
// - a decision note whose file is missing at the story branch, or holds no section with that
//   heading; sent back once per file and section, then left out. Each note that passes is stored in
//   `decision_notes` with its story and run, also from a report that ends the run (`summarize`).
// Proposals whose Story line fails 0012 R05 (run control took them out of the report,
// `splitProposals`) go back once per run in the same message; a refusal that holds only them
// writes no loop, so a proposal never spends the loop cap or parks the story. A line that still
// fails, or one with no turn left (a capped turn, a refusal at the loop cap), is dropped with a
// notice (`droppedProposalNotices`) and the rest of the report goes on.
// dipo reads none of the worker's tool calls to see whether it ran verify: dipo runs it (DIPO-346).
// Conflict markers left at done (`conflicts.ts`) are a refusal of the same gate (0002). A done turn
// that crossed a cap has no turn left: its test-plan miss or its markers park `budget-exceeded`,
// and the send-once check is skipped. Each refusal is one loop (a `loop` step), the cap 0002
// gives the report gate; the refusal that reaches the run's loop cap parks `verify-failing`.

import {
  type Clock,
  type FieldBlock,
  type OfficeId,
  type ParkReason,
  type RunId,
  StoryId,
  type StoryKey,
  type WorkRef,
} from "@dipsaus-orchestrator/contract";

import type { NewEntry } from "../changelog/log";
import type { OfficeHandle } from "../db/office";
import { GitError } from "../git/runner";
import {
  decisionNoteFeedback,
  FEEDBACK_LOG_LINES_DEFAULT,
  proposalLineFeedback,
  testPlanFeedback,
  verifyFeedback,
} from "../prompts/feedback";
import { shownSpec } from "../scan/diff";
import type { CapabilityName, RunProfile } from "../scan/detect";
import { parseManifest } from "../scan/detect/manifest";
import { TASK_FIELD_ERROR } from "../story-store/errors";
import { deriveStoryView, storyView } from "../views/story";
import type { WorkerDecisionNote, WorkerReport } from "../workers/types";
import { DOOR_POLL_MS } from "../box/door";
import {
  type LastPartAccess,
  type LastPartFinish,
  PART_ARCHIVE_LIMITS,
  PART_REFUSED,
  PART_STUCK_MIN_MS,
  partPark,
  refusedDetail,
} from "../box/parts";
import { BoxError } from "../box/port";
import { BOX_WORKDIR } from "../box/code";
import type { BoxVerifyResult } from "../box/verify";
import { recordBranchPush } from "../records/story-prs";
import { findClaim } from "../worktree/records";

import { runBudgetFacts } from "../records/budget-line";
import { runConfigOf } from "../records/config-snapshot";
import type { FeedbackSource } from "./feedback";
import type { DoneConflictDecision } from "./conflicts";
import { blockedParkOf } from "./blocked-park";
import { type FiredCap, runCaps } from "../records/caps";
import {
  appendRunStep,
  recordGateChanges,
  type StoredRun,
  VERIFY_LOOP,
} from "../records/run-records";
import {
  droppedProposalNotices,
  type NoteMiss,
  noteMiss,
  noteSignature,
  PROPOSAL_LINE_SIGNATURE,
  type ProposalDropWhy,
  recordSendBack,
  type RefusedProposal,
  sentBack,
  storeDecisionNotes,
  storeDoneReport,
  testPlanGaps,
} from "./report-data";
import { stopAtInReview } from "../run-state/rounds";
import type { StoryGit } from "./story-git";
import { recordStoryFiles, storeRunSummary } from "../records/verify-records";

/**
 * The park detail when the story branch moved off the last part's commit after a box run claimed
 * its end at done: In Review is written only at the commit the last part left.
 */
export const BOX_TIP_MOVED =
  "the story branch moved off the last part's commit before In Review, so dipo did not move the story to review; In Review is written only at the commit the last part left.";

/** The park detail of a run without a box record that reports done (DIPO-240). */
export const NO_BOX_AT_DONE =
  "the run has no box, so dipo cannot take its work as parts; resume the story, and dipo makes its box from the start commit and the delivered parts first.";

/** `engine.notice` codes of In Review. */
export const VERIFY_NOTICES = {
  pushFailed: "verify.pushFailed",
  dependenciesChanged: "verify.dependenciesChanged",
} as const;

/**
 * Dependency files (DIPO-84): manifests and lockfiles of the package managers workers may install
 * with. A run that changes one raises `verify.dependenciesChanged`, so the maintainer sees new
 * packages at review.
 */
export const DEPENDENCY_FILES: readonly string[] = [
  "package.json",
  "bun.lock",
  "bun.lockb",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "pyproject.toml",
  "poetry.lock",
  "uv.lock",
];

/** Pure: the dependency files among repo-relative paths, sorted; `requirements*.txt` included. */
export function dependencyFiles(paths: readonly string[]): string[] {
  return [
    ...new Set(
      paths.filter((path) => {
        const name = path.slice(path.lastIndexOf("/") + 1);
        return DEPENDENCY_FILES.includes(name) || /^requirements.*\.txt$/.test(name);
      }),
    ),
  ].toSorted();
}

/** Pure: the notice text of a run that changed dependency files. */
export function dependenciesChangedText(story: string, files: readonly string[]): string {
  return `${story} changed dependency files: ${files.join(", ")}. Review the added or changed packages before you merge.`;
}

/** Gate capabilities whose change the review is told about (0013). */
export const GATE_CAPABILITIES: readonly CapabilityName[] = ["test", "lint", "typecheck", "verify"];

function shownCapability(profile: RunProfile, name: CapabilityName): string {
  const capability = profile.capabilities[name];
  if (capability.status === "resolved") return shownSpec(capability.value);
  return capability.status;
}

function shownScript(value: string | undefined): string {
  return value === undefined ? "none" : JSON.stringify(value);
}

/**
 * Pure: the gate changes of a branch against the base (0013), one line each: the root
 * `package.json` gate scripts that differ, then the gate capabilities whose commands differ.
 */
export function gateChanges(input: {
  readonly baseScripts: Readonly<Record<string, string>>;
  readonly branchScripts: Readonly<Record<string, string>>;
  readonly base: RunProfile | null;
  readonly branch: RunProfile;
}): string[] {
  const lines: string[] = [];
  for (const name of GATE_CAPABILITIES) {
    const before = input.baseScripts[name];
    const after = input.branchScripts[name];
    if (before !== after)
      lines.push(`scripts.${name}: ${shownScript(before)} -> ${shownScript(after)}`);
  }
  if (input.base !== null) {
    for (const name of GATE_CAPABILITIES) {
      const before = shownCapability(input.base, name);
      const after = shownCapability(input.branch, name);
      if (before !== after) lines.push(`${name}: ${before} -> ${after}`);
    }
  }
  return lines;
}

// ---- the flow ------------------------------------------------------------------------------------

/** What run control decides after a turn. */
export type TurnDecision =
  | { readonly kind: "continue" }
  | {
      readonly kind: "park";
      readonly reason: ParkReason;
      readonly detail: string;
      /** A blocked report's park: the question it asks and the intent's detail (DIPO-566). */
      readonly question?: string;
      readonly intentDetail?: string;
    }
  /** One message to the live worker through the one feedback path (`feedback.ts`). */
  | { readonly kind: "feedback"; readonly source: FeedbackSource; readonly text: string }
  /** The run's active period ended at In Review; run control closes the worker's stdin. */
  | { readonly kind: "ended" };

/** What run control gives one turn. */
export interface TurnContext {
  readonly office: OfficeHandle;
  readonly run: StoredRun;
  readonly work: WorkRef;
  readonly report: WorkerReport | null;
  /**
   * The report's proposals whose Story line fails 0012 R05, which run control took out of
   * `report` (`splitProposals`); the report gate sends them back once or drops them.
   */
  readonly refusedProposals?: readonly RefusedProposal[];
  /**
   * The cap this turn crossed while it carried a done report (DIPO-205): its cap step is written
   * with the run's end.
   */
  readonly capped?: FiredCap | null;
  /** True while no other decision (a cap, a stop) ended the run. */
  readonly live: () => boolean;
  /** Claims the run's end before the commit steps; false when another decision came first. */
  readonly claimEnd: () => boolean;
  /** Runs `fn` in one transaction, appends its entries with their work views. */
  readonly write: (fn: () => readonly NewEntry[]) => void;
  /** Writes the worker's pending `work.output` before a state change. */
  readonly flushOutput: () => void;
}

/** The story facts the report gate reads on the office base (`baseStoryFacts`, DIPO-186). */
export interface ReportGateFacts {
  readonly fields: FieldBlock;
  readonly view: { readonly type?: string };
}

/** What run control asks at the end of a turn. */
export interface RunFinisher {
  afterTurn(ctx: TurnContext): Promise<TurnDecision>;
  /** Stores the run summary of a run that ended outside `afterTurn` (a park). */
  summarize(office: OfficeHandle, run: StoredRun, report: WorkerReport | null): Promise<void>;
}

export interface VerifyCommitDeps {
  readonly clock: Clock;
  readonly story: StoryGit;
  /** The office's stored run profile (the base profile), for the gate changes. */
  readonly profile: (office: OfficeHandle) => RunProfile | null;
  /**
   * The story PR (DIPO-144): called right after an In Review push that reached the remote, to open
   * or update the story's PR. It never throws; a failure is its own notice.
   */
  readonly storyPr?: {
    sync(office: OfficeId, runId: RunId): Promise<void>;
    /** The In Review push failed (DIPO-315): its review waits for the PR poll to push again. */
    pushHeld?(office: OfficeId, runId: RunId): void;
  };
  /**
   * The box runs' parts (DIPO-273): whether a run's developer works in a box, and its last part at
   * done (`BoxParts.finishLast`). Without them no run reaches In Review here.
   */
  readonly parts?: {
    isBoxRun(office: OfficeId, run: StoredRun): boolean;
    finishLast<T>(
      runId: string,
      message: string,
      finish: (last: LastPartAccess) => Promise<T>,
    ): Promise<LastPartFinish<T>>;
  };
  /**
   * Conflicts with the base before In Review (DIPO-149, `run/conflicts.ts`): in a box run's held
   * turn after the last part, the marker check of the recorded conflicted paths and the sync with
   * the base. Without it a box run goes to In Review at the last part's commit.
   */
  readonly conflicts?: {
    atDone(input: {
      readonly office: OfficeHandle;
      readonly run: StoredRun;
      readonly tip: string;
      readonly capped: boolean;
    }): Promise<DoneConflictDecision>;
    /** The paths the tip leaves unresolved (DIPO-566): none, some, or null when not judgeable. */
    unresolvedAt(
      office: OfficeHandle,
      run: StoredRun,
      tip: string,
    ): Promise<readonly string[] | null>;
  };
  /**
   * The story facts on the office base, for the report gate's test-plan check (DIPO-186). Without
   * it the test plan is not checked.
   */
  readonly storyFacts?: (office: OfficeId, run: StoredRun) => Promise<ReportGateFacts>;
  /**
   * The office's verify in the run's box at done (0002, DIPO-346), run in the held turn after the
   * last part. Without it a box run goes to In Review with CI as its only check.
   */
  readonly verify?: (office: OfficeHandle, run: StoredRun) => Promise<BoxVerifyResult>;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function scriptsOf(text: string | null): Record<string, string> {
  return text === null ? {} : { ...parseManifest(text)?.scripts };
}

export class VerifyCommit implements RunFinisher {
  readonly #deps: VerifyCommitDeps;

  constructor(deps: VerifyCommitDeps) {
    this.#deps = deps;
  }

  async afterTurn(ctx: TurnContext): Promise<TurnDecision> {
    const { run } = ctx;
    if (run.kind !== "story" || run.branch === null || run.story === null) {
      return { kind: "continue" };
    }
    if (ctx.report?.status === "blocked" && ctx.live()) return this.#blocked(ctx, ctx.report);
    if (ctx.report?.status !== "done" || !ctx.live()) return { kind: "continue" };
    if (this.#deps.parts?.isBoxRun(ctx.office.officeId, run) !== true) {
      return {
        kind: "park",
        reason: "worker-failed",
        detail: NO_BOX_AT_DONE,
      };
    }
    const report = ctx.report;
    // The report gate (DIPO-186): stored, then its test plan and decision notes.
    const gate = await this.#reportGate(ctx, report);
    if (gate !== null || !ctx.live()) return gate ?? { kind: "continue" };
    return this.#boxDone(ctx, report);
  }

  /**
   * A blocked report while a conflict hand-off is open (DIPO-566): in the run's held turn of parts,
   * after the parts the box holds are taken, the hand-off is judged on the branch tip (the check
   * of done), and the park is the blocked report's, or the conflict cap's.
   */
  async #blocked(ctx: TurnContext, report: WorkerReport): Promise<TurnDecision> {
    const { run, office } = ctx;
    const parts = this.#deps.parts;
    const conflicts = this.#deps.conflicts;
    const park = (unresolved: readonly string[] | null): TurnDecision => ({
      kind: "park",
      ...blockedParkOf(office, run.runId, report, this.#deps.clock.now(), unresolved),
    });
    if (
      parts === undefined ||
      conflicts === undefined ||
      parts.isBoxRun(office.officeId, run) !== true
    ) {
      return park(null);
    }
    const subject = report.commitSubject.trim() || report.summary.split("\n")[0] || "work so far";
    try {
      const done = await parts.finishLast(run.runId, subject, async (last) => {
        if (!ctx.live()) return null;
        const unresolved = await conflicts.unresolvedAt(office, run, last.tip);
        if (!ctx.claimEnd()) return null;
        return park(unresolved);
      });
      const taken = partPark(done.outcome);
      if (taken !== null) return { kind: "park", ...taken };
      return done.finished?.result ?? { kind: "continue" };
    } catch (error) {
      if (!ctx.live()) return { kind: "continue" };
      this.#deps.warn?.("judging the conflict hand-off on the branch tip failed", {
        run: run.runId,
        reason: messageOf(error),
      });
      return park(null);
    }
  }

  /**
   * The report gate of a done report (DIPO-186): stores its test-plan entries and deviations, then
   * checks its test plan and its decision notes. Null when the report goes on; else the one
   * feedback item, or the park of a capped turn.
   */
  async #reportGate(ctx: TurnContext, report: WorkerReport): Promise<TurnDecision | null> {
    const { run } = ctx;
    const office = ctx.office;
    const at = this.#deps.clock.now();
    office.immediate(() =>
      storeDoneReport(office, run.runId, {
        ...(report.testPlan === undefined ? {} : { testPlan: report.testPlan }),
        ...(report.deviations === undefined ? {} : { deviations: report.deviations }),
        criteria: report.criteria,
        at,
      }),
    );
    const items: string[] = [];
    const refused = ctx.refusedProposals ?? [];
    // A capped turn has no turn left for a Story line, whatever else it decides.
    if (refused.length > 0 && ctx.capped != null) this.#dropProposals(ctx, refused, "no-turn");

    // The test plan, read on the office base; a base that cannot be read leaves it unchecked.
    const facts = await this.#deps.storyFacts?.(office.officeId, run).catch((error: unknown) => {
      this.#deps.warn?.("the story's test plan could not be read; it is not checked", {
        run: run.runId,
        reason: messageOf(error),
      });
      return undefined;
    });
    const plan = facts?.fields.test_plan;
    const type = facts?.view.type;
    const gaps = testPlanGaps(plan, report.testPlan, type);
    if (gaps.length > 0) {
      const text = testPlanFeedback(gaps);
      if (ctx.capped != null) {
        // The done turn crossed a cap, so no turn is left for the feedback: only a top-up resumes.
        return { kind: "park", reason: "budget-exceeded", detail: text };
      }
      items.push(text);
    }

    // Decision notes: the checked ones are stored now, a miss is sent back once.
    const checked = await this.#checkNotes(office, run, report.decisionNotes ?? []);
    const misses =
      ctx.capped != null
        ? []
        : checked.misses.filter(
            (miss) => !sentBack(office, run.runId, "decision-note", noteSignature(miss.note)),
          );
    if (misses.length > 0) {
      items.push(
        decisionNoteFeedback(
          misses.map((miss) => ({
            file: miss.note.file,
            section: miss.note.section,
            miss: miss.miss,
          })),
        ),
      );
    }

    const lines = ctx.capped != null ? null : this.#proposalLines(ctx, refused, items);
    const sendLines = () => {
      if (lines !== null)
        recordSendBack(office, run.runId, "proposal", PROPOSAL_LINE_SIGNATURE, at);
    };
    if (items.length === 0) {
      if (lines === null) return null;
      // Only Story lines go back: no loop is written, so they never reach the loop cap.
      if (!ctx.live()) return { kind: "continue" };
      office.immediate(sendLines);
      return { kind: "feedback", source: REPORT_GATE_REFUSAL.source, text: lines };
    }
    return this.#refuse(ctx, lines === null ? items : [...items, lines], at, () => {
      for (const miss of misses) {
        recordSendBack(office, run.runId, "decision-note", noteSignature(miss.note), at);
      }
      sendLines();
    });
  }

  /**
   * The send-back of the refused proposals' Story lines, or null: once per run while a turn is
   * left. A line sent back before, or one whose refusal parks at the loop cap, is dropped instead.
   */
  #proposalLines(
    ctx: TurnContext,
    refused: readonly RefusedProposal[],
    items: readonly string[],
  ): string | null {
    if (refused.length === 0) return null;
    const { office, run } = ctx;
    if (items.length > 0 && loopsOf(office, run.runId) + 1 >= runCaps(office, run).loopCap) {
      this.#dropProposals(ctx, refused, "no-turn");
      return null;
    }
    if (sentBack(office, run.runId, "proposal", PROPOSAL_LINE_SIGNATURE)) {
      this.#dropProposals(ctx, refused, "still-fails");
      return null;
    }
    return proposalLineFeedback(
      refused.map(({ proposal, problems }) => ({ title: proposal.title, problems })),
    );
  }

  /** Drops refused proposals with one notice each; the report goes on without them. */
  #dropProposals(
    ctx: TurnContext,
    refused: readonly RefusedProposal[],
    why: ProposalDropWhy,
  ): void {
    const { run } = ctx;
    ctx.write(() =>
      droppedProposalNotices(
        { runId: run.runId, key: run.key, story: run.story ?? run.runId },
        refused,
        why,
      ),
    );
  }

  /**
   * A refusal of a valid done report (0002), by the report gate or by a red verify in the box
   * (`refusal`): one loop, the cap both share. The refusal that reaches the run's loop cap parks
   * `verify-failing` instead of another turn; below it the items go back as one message of the
   * refusal's source. `also` runs in the transaction that records the loop.
   */
  #refuse(
    ctx: TurnContext,
    items: readonly string[],
    at: number,
    also: () => void = () => undefined,
    refusal: Refusal = REPORT_GATE_REFUSAL,
  ): TurnDecision {
    const { office, run } = ctx;
    const cap = runCaps(office, run).loopCap;
    const loops = loopsOf(office, run.runId) + 1;
    office.immediate(() => {
      appendRunStep(office, run.runId, "loop", refusal.step, at);
      also();
    });
    if (loops >= cap) {
      return {
        kind: "park",
        reason: "verify-failing",
        detail: `${refusal.what} ${loops} time${loops === 1 ? "" : "s"} (the loop cap is ${cap}). ${items.join(" ")}`,
      };
    }
    if (!ctx.live()) return { kind: "continue" };
    return { kind: "feedback", source: refusal.source, text: items.join("\n\n") };
  }

  /**
   * The office's verify in the box at done (0002, DIPO-346): null when it is green or the office
   * names none; else what the turn decides: a red verify is one loop with its evidence (a park at
   * a capped turn, which has no turn left), a verify dipo could not run parks `worker-failed`. A
   * design or docs run skips it (DIPO-506).
   */
  async #verifyInBox(ctx: TurnContext): Promise<TurnDecision | null> {
    const verify = this.#deps.verify;
    if (verify === undefined) return null;
    const { run } = ctx;
    // A design or docs run changes no code, so the office's code check is skipped (DIPO-506, 0002).
    // Nothing is recorded: a green verify leaves no record either.
    const kind = run.roleFile?.kind;
    if (kind === "design" || kind === "docs") return null;
    const result = await verify(ctx.office, run).catch((error: unknown): BoxVerifyResult => ({
      kind: "failed",
      reason: `dipo could not run the verify in the box (${codeOf(error)})`,
    }));
    switch (result.kind) {
      case "none":
      case "green":
        return null;
      case "failed":
        return {
          kind: "park",
          reason: "worker-failed",
          detail: `${result.reason}; the story did not move to review.`,
        };
      default:
        break;
    }
    const exit =
      result.timedOutMinutes !== null
        ? `none: dipo stopped it at its ${result.timedOutMinutes}-minute deadline`
        : result.exitCode === null
          ? `none: it ended by ${result.signal ?? "a signal"}`
          : String(result.exitCode);
    // The tier's item budget and the budget line, as a CI item gets them (`StoryPrs`), less the
    // intro line before it.
    const budgets = runConfigOf(ctx.office, run).prompt.budgets.feedbackItem as Readonly<
      Record<string, number>
    >;
    const itemMax = (run.tier === null ? undefined : budgets[run.tier]) ?? budgets["M"] ?? 3_000;
    const item = verifyFeedback(
      { step: "verify", command: result.command, exitCode: exit, output: result.output },
      {
        root: BOX_WORKDIR,
        itemMax: itemMax - VERIFY_IN_BOX_INTRO.length - 2,
        logLines: FEEDBACK_LOG_LINES_DEFAULT,
        budget: runBudgetFacts(ctx.office, run, this.#deps.clock.now()),
      },
    ).text;
    const text = `${VERIFY_IN_BOX_INTRO}\n\n${item}`;
    if (ctx.capped != null) {
      // The done turn crossed a cap, so no turn is left for the feedback: only a top-up resumes.
      return { kind: "park", reason: "budget-exceeded", detail: text };
    }
    return this.#refuse(ctx, [text], this.#deps.clock.now(), undefined, VERIFY_REFUSAL);
  }

  /**
   * Checks each decision note against its file at the story branch (the start commit when the run
   * has no branch) and stores the notes that pass, with the story and the run (DIPO-186).
   */
  async #checkNotes(
    office: OfficeHandle,
    run: StoredRun,
    notes: readonly WorkerDecisionNote[],
  ): Promise<{ misses: { note: WorkerDecisionNote; miss: NoteMiss }[] }> {
    const misses: { note: WorkerDecisionNote; miss: NoteMiss }[] = [];
    if (notes.length === 0 || run.key === null) return { misses };
    const ref = run.branch !== null ? `refs/heads/${run.branch}` : run.startSha;
    const passed: WorkerDecisionNote[] = [];
    for (const note of notes) {
      const text =
        ref === null
          ? null
          : await this.#deps.story.showAt(office.officeId, ref, note.file).catch(() => null);
      const miss = noteMiss(note, text);
      if (miss === null) passed.push(note);
      else misses.push({ note, miss });
    }
    if (passed.length > 0) {
      const key = run.key;
      const at = this.#deps.clock.now();
      office.immediate(() =>
        storeDecisionNotes(office, { key, runId: run.runId, notes: passed, at }),
      );
    }
    return { misses };
  }

  /**
   * A box run at done (DIPO-273, DIPO-346; 0002, 0008). In one held turn of the run's parts
   * (`parts.finishLast`): the parts still queued and then what changed since are delivered as the
   * last part; the office's verify runs in the box (`#verifyInBox`), and a red one is the turn's
   * decision; then the branch's gate changes are recorded and the run's end is claimed while the
   * parts are still held. A hit, a refused part or a rejected push parks. The story moves to review
   * at the last part's commit, and the push starts the review and CI on it. A failure to take the last part is tried again every
   * `DOOR_POLL_MS` while the run goes on, for up to `PART_STUCK_MIN_MS` from the first failure
   * (DIPO-290); then it parks `worker-failed` with a fixed text and the error's code: its message may
   * quote the box's output. A part dipo refuses (`PART_REFUSED`) parks `part-refused` at once, and
   * a run that parked or stopped during the tries keeps that decision.
   */
  async #boxDone(ctx: TurnContext, report: WorkerReport): Promise<TurnDecision> {
    const { run } = ctx;
    const parts = this.#deps.parts as NonNullable<VerifyCommitDeps["parts"]>;
    // What `finish` threw is kept apart from a failure to take the last part.
    let thrown: { readonly error: unknown } | null = null;
    // What the conflict check decided instead of In Review (DIPO-149).
    const conflict: { decided: DoneConflictDecision | null } = { decided: null };
    // What the verify in the box decided instead of In Review (DIPO-346).
    const verified: { decided: TurnDecision | null } = { decided: null };
    let done: LastPartFinish<LastPartAccess | null>;
    const clock = this.#deps.clock;
    let firstFailure: number | null = null;
    for (;;) {
      try {
        done = await parts.finishLast(run.runId, report.commitSubject, async (last) => {
          try {
            if (!ctx.live()) return null;
            // The office's verify in the box, on exactly the last part (0002, DIPO-346).
            verified.decided = await this.#verifyInBox(ctx);
            if (verified.decided !== null || !ctx.live()) return null;
            await this.#boxGateChanges(ctx, this.#deps.profile(ctx.office));
            // Markers left from a catch-up, then the sync with the base (DIPO-149): a clean
            // merge moves the tip In Review is written at; anything else decides the turn.
            let tip = last.tip;
            const checked = await this.#deps.conflicts?.atDone({
              office: ctx.office,
              run,
              tip: last.tip,
              capped: ctx.capped != null,
            });
            if (checked !== undefined && checked.kind !== "go") {
              conflict.decided = checked;
              return null;
            }
            if (checked !== undefined) tip = checked.tip;
            // Claimed while the parts are still held, so a part the door queued meanwhile, or a
            // catch-up, finds the run not live and stays queued in the box.
            return ctx.claimEnd() ? { tip, branchTip: () => last.branchTip() } : null;
          } catch (error) {
            thrown = { error };
            return null;
          }
        });
        break;
      } catch (error) {
        if (error instanceof BoxError && error.code === PART_REFUSED) {
          // What dipo does not take is the same on every try: refused at once, as a part is.
          this.#deps.warn?.("the last part was refused", {
            run: run.runId,
            reason: messageOf(error),
          });
          const refused = partPark({
            kind: "refused",
            detail: refusedDetail("archive", PART_ARCHIVE_LIMITS.maxArchiveBytes),
          }) as NonNullable<ReturnType<typeof partPark>>;
          return { kind: "park", ...refused };
        }
        // The run parked or stopped meanwhile: that decision stands, and no part park is added.
        if (!ctx.live()) return { kind: "continue" };
        firstFailure ??= clock.now();
        if (clock.now() - firstFailure < PART_STUCK_MIN_MS) {
          // Tried again at the door's pace: a short failure never parks the story (DIPO-290).
          this.#deps.warn?.("the last part could not be delivered; trying again", {
            run: run.runId,
            reason: messageOf(error),
          });
          await new Promise<void>((resolve) => clock.setTimeout(resolve, DOOR_POLL_MS));
          continue;
        }
        this.#deps.warn?.("the last part could not be delivered", {
          run: run.runId,
          reason: messageOf(error),
        });
        const code = (error as { code?: unknown } | null)?.code;
        return {
          kind: "park",
          reason: "worker-failed",
          detail: `dipo could not take the last part out of the box (${typeof code === "string" ? code : "error"}); nothing of it was committed.`,
        };
      }
    }
    if (thrown !== null) throw (thrown as { readonly error: unknown }).error;
    const red = verified.decided as TurnDecision | null;
    if (red !== null) return red;
    const decided = conflict.decided as DoneConflictDecision | null;
    if (decided !== null) {
      switch (decided.kind) {
        case "feedback":
          return { kind: "feedback", source: "conflict", text: decided.text };
        case "markers":
          // Markers left are the report gate's (0002). A done turn that crossed a cap has no turn
          // left for the feedback, as for a test-plan miss: only a top-up resumes it.
          if (ctx.capped != null) {
            return {
              kind: "park",
              reason: "budget-exceeded",
              detail: decided.text,
            };
          }
          return this.#refuse(ctx, [decided.text], this.#deps.clock.now());
        case "park":
          return {
            kind: "park",
            reason: decided.reason,
            detail: decided.detail,
          };
        default:
          return { kind: "continue" };
      }
    }
    const park = partPark(done.outcome);
    if (park !== null) return { kind: "park", ...park };
    const last = done.finished?.result ?? null;
    if (last === null) return { kind: "continue" };

    let view: Awaited<ReturnType<StoryGit["story"]>>;
    try {
      view = await this.#deps.story.story(ctx.office.officeId, run.branch as string, run.story!);
    } catch (error) {
      if (isTaskFieldError(error)) return scopePark(error.message);
      throw error;
    }
    // A second layer: the branch must still be at the last part's commit. Run control sends no
    // feedback once the end is claimed, so a moved tip parks; nothing moves it in the held turn.
    const now = await last.branchTip().catch(() => null);
    if (now !== last.tip) {
      return {
        kind: "park",
        reason: "worker-failed",
        detail: BOX_TIP_MOVED,
      };
    }
    return this.#commit(ctx, {
      report,
      view,
      loop: loopsOf(ctx.office, run.runId),
    });
  }

  /**
   * The gate changes of a box run (0013), recorded on the run: the root `package.json`
   * gate scripts of the delivered branch tip against the base, read from git's objects. A changed
   * script shows at review.
   */
  async #boxGateChanges(ctx: TurnContext, base: RunProfile | null): Promise<void> {
    const { run } = ctx;
    if (base === null || run.branch === null) return;
    const officeId = ctx.office.officeId;
    const baseSha = findClaim(ctx.office, run.runId)?.baseSha ?? run.startSha;
    const show = (sha: string) =>
      this.#deps.story.showAt(officeId, sha, "package.json").catch(() => null);
    const baseScripts = baseSha === null ? {} : scriptsOf(await show(baseSha));
    const branchScripts = scriptsOf(await show(`refs/heads/${run.branch}`));
    const changes = gateChanges({ baseScripts, branchScripts, base, branch: base });
    ctx.office.immediate(() => recordGateChanges(ctx.office, run.runId, changes));
  }

  async summarize(
    office: OfficeHandle,
    run: StoredRun,
    report: WorkerReport | null,
  ): Promise<void> {
    const diffstat = await this.#diffstat(office.officeId, run);
    office.immediate(() =>
      storeRunSummary(office, run.runId, { report, diffstat, at: this.#deps.clock.now() }),
    );
    // The decision notes of the report that ended the run: those that check out are kept for the
    // maintainer; no turn is left to send a miss back (DIPO-186).
    const notes = report?.decisionNotes ?? [];
    if (notes.length > 0) {
      const { misses } = await this.#checkNotes(office, run, notes);
      if (misses.length > 0) {
        this.#deps.warn?.("decision notes that do not check out were left out", {
          run: run.runId,
          notes: misses.length,
        });
      }
    }
  }

  async #diffstat(office: OfficeId, run: StoredRun): Promise<string> {
    if (run.branch === null || run.startSha === null) return "";
    try {
      // The run's changes are its part commits on the branch.
      return await this.#deps.story.diffstat(office, run.branch, run.startSha);
    } catch (error) {
      this.#deps.warn?.("the run diffstat could not be read", {
        run: run.runId,
        reason: messageOf(error),
      });
      return "";
    }
  }

  /** The steps at In Review once the last part is in; the run's end is claimed. */
  async #commit(
    ctx: TurnContext,
    input: {
      readonly report: WorkerReport;
      readonly view: { taskFile: string; title: string; criteria: readonly number[] };
      readonly loop: number;
    },
  ): Promise<TurnDecision> {
    const { run } = ctx;
    const officeId = ctx.office.officeId;
    const branch = run.branch as string;
    const story = run.story as string;
    const git = this.#deps.story;
    try {
      const known = new Set(input.view.criteria);
      // A ci criterion is ticked at the close-out, once CI on the story PR has passed (0002).
      const met = [
        ...new Set(
          input.report.criteria.filter((c) => c.status === "met" && known.has(c.n)).map((c) => c.n),
        ),
      ].toSorted((a, b) => a - b);
      await git.markInReview(officeId, {
        branch,
        story,
        taskFile: input.view.taskFile,
        criteria: met,
      });
    } catch (error) {
      if (isTaskFieldError(error)) return scopePark(error.message);
      return {
        kind: "park",
        reason: "worker-failed",
        detail: `dipo could not commit the verified work: ${messageOf(error)}`,
      };
    }
    const push = await git
      .push(officeId, run.branch as string)
      .catch((error: unknown) => ({ pushed: false, rejected: false, error: messageOf(error) }));
    if (push.rejected) {
      return {
        kind: "park",
        reason: "conflict",
        detail: `${push.error ?? "the push was rejected"}; the remote branch has commits the story branch lacks`,
      };
    }
    // The dependency files the run committed (DIPO-84), from its parts on the branch.
    const committed =
      run.startSha === null
        ? []
        : await git.changedFiles(officeId, run.branch as string, run.startSha).catch(() => []);
    const diffstat = await this.#diffstat(officeId, run);
    ctx.flushOutput();
    ctx.write(() => {
      const office = ctx.office;
      const at = this.#deps.clock.now();
      storeRunSummary(office, run.runId, { report: input.report, diffstat, at });
      // The files the story changed, for the rework share of retro (DIPO-453).
      recordStoryFiles(office, run.key as StoryKey, committed);
      // The In Review push on the remote, at the run's end, or no remote to push to (DIPO-315): the
      // review starts only then, and the PR poll pushes again a run without either.
      recordBranchPush(office, run.branch as string, push, at);
      // A done turn that crossed a cap: its cap step is written with the run's end (DIPO-222).
      if (ctx.capped != null) {
        appendRunStep(office, run.runId, "cap", `${ctx.capped.cap}: ${ctx.capped.detail}`, at);
      }
      // The run stays open at In Review, in phase review until its review (0020).
      const phase = stopAtInReview(office, run.runId, at);
      const key = run.key as StoryKey;
      const current = storyView(office, key);
      const view = deriveStoryView({
        key,
        story: current?.story ?? StoryId.parse(story),
        title: current?.title ?? input.view.title,
        lifecycle: "In Review",
        ...(current?.tier === undefined ? {} : { tier: current.tier }),
        ...(current?.pr === undefined ? {} : { pr: current.pr }),
      });
      const entries: NewEntry[] = [
        ...phase,
        {
          type: "story.state",
          key,
          run: run.runId,
          delta: { story, key, from: "In Progress", to: "In Review", view },
        },
      ];
      // Dependency files the run committed (DIPO-84), from the committed paths; no model involved.
      const dependencies = dependencyFiles(committed);
      if (dependencies.length > 0) {
        entries.push({
          type: "engine.notice",
          key,
          run: run.runId,
          delta: {
            level: "warn",
            code: VERIFY_NOTICES.dependenciesChanged,
            text: dependenciesChangedText(story, dependencies),
          },
        });
      }
      if (push.error !== null) {
        entries.push({
          type: "engine.notice",
          key,
          run: run.runId,
          delta: {
            level: "warn",
            code: VERIFY_NOTICES.pushFailed,
            text: `${story} is In Review, but ${push.error}; the branch is on this machine only until a later push succeeds.`,
          },
        });
      }
      return entries;
    });
    // 6. The story PR: opened, or updated when an earlier push already opened it (0002).
    if (push.pushed) await this.#deps.storyPr?.sync(officeId, run.runId);
    else if (push.error !== null) this.#deps.storyPr?.pushHeld?.(officeId, run.runId);
    return { kind: "ended" };
  }
}

/** True when the story's task file was refused for fields dipo does not know (0008). */
function isTaskFieldError(error: unknown): error is GitError {
  return error instanceof GitError && error.code === TASK_FIELD_ERROR;
}

function scopePark(detail: string): TurnDecision {
  return { kind: "park", reason: "scope-violation", detail };
}

/** Loops started so far in the run (0-based index of the current verify pass). */
function loopsOf(office: OfficeHandle, runId: RunId): number {
  return (
    office.get<{ n: number }>(
      `select count(*) as n from run_steps where office_id = $office_id and run_id = $run
        and kind = 'loop'`,
      { run: runId },
    )?.n ?? 0
  );
}

/** The value of the `loop` step a report gate refusal writes (0002). */
export const REPORT_GATE_LOOP = "report-gate";

export { VERIFY_LOOP };

/** What one refusal of a done report writes and sends (`#refuse`, 0002). */
interface Refusal {
  /** The value of its `loop` step. */
  readonly step: string;
  /** What refused, at the start of the park detail at the loop cap. */
  readonly what: string;
  /** The source of its feedback message. */
  readonly source: FeedbackSource;
}

/** A report gate refusal. */
const REPORT_GATE_REFUSAL: Refusal = {
  step: REPORT_GATE_LOOP,
  what: "the report gate refused the done report",
  source: "report-gate",
};

/** A red verify in the box (DIPO-346). */
const VERIFY_REFUSAL: Refusal = {
  step: VERIFY_LOOP,
  what: "dipo's verify in the box was red",
  source: "verify",
};

/** The line before a red verify's evidence. */
export const VERIFY_IN_BOX_INTRO =
  "dipo ran the project's verify in your box after your done report, and it failed. Fix what it shows, then report done again.";

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "error";
}
