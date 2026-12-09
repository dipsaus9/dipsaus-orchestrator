// The precheck of `gate.approve` and `gate.reject` (0026, DIPO-604), taken out of their handlers
// (`merge/commands.ts`) so a chat card reads it too: pure over the office's state.

import { CommandError } from "../commands/errors";
import type { OfficeHandle } from "../db/office";
import { findRun, type StoredRun } from "../records/run-records";
import { findStoryPr } from "../records/story-prs";

import { mergeGate, mergeGateSuperseded, type StoredMergeGate } from "./gates";

/** The head a decision named is not the story PR's head any more (the gate was for another). */
function headMoved(gate: string, head: string): CommandError {
  return new CommandError(
    "gate.notWaitingOnMaintainer",
    `The gate ${gate} was for ${head}, and the head moved: review the new gate.`,
    { gate },
  );
}

export function notWaiting(gate: string, why: string): CommandError {
  return new CommandError(
    "gate.notWaitingOnMaintainer",
    `The gate ${gate} does not wait for the maintainer: ${why}.`,
    { gate },
  );
}

/** What a decision on a merge gate asks, as its precheck reads it. */
export interface GateDecisionInput {
  readonly decision: "approve" | "reject";
  readonly note?: string;
  /** The short sha of the head the maintainer was shown, from a chat card (0026). */
  readonly head?: string;
}

/** What a decision's note must be, by the gate it is on: the refusal, or null. */
function noteRefusal(gate: StoredMergeGate, input: GateDecisionInput): CommandError | null {
  const note = input.note?.trim() ?? "";
  if (note !== "") return null;
  if (input.decision === "reject") {
    return new CommandError("gate.noteRequired", "A reject needs a note for the worker.", {
      gate: gate.gate,
    });
  }
  if (gate.overrideOf === null) return null;
  return new CommandError(
    "gate.noteRequired",
    "Approving past a blocked review needs a note (`dipo approve <ID> --note <why>`); it is recorded as the override.",
    { gate: gate.gate },
  );
}

/** The refusal of an approve of a gate only a hand merge decides, or null. */
function handMergeRefusal(
  gate: StoredMergeGate,
  pr: ReturnType<typeof findStoryPr>,
): CommandError | null {
  if (gate.overrideOf !== null || gate.handMerge === null) return null;
  const which = pr === null ? "Its PR" : `PR #${pr.number}`;
  return new CommandError(
    "gate.handMergeOnly",
    `${which} changes the release path, which needs the maintainer's code owner approval, so dipo never merges it: merge it by hand on GitHub, which closes the gate.`,
    { gate: gate.gate, ...(pr === null ? {} : { pr: pr.number }) },
  );
}

/**
 * The precheck of `gate.approve` and `gate.reject` (0026, DIPO-604), pure over the office's state:
 * the gate and its run when the decision may go on, else the refusal its handler throws. The
 * handler calls it before it acts, and a chat card calls it when its answer is read. It reads no
 * host: whether the PR carries `autorelease: pending` or a head dipo did not push stays the
 * handler's. A decision that names a head is refused once the gate or the story PR is at another.
 */
export function gatePrecheck(
  office: OfficeHandle,
  id: string,
  input: GateDecisionInput,
): { gate: StoredMergeGate; run: StoredRun } | CommandError {
  const gate = mergeGate(office, id);
  if (gate === null) return notWaiting(id, "it is not a merge gate of this office");
  const run = findRun(office, gate.runId);
  const pr = run === null ? null : findStoryPr(office, run.runId);
  if (input.head !== undefined) {
    const { head } = input;
    const seen = gate.head.startsWith(head) && (pr?.headSha ?? gate.head).startsWith(head);
    if (mergeGateSuperseded(gate) || !seen) return headMoved(id, head);
  }
  if (gate.waitingOn !== "maintainer") return notWaiting(id, "it is decided by rule");
  if (gate.decision !== null) {
    return notWaiting(id, `it was decided ${gate.decision.decision} by ${gate.decision.by}`);
  }
  if (run === null || run.story === null || run.key === null) {
    return notWaiting(id, "its story run is gone");
  }
  const refused =
    noteRefusal(gate, input) ?? (input.decision === "approve" ? handMergeRefusal(gate, pr) : null);
  return refused ?? { gate, run };
}
