// Fix rounds (0002, 0008): the feedback on a pushed head goes back to the same worker in one round.
//
// - Sources. A blocked review verdict (its unmet criteria and blocking findings), the red required
//   checks of the pushed head (`StoryPrs.ciState`, DIPO-147; CI is the final gate of a box run,
//   0002) and a maintainer reject (`reject`, fed by `gate.reject`). A conflict hand-off of a run In
//   Review (`conflict`, the entry for the auto-merge's conflict hand-off, `merge/stories.ts`) is
//   sent at once like a reject, and so is a failed test's note (`testFail`, DIPO-309), keyed on the
//   test id. Advisory findings never start a round on their own; a round that starts for another
//   reason lists them as optional.
// - Timing. `consider` runs when a run is past its review (a reviewer session's exit after
//   its verdict, or a head that took its tree's verdict without a round), when the CI of a head
//   stops being pending (`onCiFinal`), and at the daemon's recovery step (`recover`). It waits
//   until the head's verdict is in (a run with the review loop's caps is past phase `review`) and its
//   checks are final, past the wait cap, or known to be none (a box run's head with no CI, or an
//   office whose story PRs are off), so one round carries all feedback for that head. A verdict on
//   another commit than the CI's head holds only when that head has the verdict's code tree;
//   otherwise the round waits for the CI of the verdict's head. A reject is sent at once.
// - Queue. One round per head: in one serialized step of the office (`Places.serialized`, so it
//   cannot race a pickup's place check), one transaction reopens the run for its fix round
//   (`reopen`, phase `build`, waiting for the worker place), holds the round's one message on the
//   one feedback path (`sendFeedback`, source the round's first item's, keyed on the head) with
//   its `feedback_items` rows, send-once per head (`planFeedback`), and raises `same-failure`
//   when a CI or verify signature is sent twice in a row. The rows and the message are written
//   before the places' shared pre-start cap check (DIPO-205), so a round that check parks keeps
//   its feedback, held, for the resume's session.
// - Start (`START_KINDS.fix`, the worker place). The story's status goes back to In Progress on
//   its branch (`<ID>: status In Progress`, lane a, through the park lift's single write path),
//   then the developer's next session starts, with a base that moved merged first (DIPO-464): a box run's developer gets a new session in its box
//   with a handoff (0008). That session carries every held message, the round's findings first and
//   a resume note after them, and marks them and their items delivered in the transaction that
//   records the new agent (`RunResumer`); a session that did not start parks the story as any
//   next session does, and the feedback stays held. A round that cannot start and will not on its
//   own (no feedback held behind the wait, no developer session to continue, a status commit that
//   failed `FIX_LIFT_TRIES` times in a row) parks the story `worker-failed` instead of holding the
//   worker place.
//   The places run this starter outside their serialized queue: its lift, its parks and the base
//   catch-up's status restore are guarded writes that wait in the auto-merge queue (DIPO-606).
// - Recovery (`recover`, the daemon's recovery step): every run open at In Review with its verdict
//   in and a live claim gets `consider`.
// - A held round. A run that waits In Review while a round's message is still held for it (queued,
//   never delivered: the run was ended before its session started, then opened at In Review again
//   by reconcile, DIPO-607) waits for the worker place again for that round (`reopen`, phase
//   `build`), unless its story is Done on the base or its PR merged. No new message is written:
//   the fix starter's session delivers the held one. The held round's head is not compared with
//   the PR's head: a held message reaches no session but through a round, and the worker's next
//   session needs it whatever came after it on the branch. `consider` checks this first, so recovery
//   and every later trigger find it; once the run waits, it no longer waits In Review.
// - A recorded conflict (DIPO-607, DIPO-608). A run In Review whose latest conflicted merge dipo
//   recorded is its branch head, with no round queued for that commit (`unhandedConflict`: a
//   hand-off a stop or a hang cut short, whether or not GitHub shows the PR as conflicting), gets
//   its conflict round, the item built again from git (`recordedConflict`): at the recovery step,
//   in `consider` (so a red head that is that merge never waits for the checks of the reviewed
//   commit) and from the auto-merge round (`StoryMerges`). A merge whose hand-off ran or runs in
//   this daemon (`handedOff`, also one at a story In Review) is left to it.

import {
  type Clock,
  type OfficeId,
  RoleId,
  type RunId,
  StoryId,
  type StoryKey,
  type WorkRef,
} from "@dipsaus-orchestrator/contract";

import { appendEntries, type NewEntry } from "../changelog/log";
import type { OfficeConfig } from "../config";
import type { OfficeHandle } from "../db/office";
import {
  advisoryLines,
  capFeedbackText,
  type FixItem,
  fixRoundMessage,
  rejectFeedbackItem,
  reviewFeedbackItems,
  testFeedbackItem,
  testSignature,
} from "../prompts/feedback";
import type { StoredReviewVerdict } from "../review/store";
import { reviewVerdictForTree } from "../review/store";
import type { CiHeadState } from "../story-pr/prs";
import { deriveStoryView, lifecycleOf, storyView } from "../views/story";
import { withWorkViews, workRefOf } from "../views/work";
import { findClaim } from "../worktree/records";

