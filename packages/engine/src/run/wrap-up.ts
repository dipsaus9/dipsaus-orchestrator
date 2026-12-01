// The wrap-up message (DIPO-534; 0008, 0020): when a run's totals first reach 80% of its token,
// turn or minute cap (the start snapshot plus grants), the developer is told once to stop new work,
// push what passes and report what is left. It is a code-built message of the one feedback path
// (`feedback.ts`, source `wrap-up`), never the maintainer's words, and never resolved `unread`.
//
// - Once per cap until it is back under 80%. The mark is the stored intents' keys: a send is
//   `wrap-up-<cap>-<n>`, and a cap seen under 80% after a send (a `--budget` grant brought it
//   there) gets a resolved marker `wrap-up-<cap>-rearm-<n>`. A cap whose last stored key is a send
//   waits, so a restart sends nothing twice and a grant that leaves the cap at or above 80% arms
//   nothing.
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
  readonly text: string;
}

const CAP_ORDER: readonly CapName[] = ["budgetTokens", "maxTurns", "maxMinutes"];

const count = (value: number): string => Math.round(value).toLocaleString("en-US");

const KEY_NAMES: Record<CapName, string> = {
  budgetTokens: "tokens",
  maxTurns: "turns",
  maxMinutes: "minutes",
};

const CAP_LABELS: Record<CapName, string> = {
  budgetTokens: "token budget",
  maxTurns: "turn cap",
  maxMinutes: "time cap",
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
  const exact = cap === "maxMinutes" ? totals.elapsedMs / 60_000 : value;
  return {
    label: CAP_LABELS[cap],
    used: `${count(value)} of ${count(limit)} ${unit}`,
    left: `${count(Math.max(0, limit - value))} ${unit}`,
    reached: exact >= limit * WRAP_UP_SHARE,
  };
}

/** Pure: the caps `totals` reached 80% of, in the order tokens, turns, minutes. */
export function wrapUpsDue(caps: Caps, totals: RunTotals): WrapUp[] {
  const due: WrapUp[] = [];
  for (const cap of CAP_ORDER) {
    const f = facts(cap, caps, totals);
    if (f === null || !f.reached) continue;
    due.push({
      cap,
      text: renderTemplate(wrapUpTemplate, { cap: f.label, used: f.used, left: f.left }),
    });
  }
  return due;
}

/** The key prefix of a cap's wrap-ups. */
const capPrefix = (cap: CapName): string => `wrap-up-${KEY_NAMES[cap]}-`;

type Stored = ReturnType<typeof feedbackIntents>;

const storedWrapUps = (office: OfficeHandle, run: StoredRun): Stored =>
  feedbackIntents(office, run.runId, "wrap-up").filter((item) => item.state !== "failed");

/** A cap's stored wrap-ups: the sends and re-arms so far, and whether no send waits since the last re-arm. */
function capState(stored: Stored, cap: CapName): { sends: number; rearms: number; armed: boolean } {
  let sends = 0;
  let rearms = 0;
  let armed = true;
  for (const item of stored) {
    if (!item.key.startsWith(capPrefix(cap))) continue;
    if (item.key.startsWith(`${capPrefix(cap)}rearm-`)) {
      rearms += 1;
      armed = true;
    } else {
      sends += 1;
      armed = false;
    }
  }
  return { sends, rearms, armed };
}

/**
 * The cap of the first wrap-up sent since that cap was last re-armed, as the park of a blocked
 * report names it (DIPO-567); null when no wrap-up is waiting on a top-up.
 */
export function sentWrapUpCap(
  office: OfficeHandle,
  run: StoredRun,
): { readonly cap: CapName; readonly detail: string } | null {
  const stored = storedWrapUps(office, run);
  const cap = CAP_ORDER.find((name) => !capState(stored, name).armed);
  if (cap === undefined) return null;
  return {
    cap,
    detail: `wrap-up sent at 80% of the ${CAP_LABELS[cap]}: the worker reported blocked with what is left`,
  };
}

/**
 * Stores a resolved re-arm marker for each cap that was sent a wrap-up and is under 80% now, so
 * its next crossing sends again. Returns the stored wrap-ups after that.
 */
function rearm(
  office: OfficeHandle,
  run: StoredRun,
  caps: Caps,
  totals: RunTotals,
  at: number,
): Stored {
  let stored = storedWrapUps(office, run);
  const due = wrapUpsDue(caps, totals);
  for (const cap of CAP_ORDER) {
    const state = capState(stored, cap);
    if (state.armed || due.some((item) => item.cap === cap)) continue;
    office.immediate(() => {
      const { intentId } = sendFeedback(
        office,
        run.runId,
        { source: "wrap-up", key: `${capPrefix(cap)}rearm-${state.rearms}`, text: "" },
        { at },
      );
      office.run(
        `update run_intents set state = 'resolved', resolved_at = $at, outcome = 'rearmed'
          where office_id = $office_id and run_id = $run and intent_id = $id`,
        { run: run.runId as RunId, id: intentId, at },
      );
    });
    stored = storedWrapUps(office, run);
  }
  return stored;
}

/**
 * Sends or holds the wrap-up of each cap `totals` reached 80% of that none was sent for since it
 * was last under 80%. `sender` is given when the live session can take them now. Returns the sends.
 */
export function sendWrapUps(
  office: OfficeHandle,
  run: StoredRun,
  caps: Caps,
  totals: RunTotals,
  options: { readonly sender?: FeedbackSender; readonly at: number },
): ReturnType<typeof sendFeedback>[] {
  if (isUncapped(run)) return [];
  const stored = rearm(office, run, caps, totals, options.at);
  const sent: ReturnType<typeof sendFeedback>[] = [];
  for (const wrapUp of wrapUpsDue(caps, totals)) {
    const state = capState(stored, wrapUp.cap);
    if (!state.armed) continue;
    const key = `${capPrefix(wrapUp.cap)}${state.sends}`;
    sent.push(
      sendFeedback(office, run.runId, { source: "wrap-up", key, text: wrapUp.text }, options),
    );
  }
  return sent;
}

/**
 * Before a developer session's first message: drops the held wrap-ups whose cap is under 80%
 * again, and holds one for each cap at or above 80% that has none (a held one is that same item).
 */
export function storeStartWrapUps(
  office: OfficeHandle,
  run: StoredRun,
  caps: Caps,
  totals: RunTotals,
  at: number,
): void {
  if (isUncapped(run)) return;
  const due = wrapUpsDue(caps, totals);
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
  office.immediate(() => sendWrapUps(office, run, caps, totals, { at }));
}
