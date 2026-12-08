// The reads of the office's backlog PRs and the blocks their failed checks left (0010): the rows as
// the engine and the chat's `backlog_prs` and `why` tools (0025, DIPO-587) read them. They live in
// the records layer so a reader below the backlog feature can use them; `backlog/pr/records.ts`
// writes the rows and re-exports these. Every statement binds the office through its handle.

import type { StoryKey } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";

/** A failure of the structural check as stored; the check's own type narrows `rule` to its rules. */
export interface StoredCheckFailure {
  readonly rule: string;
  /** The task the failure is about; absent for a PR-wide failure. */
  readonly task?: string;
  readonly key?: StoryKey;
  readonly message: string;
}

export type BacklogPrState = "open" | "merged" | "closed";
export type CheckState = "pending" | "passed" | "failed";

export interface BacklogPrRecord {
  readonly number: number;
  readonly url: string;
  readonly branch: string;
  readonly title: string;
  readonly state: BacklogPrState;
  /** The head commit the last check ran on, or null before the first. */
  readonly checkedHead: string | null;
  /** The base commit the last check diffed the head against, or null before the first. */
  readonly checkedBase: string | null;
  /** Why the last check could not run, until a check runs again; null otherwise. */
  readonly checkError: string | null;
  readonly check: CheckState;
  readonly failures: readonly StoredCheckFailure[];
  /** The keys of the tasks the last check saw changed. */
  readonly touched: readonly StoryKey[];
  readonly openedAt: number;
  readonly updatedAt: number;
  readonly checkedAt: number | null;
  readonly closedAt: number | null;
}

interface PrRow {
  pr_number: number;
  url: string;
  branch: string;
  title: string;
  state: BacklogPrState;
  checked_head: string | null;
  checked_base: string | null;
  check_error: string | null;
  check_state: CheckState;
  failures: string;
  touched: string;
  opened_at: number;
  updated_at: number;
  checked_at: number | null;
  closed_at: number | null;
}

const COLUMNS = `pr_number, url, branch, title, state, checked_head, checked_base, check_error,
  check_state, failures, touched, opened_at, updated_at, checked_at, closed_at`;

function toRecord(row: PrRow): BacklogPrRecord {
  return {
    number: row.pr_number,
    url: row.url,
    branch: row.branch,
    title: row.title,
    state: row.state,
    checkedHead: row.checked_head,
    checkedBase: row.checked_base,
    checkError: row.check_error,
    check: row.check_state,
    failures: JSON.parse(row.failures) as StoredCheckFailure[],
    touched: JSON.parse(row.touched) as StoryKey[],
    openedAt: row.opened_at,
    updatedAt: row.updated_at,
    checkedAt: row.checked_at,
    closedAt: row.closed_at,
  };
}

export function findPr(office: OfficeHandle, number: number): BacklogPrRecord | null {
  const row = office.get<PrRow>(
    `select ${COLUMNS} from backlog_prs where office_id = $office_id and pr_number = $number`,
    { number },
  );
  return row === null ? null : toRecord(row);
}

/** The office's open backlog PRs, oldest first. */
export function openPrs(office: OfficeHandle): BacklogPrRecord[] {
  return office
    .all<PrRow>(
      `select ${COLUMNS} from backlog_prs where office_id = $office_id and state = 'open'
       order by opened_at, pr_number`,
    )
    .map(toRecord);
}

/** Why `work.run` skips a story: a merged backlog PR failed its check on it. */
export interface BacklogCheckBlock {
  readonly reason: "notRunnable";
  /** The merged backlog PRs whose failed check blocks the story, oldest first. */
  readonly prs: readonly number[];
  readonly failures: readonly StoredCheckFailure[];
}

/**
 * Reports a story a merged backlog PR failed its structural check on, until a later backlog PR
 * that touches it merges with a passing check (0010). `work.run` and the pickup re-check
 * (DIPO-48) skip such a story as `notRunnable`.
 */
export function backlogCheckBlocked(office: OfficeHandle, key: StoryKey): BacklogCheckBlock | null {
  const rows = office.all<{ pr_number: number; failures: string }>(
    `select pr_number, failures from backlog_pr_blocks
     where office_id = $office_id and key = $key and cleared_at is null
     order by blocked_at, pr_number`,
    { key },
  );
  if (rows.length === 0) return null;
  return {
    reason: "notRunnable",
    prs: rows.map((row) => row.pr_number),
    failures: rows.flatMap((row) => JSON.parse(row.failures) as StoredCheckFailure[]),
  };
}

/** One open block a merged backlog PR's failed check left on a story. */
export interface OpenBlock {
  readonly key: StoryKey;
  readonly pr: number;
  readonly failures: readonly StoredCheckFailure[];
  readonly blockedAt: number;
}

/** The office's open blocks, oldest first; only those of PR `number` when it is given. */
export function openBlocks(office: OfficeHandle, number?: number): OpenBlock[] {
  return office
    .all<{ key: string; pr_number: number; failures: string; blocked_at: number }>(
      `select key, pr_number, failures, blocked_at from backlog_pr_blocks
       where office_id = $office_id and cleared_at is null
         and ($number is null or pr_number = $number)
       order by blocked_at, pr_number, key`,
      { number: number ?? null },
    )
    .map((row) => ({
      key: row.key as StoryKey,
      pr: row.pr_number,
      failures: JSON.parse(row.failures) as StoredCheckFailure[],
      blockedAt: row.blocked_at,
    }));
}

/**
 * One entry of the lane's journal that waits or failed, as the chat reads it. The journal is read
 * only inside `backlog/` (0010): the composition root hands the chat the reader.
 */
export interface LiveJournalEntry {
  readonly opId: number;
  readonly key: StoryKey | null;
  readonly kind: string;
  readonly subject: string;
  readonly state: string;
  readonly prRef: string | null;
  readonly notice: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}
