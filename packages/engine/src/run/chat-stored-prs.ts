// What dipo stored of a pull request, for the chat's `pr` and `ci_log` tools (0025): the story PR's
// fact, the backlog PR's record and the stored CI log of the story's run, with the time each was
// stored. Read through the read-only handle; nothing here reaches GitHub or writes.

import type { RunId } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import { storedFeedbackOf } from "../records/open-feedback";
import { latestStoryPr, storyPrByNumber } from "../records/story-prs";
import { activeStoryViews } from "../views/story";

/** A PR as dipo stored it, with when it stored that. */
export interface StoredPr {
  readonly kind: "story" | "backlog-pr";
  readonly number: number;
  readonly url: string;
  /** When the stored fact was last written, in ms. */
  readonly at: number;
  /** The facts, one per line; text from outside is not among them (the title is `title`). */
  readonly title: string;
  readonly lines: readonly string[];
  /** The run of a story PR, whose stored CI log is read; null for a backlog PR. */
  readonly run: RunId | null;
}

/** Pure: `OWNER/REPO` (`HOST/OWNER/REPO` off github.com) of a PR url, or null. */
export function repoOfPullUrl(url: string): string | null {
  const match = /^https:\/\/([^/\s]+)\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)\/pull\/\d+$/.exec(url);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined) return null;
  return match[1].toLowerCase() === "github.com"
    ? `${match[2]}/${match[3]}`
    : `${match[1]}/${match[2]}/${match[3]}`;
}

/** A row of `backlog_prs`, as the chat shows it (the backlog module's own reads are not for this module). */
interface BacklogPrRow {
  url: string;
  branch: string;
  title: string;
  state: string;
  check_state: string;
  check_error: string | null;
  failures: string;
  updated_at: number;
}

/** The story id (DIPO-12) of a story key, or the key when the office's views do not hold it. */
const storyIdOf = (office: OfficeHandle, key: string): string =>
  activeStoryViews(office).find((view) => view.key === key)?.story ?? key;

/** The PR of this office as dipo stored it, a story PR before a backlog PR, or null. */
export function storedPrOf(office: OfficeHandle, number: number): StoredPr | null {
  const story = storyPrByNumber(office, number);
  if (story !== null) {
    return {
      kind: "story",
      number,
      url: story.url,
      at: story.closedAt ?? story.openedAt,
      title: story.title,
      run: story.runId,
      lines: [
        `story PR of ${storyIdOf(office, story.key)}: ${story.state}`,
        `base ${story.base}, branch ${story.branch}, head ${story.headSha.slice(0, 12)}`,
        ...(story.replaces === null || story.replaces === undefined
          ? []
          : [`replaces #${story.replaces}`]),
      ],
    };
  }
  const backlog = office.get<BacklogPrRow>(
    `select url, branch, title, state, check_state, check_error, failures, updated_at
       from backlog_prs where office_id = $office_id and pr_number = $number`,
    { number },
  );
  if (backlog === null) return null;
  return {
    kind: "backlog-pr",
    number,
    url: backlog.url,
    at: backlog.updated_at,
    title: backlog.title,
    run: null,
    lines: [
      `backlog PR: ${backlog.state}`,
      `branch ${backlog.branch}`,
      `dipo's structural check: ${backlog.check_state}${backlog.check_error === null ? "" : ` (could not run: ${backlog.check_error})`}`,
      ...(JSON.parse(backlog.failures) as unknown[]).map(
        (failure) => `- check failure: ${JSON.stringify(failure)}`,
      ),
    ],
  };
}

/** The repository of the office's newest stored PR, a story PR before a backlog PR, or null. */
export function officeRepo(office: OfficeHandle): string | null {
  const row = office.get<{ url: string }>(
    `select url from story_prs where office_id = $office_id order by opened_at desc, rowid desc
      limit 1`,
  );
  if (row !== null) return repoOfPullUrl(row.url);
  const backlog = office.get<{ url: string }>(
    `select url from backlog_prs where office_id = $office_id order by opened_at desc limit 1`,
  );
  return backlog === null ? null : repoOfPullUrl(backlog.url);
}

/** The number of the newest PR of a story, by its id such as DIPO-12, or null. */
export function storyPrNumber(office: OfficeHandle, story: string): number | null {
  const view = activeStoryViews(office).find((candidate) => candidate.story === story);
  return view === undefined ? null : (latestStoryPr(office, view.key)?.number ?? null);
}

/** The stored CI item of a story PR's run: of check `check`, else the newest one; with its time. */
export function storedCiLog(
  office: OfficeHandle,
  run: RunId,
  check: string | undefined,
): { readonly text: string; readonly at: number } | null {
  const items = storedFeedbackOf(office, run).filter(
    (item) =>
      item.source === "ci" &&
      (check === undefined || item.text.startsWith(`Required check ${check} failed`)),
  );
  const newest = items.at(-1);
  return newest === undefined ? null : { text: newest.text, at: newest.createdAt };
}
