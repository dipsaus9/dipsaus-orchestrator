// Conflicts with the base before In Review and the conflict hand-off of a box run (0002, 0008),
// with the conflict marker check at done. For a box run every merge happens in dipo's own git,
// never in the box (0008), and is never left in progress: git's result, markers and all, is
// committed on the story branch from git objects as a catch-up and copied into the box, and the
// worker's resolution comes back as an ordinary part.
//
// - Records (`catch_ups`). Every merge dipo made into a story branch is recorded
//   with the base commit, the tip it was made on, the merge commit and the conflicted paths (a
//   catch-up of the poll or the sync before In Review). This is the list of paths the check at
//   done reads. A conflict the poll finds while the story is In Review is recorded as `found`,
//   told once per base commit and shown on the story detail (`baseConflictOf`), and merged at that
//   poll as a conflict hand-off with one fix round (`BaseCatchUps.inReview`, DIPO-464); a later
//   check that finds none clears it (`cleared`).
// - The merge of a moved base (`mergeOutsideBox`, DIPO-464). Before a resumed or fix round session,
//   a base that moved is merged into the branch outside the box, clean or conflicted, and copied
//   into the box before the worker starts (`run/base-merges.ts`).
// - Merges outside the box (DIPO-324). The auto-merge's conflict hand-off merges the base into the
//   branch in dipo's own git while the story waits In Review, with no box turn. Such a merge is recorded as one the box
//   still lacks (`box_copy` `pending`, `pendingBoxCopy`); the run's next developer
//   session copies what the branch got since the tip of the oldest such merge into the box before
//   the worker starts (`RunResumerDeps.boxSync`, `BoxCollisions.copyPending`), and no part is taken
//   while one is pending (`BoxPartsDeps.behind`): a part against that tip would undo the merge.
// - One story, one branch. Records and hand-offs are read by the story and its branch across runs
//   (`storyMerges`, `handOffState`): a re-claim of a kept branch is a new run, and its branch
//   still holds what the earlier runs' merges left. The claim of a reused branch merges nothing
//   (0010: it is reused at its kept tip); the sync at done does, so its conflicts are hand-offs too.
// - At done (`StoryConflicts.atDone`, in the run's held turn of parts after the last part, before
//   its end is claimed). First the check of what is left unresolved (`unresolvedAt`): a recorded
//   content-conflicted path, or any path added or renamed since a conflicted merge, whose blob on
//   the tip holds a conflict marker line (git's own markers, read with `git grep -a` from git
//   objects, a NUL byte included; a lone `=======` only beside a `<<<<<<< ` or `>>>>>>> ` line),
//   and a binary, modify/delete or file vs folder conflict whose path is unchanged since the
//   merge, keeps the story from In Review, so from the PR too: it is report gate feedback naming
//   the files and lines (0002), counted against the tier loops like any report gate refusal
//   (`verify-commit.ts`), and the refusal at the loop cap parks `verify-failing`. Then the
//   fetch and the sync (`BoxCollisions.syncInTurn`): `git merge-tree --write-tree` of the tip and
//   the base, and a merge only on a conflict (0002), the same for every story. A conflict is
//   committed as git left it, copied into the box, recorded, and sent to the worker as one conflict item (its paths and hunks within the item
//   budget, signed over the base commit and the sorted paths). A conflict in a path the worker
//   cannot write parks `conflict` and merges nothing. A merge whose only conflict was the story's
//   task file moves the story to review at the merged head; CI on that head is its verify (0008),
//   so dipo runs none.
// - Hand-offs (`run_steps` kind `conflict`, values `start <n> <commit>`, `failed <n> <why>` and
//   `resolved <n>`). A recorded conflicted merge starts hand-off n. A blocked report while it is
//   open fails it. The failed hand-off that reaches the run's conflict cap
//   (`caps.conflictAttempts`, snapshot as `runs.conflict_cap`) parks `conflict` with the
//   paths, the merge kept on the branch and in the box. A done without markers resolves the open
//   hand-off; markers left at done are the report gate's (see above), not a failed hand-off. `run_outcomes.conflict_handoffs` counts the hand-offs started.
// - The resume of a `conflict` park (`ConflictResumes`, DIPO-324, 0020 and 0008). Every
//   merge of a box run happens in dipo's own git and is never left in progress; the resume
//   prepares the first message before the new session, whose start merges a base that moved and
//   copies every merge the box lacks into it. Git and the run's hand-offs decide which case it is,
//   never the park's detail:
//   - A kept merge (its failed hand-offs reached the cap): the merge is committed on the branch
//     and in the box. A new hand-off starts (the resume's `conflictHandoff` grant raised the
//     cap), and the first message is the conflict item rebuilt from git: what of dipo's
//     conflicted merges the tip has not resolved, with its hunks at the tip. When the base moved
//     since, the committed merge cannot be undone without a forced push, so dipo merges the base
//     again on top of it before the session (`BaseCatchUps.beforeSession`, DIPO-464).
//   - Otherwise the merge of the base is planned again first; a path the worker cannot
//     write that still conflicts parks the story again at once, and a base that moved is merged
//     before the session, clean or conflicted (`BaseCatchUps.beforeSession`).
//   - The remote branch holds commits the branch lacks (a rejected push): before the session dipo
//     merges those commits into the branch in its own git (git's result, markers and all, as a
//     catch-up commits it) and pushes, never forced. The merge waits as one the box lacks
//     (`box_copy`), so the session's start copies it into the box before the worker runs, and no
//     part is ever taken against the old tip: a part handed early cannot meet the rejected push
//     again. The first message names those commits (subject, author, files) and the conflict item
//     when git could not merge cleanly.

import { mkdtemp, realpath, rm } from "node:fs/promises";
import { join } from "node:path";

import type { OfficeId, RunId, StoryKey } from "@dipsaus-orchestrator/contract";

import {
  baseRefOf,
  boxChangesOf,
  outsideFolders,
  type CatchUpFound,
  type CatchUpMerged,
  type CatchUpPlan,
  CONFLICT_FILE_READ_MAX,
  type ConflictFile,
  conflictFeedbackItem,
  conflicted,
  fileHunks,
  markersAt,
  markersLeftText,
  planCatchUp,
  SHOWN_PATHS_MAX,
  shownPaths,
  type SyncOutcome,
} from "../box/collisions";
import { cleanDoorText } from "../box/door";
import type { PartRun } from "../box/parts";
import { appendEntries, type NewEntry } from "../changelog/log";
import type { OfficeConfig } from "../config";
import type { OfficeHandle } from "../db/office";
import type { GitSession, OfficeGit } from "../git/office";
import { moveBranch, type PushResult, pushBranch } from "../git/write";
import parkedTemplate from "../prompts/feedback/parked.md" with { type: "text" };
import { neutraliseTags, renderTemplate } from "../prompts/templates";
import type { StoryStore } from "../story-store/store";
import { withWorkViews } from "../views/work";

