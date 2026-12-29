// The pulse (spec 6.1, `office.pulse`): the office's one line, computed here so the toolbar, the
// menu bar and any later surface read the same words. `forYou` is the desk's one count (`asks.ts`);
// `held` stays null until held-for-you is built; `spendToday` is the office's estimated cost of the
// UTC day, as the office summary counts it (`views/usage.ts`), from the day's final usage rows and
// the live rows of open agents.

import type { AppDeskItem, AppPaused, officePulse, WorkView } from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import type { OfficeHandle } from "../db/office";
import type { StartsPausedState } from "../run/starts-paused";
import { utcDayKey } from "../views/usage";
import { activeWorkViews } from "../views/work";

import { forYouOf } from "./asks";
import { runningStoryCount } from "./summary";

type Pulse = z.input<typeof officePulse.result>;

const DAY_MS = 86_400_000;

/** The office's estimated cost of the UTC day of `at` in dollars; null when no row has a cost. */
export function officeDayCost(office: OfficeHandle, at: number): number | null {
  const day = utcDayKey(at);
  const final = office.get<{ cost: number | null }>(
    "select sum(cost_micros) as cost from usage_daily where office_id = $office_id and day = $day",
    { day },
  )?.cost;
  const live = office.get<{ cost: number | null }>(
    "select sum(cost_micros) as cost from usage_totals where office_id = $office_id and final = 0",
  )?.cost;
  if ((final ?? null) === null && (live ?? null) === null) return null;
  return ((final ?? 0) + (live ?? 0)) / 1_000_000;
}

/** The office's starts paused as the app shows it. */
export function pausedOf(state: StartsPausedState | null): AppPaused {
  return state === null ? null : { reason: state.detail, until: state.until };
}

/** The display name of the office, from the office list. */
export function officeName(office: OfficeHandle): string {
  return (
    office.get<{ name: string }>(
      "select display_name as name from offices where office_id = $office_id",
    )?.name ?? office.officeId
  );
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The running part of the calm line: how many run, and any that is not busy. */
function runningWords(work: readonly WorkView[], running: number): string {
  if (running === 0) return "nothing running";
  const off = new Map<string, number>();
  for (const view of work) {
    if (view.health !== "busy") off.set(view.health, (off.get(view.health) ?? 0) + 1);
  }
  if (off.size === 0) return `${running} running, ${running === 1 ? "on track" : "all on track"}`;
  return `${running} running, ${[...off].map(([health, n]) => `${n} ${health}`).join(", ")}`;
}

/** The calm line: what runs, the free slots or the pause, and the stops of the last day. */
export function calmLine(
  office: OfficeHandle,
  input: { running: number; total: number | null; paused: AppPaused; now: number },
): string {
  const parts = [runningWords(activeWorkViews(office), input.running)];
  if (input.paused !== null) parts.push("starts paused");
  else if (input.total !== null) {
    parts.push(`${plural(Math.max(0, input.total - input.running), "slot")} free`);
  }
  const stops =
    office.get<{ n: number }>(
      `select count(*) as n from parks where office_id = $office_id and at > $since
         and reason != 'by-maintainer'`,
      { since: input.now - DAY_MS },
    )?.n ?? 0;
  parts.push(
    stops === 0 ? "nothing stopped in the last 24 hours" : `${stops} stopped in the last 24 hours`,
  );
  return parts.join(" · ");
}

/** The office's pulse at `now`. */
export function pulseOf(
  office: OfficeHandle,
  items: readonly AppDeskItem[],
  input: { paused: StartsPausedState | null; slots: number | null; now: number },
): Pulse {
  const running = runningStoryCount(office);
  const paused = pausedOf(input.paused);
  return {
    at: input.now,
    office: officeName(office),
    forYou: forYouOf(items),
    running,
    held: null,
    paused,
    spendToday: officeDayCost(office, input.now),
    calm: calmLine(office, { running, total: input.slots, paused, now: input.now }),
  };
}
