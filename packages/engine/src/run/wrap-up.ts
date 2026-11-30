// The wrap-up message (DIPO-534; 0008, 0020): when a run's totals first reach 80% of its token,
// turn or minute cap (the start snapshot plus grants), the developer is told once to stop new work,
// push what passes and report what is left. It is a code-built message of the one feedback path
// (`feedback.ts`, source `wrap-up`), never the maintainer's words, and never resolved `unread`.
//
// - Once per cap per grant. The mark is the stored intent's key, `<cap>-<budget grants so far>`,
//   so a restart sends nothing twice and a `--budget` grant that brings the run under 80% arms the
//   next crossing again.
// - A live session gets it now; a run that stands still or is deciding holds it for the next
//   session's first message (`control.ts` decides which).
// - A session that starts at or above 80% carries it in its first message (`storeStartWrapUps`):
//   a message still held for that cap is that same item, so it is never carried twice. A held one
//   whose cap is back under 80% (a grant) is dropped.
// - A cap with no limit sends nothing.

import type { RunId } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import wrapUpTemplate from "../prompts/feedback/wrap-up.md" with { type: "text" };
import { renderTemplate } from "../prompts/templates";
import { type CapName, isUncapped, type RunTotals } from "../records/caps";
import { feedbackIntents } from "../records/feedback-intents";
import type { StoredRun } from "../records/run-records";
import type { Caps } from "../workers/types";

import { type FeedbackSender, sendFeedback } from "./feedback";

/** The share of a cap at which the worker is told to wrap up. */
export const WRAP_UP_SHARE = 0.8;

/** A cap the run reached 80% of, with the text the worker reads. */
export interface WrapUp {
  readonly cap: CapName;
  /** The intent key: the cap and the number of budget grants. */
  readonly key: string;
  readonly text: string;
}

const CAP_ORDER: readonly CapName[] = ["budgetTokens", "maxTurns", "maxMinutes"];

const count = (value: number): string => Math.round(value).toLocaleString("en-US");

const KEY_NAMES: Record<CapName, string> = {
  budgetTokens: "tokens",
  maxTurns: "turns",
  maxMinutes: "minutes",
};

function facts(
  cap: CapName,
  caps: Caps,
  totals: RunTotals,
): { label: string; used: string; left: string; reached: boolean } | null {
  const limit = caps[cap];
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const value =
    cap === "budgetTokens"
      ? totals.budgetTokens
      : cap === "maxTurns"
        ? totals.turns
        : Math.floor(totals.elapsedMs / 60_000);
  const unit = cap === "budgetTokens" ? "tokens" : cap === "maxTurns" ? "turns" : "minutes";
  const label =
    cap === "budgetTokens" ? "token budget" : cap === "maxTurns" ? "turn cap" : "time cap";
  const exact = cap === "maxMinutes" ? totals.elapsedMs / 60_000 : value;
  return {
    label,
    used: `${count(value)} of ${count(limit)} ${unit}`,
    left: `${count(Math.max(0, limit - value))} ${unit}`,
    reached: exact >= limit * WRAP_UP_SHARE,
  };
}

/** The number of budget grants a run has: the mark that arms a wrap-up again. */
export function budgetGrantCount(office: OfficeHandle, runId: string): number {
  return (
    office.get<{ n: number }>(
      `select count(*) as n from run_grants
        where office_id = $office_id and run_id = $run and kind = 'budget'`,
      { run: runId },
    )?.n ?? 0
  );
}

/** Pure: the caps `totals` reached 80% of, in the order tokens, turns, minutes. */
export function wrapUpsDue(caps: Caps, totals: RunTotals, grants: number): WrapUp[] {
  const due: WrapUp[] = [];
  for (const cap of CAP_ORDER) {
    const f = facts(cap, caps, totals);
    if (f === null || !f.reached) continue;
    due.push({
      cap,
      key: `${KEY_NAMES[cap]}-${grants}`,
      text: renderTemplate(wrapUpTemplate, { cap: f.label, used: f.used, left: f.left }),
    });
  }
  return due;
}

const keyOf = (wrapUp: WrapUp): string => `wrap-up-${wrapUp.key}`;

/** The key prefix of a cap's wrap-ups, any grant count. */
const capPrefix = (cap: CapName): string => `wrap-up-${KEY_NAMES[cap]}-`;

/**
 * Sends or holds the wrap-ups of the caps reached that none was stored for with this grant count.
 * `sender` is given when the live session can take them now. Returns the stored ones' sends.
 */
export function sendWrapUps(
  office: OfficeHandle,
  run: StoredRun,
  due: readonly WrapUp[],
  options: { readonly sender?: FeedbackSender; readonly at: number },
): ReturnType<typeof sendFeedback>[] {
  if (isUncapped(run)) return [];
  const stored = feedbackIntents(office, run.runId, "wrap-up").filter((i) => i.state !== "failed");
  const sent: ReturnType<typeof sendFeedback>[] = [];
  for (const wrapUp of due) {
    const key = keyOf(wrapUp);
    if (stored.some((item) => item.key === key)) continue;
    sent.push(
      sendFeedback(office, run.runId, { source: "wrap-up", key, text: wrapUp.text }, options),
    );
  }
  return sent;
}

/**
 * Before a developer session's first message: stores, held for it, a wrap-up for each cap at or
 * above 80% that has none held, and drops the held ones whose cap is under 80% again.
 */
export function storeStartWrapUps(
  office: OfficeHandle,
  run: StoredRun,
  caps: Caps,
  totals: RunTotals,
  at: number,
): void {
  if (isUncapped(run)) return;
  const grants = budgetGrantCount(office, run.runId);
  const due = wrapUpsDue(caps, totals, grants);
  const heldNow = feedbackIntents(office, run.runId, "wrap-up").filter(
    (item) => item.via === "next" && item.state === "pending",
  );
  for (const item of heldNow) {
    if (due.some((wrapUp) => item.key.startsWith(capPrefix(wrapUp.cap)))) continue;
    office.run(
      `update run_intents set state = 'resolved', resolved_at = $at, outcome = 'stale'
        where office_id = $office_id and run_id = $run and intent_id = $id`,
      { run: run.runId as RunId, id: item.intentId, at },
    );
  }
  for (const wrapUp of due) {
    if (heldNow.some((item) => item.key.startsWith(capPrefix(wrapUp.cap)))) continue;
    office.immediate(() =>
      sendFeedback(
        office,
        run.runId,
        { source: "wrap-up", key: keyOf(wrapUp), text: wrapUp.text },
        { at },
      ),
    );
  }
}