import { runCaps } from "../records/caps";
import type { ConflictPrepared, ConflictResumer } from "./park-resume";
import { type ParkStore, runHeldByPark } from "../records/park-state";
import { appendRunStep, findRun, type StoredRun } from "../records/run-records";
import { recordBranchPush } from "../records/story-prs";

/** `engine.notice` codes of conflicts. */
export const CONFLICT_NOTICES = {
  /** A conflict with the base found while the story is In Review (0002). */
  inReview: "conflict.inReview",
} as const;

/** The conflict cap of a run that has no snapshot: `caps.conflictAttempts`' default. */
export const CONFLICT_CAP_DEFAULT = 2;

// ---- records -------------------------------------------------------------------------------------

/** A stored row of `catch_ups`. */
export interface StoredCatchUp {
  readonly catchUpId: number;
  readonly kind: "merged" | "found";
  readonly base: string;
  readonly onto: string;
  readonly tip: string;
  readonly commit: string | null;
  readonly conflicts: readonly ConflictFile[];
  readonly at: number;
}

interface CatchUpRow {
  catch_up_id: number;
  kind: "merged" | "found";
  base: string;
  onto_sha: string;
  tip_sha: string;
  commit_sha: string | null;
  conflicts: string;
  at: number;
}

function toCatchUp(row: CatchUpRow): StoredCatchUp {
  return {
    catchUpId: row.catch_up_id,
    kind: row.kind,
    base: row.base,
    onto: row.onto_sha,
    tip: row.tip_sha,
    commit: row.commit_sha,
    conflicts: JSON.parse(row.conflicts) as ConflictFile[],
    at: row.at,
  };
}

/** Inside the caller's transaction: one row of `catch_ups`; returns it. */
export function recordCatchUp(
  office: OfficeHandle,
  runId: RunId | string,
  input: {
    readonly kind: "merged" | "found";
    readonly base: string;
    readonly onto: string;
    readonly tip: string;
    readonly commit: string | null;
    readonly conflicts: readonly ConflictFile[];
    /** `pending` for a merge dipo made outside the run's box (DIPO-324). */
    readonly boxCopy?: "pending" | null;
  },
  at: number,
): StoredCatchUp {
  const id =
    office.get<{ id: number }>(
      `select coalesce(max(catch_up_id), 0) + 1 as id from catch_ups
        where office_id = $office_id and run_id = $run`,
      { run: runId },
    )?.id ?? 1;
  office.run(
    `insert into catch_ups (office_id, run_id, catch_up_id, kind, base, onto_sha, tip_sha,
       commit_sha, conflicts, at, box_copy)
     values ($office_id, $run, $id, $kind, $base, $onto, $tip, $commit, $conflicts, $at,
       $box_copy)`,
    {
      run: runId,
      id,
      kind: input.kind,
      base: input.base,
      onto: input.onto,
      tip: input.tip,
      commit: input.commit,
      conflicts: JSON.stringify(
        [...input.conflicts].toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
      ),
      at,
      box_copy: input.boxCopy ?? null,
    },
  );
  return catchUpsOf(office, runId).at(-1) as StoredCatchUp;
}

/**
 * The merges dipo committed on the run's branch outside its box that the box has not received
 * yet (DIPO-324): the branch tip the oldest was made on, from which the box's files are behind
 * the branch, and the rows. Null when the box holds every merge.
 */
export function pendingBoxCopy(
  office: OfficeHandle,
  runId: RunId | string,
): {
  readonly from: string;
  readonly ids: readonly number[];
  /** What was merged: the bases' names, in order, each once. */
  readonly bases: readonly string[];
} | null {
  const rows = office.all<{ catch_up_id: number; tip_sha: string; base: string }>(
    `select catch_up_id, tip_sha, base from catch_ups where office_id = $office_id and run_id = $run
      and kind = 'merged' and box_copy = 'pending' order by catch_up_id`,
    { run: runId },
  );
  const first = rows[0];
  return first === undefined
    ? null
    : {
        from: first.tip_sha,
        ids: rows.map((row) => row.catch_up_id),
        bases: [...new Set(rows.map((row) => row.base))],
      };
}

/** Inside the caller's transaction: the merges `ids` of the run reached its box. */
export function markBoxCopied(
  office: OfficeHandle,
  runId: RunId | string,
  ids: readonly number[],
): void {
  for (const id of ids) {
    office.run(
      `update catch_ups set box_copy = 'done' where office_id = $office_id and run_id = $run
        and catch_up_id = $id and box_copy = 'pending'`,
      { run: runId, id },
    );
  }
}

/** The run's `catch_ups` rows, oldest first. */
export function catchUpsOf(office: OfficeHandle, runId: RunId | string): StoredCatchUp[] {
  return office
    .all<CatchUpRow>(
      `select catch_up_id, kind, base, onto_sha, tip_sha, commit_sha, conflicts, at from catch_ups
        where office_id = $office_id and run_id = $run order by catch_up_id`,
      { run: runId },
    )
    .map(toCatchUp);
}

/**
 * The merges dipo made into the run's branch, oldest first, by every run of the same story on the
 * same branch: a re-claim of a kept branch is a new run, and the conflicts its branch still holds
 * come from the merges of the runs before it (DIPO-149).
 */
export function storyMerges(office: OfficeHandle, runId: RunId | string): StoredCatchUp[] {
  return office
    .all<CatchUpRow>(
      `select c.catch_up_id, c.kind, c.base, c.onto_sha, c.tip_sha, c.commit_sha, c.conflicts, c.at
        from catch_ups c
        join runs r on r.office_id = c.office_id and r.run_id = c.run_id
        join runs me on me.office_id = c.office_id and me.run_id = $run
        where c.office_id = $office_id and c.kind = 'merged'
          and (c.run_id = $run or (r.key is me.key and r.branch is me.branch))
        order by r.started_at, r.rowid, c.catch_up_id`,
      { run: runId },
    )
    .map(toCatchUp);
}

/** The conflicted paths of every merge dipo made into the run's branch (`storyMerges`), sorted. */
export function recordedConflictPaths(office: OfficeHandle, runId: RunId | string): string[] {
  const paths = new Set<string>();
  for (const row of storyMerges(office, runId)) {
    for (const file of row.conflicts) paths.add(file.path);
  }
  return [...paths].toSorted();
}

