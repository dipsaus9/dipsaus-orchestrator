// The park of a blocked report (DIPO-567; 0008): the one builder that decides it, for a turn the
// run control reads and for a worker exit the outcomes decide. The order is fixed:
//
// 1. An open conflict hand-off is judged on the branch tip (DIPO-566): resolved when the tip leaves
//    nothing unresolved, else failed, and the park is `conflict` when that failure reaches the
//    conflict cap (`blockedHandOff`, DIPO-149).
// 2. A wrap-up sent since its cap was last re-armed, and a report without a question: the worker
//    ran short of its budget, so the story parks `budget-exceeded` naming the cap, to be topped up.
// 3. A question in the first blocked report of a session the maintainer's answer resumed is
//    reminded of that answer once, not parked (`BlockedReminder`, DIPO-568), for a live session.
// 4. Otherwise `ambiguous-spec` with the question, or with the summary when there is none.
//
// The adapter builds no park for a blocked report; it returns the report, and this decides.

import type { ParkReason, RunId } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import answerReminderTemplate from "../prompts/feedback/answer-reminder.md" with { type: "text" };
import { renderTemplate } from "../prompts/templates";
import { feedbackIntents } from "../records/feedback-intents";
import { latestResumeAnswer } from "../records/park-state";
import { findRun } from "../records/run-records";
import type { WorkerReport } from "../workers/types";

import { blockedHandOff } from "./conflicts";
import { INTENT_TAGS } from "./outcome-types";
import { sentWrapUpCap } from "./wrap-up";

/** The park a blocked report leads to: its reason, its detail and the question it asks, if any. */
export interface BlockedPark {
  readonly reason: ParkReason;
  readonly detail: string;
  /** The worker's question an `ambiguous-spec` park asks (DIPO-159). */
  readonly question?: string;
  /** The intent's detail when it differs from the park's: the question's tag (DIPO-430). */
  readonly intentDetail?: string;
}

/** A blocked report answered with one feedback turn instead of a park (DIPO-568). */
export interface BlockedReminder {
  readonly remind: { readonly key: string; readonly text: string };
}

/**
 * The step a blocked report of a live session leads to: one reminder of the resume's answer when
 * the report has a question and none was sent for that resume, else the park (`blockedParkOf`).
 * The caller sends the reminder through the one feedback path, which stores it.
 */
export function blockedStepOf(
  office: OfficeHandle,
  runId: RunId | string,
  report: WorkerReport,
  at: number,
): BlockedPark | BlockedReminder {
  return decide(office, runId, report, at, true);
}

/**
 * Decides the park of a blocked report of the run. `unresolved` is what the branch tip leaves unresolved, null when it was not judged. It writes the hand-off's end when one is open,
 * so it runs in the caller's write path (the run control's or the exit's).
 */
export function blockedParkOf(
  office: OfficeHandle,
  runId: RunId | string,
  report: WorkerReport,
  at: number,
  unresolved: readonly string[] | null,
): BlockedPark {
<<<<<<< 1603c7c67fa0372db7457575aa39843e5055abc6
  return decide(office, runId, report, at, false) as BlockedPark;
}

function decide(
  office: OfficeHandle,
  runId: RunId | string,
  report: WorkerReport,
  at: number,
  live: boolean,
): BlockedPark | BlockedReminder {
  const handOff = office.immediate(() => blockedHandOff(office, runId, at));
=======
  const handOff = office.immediate(() => blockedHandOff(office, runId, at, unresolved));
>>>>>>> acf404721c1ddc98c8c61c717d9982f0166af10d
  if (handOff !== null) return handOff;
  const run = findRun(office, runId as RunId);
  const wrapUp = run === null ? null : sentWrapUpCap(office, run);
  if (wrapUp !== null && report.question === undefined) {
    return { reason: "budget-exceeded", detail: wrapUp.detail };
  }
  if (report.question !== undefined) {
    const answered = live ? latestResumeAnswer(office, runId) : null;
    const key = answered === null ? "" : `answer-${answered.intentId}`;
    if (
      answered !== null &&
      !feedbackIntents(office, runId, "answer-reminder").some((item) => item.key === key)
    ) {
      return {
        remind: {
          key,
          text: renderTemplate(answerReminderTemplate, {
            question: answered.question,
            answer: answered.answer,
          }),
        },
      };
    }
    return {
      reason: "ambiguous-spec",
      detail: report.question,
      question: report.question,
      intentDetail: `${INTENT_TAGS.question} ${report.question}`,
    };
  }
  return { reason: "ambiguous-spec", detail: report.summary };
}