import { REVIEWER_ROLE } from "../records/caps";
import { catchUpsOf, type StoredCatchUp } from "./conflicts";
import type { RunEnding } from "./control-types";
import type { DecidingGuard } from "../records/deciding";
import { feedbackIntents, type FeedbackSource, heldFeedback, sendFeedback } from "./feedback";
import { nextFixRound, planFeedback, sameFailureAgain, storeFeedbackItems } from "./feedback-items";
import { resolveIntent, runIntents } from "../records/intents";
import type { RunView } from "./outcome-types";
import { type BranchUnpark, type UnparkWriter } from "./park";
import { heldByPark, type ParkStore } from "../records/park-state";
import { findStoryPr, recordBranchPush } from "../records/story-prs";
import type { Places, PlaceStart } from "../run-state/places";
import { findRun, openAtInReview, RUN_PHASE_SQL, type StoredRun } from "../records/run-records";
import type { RunStoryFacts } from "./resume";
import { reopen, reviewedInReview } from "../run-state/rounds";
import { raiseSignal } from "../records/signals";

/** The sources a fix round's message can have: the source of its first item (0002). */
const ROUND_SOURCES: ReadonlySet<string> = new Set<FeedbackSource>([
  "review",
  "ci",
  "reject",
  "conflict",
  "test",
]);

/** The key prefix of a failed test's note held while the run does not wait in review (DIPO-309). */
export const HELD_TEST_KEY = "test:";

/**
 * The key prefix of the message of a merge of the base before a session (DIPO-464,
 * `BaseCatchUps`): a `conflict` message that is no fix round of its own.
 */
export const CATCH_UP_KEY = "catch-up:";

/**
 * Holds a failed test's note on the run (DIPO-309): one held message on the one feedback path,
 * keyed `test:<test id>`, for the run's next developer session and its next round. Inside the
 * caller's transaction (`test.record` holds it in the transaction that records the fail), so the
 * note is never lost between the record and the round.
 */
export function holdTestNote(
  office: OfficeHandle,
  runId: RunId,
  test: { readonly testId: string; readonly head: string; readonly note: string },
  at: number,
): void {
  const item = testFeedbackItem(test);
  sendFeedback(office, runId, { source: "test", key: item.signature, text: item.text }, { at });
}

/**
 * The failed tests' notes held on the run, not yet folded into a round or delivered with a session
 * (DIPO-309): each as its round item, with its intent.
 */
export function heldTestNotes(
  office: OfficeHandle,
  runId: RunId,
): { readonly intentId: number; readonly item: FixItem }[] {
  return feedbackIntents(office, runId, "test")
    .filter((note) => note.via === "next" && note.state === "pending")
    .filter((note) => note.key.startsWith(HELD_TEST_KEY))
    .map((note) => ({
      intentId: note.intentId,
      item: { source: "test", signature: note.key, text: note.text },
    }));
}

/** `engine.notice` codes of the fix rounds. */
export const FIX_NOTICES = {
  /** A fix round was queued for the worker place. */
  queued: "fix.queued",
  /** A fix round whose message stayed held waits for the worker place again (DIPO-607). */
  restarted: "fix.restarted",
} as const;

/** The daemon's recovery step that recovers the fix rounds (`FixRounds.recover`). */
export const FIX_ROUNDS_RECOVERY_STEP = "fix-rounds-recover";

/** How many times in a row the status commit of a fix round may fail before the story parks. */
export const FIX_LIFT_TRIES = 3;

/** Starts the next developer session of a run (`SessionStarts.next`). */
export interface FixSessions {
  next(
    office: OfficeHandle,
    run: StoredRun,
    view: RunView,
    request: { readonly why: string; readonly catchUp?: boolean },
  ): Promise<boolean>;
}