/** What of dipo's conflicted merges the branch tip has not resolved (`unresolvedAt`). */
export interface Unresolved {
  /** Files holding conflict marker lines, with their line numbers. */
  readonly markers: ReadonlyMap<string, readonly number[]>;
  /** Binary, modify/delete and file vs folder conflicts whose path is unchanged since the merge. */
  readonly unchanged: readonly ConflictFile[];
}

/**
 * What the tip `tip` has not resolved of `merges`' conflicts, read from git objects (DIPO-149):
 * conflict markers in the recorded paths and in every path added or renamed since a conflicted
 * merge (a conflicted file moved elsewhere keeps its markers); and each conflict of another kind
 * whose path at the tip is what the merge commit held (git's own result, untouched).
 */
export async function unresolvedAt(
  session: GitSession,
  tip: string,
  merges: readonly StoredCatchUp[],
): Promise<Unresolved> {
  const repo = session.repository;
  const scan = new Set<string>();
  const unchanged: ConflictFile[] = [];
  const blob = async (commit: string, path: string): Promise<string | null> => {
    const found = await session.step(repo, [
      "rev-parse",
      "--verify",
      "--quiet",
      `${commit}:${path}`,
    ]);
    return found.code === 0 ? found.stdout.trim() : null;
  };
  for (const row of merges) {
    if (row.commit === null || row.conflicts.length === 0) continue;
    const commit = row.commit;
    const known = (await session.step(repo, ["cat-file", "-e", `${commit}^{commit}`])).code === 0;
    for (const file of row.conflicts) {
      if (file.kind === "content") scan.add(file.path);
      else if (known && (await blob(commit, file.path)) === (await blob(tip, file.path))) {
        unchanged.push(file);
      }
    }
    if (!known) continue;
    const moved = await session.ok(repo, [
      "diff",
      "--name-only",
      "-z",
      "-M",
      "--diff-filter=AR",
      commit,
      tip,
      "--",
    ]);
    for (const path of moved.split("\0")) if (path !== "") scan.add(path);
  }
  const markers: ReadonlyMap<string, readonly number[]> =
    scan.size === 0 ? new Map() : await markersAt(session, tip, [...scan].toSorted());
  const seen = new Set<string>();
  return {
    markers,
    unchanged: unchanged.filter((file) => {
      if (seen.has(file.path) || markers.has(file.path)) return false;
      seen.add(file.path);
      return true;
    }),
  };
}

/**
 * The conflict with the base the story's newest run was found to have while In Review, unless a
 * merge dipo made since handled it: for `story.detail` (0002).
 */
export function baseConflictOf(
  office: OfficeHandle,
  key: StoryKey,
): {
  readonly base: string;
  readonly onto: string;
  readonly paths: string[];
  readonly at: number;
} | null {
  const run = office.get<{ run_id: string }>(
    `select run_id from runs where office_id = $office_id and key = $key and kind = 'story'
      order by started_at desc, rowid desc limit 1`,
    { key },
  );
  if (run === null) return null;
  const last = catchUpsOf(office, run.run_id).at(-1);
  if (last === undefined || last.kind !== "found") return null;
  return {
    base: last.base,
    onto: last.onto,
    paths: last.conflicts.map((file) => file.path),
    at: last.at,
  };
}

/**
 * The story runs of the office open at In Review with no active period (DIPO-373), with a
 * live claim and no open park. The poll checks their tips against the base (0002). A
 * story that is Done is left out (DIPO-332): its own PR merged into the base, or its status reads
 * Done (the close-out commit on its branch, or the base's after a release). Its claim
 * may stay live while its teardown waits, but it is not In Review, and the base holds its work.
 */
export function inReviewRunIds(stories: ParkStore, office: OfficeHandle): RunId[] {
  return office
    .all<{ run_id: string }>(
      `select r.run_id from runs r
        where r.office_id = $office_id and r.kind = 'story' and r.ended_at is not null
          and r.end_kind is null
          and exists (select 1 from claims c where c.office_id = r.office_id
            and c.run_id = r.run_id and c.released_at is null)
          and not exists (select 1 from story_prs s where s.office_id = r.office_id
            and s.run_id = r.run_id and s.state = 'merged')
          and not exists (select 1 from backlog_mirror m where m.office_id = r.office_id
            and m.key = r.key and m.kind = 'task' and m.status = 'Done')
        order by r.ended_at, r.run_id`,
    )
    .filter((row) => !runHeldByPark(stories, office, row.run_id))
    .map((row) => row.run_id as RunId);
}

// ---- hand-offs -----------------------------------------------------------------------------------

/** Where the run's conflict hand-offs stand, from its `conflict` steps. */
export interface HandOffState {
  /** The newest hand-off's number; 0 before the first. */
  readonly current: number;
  /** True while the newest hand-off has neither failed nor been resolved. */
  readonly open: boolean;
  /** The failed hand-offs of the run: what the conflict cap counts. */
  readonly failed: number;
}

/**
 * Pure: the hand-off state of `conflict` step values, oldest first. With `mine`, a failure counts
 * only where `mine` is not false: an earlier run's failures do not use a new run's cap.
 */
export function handOffStateOf(
  values: readonly string[],
  mine: readonly boolean[] = [],
): HandOffState {
  let current = 0;
  let open = false;
  let failed = 0;
  for (const [at, value] of values.entries()) {
    const [event = "", n = ""] = value.split(" ");
    const number = Number(n);
    if (!Number.isInteger(number)) continue;
    if (event === "start") {
      current = Math.max(current, number);
      open = true;
    } else if (number === current && open) {
      if (event === "failed") {
        if (mine[at] !== false) failed += 1;
        open = false;
      }
      if (event === "resolved") open = false;
    }
  }
  return { current, open, failed };
}

/**
 * The run's hand-off state, from the `conflict` steps of every run of the same story on the same
 * branch: a re-claim of a kept branch continues an open hand-off (DIPO-149), and only its own
 * failures count toward its cap.
 */
export function handOffState(office: OfficeHandle, runId: RunId | string): HandOffState {
  const rows = office.all<{ value: string; run_id: string }>(
    `select s.value, s.run_id from run_steps s
      join runs r on r.office_id = s.office_id and r.run_id = s.run_id
      join runs me on me.office_id = s.office_id and me.run_id = $run
      where s.office_id = $office_id and s.kind = 'conflict'
        and (s.run_id = $run or (r.key is me.key and r.branch is me.branch))
      order by r.started_at, r.rowid, s.step`,
    { run: runId },
  );
  return handOffStateOf(
    rows.map((row) => row.value),
    rows.map((row) => row.run_id === runId),
  );
}

