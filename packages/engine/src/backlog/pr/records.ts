// The office's backlog PRs and the stories a failed check blocks. Every statement binds the
// office through its handle; writes run inside the caller's transaction.

import type { StoryKey } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../../db/office";

import type { CheckFailure } from "./check";
import { backlogCheckBlocked, findPr, openPrs } from "../../records/backlog-pr-reads";

/** Records a PR the engine opened (or found open for its branch) as open and not yet checked. */
export function insertPr(
  office: OfficeHandle,
  pr: { number: number; url: string; branch: string; title: string },
  now: number,
): void {
  office.run(
    `insert into backlog_prs (office_id, pr_number, url, branch, title, state, checked_head,
       check_state, failures, touched, opened_at, updated_at)
     values ($office_id, $number, $url, $branch, $title, 'open', null, 'pending', '[]', '[]',
       $now, $now)
     on conflict (office_id, pr_number) do update set
       state = 'open', title = excluded.title, updated_at = excluded.updated_at, closed_at = null`,
    { number: pr.number, url: pr.url, branch: pr.branch, title: pr.title, now },
  );
}

export function setTitle(office: OfficeHandle, number: number, title: string, now: number): void {
  office.run(
    `update backlog_prs set title = $title, updated_at = $now
     where office_id = $office_id and pr_number = $number`,
    { number, title, now },
  );
}

/** Stores a check result for the head it ran on and the base it diffed against. */
export function recordCheck(
  office: OfficeHandle,
  number: number,
  result: {
    head: string;
    base: string;
    passed: boolean;
    failures: readonly CheckFailure[];
    touched: readonly StoryKey[];
  },
  now: number,
): void {
  office.run(
    `update backlog_prs set checked_head = $head, checked_base = $base, check_error = null, check_state = $state, failures = $failures,
       touched = $touched, checked_at = $now, updated_at = $now
     where office_id = $office_id and pr_number = $number`,
    {
      number,
      head: result.head,
      base: result.base,
      state: result.passed ? "passed" : "failed",
      failures: JSON.stringify(result.failures),
      touched: JSON.stringify(result.touched),
      now,
    },
  );
}

/**
 * Records why a check could not run. Returns true when the cause is new for this PR (the caller
 * then shows a notice), false when the last failed check had the same cause.
 */
export function recordCheckError(
  office: OfficeHandle,
  number: number,
  reason: string,
  now: number,
): boolean {
  return (
    office.run(
      `update backlog_prs set check_error = $reason, updated_at = $now
       where office_id = $office_id and pr_number = $number
         and (check_error is null or check_error != $reason)`,
      { number, reason, now },
    ).changes > 0
  );
}

export function closePrRecord(
  office: OfficeHandle,
  number: number,
  state: "merged" | "closed",
  now: number,
): void {
  office.run(
    `update backlog_prs set state = $state, closed_at = $now, updated_at = $now
     where office_id = $office_id and pr_number = $number`,
    { number, state, now },
  );
}

/**
 * True when the backlog PR may be merged by the engine (DIPO-73): it is open and the structural
 * check passed on exactly `head`. A failed check, or a head the check has not seen, is not.
 */
export function backlogPrMergeable(office: OfficeHandle, number: number, head: string): boolean {
  const pr = findPr(office, number);
  return pr !== null && pr.state === "open" && pr.check === "passed" && pr.checkedHead === head;
}

/** Blocks each of `keys` for the merged PR `number`, with the failures that name it. */
export function blockStories(
  office: OfficeHandle,
  number: number,
  blocks: readonly { key: StoryKey; failures: readonly CheckFailure[] }[],
  now: number,
): void {
  for (const block of blocks) {
    office.run(
      `insert into backlog_pr_blocks (office_id, key, pr_number, failures, blocked_at)
       values ($office_id, $key, $number, $failures, $now)
       on conflict (office_id, key, pr_number) do update set
         failures = excluded.failures, cleared_at = null, cleared_by = null`,
      { key: block.key, number, failures: JSON.stringify(block.failures), now },
    );
  }
}

/** Clears the blocks of `keys` set by an earlier PR than `number`: that PR fixed them. */
export function clearBlocks(
  office: OfficeHandle,
  number: number,
  keys: readonly StoryKey[],
  now: number,
): number {
  let cleared = 0;
  for (const key of keys) {
    cleared += office.run(
      `update backlog_pr_blocks set cleared_at = $now, cleared_by = $number
       where office_id = $office_id and key = $key and cleared_at is null and pr_number != $number`,
      { key, number, now },
    ).changes;
  }
  return cleared;
}

/** True when an open block of the story names the `ready-decision` rule (DIPO-577). */
export function readyDecisionBlocked(office: OfficeHandle, key: StoryKey): boolean {
  return (
    backlogCheckBlocked(office, key)?.failures.some(
      (failure) => failure.rule === "ready-decision",
    ) === true
  );
}

/** The open backlog PRs whose last check saw the story changed. */
export function openPrsTouching(office: OfficeHandle, key: StoryKey): number[] {
  return openPrs(office)
    .filter((pr) => pr.touched.includes(key))
    .map((pr) => pr.number);
}

/**
 * Clears the story's open block rows whose failures are all `ready-decision`, after a passing Ready
 * gate decision covers the content on the base (DIPO-577). A row that names another rule stays.
 */
export function clearReadyDecisionBlocks(office: OfficeHandle, key: StoryKey, now: number): number {
  const rows = office.all<{ pr_number: number; failures: string }>(
    `select pr_number, failures from backlog_pr_blocks
     where office_id = $office_id and key = $key and cleared_at is null`,
    { key },
  );
  let cleared = 0;
  for (const row of rows) {
    const failures = JSON.parse(row.failures) as CheckFailure[];
    if (failures.length === 0 || failures.some((failure) => failure.rule !== "ready-decision")) {
      continue;
    }
    cleared += office.run(
      `update backlog_pr_blocks set cleared_at = $now, cleared_by = null
       where office_id = $office_id and key = $key and pr_number = $number and cleared_at is null`,
      { key, number: row.pr_number, now },
    ).changes;
  }
  return cleared;
}

export { backlogCheckBlocked, findPr, openBlocks, openPrs } from "../../records/backlog-pr-reads";
export type {
  BacklogCheckBlock,
  BacklogPrRecord,
  BacklogPrState,
  CheckState,
  OpenBlock,
} from "../../records/backlog-pr-reads";