export interface FixRoundsDeps {
  /** The story store: the park a pending planning change writes (`plannedPark`, 0010). */
  readonly stories: ParkStore;
  readonly clock: Clock;
  readonly offices: {
    get(office: OfficeId): OfficeHandle | undefined;
    config(office: OfficeId): OfficeConfig | undefined;
  };
  /** The story facts of a run, read on the office base (`baseStoryFacts`). */
  readonly story: (office: OfficeId, run: StoredRun) => Promise<RunStoryFacts>;
  /**
   * Where the CI of a run's pushed head stands (`StoryPrs.ciState`); without it no CI is waited
   * for. Null before the PR poll watched a head of the run.
   */
  readonly ci?: (office: OfficeId, runId: RunId) => CiHeadState | null;
  /** The run's next developer session (worker outcomes' `SessionStarts`). */
  readonly sessions: FixSessions;
  /** The view of a run that is not tracked (`OutcomeSupport.viewOf`); null without caps. */
  readonly view: (office: OfficeId, handle: OfficeHandle, run: StoredRun) => RunView | null;
  /** Sets the story's status on its branch (the park lift, DIPO-75); without it none is committed. */
  readonly unpark?: UnparkWriter;
  /** The office's places; read when needed, since they are built after this. */
  readonly places: () => Places | undefined;
  /**
   * Parks a run whose fix round cannot start and will not on its own (`RunControl.park`); without
   * it such a round only warns.
   */
  readonly park?: (
    office: OfficeHandle,
    run: StoredRun,
    work: WorkRef | undefined,
    ending: RunEnding,
  ) => Promise<unknown>;
  /**
   * The code tree key of `head` (0010; `ReviewGit.codeTreeKey`): a verdict on another commit holds
   * for a head with the same tree. Without it a verdict holds only for its own commit.
   */
  readonly treeKey?: (
    office: OfficeId,
    run: StoredRun,
    taskFile: string,
    head: string,
  ) => Promise<string>;
  /** The deciding guard of worker outcomes, so a restart step leaves a starting round alone. */
  readonly guard?: DecidingGuard;
  /** Reads the story again at its branch tip after the status commit. */
  readonly refreshStory?: (office: OfficeId, key: StoryKey) => Promise<unknown>;
  /**
   * The conflict item of a recorded conflicted merge (DIPO-608), built again from git; null when
   * the merge is no longer the branch head or git cannot tell. Without it no recorded conflict is
   * handed over here.
   */
  readonly recordedConflict?: (
    office: OfficeId,
    run: StoredRun,
    merged: StoredCatchUp,
  ) => Promise<FixItem | null>;
  readonly onChanged?: (office: OfficeId) => void;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The run's newest review verdict, or null. */
export function lastReviewVerdict(office: OfficeHandle, runId: RunId): StoredReviewVerdict | null {
  const row = office.get<{ code_tree_key: string }>(
    `select code_tree_key from review_verdicts where office_id = $office_id and run_id = $run
      order by decided_at desc, rowid desc limit 1`,
    { run: runId },
  );
  return row === null ? null : reviewVerdictForTree(office, runId, row.code_tree_key);
}

/** The fix rounds' messages of the run, oldest first: each keyed on the head it answers. */
function roundMessages(office: OfficeHandle, runId: RunId) {
  return feedbackIntents(office, runId).filter((item) => ROUND_SOURCES.has(item.source));
}

/**
 * The head of the run's newest fix round whose message is still held for its next session (not a
 * held test note or a catch-up's message), or null.
 */
function heldRoundHead(office: OfficeHandle, runId: RunId): string | null {
  return (
    roundMessages(office, runId)
      .filter((item) => item.via === "next" && item.state === "pending")
      .filter((item) => !item.key.startsWith(HELD_TEST_KEY))
      .filter((item) => !item.key.startsWith(CATCH_UP_KEY))
      .at(-1)?.key ?? null
  );
}

/** True when a fix round was queued for `head` already: one round per head (0002). */
export function fixRoundQueued(office: OfficeHandle, runId: RunId, head: string): boolean {
  return roundMessages(office, runId).some((item) => item.key === head);
}

/**
 * The run's newest conflicted merge of the base dipo recorded, when no fix round was queued for its
 * commit (DIPO-608): the hand-off a hang cut short. Null when there is none; the caller checks the
 * merge is still the branch head.
 */
export function unhandedConflict(office: OfficeHandle, runId: RunId): StoredCatchUp | null {
  const row = catchUpsOf(office, runId)
    .filter((entry) => entry.kind === "merged" && entry.conflicts.length > 0)
    .at(-1);
  if (row === undefined || row.commit === null) return null;
  return fixRoundQueued(office, runId, row.commit) ? null : row;
}

export class FixRounds {
  readonly #deps: FixRoundsDeps;
  /** Runs whose round is being decided now. */
  readonly #deciding = new Set<string>();
  /** How many times in a row each run's status commit failed. */
  readonly #liftFailures = new Map<string, number>();
  /** The drains a queued round started, until they finished. */
  readonly #inflight = new Set<Promise<unknown>>();
  /**
   * The conflict merges handed to `conflict` in this daemon, as `<run>:<merge commit>`, marked
   * whether or not a round was queued: a head is handed off once per daemon, so a refused hand-off
   * is not retried by every auto-merge tick (each retry would push and notify again); a restart
   * tries it once more.
   */
  readonly #handedOff = new Set<string>();
  /** How many merges of the base and hand-offs at In Review run now per run (`handingOff`). */
  readonly #handingOff = new Map<string, number>();

  constructor(deps: FixRoundsDeps) {
    this.#deps = deps;
  }

  /** Resolves once every drain a queued round started has finished. */
  async idle(): Promise<void> {
    while (this.#inflight.size > 0) await Promise.allSettled(this.#inflight);
  }

  /**
   * Queues the fix round of the run's pushed head once its verdict and checks are in (see the file
   * comment); true when a round was queued. `exited` is the agent whose exit is being decided now,
   * which is not waited for.
   */
  async consider(
    officeId: OfficeId,
    runId: RunId,
    options: { readonly exited?: string } = {},
  ): Promise<boolean> {
    if (this.#deciding.has(runId)) return false;
    this.#deciding.add(runId);
    try {
      return await this.#consider(officeId, runId, options.exited);
    } catch (error) {
      this.#deps.warn?.("deciding a fix round failed; the story stays In Review", {
        run: runId,
        reason: messageOf(error),
      });
      return false;
    } finally {
      this.#deciding.delete(runId);
    }
  }