/** Inside the caller's transaction: a hand-off event of the run (see the file comment). */
export function appendHandOff(
  office: OfficeHandle,
  runId: RunId | string,
  event:
    | { readonly kind: "start"; readonly n: number; readonly commit: string }
    | { readonly kind: "resolved"; readonly n: number }
    | { readonly kind: "failed"; readonly n: number; readonly why: "blocked" },
  at: number,
): void {
  const value =
    event.kind === "start"
      ? `start ${event.n} ${event.commit}`
      : event.kind === "failed"
        ? `failed ${event.n} ${event.why}`
        : `${event.kind} ${event.n}`;
  appendRunStep(office, runId as RunId, "conflict", value, at);
}

/** The run's conflict cap: its snapshot plus grants, else `fallback`. */
export function conflictCapOf(office: OfficeHandle, run: StoredRun, fallback: number): number {
  return runCaps(office, run).conflictCap ?? fallback;
}

/**
 * The park of the failed hand-off that reached the cap (0002), or, with `capped`, of a
 * done turn that crossed a run cap before the conflict could be handed over.
 */
function capPark(paths: readonly string[], failed: number, cap: number, capped = false) {
  const kept =
    "dipo's merge of the base stays on the branch and in the box for the worker to finish.";
  return {
    reason: "conflict" as const,
    detail: capped
      ? `the done turn crossed a run cap before the conflict could be handed over to the worker; conflict markers or unresolved paths remain in ${shownPaths(paths)}. ${kept}`
      : `${failed} conflict hand-off${failed === 1 ? "" : "s"} failed (the conflict cap is ${cap}); conflict markers or unresolved paths remain in ${shownPaths(paths)}. ${kept}`,
  };
}

/** The paths `left` holds unresolved, sorted. */
export function unresolvedPaths(left: Unresolved): string[] {
  return [
    ...new Set([...left.markers.keys(), ...left.unchanged.map((file) => file.path)]),
  ].toSorted();
}

/**
 * A blocked report of the run's worker (0002, 0020): inside the caller's transaction, the open
 * hand-off is judged on the branch tip, after the turn's parts. `unresolved` is what the tip leaves
 * unresolved (`unresolvedPaths`): none resolves the hand-off, some fail it; null means the tip
 * could not be judged and the hand-off fails. Returns the park that replaces the blocked one when
 * a failure reaches the cap, naming the paths unresolved at the tip, else null (the blocked park
 * goes ahead).
 */
export function blockedHandOff(
  office: OfficeHandle,
  runId: RunId | string,
  at: number,
  unresolved: readonly string[] | null,
  fallbackCap = CONFLICT_CAP_DEFAULT,
): ReturnType<typeof capPark> | null {
  const run = findRun(office, runId as RunId);
  if (run === null) return null;
  const state = handOffState(office, runId);
  if (!state.open) return null;
  if (unresolved !== null && unresolved.length === 0) {
    appendHandOff(office, runId, { kind: "resolved", n: state.current }, at);
    return null;
  }
  appendHandOff(office, runId, { kind: "failed", n: state.current, why: "blocked" }, at);
  const cap = conflictCapOf(office, run, fallbackCap);
  return state.failed + 1 >= cap
    ? capPark(unresolved ?? recordedConflictPaths(office, runId), state.failed + 1, cap)
    : null;
}

// ---- the service ---------------------------------------------------------------------------------

/** What the check at done decided (`StoryConflicts.atDone`). */
export type DoneConflictDecision =
  /** On to In Review at `tip`: the last part's commit, or the clean merge on top of it. */
  | { readonly kind: "go"; readonly tip: string }
  /** The worker's next message, a conflict hand-off; the story stays In Progress. */
  | { readonly kind: "feedback"; readonly text: string }
  /** Markers left at done: report gate feedback against the tier loops (0002). */
  | { readonly kind: "markers"; readonly text: string }
  | {
      readonly kind: "park";
      readonly reason: "conflict" | "scope-violation";
      readonly detail: string;
    }
  /** The run stopped going on meanwhile; that decision stands. */
  | { readonly kind: "stopped" };

export interface StoryConflictsDeps {
  readonly clock: { now(): number };
  readonly offices: {
    get(office: OfficeId): OfficeHandle | undefined;
    config(office: OfficeId): OfficeConfig | undefined;
  };
  readonly git: (office: OfficeId) => OfficeGit | undefined;
  /**
   * The sync of a box run in its held turn (`BoxCollisions.syncInTurn`); without it no sync runs
   * at done, only the marker check.
   */
  readonly sync?: (runId: string) => Promise<SyncOutcome>;
  readonly onChanged?: (office: OfficeId) => void;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class StoryConflicts {
  readonly #deps: StoryConflictsDeps;

  constructor(deps: StoryConflictsDeps) {
    this.#deps = deps;
  }

  /** What the tip leaves unresolved of the story's conflicted merges; null when none was made or no git. */
  async #left(office: OfficeHandle, run: StoredRun, tip: string): Promise<Unresolved | null> {
    const git = this.#deps.git(office.officeId as OfficeId);
    if (git === undefined) return null;
    const merges = storyMerges(office, run.runId).filter((row) => row.conflicts.length > 0);
    if (merges.length === 0) return null;
    return git.run((session) => unresolvedAt(session, tip, merges));
  }

