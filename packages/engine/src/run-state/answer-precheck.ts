// The precheck of `work.answer` (0026), taken out of its handler so a chat card shares it: pure over
// the office's state, it returns the refusal the command gives, else null.

import type { RunId } from "@dipsaus-orchestrator/contract";

import { CommandError } from "../commands/errors";
import type { OfficeHandle } from "../db/office";
import { openPark, type ParkStore } from "../records/park-state";
import { findRun } from "../records/run-records";
import { findQuestion } from "./questions";

/** The error of `work.answer` for a question that is not waiting (0005). */
export const QUESTION_CLOSED = "question.closed";

/**
 * The precheck of `work.answer` (0026): the refusal the command gives for the question, else null.
 * The question is open and its story is still parked for it. The command and a chat card call it.
 * `resumer` is whether this daemon can resume a question park.
 */
export function answerPrecheck(
  office: OfficeHandle,
  stories: ParkStore,
  id: string,
  resumer = true,
): CommandError | null {
  const question = findQuestion(office, id);
  if (question === null || question.closedAt !== null) {
    return new CommandError(QUESTION_CLOSED, `${id} is not waiting for an answer.`, {
      question: id,
    });
  }
  if (question.kind !== "question" || question.parkId === null) {
    // Every worker question parks (0020), so an open one without a park is one a previous daemon
    // left; office load expires it.
    return new CommandError(QUESTION_CLOSED, `${id} is not a question this engine can answer.`, {
      question: id,
    });
  }
  const run = findRun(office, question.runId as RunId);
  const park = run?.key == null ? null : openPark(stories, office, run.key);
  if (
    park === null ||
    park.parkId !== question.parkId ||
    park.reason !== "ambiguous-spec" ||
    !resumer
  ) {
    return new CommandError(
      QUESTION_CLOSED,
      `${question.questionId} is not waiting: its story is no longer parked for it.`,
      { question: question.questionId, questionOpen: false },
    );
  }
  return null;
}