  async #consider(officeId: OfficeId, runId: RunId, exited: string | undefined): Promise<boolean> {
    const office = this.#deps.offices.get(officeId);
    const config = this.#deps.offices.config(officeId);
    if (office === undefined || config === undefined) return false;
    const run = findRun(office, runId);
    if (run === null || !this.#waitsInReview(office, run, exited)) return false;
    if (heldRoundHead(office, runId) !== null) return await this.#requeueHeld(office, run);
    // The branch head is dipo's own conflict merge whose round never queued: that round, whatever
    // the verdict and the checks of an older commit say (DIPO-608).
    if (await this.#handRecordedConflict(officeId, office, run)) return true;
    const reviewed = run.reviewRoundCap != null;
    // The head's verdict is in: the review period ended with it.
    if (reviewed && !reviewedInReview(office, run)) return false;
    const ci = this.#ciOf(officeId, run);
    // A failing head is not final yet: the round waits for every failure of it (DIPO-382).
    if (ci.kind === "pending" || ci.kind === "failing") return false;
    const verdict = reviewed ? lastReviewVerdict(office, runId) : null;
    const head = ci.head ?? verdict?.commit ?? null;
    if (head === null) return false;
    let facts: RunStoryFacts | null = null;
    try {
      facts = await this.#deps.story(officeId, run);
    } catch (error) {
      this.#deps.warn?.("reading a story before its fix round failed", {
        run: runId,
        reason: messageOf(error),
      });
    }
    // A story Done on the base gets no round; reconcile releases its claim.
    if (facts !== null && lifecycleOf("task", facts.view.status) === "Done") return false;
    // The verdict and the checks must be of one head: a verdict on another commit holds for the
    // CI's head only when that head has the verdict's code tree. Otherwise the round
    // waits for the CI of the verdict's head, which tells again once it is final.
    if (verdict !== null && ci.head !== null && verdict.commit !== ci.head) {
      if (!(await this.#sameTree(officeId, run, facts, verdict, ci.head))) return false;
    }
    const itemMax = itemMaxOf(config, run.tier);
    // A blocked verdict the maintainer overrode (0002) sends nothing back.
    const review =
      verdict?.verdict === "blocked" && verdict.override === null
        ? reviewFeedbackItems(
            verdict,
            (n) => facts?.view.acceptanceCriteria.find((criterion) => criterion.index === n)?.text,
            itemMax,
          )
        : [];
    const red: FixItem[] =
      ci.kind === "red"
        ? ci.items.map((item) => ({ source: "ci", signature: item.signature, text: item.text }))
        : [];
    // A failed test's note held while the run did not wait in review goes in this round (DIPO-309).
    const held = heldTestNotes(office, runId);
    return await this.#queue(office, run, {
      head,
      items: [...review, ...red, ...held.map((note) => note.item)],
      advisories: verdict === null ? [] : advisoryLines(verdict.findings),
      ...(held.length === 0 ? {} : { atOnce: true, folds: held.map((note) => note.intentId) }),
    });
  }