  /**
   * The paths the branch tip `tip` leaves unresolved: the one check of done and of a blocked
   * report (DIPO-566). Empty when nothing is, null when the tip cannot be judged.
   */
  async unresolvedAt(office: OfficeHandle, run: StoredRun, tip: string): Promise<string[] | null> {
    if (this.#deps.git(office.officeId as OfficeId) === undefined) return null;
    const left = await this.#left(office, run, tip);
    return left === null ? [] : unresolvedPaths(left);
  }

  /**
   * The check at done of a box run (see the file comment), in the run's held turn of parts after
   * the last part at `tip`, before its end is claimed. `capped`: the done turn crossed a run cap,
   * so no turn is left for feedback.
   */
  async atDone(input: {
    readonly office: OfficeHandle;
    readonly run: StoredRun;
    readonly tip: string;
    readonly capped: boolean;
  }): Promise<DoneConflictDecision> {
    const { office, run, tip } = input;
    const officeId = office.officeId as OfficeId;
    const git = this.#deps.git(officeId);
    if (git === undefined || run.branch === null || run.story === null) {
      return { kind: "go", tip };
    }
    // 1. What the tip has not resolved of dipo's conflicted merges into this branch, by this run
    // or one before it on the same branch (DIPO-291, DIPO-149).
    const left = await this.#left(office, run, tip);
    if (left !== null && (left.markers.size > 0 || left.unchanged.length > 0)) {
      return { kind: "markers", text: markersLeftText(left.markers, left.unchanged) };
    }
    this.#write(office, () => {
      const state = handOffState(office, run.runId);
      if (state.open) {
        appendHandOff(office, run.runId, { kind: "resolved", n: state.current }, this.#now());
      }
      return [];
    });
    // 2. The fetch and the sync before In Review (0002).
    const sync = this.#deps.sync;
    if (sync === undefined) return { kind: "go", tip };
    const fetched = await git.fetch();
    if (!fetched.ok) {
      this.#deps.warn?.("the fetch before In Review failed; dipo checks against the base it has", {
        run: run.runId,
        reason: fetched.error.message,
      });
    }
    const outcome = await sync(run.runId);
    switch (outcome.kind) {
      case "none":
        return { kind: "go", tip };
      case "stopped":
        return { kind: "stopped" };
      case "park":
        return { kind: "park", ...outcome.park };
      case "merged":
        if (outcome.item === null) return { kind: "go", tip: outcome.head };
        if (input.capped) {
          // No turn is left to hand the conflict over: the merge waits in the box and on the branch.
          const cap = conflictCapOf(office, run, this.#fallbackCap(officeId));
          return {
            kind: "park",
            ...capPark(
              outcome.merged.conflicts.map((file) => file.path),
              handOffState(office, run.runId).failed,
              cap,
              true,
            ),
          };
        }
        return { kind: "feedback", text: outcome.item.text };
    }
  }

  /**
   * A merge dipo made into the run's branch (`BoxCollisions` `recorded`, and the auto-merge's
   * conflict hand-off): recorded, and a conflicted one starts a hand-off.
   */
  async recorded(run: PartRun, merged: CatchUpMerged): Promise<void> {
    const office = this.#deps.offices.get(run.office);
    if (office === undefined) return;
    this.#write(office, () => {
      const at = this.#now();
      recordCatchUp(
        office,
        run.runId,
        {
          kind: "merged",
          base: merged.base,
          onto: merged.onto,
          tip: merged.tip,
          commit: merged.commit,
          conflicts: merged.conflicts,
          // A merge dipo made outside the box waits to be copied into it (DIPO-324).
          ...(merged.outsideBox === true ? { boxCopy: "pending" as const } : {}),
        },
        at,
      );
      if (merged.conflicts.length > 0) {
        const n = handOffState(office, run.runId).current + 1;
        appendHandOff(office, run.runId, { kind: "start", n, commit: merged.commit }, at);
      }
      return [];
    });
  }

  /**
   * A conflict the poll found while the story is In Review (`BoxCollisions` `found`): recorded and
   * told once per base commit, shown on the story detail until dipo's merge of the base, which the
   * daemon starts right after it (`BaseCatchUps.inReview`, DIPO-464).
   */
  found(run: PartRun, found: CatchUpFound): void {
    const office = this.#deps.offices.get(run.office);
    if (office === undefined) return;
    this.#write(office, () => {
      const last = catchUpsOf(office, run.runId).at(-1);
      if (last?.kind === "found" && last.onto === found.onto && last.tip === found.tip) return [];
      recordCatchUp(office, run.runId, { kind: "found", ...found, commit: null }, this.#now());
      const stored = findRun(office, run.runId as RunId);
      const paths = found.conflicts.map((file) => file.path);
      return [
        {
          type: "engine.notice",
          ...(stored?.key == null ? {} : { key: stored.key }),
          run: run.runId as RunId,
          delta: {
            level: "warn",
            code: CONFLICT_NOTICES.inReview,
            text: `${run.story} is In Review, and ${found.base} at ${found.onto.slice(0, 12)} conflicts with its branch in ${shownPaths(paths)}. dipo merges the base into its branch now and hands the conflict to its worker in a fix round.`,
          },
        },
      ];
    });
  }

  /**
   * A conflict cleared: a later check of the story In Review found none, so the conflict it found
   * before no longer shows (`BoxCollisions` `cleared`).
   */
  cleared(run: PartRun): void {
    const office = this.#deps.offices.get(run.office);
    if (office === undefined) return;
    this.#write(office, () => {
      office.run(
        "delete from catch_ups where office_id = $office_id and run_id = $run and kind = 'found'",
        { run: run.runId },
      );
      return [];
    });
  }

  #fallbackCap(officeId: OfficeId): number {
    return this.#deps.offices.config(officeId)?.caps.conflictAttempts ?? CONFLICT_CAP_DEFAULT;
  }

  #now(): number {
    return this.#deps.clock.now();
  }

  #write(office: OfficeHandle, fn: () => readonly NewEntry[]): void {
    const at = this.#now();
    const appended = office.immediate(() => {
      const entries = withWorkViews(office, fn());
      appendEntries(office, entries, { at });
      return entries.length;
    });
    if (appended > 0) this.#deps.onChanged?.(office.officeId as OfficeId);
  }
}

// ---- the merge outside the box -------------------------------------------------------------------

/** The prefix of the scratch folder of a merge outside the box in dipo's temp root. */
export const OUTSIDE_MERGE_PREFIX = "dipo-outside-merge-";

/** What `mergeOutsideBox` needs. */
export interface OutsideMergeDeps {
  /** The story store: the story's own file and its folders at a tip. */
  readonly stories: Pick<StoryStore, "fileAt" | "storyFolders">;
  readonly clock: { now(): number };
  /** dipo's temp root: the scratch folder of a task-file resolution is made in it. */
  readonly tmpRoot: string;
  /**
   * Writes the story's status back on its branch after a merge took the other side's version of
   * its task file (the single field write path).
   */
  readonly restoreStatus?: (office: OfficeId, run: StoredRun) => Promise<unknown>;
}

/** What a merge outside the box did (`mergeOutsideBox`). */
export type OutsideMerge =
  /** Nothing merged: the branch holds `base`, or (with `conflictsOnly`) it merges cleanly. */
  | { readonly kind: "none" }
  /** The merge conflicts in paths the worker cannot write; nothing merged (0002). */
  | { readonly kind: "unwritable"; readonly onto: string; readonly paths: readonly string[] }
  | {
      readonly kind: "merged";
      readonly onto: string;
      readonly tip: string;
      readonly commit: string;
      /** The conflicts left for the worker; empty for a clean merge. */
      readonly conflicts: readonly ConflictFile[];
      /** The paths the merge changed against the tip, outside the story folders, sorted. */
      readonly files: readonly string[];
      /**
       * The story-folder files the box gets with the merge (DIPO-551): what differs between the
       * story folders it holds and the merge's, the story's own task file apart; sorted.
       */
      readonly storyFiles: readonly string[];
      /** The content conflicts' hunks at the merge. */
      readonly hunks: readonly string[];
      readonly push: PushResult;
    };

