// The backlog PRs as the chat's `backlog_prs` tool reads them (0025, DIPO-587): the PRs the office
// recorded with their check state, the stories a failed check blocks (a ready-decision block
// among them) with the structural check's failures, and the lane's journal. Derived from the
// office's rows whenever it is read; it selects only the fields it lists, and no table that holds a
// credential. Text in it comes from tasks and PR titles: a reader quotes it as data.

import type { StoryKey } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import {
  type BacklogPrRecord,
  findPr,
  type LiveJournalEntry,
  type OpenBlock,
  openBlocks,
  openPrs,
  type StoredCheckFailure,
} from "../records/backlog-pr-reads";
import { findStoryByKey } from "../records/story-keys";

const iso = (ms: number): string => new Date(ms).toISOString();

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, 240);

/** Pure: a story key as its id, or the key when the office does not know it. */
export const storyOfKey = (office: OfficeHandle, key: StoryKey): string =>
  findStoryByKey(office, key)?.story ?? key;

/** Pure: one structural-check failure on one line. */
export const failureLine = (failure: StoredCheckFailure): string =>
  `${failure.rule}${failure.task === undefined ? "" : ` (${failure.task})`}: ${oneLine(failure.message)}`;

/** The lines of one recorded PR: its state, the check, the stories it touches and what failed. */
export function prLines(pr: BacklogPrRecord): string[] {
  return [
    `PR #${pr.number} ${pr.state}, branch ${pr.branch}, check ${pr.check}${pr.checkedAt === null ? "" : ` as of ${iso(pr.checkedAt)}`}: ${oneLine(pr.title)}`,
    ...(pr.checkError === null ? [] : [`  the check could not run: ${oneLine(pr.checkError)}`]),
    ...(pr.touched.length === 0 ? [] : [`  touches ${pr.touched.join(", ")}`]),
    ...pr.failures.map((failure) => `  fails ${failureLine(failure)}`),
  ];
}

/** The lines of a journal entry that waits or failed: its operation, state and notice. */
export function journalLine(entry: LiveJournalEntry): string {
  return `op ${entry.opId} ${entry.kind} ${entry.subject}: ${entry.state}${entry.prRef === null ? "" : `, ${entry.prRef}`}${entry.notice === null ? "" : `; ${oneLine(entry.notice)}`} (since ${iso(entry.createdAt)})`;
}

const entryLine = (entry: LiveJournalEntry): string[] => [journalLine(entry)];

export interface BacklogPrFacts {
  /** True while the office has no such PR; only for a PR asked for by number. */
  readonly missing: boolean;
  readonly total: number;
  readonly lines: readonly string[];
}

/**
 * The backlog PRs: with `number` that recorded PR with its blocks and journal entries, without the
 * open PRs, every open block and the lane's live journal. Lists keep their head, `max` items each.
 */
export function backlogPrFacts(
  office: OfficeHandle,
  number: number | undefined,
  max: number,
  journalOf: (key?: StoryKey) => readonly LiveJournalEntry[],
): BacklogPrFacts {
  const cut = <T>(items: readonly T[], lines: (item: T) => string[]): string[] => [
    ...items.slice(0, max).flatMap(lines),
    ...(items.length > max ? [`[cut: ${items.length - max} more]`] : []),
  ];
  const blockLine = (block: OpenBlock): string[] => [
    `- ${storyOfKey(office, block.key)} blocked by PR #${block.pr} since ${iso(block.blockedAt)}: ${block.failures.map(failureLine).join("; ") || "no failure recorded"}`,
  ];
  const journal = journalOf();
  if (number !== undefined) {
    const pr = findPr(office, number);
    if (pr === null) return { missing: true, total: 0, lines: [] };
    const blocks = openBlocks(office, number);
    const mine = journal.filter(
      (entry) => entry.prRef !== null && new RegExp(`(^|\\D)${number}(\\D|$)`).test(entry.prRef),
    );
    return {
      missing: false,
      total: 1,
      lines: [
        ...prLines(pr),
        `blocks of PR #${number} (${blocks.length}):`,
        ...(blocks.length === 0 ? ["none"] : cut(blocks, blockLine)),
        `journal entries of PR #${number} (${mine.length}):`,
        ...(mine.length === 0 ? ["none"] : cut(mine, entryLine)),
      ],
    };
  }
  const prs = openPrs(office);
  const blocks = openBlocks(office);
  return {
    missing: false,
    total: prs.length,
    lines: [
      `open backlog PRs (${prs.length}):`,
      ...(prs.length === 0 ? ["none"] : cut(prs, prLines)),
      `stories a merged PR's failed check blocks (${blocks.length}):`,
      ...(blocks.length === 0 ? ["none"] : cut(blocks, blockLine)),
      `lane journal, entries that wait or failed (${journal.length}):`,
      ...(journal.length === 0 ? ["none"] : cut(journal, entryLine)),
    ],
  };
}