  /**
   * A maintainer reject (0002): its note, verbatim and keyed on the gate id, goes
   * to the worker at once, through the same send path as review and CI items. The entry for
   * `gate.reject`. True when a round was queued.
   */
  async reject(
    officeId: OfficeId,
    runId: RunId,
    reject: { readonly gateId: string; readonly note: string },
  ): Promise<boolean> {
    const office = this.#deps.offices.get(officeId);
    if (office === undefined) return false;
    const run = findRun(office, runId);
    if (run === null || !this.#waitsInReview(office, run, undefined)) return false;
    const head =
      office.get<{ head_sha: string }>(
        "select head_sha from story_prs where office_id = $office_id and run_id = $run",
        { run: runId },
      )?.head_sha ??
      lastReviewVerdict(office, runId)?.commit ??
      null;
    if (head === null) return false;
    return await this.#queue(office, run, {
      head,
      items: [rejectFeedbackItem(reject)],
      advisories: [],
      atOnce: true,
    });
  }

  /**
   * A failed test (DIPO-309, 0002): the maintainer's note, keyed on the test id, goes to the same
   * worker through the one feedback path, with no cap, and is never dropped. A run that waits in
   * review gets it at once as a round, like a reject. Otherwise (a reviewer session or a fix round
   * runs) it is held on the run (`HELD_TEST_KEY`): the run's next developer session carries it with
   * every held message, and the next round once the run waits in review again takes it in
   * (`#consider`). `queued` when a round was queued, `held` when it waits, null when the office or
   * the run is unknown.
   */
  async testFail(
    officeId: OfficeId,
    runId: RunId,
    test: { readonly testId: string; readonly head: string; readonly note: string },
  ): Promise<"queued" | "held" | null> {
    const office = this.#deps.offices.get(officeId);
    if (office === undefined) return null;
    const run = findRun(office, runId);
    if (run === null) return null;
    // Held first, so the note waits on the run whatever happens next; once only.
    const signature = testSignature(test.testId);
    const known =
      feedbackIntents(office, runId, "test").some((note) => note.key === signature) ||
      office.get(
        `select 1 as found from feedback_items where office_id = $office_id and run_id = $run
          and signature = $signature limit 1`,
        { run: runId, signature },
      ) !== null;
    if (!known) {
      this.#write(office, () => {
        holdTestNote(office, runId, test, this.#deps.clock.now());
        return [];
      });
    }
    if (!this.#waitsInReview(office, run, undefined)) return "held";
    const held = heldTestNotes(office, runId);
    const queued = await this.#queue(office, run, {
      head: test.head,
      items: held.map((note) => note.item),
      advisories: [],
      atOnce: true,
      folds: held.map((note) => note.intentId),
    });
    return queued ? "queued" : "held";
  }

  /**
   * True when the conflict merge `head` of the run was handed to `conflict` in this daemon, or a
   * merge of the base and its hand-off run for the run now (`handingOff`): the one marker the
   * auto-merge's lost hand-off check reads (DIPO-607), so no hand-off is made twice.
   */
  handedOff(runId: RunId, head: string): boolean {
    return (this.#handingOff.get(runId) ?? 0) > 0 || this.#handedOff.has(`${runId}:${head}`);
  }

  /**
   * Runs `work`, a merge of the base and its conflict hand-off for the run (`BaseCatchUps` at a
   * story In Review), with the run marked as handing off until it settled (`handedOff`).
   */
  async handingOff<T>(runId: RunId, work: () => Promise<T>): Promise<T> {
    this.#handingOff.set(runId, (this.#handingOff.get(runId) ?? 0) + 1);
    try {
      return await work();
    } finally {
      const left = (this.#handingOff.get(runId) ?? 1) - 1;
      if (left > 0) this.#handingOff.set(runId, left);
      else this.#handingOff.delete(runId);
    }
  }

  /**
   * A conflict hand-off of a run waiting In Review (0002, DIPO-149): the one
   * conflict item of a merge dipo made into the branch, sent at once like a reject, through the
   * same send path (once per head and signature). The entry for the auto-merge's conflict hand-off;
   * a box run's sync before In Review hands its conflict over in the live session instead. True
   * when a round was queued.
   */
  async conflict(
    officeId: OfficeId,
    runId: RunId,
    input: { readonly head: string; readonly item: FixItem },
  ): Promise<boolean> {
    // Marked before anything is awaited, so a round that runs meanwhile sees it (`handedOff`).
    this.#handedOff.add(`${runId}:${input.head}`);
    const office = this.#deps.offices.get(officeId);
    if (office === undefined) return false;
    const run = findRun(office, runId);
    if (run === null || !this.#waitsInReview(office, run, undefined)) return false;
    return await this.#queue(office, run, {
      head: input.head,
      items: [input.item],
      advisories: [],
      atOnce: true,
    });
  }

  /**
   * The fix starter (`START_KINDS.fix`): the run's pending fix round sets the story In Progress on
   * its branch and starts the developer's next session with the round's one message. True when
   * the session started.
   */
  async start(officeId: OfficeId, run: StoredRun, _start: PlaceStart): Promise<boolean> {
    const office = this.#deps.offices.get(officeId);
    if (office === undefined || run.story === null || run.key === null) return false;
    if (run.branch === null) return false;
    // Transient: an exit or resume of the run is being decided; the next drain tries again.
    if (this.#deps.guard?.busy(run.runId) === true) return false;
    // The round's message waits held on the one feedback path, with whatever else waits.
    const head = heldRoundHead(office, run.runId) ?? undefined;
    if (head === undefined || heldFeedback(office, run.runId).ids.length === 0) {
      return await this.#strand(
        office,
        run,
        "the run waited for a fix round, but dipo holds no undelivered feedback for it",
      );
    }
    let lifted: BranchUnpark | null = null;
    if (this.#deps.unpark !== undefined) {
      try {
        lifted = await this.#deps.unpark.lift(officeId, {
          story: run.story,
          branch: run.branch,
          to: "In Progress",
        });
        this.#liftFailures.delete(run.runId);
      } catch (error) {
        const failures = (this.#liftFailures.get(run.runId) ?? 0) + 1;
        if (failures >= FIX_LIFT_TRIES) {
          this.#liftFailures.delete(run.runId);
          return await this.#strand(
            office,
            run,
            `setting the story In Progress before its fix round failed ${failures} times in a row: ${messageOf(error)}`,
          );
        }
        // The round waits again; the next drain tries the status commit again.
        this.#liftFailures.set(run.runId, failures);
        this.#deps.warn?.("setting the story In Progress before its fix round failed", {
          run: run.runId,
          reason: messageOf(error),
        });
        return false;
      }
    }
    this.#write(office, () => {
      // The status commit's push, on the claim like every story-branch push (DIPO-315).
      if (lifted !== null && run.branch !== null) {
        const push = { pushed: lifted.pushed, error: lifted.pushError };
        recordBranchPush(office, run.branch, push, this.#deps.clock.now());
      }
      return inProgressEntries(office, run);
    });
    await this.#deps.refreshStory?.(officeId, run.key).catch((error: unknown) => {
      this.#deps.warn?.("reading the story again before its fix round failed", {
        run: run.runId,
        reason: messageOf(error),
      });
    });
    const fresh = findRun(office, run.runId) ?? run;
    const view = this.#developerView(officeId, office, fresh);
    if (view === null) {
      return await this.#strand(
        office,
        run,
        "the fix round found no developer session of the run to continue",
      );
    }
    const work = async (): Promise<boolean> =>
      await this.#deps.sessions.next(office, fresh, view, {
        why: `the feedback on ${head.slice(0, 12)}`,
        // A base that moved is merged before the worker's first turn (DIPO-464).
        catchUp: true,
      });
    return this.#deps.guard === undefined
      ? await work()
      : await this.#deps.guard.within(`${run.runId} fix-round`, work);
  }

  /**
   * The daemon's recovery step (DIPO-148): every run open at In Review past its review (phase
   * merge, test or build) with a live claim gets `consider`, so a head whose verdict is in but whose CI never tells again (no story PRs, or
   * none ran) is not left without its round. Returns how many rounds it queued.
   */
  async recover(officeId: OfficeId): Promise<number> {
    const office = this.#deps.offices.get(officeId);
    if (office === undefined) return 0;
    let queued = await this.#recoverConflicts(officeId, office);
    const reviewed = office.all<{ run_id: string }>(
      `select r.run_id from runs r where r.office_id = $office_id and r.kind = 'story'
        and r.ended_at is not null and r.end_kind is null
        and ${RUN_PHASE_SQL} <> 'review'
        and exists (select 1 from claims c where c.office_id = r.office_id
          and c.run_id = r.run_id and c.released_at is null)
      order by r.ended_at, r.run_id`,
    );
    for (const row of reviewed) {
      if (await this.consider(officeId, row.run_id as RunId)) queued += 1;
    }
    return queued;
  }

  /**
   * Every run open at In Review with a live claim whose recorded conflict merge is its branch head
   * and whose round was never queued gets it (DIPO-608), in any phase. Returns how many it queued.
   */
  async #recoverConflicts(officeId: OfficeId, office: OfficeHandle): Promise<number> {
    if (this.#deps.recordedConflict === undefined) return 0;
    const open = office.all<{ run_id: string }>(
      `select r.run_id from runs r where r.office_id = $office_id and r.kind = 'story'
        and r.ended_at is not null and r.end_kind is null
        and exists (select 1 from claims c where c.office_id = r.office_id
          and c.run_id = r.run_id and c.released_at is null)
      order by r.ended_at, r.run_id`,
    );
    let queued = 0;
    for (const row of open) {
      const runId = row.run_id as RunId;
      if (this.#deciding.has(runId)) continue;
      this.#deciding.add(runId);
      try {
        const run = findRun(office, runId);
        if (run !== null && (await this.#handRecordedConflict(officeId, office, run))) queued += 1;
      } finally {
        this.#deciding.delete(runId);
      }
    }
    return queued;
  }

  /**
   * The conflict round of the run's recorded conflict merge (DIPO-608), when it is the branch head
   * and no round was queued for it: its item is built again from git. True when it was queued.
   */
  async #handRecordedConflict(
    officeId: OfficeId,
    office: OfficeHandle,
    run: StoredRun,
  ): Promise<boolean> {
    const recorded = this.#deps.recordedConflict;
    if (recorded === undefined || !this.#waitsInReview(office, run, undefined)) return false;
    const merged = unhandedConflict(office, run.runId);
    if (merged === null || merged.commit === null) return false;
    // A hand-off of it ran or runs in this daemon (the auto-merge round's, one at In Review).
    if (this.handedOff(run.runId, merged.commit)) return false;
    try {
      const item = await recorded(officeId, run, merged);
      if (item === null) return false;
      return await this.#queue(office, run, {
        head: merged.commit,
        items: [item],
        advisories: [],
        atOnce: true,
      });
    } catch (error) {
      this.#deps.warn?.("handing a recorded conflict to the worker failed", {
        run: run.runId,
        reason: messageOf(error),
      });
      return false;
    }
  }

  /** True when `head` has the code tree `verdict` judged; false when that cannot be read. */
  async #sameTree(
    officeId: OfficeId,
    run: StoredRun,
    facts: RunStoryFacts | null,
    verdict: StoredReviewVerdict,
    head: string,
  ): Promise<boolean> {
    if (this.#deps.treeKey === undefined || facts === null) return false;
    try {
      const tree = await this.#deps.treeKey(officeId, run, facts.taskFile, head);
      return tree === verdict.codeTreeKey;
    } catch (error) {
      this.#deps.warn?.("reading the code tree of a head before its fix round failed", {
        run: run.runId,
        reason: messageOf(error),
      });
      return false;
    }
  }

  /**
   * A fix round that cannot start and will not on its own: the story parks `worker-failed` with
   * `detail`, so the round neither holds the worker place nor warns at every
   * drain. Its feedback stays held for the resume's session. Always false.
   */
  async #strand(office: OfficeHandle, run: StoredRun, detail: string): Promise<false> {
    const park = this.#deps.park;
    if (park === undefined) {
      this.#deps.warn?.("a fix round cannot start", { run: run.runId, detail });
      return false;
    }
    try {
      await park(office, run, workRefOf(office, run.runId) ?? undefined, {
        intent: "park",
        ops: [],
        reason: "worker-failed",
        detail,
      });
      // No worker runs, so nothing else resolves the park's intent.
      const intent = runIntents(office, run.runId)
        .filter((candidate) => candidate.kind === "park" && candidate.resolvedAt === null)
        .at(-1);
      if (intent !== undefined) {
        const at = this.#deps.clock.now();
        office.immediate(() => resolveIntent(office, run.runId, intent.intentId, "blocked", at));
      }
    } catch (error) {
      this.#deps.warn?.("parking a fix round that cannot start failed", {
        run: run.runId,
        reason: messageOf(error),
      });
    }
    return false;
  }

  /**
   * True when the run is a story run open at In Review with no active period, with a live claim, no
   * open park and no session still running other than `exited`.
   */
  #waitsInReview(office: OfficeHandle, run: StoredRun, exited: string | undefined): boolean {
    if (run.kind !== "story" || run.key === null || run.branch === null) return false;
    if (!openAtInReview(run)) return false;
    const claim = findClaim(office, run.runId);
    if (claim === null || claim.releasedAt !== null) return false;
    if (heldByPark(this.#deps.stories, office, run.key)) return false;
    const live = office.get<{ found: number }>(
      `select 1 as found from agents where office_id = $office_id and run_id = $run
        and ended_at is null and agent_id is not $exited limit 1`,
      { run: run.runId, exited: exited ?? null },
    );
    return live === null;
  }

  /**
   * The CI of the run's pushed head: from the PR poll; `none` without a CI port; `pending` while
   * the poll has not watched a head yet.
   */
  #ciOf(
    officeId: OfficeId,
    run: StoredRun,
  ): CiHeadState | { readonly kind: "none" | "pending"; readonly head: null } {
    if (this.#deps.ci === undefined) return { kind: "none", head: null };
    return this.#deps.ci(officeId, run.runId) ?? { kind: "pending", head: null };
  }

  /**
   * A held round of a run waiting In Review (see the file comment): in one serialized step the run
   * waits for the worker place again for it. False for a story Done on the base or whose PR merged.
   */
  async #requeueHeld(office: OfficeHandle, run: StoredRun): Promise<boolean> {
    const officeId = office.officeId as OfficeId;
    if (findStoryPr(office, run.runId)?.state === "merged") return false;
    let facts: RunStoryFacts;
    try {
      facts = await this.#deps.story(officeId, run);
    } catch (error) {
      this.#deps.warn?.("reading a story before its held fix round failed", {
        run: run.runId,
        reason: messageOf(error),
      });
      return false;
    }
    if (lifecycleOf("task", facts.view.status) === "Done") return false;
    const places = this.#deps.places();
    const step = async (): Promise<boolean> =>
      this.#writeWith(office, () => {
        const current = findRun(office, run.runId);
        if (
          current === null ||
          !openAtInReview(current) ||
          heldRoundHead(office, run.runId) === null
        ) {
          return { value: false, entries: [] };
        }
        const head = heldRoundHead(office, run.runId) as string;
        const entries = reopen(office, current, this.#deps.clock.now(), { kind: "fix" });
        if (entries.length === 0) return { value: false, entries };
        const story = run.story ?? run.runId;
        const notice: NewEntry = {
          type: "engine.notice",
          ...(run.key === null ? {} : { key: run.key }),
          run: run.runId,
          delta: {
            level: "info",
            code: FIX_NOTICES.restarted,
            text: `${story}: dipo restarts its fix round on ${head.slice(0, 12)}, whose feedback its worker never got; the round starts when one of the office's run slots is free.`,
          },
        };
        return { value: true, entries: [...entries, notice] };
      });
    const queued = places === undefined ? await step() : await places.serialized(officeId, step);
    if (queued) this.#drain(office, run.runId);
    return queued;
  }

  /** A drain of the office after a round was queued, held until it finished (`idle`). */
  #drain(office: OfficeHandle, runId: RunId): void {
    const places = this.#deps.places();
    if (places === undefined) return;
    // Started by the places when a slot is free; a drain now starts it or arms the tick.
    const drained = places
      .drain(office.officeId as OfficeId)
      .catch((error: unknown) => {
        this.#deps.warn?.("starting a fix round failed", { run: runId, reason: messageOf(error) });
      })
      .finally(() => this.#inflight.delete(drained));
    this.#inflight.add(drained);
  }

  /** In one serialized step of the office: the round queued, see the file comment. */
  async #queue(
    office: OfficeHandle,
    run: StoredRun,
    round: {
      readonly head: string;
      readonly items: readonly FixItem[];
      readonly advisories: readonly string[];
      /** Sent at once, not held to one round per head: a reject or a conflict. */
      readonly atOnce?: boolean;
      /** Held messages this round's message carries now, resolved with it (DIPO-309). */
      readonly folds?: readonly number[];
    },
  ): Promise<boolean> {
    const officeId = office.officeId as OfficeId;
    const places = this.#deps.places();
    const step = async (): Promise<boolean> =>
      this.#writeWith(office, () => {
        const current = findRun(office, run.runId);
        const none = { value: false, entries: [] };
        if (current === null || current.endedAt === null) return none;
        // One round per head; a reject or a conflict is its own round, sent at once.
        if (round.atOnce !== true && fixRoundQueued(office, run.runId, round.head)) return none;
        const planned = planFeedback(office, run.runId, round.head, round.items);
        // Nothing new for this head: advisories never start a round on their own.
        if (planned.length === 0) return none;
        const at = this.#deps.clock.now();
        const same = sameFailureAgain(office, run.runId, planned);
        const number = nextFixRound(office, run.runId);
        const entries = reopen(office, current, at, { kind: "fix" });
        if (findRun(office, run.runId)?.endedAt !== null) return none;
        // The round's one message, held for its session on the one feedback path (0002).
        const message = fixRoundMessage({
          head: round.head,
          items: planned.map((item) => ({ ...item, text: capFeedbackText(item.text) })),
          advisories: round.advisories,
        });
        const source = (planned[0] as (typeof planned)[number]).source;
        const { intentId } = sendFeedback(
          office,
          run.runId,
          { source, key: round.head, text: message },
          { at },
        );
        storeFeedbackItems(office, run.runId, {
          intentId,
          head: round.head,
          round: number,
          items: planned,
          at,
        });
        for (const folded of round.folds ?? []) {
          resolveIntent(office, run.runId, folded, "folded", at);
        }
        const observed: NewEntry[] = [];
        const work = workRefOf(office, run.runId);
        if (same) {
          const raised = raiseSignal(office, run.runId, "same-failure", at);
          if (raised !== null && work !== null) {
            observed.push({
              type: "work.observed",
              key: work.key,
              run: run.runId,
              delta: { work, signal: raised.signal, since: new Date(raised.since).toISOString() },
            });
          }
        }
        const story = run.story ?? run.runId;
        const repeats = planned.filter((item) => item.repeat).length;
        const notice: NewEntry = {
          type: "engine.notice",
          ...(run.key === null ? {} : { key: run.key }),
          run: run.runId,
          delta: {
            level: "info",
            code: FIX_NOTICES.queued,
            text: `${story}: dipo sends ${planned.length} feedback item${planned.length === 1 ? "" : "s"} on ${round.head.slice(0, 12)} back to its worker in fix round ${number}${repeats === 0 ? "" : ` (${repeats} still failing after the last change)`}; the round starts when one of the office's run slots is free.`,
          },
        };
        return { value: true, entries: [...entries, ...observed, notice] };
      });
    const queued = places === undefined ? await step() : await places.serialized(officeId, step);
    if (queued) this.#drain(office, run.runId);
    return queued;
  }

  /** The run's view with its newest developer agent, whose session the round continues. */
  #developerView(officeId: OfficeId, office: OfficeHandle, run: StoredRun): RunView | null {
    const view = this.#deps.view(officeId, office, run);
    if (view === null) return null;
    const developer = office.get<{ agent_id: string; model: string }>(
      `select agent_id, model from agents where office_id = $office_id and run_id = $run
        and role <> $reviewer order by started_at desc, rowid desc limit 1`,
      { run: run.runId, reviewer: REVIEWER_ROLE },
    );
    if (developer === null) return null;
    const work = {
      ...view.work,
      agent: developer.agent_id,
      role: RoleId.parse(run.role),
      model: developer.model,
    } as WorkRef;
    return { ...view, work };
  }

  #write(office: OfficeHandle, fn: () => readonly NewEntry[]): void {
    this.#writeWith(office, () => ({ value: undefined, entries: fn() }));
  }

  #writeWith<T>(
    office: OfficeHandle,
    fn: () => { readonly value: T; readonly entries: readonly NewEntry[] },
  ): T {
    const at = this.#deps.clock.now();
    const { value, appended } = office.immediate(() => {
      const out = fn();
      const entries = withWorkViews(office, out.entries);
      appendEntries(office, entries, { at });
      return { value: out.value, appended: entries.length };
    });
    if (appended > 0) this.#deps.onChanged?.(office.officeId as OfficeId);
    return value;
  }
}

/** The per-item budget of the run's tier (`prompt.budgets.feedbackItem`). */
function itemMaxOf(config: OfficeConfig, tier: string | null): number {
  const budgets = config.prompt.budgets.feedbackItem as Readonly<Record<string, number>>;
  return (tier === null ? undefined : budgets[tier]) ?? config.prompt.budgets.feedbackItem.M;
}

/** The story's `story.state` from In Review to In Progress, for the fix round's status commit. */
function inProgressEntries(office: OfficeHandle, run: StoredRun): NewEntry[] {
  const key = run.key as StoryKey;
  const current = storyView(office, key);
  if (current?.lifecycle === "In Progress") return [];
  const view = deriveStoryView({
    key,
    story: current?.story ?? StoryId.parse(run.story),
    title: current?.title ?? "",
    lifecycle: "In Progress",
    ...(current?.tier === undefined ? {} : { tier: current.tier }),
    ...(current?.pr === undefined ? {} : { pr: current.pr }),
  });
  return [
    {
      type: "story.state",
      key,
      run: run.runId,
      delta: {
        story: run.story as string,
        key,
        from: "In Review",
        to: "In Progress",
        view,
        detail: ["a fix round with the feedback on the pushed head"],
      },
    },
  ];
}