/**
 * The merge of `base` (`ref`) into the run's branch in dipo's own git, outside the box (0002,
 * 0008, DIPO-324, DIPO-464): the box run's catch-up, made from git objects (`planCatchUp`), clean
 * or with git's conflicts as git left them, recorded as a merge the box still lacks (`box_copy`
 * `pending`, before the branch moves, so a crash never leaves a merge the box would undo), the
 * branch moved in the same item of the office git queue, the task file's status written back when the merge took the other side's version
 * of it, and pushed without force. The run's next developer session copies it into the box
 * (`RunResumerDeps.boxSync`). With `conflictsOnly` a clean merge merges nothing.
 */
export async function mergeOutsideBox(
  deps: OutsideMergeDeps,
  office: OfficeHandle,
  git: OfficeGit,
  run: StoredRun,
  base: { readonly name: string; readonly ref: string; readonly conflictsOnly: boolean },
): Promise<OutsideMerge> {
  if (run.branch === null || run.story === null || run.startSha === null) return { kind: "none" };
  const branch = run.branch;
  const input = { branch, startSha: run.startSha, story: run.story, base: base.name };
  const scratch = await realpath(await mkdtemp(join(deps.tmpRoot, OUTSIDE_MERGE_PREFIX)));
  const subject = `Merge ${base.name} into ${branch}`;
  let planned;
  try {
    // Planned, recorded and moved in one item of the office git queue, so no other merge or part
    // moves the branch in between.
    planned = await git.run(async (session) => {
      const plan = await planCatchUp(session, {
        ...input,
        stories: deps.stories,
        baseRef: base.ref,
        write: true,
        scratch,
        ciChange: run.ciChange === true,
      });
      if (plan.kind !== "merge" || plan.commit === null) return { plan, changes: null, hunks: [] };
      if (base.conflictsOnly && !conflicted(plan)) return { plan, changes: null, hunks: [] };
      const commit = plan.commit;
      const changes = await boxChangesOf(session, plan.tip, commit, deps.stories, {
        story: run.story as string,
        startSha: run.startSha as string,
        ...(run.boxViewSha == null ? {} : { viewSha: run.boxViewSha }),
      });
      const content = plan.conflicts.filter((file) => file.kind === "content");
      const hunks = await hunksAt(
        session,
        commit,
        content.map((file) => file.path),
      );
      // Recorded before the branch moves: a crash never leaves a merge the box would undo.
      const row = office.immediate(() =>
        recordCatchUp(
          office,
          run.runId,
          {
            kind: "merged",
            base: base.name,
            onto: plan.onto,
            tip: plan.tip,
            commit,
            conflicts: plan.conflicts,
            boxCopy: "pending",
          },
          deps.clock.now(),
        ),
      );
      if (!(await moveBranch(session, branch, commit, plan.tip, subject))) {
        office.immediate(() => forgetCatchUp(office, run.runId, row.catchUpId));
        throw new Error(`the branch ${branch} moved while dipo merged ${base.name} into it`);
      }
      if (plan.conflicts.length > 0) {
        writeOffice(deps.clock, office, () => {
          const n = handOffState(office, run.runId).current + 1;
          appendHandOff(office, run.runId, { kind: "start", n, commit }, deps.clock.now());
          return [];
        });
      }
      return { plan, changes, hunks };
    });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  const { plan, changes, hunks } = planned;
  if (plan.kind === "unwritable") return { kind: "unwritable", onto: plan.onto, paths: plan.paths };
  if (plan.kind !== "merge" || plan.commit === null || changes === null) return { kind: "none" };
  const commit = plan.commit;
  if (plan.taskFile !== null) await deps.restoreStatus?.(office.officeId as OfficeId, run);
  const push = await git
    .run((session) => pushBranch(session, git.settings.remote, branch))
    .catch((error: unknown) => ({ pushed: false, rejected: false, error: messageOf(error) }));
  // Every story-branch push is recorded on its claim (DIPO-315).
  office.immediate(() => recordBranchPush(office, branch, push, deps.clock.now()));
  const files = outsideFolders(changes);
  return {
    kind: "merged",
    onto: plan.onto,
    tip: plan.tip,
    commit,
    conflicts: plan.conflicts,
    files,
    storyFiles: changes.inFolders,
    hunks,
    push,
  };
}

/** Inside the caller's transaction: the run's catch-up `id` removed (a merge that never landed). */
function forgetCatchUp(office: OfficeHandle, runId: RunId | string, id: number): void {
  office.run(
    "delete from catch_ups where office_id = $office_id and run_id = $run and catch_up_id = $id",
    { run: runId, id },
  );
}

/** Inside one transaction of `office`: `fn`'s entries appended. */
function writeOffice(
  clock: { now(): number },
  office: OfficeHandle,
  fn: () => readonly NewEntry[],
): void {
  const at = clock.now();
  office.immediate(() => {
    const entries = withWorkViews(office, fn());
    appendEntries(office, entries, { at });
  });
}

// ---- the resume of a conflict park -----------------------------------------------------------

/** How many commits only the remote branch holds the first message of a resumed push names. */
export const REMOTE_COMMITS_SHOWN = 20;

/** What `ConflictResumes` needs; the daemon's are the office git and its story store. */
export interface ConflictResumesDeps extends OutsideMergeDeps {
  readonly offices: {
    get(office: OfficeId): OfficeHandle | undefined;
    config(office: OfficeId): OfficeConfig | undefined;
  };
  readonly git: (office: OfficeId) => OfficeGit | undefined;
  /** Parks the resumed run again before any session starts (`RunControl.park`). */
  readonly park: (
    office: OfficeHandle,
    run: StoredRun,
    park: { readonly reason: "conflict"; readonly detail: string },
  ) => Promise<unknown>;
  /** The conflict item's character budget of the run (`prompt.budgets.feedbackItem`). */
  readonly itemMax?: (office: OfficeId, run: StoredRun) => number;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

/** The commits only the remote branch holds, for the worker (subject, author, files). */
interface RemoteCommit {
  readonly sha: string;
  readonly author: string;
  readonly subject: string;
  readonly files: readonly string[];
}

/** One line of untrusted git text (a subject, an author, a path) for the worker's message. */
function gitLine(text: string, max: number): string {
  return neutraliseTags(cleanDoorText(text).replaceAll(/\s+/g, " ").trim()).slice(0, max);
}

/** Pure: the commits only the remote branch holds, as the first message lists them. */
export function remoteCommitsText(
  name: string,
  commits: readonly RemoteCommit[],
  total: number,
): string {
  const lines = commits.slice(0, REMOTE_COMMITS_SHOWN).map((commit) => {
    const files = commit.files.slice(0, SHOWN_PATHS_MAX).map((path) => gitLine(path, 300));
    const more =
      commit.files.length > files.length ? `, and ${commit.files.length - files.length} more` : "";
    return `- ${commit.sha.slice(0, 12)} ${gitLine(commit.subject, 200)} (${gitLine(commit.author, 100)}): ${files.length === 0 ? "no files" : files.join(", ")}${more}`;
  });
  if (total > lines.length) lines.push(`- and ${total - lines.length} more commits`);
  return [
    `The push of your branch was rejected: ${name} holds ${total} commit${total === 1 ? "" : "s"} your branch lacks, made outside dipo:`,
    ...lines,
    `dipo merged ${name} into your branch and pushed it (it never forces a push), and your box gets that merge before you start. Read those files again before you change them further; the merged result goes through review and CI again.`,
  ].join("\n");
}

async function revParseAt(session: GitSession, rev: string): Promise<string | null> {
  const found = await session.step(session.repository, ["rev-parse", "--verify", "--quiet", rev]);
  return found.code === 0 ? found.stdout.trim() : null;
}

/** The content hunks of `paths` at `tip`, read from git objects (a file over the cap is named only). */
async function hunksAt(
  session: GitSession,
  tip: string,
  paths: readonly string[],
): Promise<string[]> {
  const out: string[] = [];
  for (const path of paths) {
    const spec = `${tip}:${path}`;
    const size = await session.step(session.repository, ["cat-file", "-s", spec]);
    if (size.code !== 0 || Number(size.stdout.trim()) > CONFLICT_FILE_READ_MAX) continue;
    const blob = await session.step(session.repository, ["cat-file", "blob", spec]);
    if (blob.code === 0) out.push(...fileHunks(path, blob.stdout));
  }
  return out;
}

/**
 * The resume of a `conflict` park of a box run (`ConflictResumer`). See the
 * file comment.
 */
export class ConflictResumes implements ConflictResumer {
  readonly #deps: ConflictResumesDeps;

  constructor(deps: ConflictResumesDeps) {
    this.#deps = deps;
  }

  async prepare(
    officeId: OfficeId,
    run: StoredRun,
  ): Promise<ConflictPrepared | { readonly parked: true }> {
    const office = this.#deps.offices.get(officeId);
    const git = this.#deps.git(officeId);
    if (office === undefined || git === undefined || run.branch === null) {
      throw new Error(`dipo cannot resume the conflict of ${run.runId} in this office`);
    }
    const fetched = await git.fetch();
    if (!fetched.ok) {
      this.#deps.warn?.("the fetch before a conflict resume failed; dipo uses what it has", {
        run: run.runId,
        reason: fetched.error.message,
      });
    }
    // What git and the run's hand-offs say decides, never the park's detail: commits only the
    // remote branch holds (a rejected push), a kept merge whose hand-offs reached the cap, or else
    // the base merged again.
    if (await this.#remoteAhead(git, run.branch)) return this.#remote(office, git, run);
    const failed = handOffState(office, run.runId).failed;
    if (failed > 0 && failed >= conflictCapOf(office, run, CONFLICT_CAP_DEFAULT)) {
      return this.#kept(office, git, run);
    }
    return this.#again(office, git, run);
  }

  /** True when the remote branch holds commits the local branch lacks. */
  async #remoteAhead(git: OfficeGit, branch: string): Promise<boolean> {
    return git.run(async (session) => {
      const tip = await revParseAt(session, `refs/heads/${branch}^{commit}`);
      const theirs = await revParseAt(
        session,
        `refs/remotes/${git.settings.remote}/${branch}^{commit}`,
      );
      if (tip === null || theirs === null || tip === theirs) return false;
      const ahead = await session.step(session.repository, [
        "rev-list",
        "--count",
        `${tip}..${theirs}`,
      ]);
      return ahead.code === 0 && Number(ahead.stdout.trim()) > 0;
    });
  }

  /** A kept merge: its conflict item, and a merge again when the base moved. */
  async #kept(office: OfficeHandle, git: OfficeGit, run: StoredRun): Promise<ConflictPrepared> {
    const officeId = office.officeId as OfficeId;
    const merges = storyMerges(office, run.runId).filter(
      (row) => row.commit !== null && row.conflicts.length > 0,
    );
    const kept = merges.at(-1);
    const read = await git.run(async (session) => {
      const ref = await baseRefOf(git, session);
      const tip = await revParseAt(session, `refs/heads/${run.branch}^{commit}`);
      const onto = ref === null ? null : await revParseAt(session, `${ref.ref}^{commit}`);
      if (tip === null) return null;
      const left = await unresolvedAt(session, tip, merges);
      const paths = [...left.markers.keys()].toSorted();
      return {
        base: ref?.base ?? kept?.base ?? "the base",
        tip,
        onto,
        left,
        hunks: await hunksAt(session, tip, paths),
      };
    });
    if (read === null) throw new Error(`${run.story}'s branch ${run.branch} is gone`);
    // A base that moved since is merged again before the session (`BaseCatchUps`, DIPO-464).
    const plan = await this.#planBase(git, run);
    const again = plan !== null && (plan.kind === "unwritable" || plan.kind === "merge");
    // What of the kept merge is still unresolved, as the conflict item names it.
    const unresolved = new Set([
      ...read.left.markers.keys(),
      ...read.left.unchanged.map((file) => file.path),
    ]);
    const conflicts = (kept?.conflicts ?? []).filter((file) => unresolved.has(file.path));
    for (const path of read.left.markers.keys()) {
      if (!conflicts.some((file) => file.path === path)) conflicts.push({ path, kind: "content" });
    }
    const item = conflictFeedbackItem({
      base: kept?.base ?? read.base,
      onto: kept?.onto ?? read.onto ?? read.tip,
      conflicts: conflicts.length === 0 ? (kept?.conflicts ?? []) : conflicts,
      hunks: read.hunks,
      ...this.#itemMax(officeId, run),
    });
    // The resumed session is a new hand-off of the kept merge (0002).
    this.#write(office, () => {
      const n = handOffState(office, run.runId).current + 1;
      appendHandOff(
        office,
        run.runId,
        { kind: "start", n, commit: kept?.commit ?? read.tip },
        this.#now(),
      );
      return [];
    });
    const parts = [item.text];
    if (again) {
      parts.push(
        `${read.base} moved since dipo's merge, to ${(read.onto ?? "").slice(0, 12)}. dipo's merge is committed on your branch and in your box, so dipo does not undo it: before this session starts, dipo merges ${read.base} into your branch and your box again on top of it, and the message after this one names what that merge changed.`,
      );
    }
    return { message: this.#parked(parts) };
  }

  /** The merge of the base into the run's branch, planned without writing; null without a base. */
  async #planBase(
    git: OfficeGit,
    run: StoredRun,
  ): Promise<(CatchUpPlan & { readonly base: string }) | null> {
    return git.run(async (session) => {
      const ref = await baseRefOf(git, session);
      if (ref === null || run.story === null || run.startSha === null) return null;
      const planned = await planCatchUp(session, {
        stories: this.#deps.stories,
        branch: run.branch as string,
        startSha: run.startSha,
        story: run.story,
        base: ref.base,
        baseRef: ref.ref,
        write: false,
        ciChange: run.ciChange === true,
      });
      return { ...planned, base: ref.base };
    });
  }

  /**
   * Any other conflict park: parks again at once while a path the worker cannot write still
   * conflicts; a base that moved is merged before the session (`BaseCatchUps`, DIPO-464).
   */
  async #again(
    office: OfficeHandle,
    git: OfficeGit,
    run: StoredRun,
  ): Promise<ConflictPrepared | { readonly parked: true }> {
    const plan = await this.#planBase(git, run);
    if (plan?.kind === "unwritable") {
      await this.#deps.park(office, run, {
        reason: "conflict",
        detail: `git still cannot merge ${plan.base} at ${plan.onto.slice(0, 12)} cleanly in paths the worker cannot write: ${shownPaths(plan.paths)}`,
      });
      return { parked: true };
    }
    if (plan === null || plan.kind !== "merge") {
      return {
        message: this.#parked([
          "Your branch holds the base, and your box holds every merge dipo made on it; nothing needs merging now.",
        ]),
      };
    }
    const what =
      plan.conflicts.length > 0
        ? `git cannot merge ${shownPaths(plan.conflicts.map((file) => file.path))} cleanly, so you get those conflicts to resolve`
        : conflicted(plan)
          ? "dipo resolves the conflict in the story's task file itself"
          : "git merges it without a conflict";
    return {
      message: this.#parked([
        `Before this session starts, dipo merges ${plan.base} at ${plan.onto.slice(0, 12)} into your branch and your box; ${what}. The message after this one names what it merged.`,
      ]),
    };
  }

  /**
   * `push-rejected`: the commits only the remote branch holds, merged into the branch before the
   * session and pushed, the box copy left pending for the session's start (see the file comment).
   */
  async #remote(
    office: OfficeHandle,
    git: OfficeGit,
    run: StoredRun,
  ): Promise<ConflictPrepared | { readonly parked: true }> {
    const officeId = office.officeId as OfficeId;
    const branch = run.branch as string;
    const name = `${git.settings.remote}/${branch}`;
    const ref = `refs/remotes/${git.settings.remote}/${branch}`;
    const found = await git.run(async (session) => {
      const tip = await revParseAt(session, `refs/heads/${branch}^{commit}`);
      const theirs = await revParseAt(session, `${ref}^{commit}`);
      if (tip === null || theirs === null) return null;
      const listed = (
        await session.ok(session.repository, ["rev-list", "--topo-order", `${tip}..${theirs}`])
      )
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
      const commits: RemoteCommit[] = [];
      for (const sha of listed.slice(0, REMOTE_COMMITS_SHOWN)) {
        const shown = await session.ok(session.repository, [
          "show",
          "-s",
          "--format=%an%x00%s",
          sha,
        ]);
        const [author = "", subject = ""] = shown.replace(/\n$/, "").split("\0");
        const files = (
          await session.ok(session.repository, [
            "diff-tree",
            "-r",
            "-z",
            "--no-commit-id",
            "--name-only",
            "--no-renames",
            "--root",
            sha,
          ])
        )
          .split("\0")
          .filter((path) => path !== "");
        commits.push({ sha, author, subject, files });
      }
      return { commits, total: listed.length };
    });
    if (found === null || found.total === 0 || run.story === null || run.startSha === null) {
      return {
        message: this.#parked([
          `${name} holds no commit your branch lacks now, so nothing needs merging; dipo pushes your branch with your next part.`,
        ]),
      };
    }
    const merged = await mergeOutsideBox(this.#deps, office, git, run, {
      name,
      ref,
      conflictsOnly: false,
    });
    if (merged.kind === "unwritable") {
      await this.#deps.park(office, run, {
        reason: "conflict",
        detail: `git cannot merge ${name} at ${merged.onto.slice(0, 12)} cleanly in paths the worker cannot write: ${shownPaths(merged.paths)}`,
      });
      return { parked: true };
    }
    if (merged.kind === "none") {
      return {
        message: this.#parked([
          `Your branch holds ${name} already, so nothing needs merging; dipo pushes your branch with your next part.`,
        ]),
      };
    }
    const push = merged.push;
    if (push.rejected) {
      await this.#deps.park(office, run, {
        reason: "conflict",
        detail: `${push.error ?? "the push was rejected"} again after dipo merged ${name}; the remote branch moved meanwhile`,
      });
      return { parked: true };
    }
    if (push.error !== null) {
      this.#deps.warn?.("the merge of a resumed push-rejected park was not pushed", {
        run: run.runId,
        reason: push.error,
      });
    }
    const parts = [remoteCommitsText(name, found.commits, found.total)];
    if (merged.conflicts.length > 0) {
      parts.push(
        conflictFeedbackItem({
          base: name,
          onto: merged.onto,
          conflicts: merged.conflicts,
          hunks: merged.hunks,
          ...this.#itemMax(officeId, run),
        }).text,
      );
    } else {
      parts.push("git merged it cleanly.");
    }
    return { message: this.#parked(parts) };
  }

  /** The first message: `feedback/parked.md` with the resume's own text. */
  #parked(parts: readonly string[]): string {
    return renderTemplate(parkedTemplate, { reason: "conflict", detail: parts.join("\n\n") });
  }

  #itemMax(officeId: OfficeId, run: StoredRun): { itemMax?: number } {
    const max = this.#deps.itemMax?.(officeId, run);
    return max === undefined ? {} : { itemMax: max };
  }

  #now(): number {
    return this.#deps.clock.now();
  }

  #write(office: OfficeHandle, fn: () => readonly NewEntry[]): void {
    const at = this.#now();
    office.immediate(() => {
      const entries = withWorkViews(office, fn());
      appendEntries(office, entries, { at });
    });
  }
}
