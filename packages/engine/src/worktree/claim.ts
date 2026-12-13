// Claiming a story (0010): a claim is the story's frozen branch plus a row in
// `claims`. It creates no worktree: the developer works in the story's box (0008), and every later
// git read or write of the story runs on the branch ref in the repository. The engine creates the
// branch from `origin/<base>` (or reuses a branch released for the same story), records the claim,
// runs the caller's `setup` (the box and the launch checks), commits `<ID>: status In Progress`
// on the branch as one story lane edit of the StoryStore (`editOnBranch`), and pushes.
//
// Order and atomicity:
// - When the office has a remote, `OfficeGit.fetch` runs first as its own queue item.
// - Queue item A holds the pickup re-check (the caller's `recheck`, the live-claim check and the
//   pending lane-b check) together with the claim checks, the branch and the live claim record. A
//   lane-b operation is journaled in its own queue item with its live-claim check, so it lands
//   either before this item (the re-check skips the story) or after it (the lane refuses the
//   story, which now has a live claim).
// - `setup` runs outside the git queue, so a long box preparation does not hold it. A failed setup
//   rolls the claim back: nothing was committed or pushed, so a new branch is deleted only while it
//   still points at its start and a reused branch stays where it was released; the story stays
//   Ready and the caller gets a `pickupCheckFailed` skip with the setup log.
// - Queue item C re-checks that the claim is still live, then makes the claim commit and pushes.
//
// Each step (the remote check, the branch, the worktree setup, the claim commit, the push) is logged
// at info with its duration through `ClaimDeps.info` (DIPO-613).
//
// A new branch needs the exact local ref absent and `git ls-remote --heads <remote> <branch>`
// empty. It is created by the git writer (`git/write.ts`) with `git update-ref refs/heads/<branch>
// <start> ""`: the empty old value makes the creation atomic, so a claim that lost the race to
// another one is a skip that overwrote nothing. A branch released for the same StoryKey is reused
// at its kept tip: dipo's catch-up merges the base into it and the box later, and a conflict is a
// recorded hand-off (0002). A ref tracked for another story or unknown to the engine is a
// `collision` skip and is never deleted.

import type { Clock, OfficeId, RunId, SkipReason, StoryKey } from "@dipsaus-orchestrator/contract";

import { appendEntries, type NewEntry } from "../changelog/log";
import type { OfficeHandle } from "../db/office";
import { FETCH_CONFIG } from "../git/hardened";
import type { GitSession, OfficeGit } from "../git/office";
import { EXTERNAL_STEP_TIMEOUT_MS, GitError, type GitResult, isTimedOut } from "../git/runner";
import { branchTip, createBranch, deleteBranch, moveBranch, pushBranch } from "../git/write";
import { endRunMarked } from "../ingest/markers";
import { PENDING_LANE_NOTICE } from "../story-store/planning";
import type { StoryStore } from "../story-store/store";

import {
  type ClaimRecord,
  failedClaimOf,
  type FAILED_CLAIM_REASONS,
  findClaim,
  insertClaim,
  keysTrackingBranch,
  liveClaimOf,
  markReclaimed,
  releaseClaim,
  type ReleasedBranch,
  releasedBranchFor,
  releaseReclaimedBy,
  updateClaim,
} from "./records";

/** The status the claim commit writes (0012). */
export const CLAIM_STATUS = "In Progress";

/** `engine.notice` codes of the claim. */
export const CLAIM_NOTICES = {
  pendingLaneOp: "claim.pendingLaneOp",
  holdFailed: "claim.holdFailed",
  collision: "claim.collision",
  lostRace: "claim.lostRace",
  pushFailed: "claim.pushFailed",
  leftover: "claim.leftover",
  setupFailed: "setup.failed",
  releasedDuringSetup: "claim.releasedDuringSetup",
  setupInterrupted: "claim.setupInterrupted",
} as const;

/** Why the claim did not happen; nothing is left of it. */
export interface ClaimSkip {
  readonly ok: false;
  readonly reason: SkipReason;
  /** The notice put on the office, or null for a silent skip (the story's own live claim). */
  readonly notice: string | null;
  /** The notice code, or null for a silent skip. */
  readonly code: string | null;
  /** The setup log, when setup failed. */
  readonly log?: string;
}

/** A setup that succeeded; `release` frees what it holds when the claim fails after it. */
export interface ClaimSetupDone {
  readonly ok: true;
  release(): void;
}

/** A setup that failed; it already freed what it took. */
export interface ClaimSetupFailed {
  readonly ok: false;
  /** One line for the notice. */
  readonly reason: string;
  readonly log: string;
  /** Untrusted text from the box, already fenced, shown after the notice's one line. */
  readonly detail?: string;
}

export interface Claimed<S extends ClaimSetupDone = ClaimSetupDone> {
  readonly ok: true;
  readonly claim: ClaimRecord;
  /** True when the branch was pushed (false without a remote, or when the push failed). */
  readonly pushed: boolean;
  /** What `setup` returned, or null without one. */
  readonly setup: S | null;
}

export type ClaimOutcome<S extends ClaimSetupDone = ClaimSetupDone> = Claimed<S> | ClaimSkip;

export interface ClaimRequest<S extends ClaimSetupDone = ClaimSetupDone> {
  /**
   * Prepares the claimed run (the launch: box and launch checks), after the branch and the claim
   * record and before the claim commit, outside the git queue. A failure rolls the claim back.
   */
  readonly setup?: (claim: ClaimRecord) => Promise<S | ClaimSetupFailed>;
  readonly key: StoryKey;
  /** The story's current id. */
  readonly story: string;
  /** The story's frozen branch (F15), `<ID>/<slug>`. */
  readonly branch: string;
  /** The run that claims. */
  readonly runId: RunId;
  /**
   * The pickup re-check (DIPO-48), run first inside the claim's queue item; a skip it returns
   * ends the claim before anything is created.
   */
  readonly recheck?: (git: GitSession) => Promise<ClaimSkip | null> | ClaimSkip | null;
  /**
   * Called once queue item A committed the live claim row, before `setup` (DIPO-314): from then
   * on no other claim of the story can start, so the caller's own serialized step may end here.
   */
  readonly onClaimed?: () => void;
}

export interface ClaimDeps {
  readonly officeId: OfficeId;
  readonly office: OfficeHandle;
  readonly git: OfficeGit;
  /** The story store; the claim commit is one story lane edit. */
  readonly stories: StoryStore;
  readonly clock: Clock;
  /** Called after the claim appended change-log entries outside a command. */
  readonly onChanged?: (office: OfficeId) => void;
  /** Logs each step of a claim with its duration (the daemon's logger); nothing by default. */
  readonly info?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

/**
 * Runs one step of a claim and logs its duration at info (DIPO-613), so the time between a confirm
 * and the box can be read in the daemon log. The step is logged when it fails too.
 */
async function timed<T>(
  deps: ClaimDeps,
  request: ClaimRequest<ClaimSetupDone>,
  step: string,
  work: () => Promise<T>,
): Promise<T> {
  const at = deps.clock.now();
  try {
    return await work();
  } finally {
    deps.info?.("claim step", {
      step,
      story: request.story,
      run: request.runId,
      ms: deps.clock.now() - at,
    });
  }
}

/** Claims `request.story`; see the file comment for the order of steps. */
export async function claimStory<S extends ClaimSetupDone = ClaimSetupDone>(
  deps: ClaimDeps,
  request: ClaimRequest<S>,
): Promise<ClaimOutcome<S>> {
  assertBranchOf(request);
  const { remote } = deps.git.settings;
  const hasRemote = await timed(deps, request, "remote-check", async () => {
    const configured = await deps.git.run((git) => remoteConfigured(git, remote));
    if (configured) {
      const fetched = await deps.git.fetch();
      if (!fetched.ok) throw fetched.error;
    }
    return configured;
  });
  const base = await deps.git.resolveBase();

  const started = await deps.git.run(async (git): Promise<ClaimSkip | Started> =>
    startClaim(deps, git, request, { base, hasRemote }),
  );
  if (!started.ok) return started;
  request.onClaimed?.();

  // Setup, outside the git queue.
  let setup: S | null = null;
  if (request.setup !== undefined) {
    let result: S | ClaimSetupFailed;
    try {
      const claim = claimOf(deps, request);
      const prepare = request.setup;
      // The box the story works in: the claim creates no worktree of its own.
      result = await timed(deps, request, "worktree", () => prepare(claim));
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      result = { ok: false, reason: why, log: `setup: ${why}` };
    }
    if (!result.ok) {
      const failure = result;
      // A park released the claim and discarded the box, which ended the setup: it did not fail.
      const live = findClaim(deps.office, request.runId);
      if (live !== null && live.releasedAt !== null) {
        return skip(
          deps,
          request,
          "notRunnable",
          CLAIM_NOTICES.releasedDuringSetup,
          `${request.story} was not claimed: its claim was released while setup ran.`,
        );
      }
      await deps.git.run((git) =>
        rollback(deps, git, request, started.created, true, [...started.made], "setup-failed"),
      );
      return skip(
        deps,
        request,
        "pickupCheckFailed",
        CLAIM_NOTICES.setupFailed,
        `${request.story} was not started: setup failed (${failure.reason}). The claim was rolled back and the story stays Ready.${failure.detail === undefined ? "" : `\n${failure.detail}`}`,
        failure.log,
      );
    }
    setup = result;
  }

  return deps.git.run((git) => finishClaim(deps, git, request, started, setup));
}

/** The claim row of `request`, which item A inserted. */
function claimOf(deps: ClaimDeps, request: ClaimRequest<ClaimSetupDone>): ClaimRecord {
  const claim = findClaim(deps.office, request.runId);
  if (claim === null) throw new Error(`the claim of ${request.runId} vanished after its insert`);
  return claim;
}

/** What queue item A created: the branch and the commits the claim made so far. */
interface Started {
  readonly ok: true;
  readonly created: Created;
  readonly made: readonly string[];
}

interface Created {
  readonly base: string;
  readonly baseSha: string;
  readonly startSha: string;
  readonly released: ReleasedBranch | null;
  readonly hasRemote: boolean;
}

/**
 * Queue item A: the pickup re-check, the claim checks, the branch and the live claim record. A
 * failure after the branch was created rolls the claim back and rethrows.
 */
async function startClaim(
  deps: ClaimDeps,
  git: GitSession,
  request: ClaimRequest<ClaimSetupDone>,
  where: { readonly base: string; readonly hasRemote: boolean },
): Promise<ClaimSkip | Started> {
  const { base, hasRemote } = where;
  const { remote } = deps.git.settings;
  // The pickup re-check: the caller's checks, then the story's own claim and lane b.
  const rechecked = request.recheck === undefined ? null : await request.recheck(git);
  if (rechecked !== null) return rechecked;
  if (liveClaimOf(deps.office, request.key) !== null) {
    return { ok: false, reason: "notRunnable", notice: null, code: null };
  }
  const hold = deps.stories.planningHold(deps.office, request.key);
  if (hold === "pending") {
    return skip(
      deps,
      request,
      "notRunnable",
      CLAIM_NOTICES.pendingLaneOp,
      `${request.story} was not claimed: ${PENDING_LANE_NOTICE}.`,
    );
  }
  // A park that failed to write still holds the story, fail closed (DIPO-401).
  if (hold === "holdFailed") {
    return skip(
      deps,
      request,
      "notRunnable",
      CLAIM_NOTICES.holdFailed,
      `${request.story} was not claimed: your park of it failed to write; send it again with dipo park, or resume it with dipo resume.`,
    );
  }

  const baseRef = hasRemote ? `refs/remotes/${remote}/${base}` : `refs/heads/${base}`;
  const baseSha = await revParse(git, baseRef);
  if (baseSha === null) {
    throw new GitError(
      "git.baseMissing",
      `${baseRef} does not exist, so ${request.story} has no start point.`,
      false,
      { ref: baseRef },
    );
  }

  const released = releasedBranchFor(deps.office, request.key, request.branch);
  const local = await revParse(git, `refs/heads/${request.branch}`);
  const remoteHeads = hasRemote
    ? await timed(deps, request, "remote-check-branch", () => lsRemote(git, remote, request.branch))
    : "";
  const refused = collision(deps, request, { released, local, remoteHeads });
  if (refused !== null) return refused;

  // A new branch from the base, created only while no ref of that name exists.
  if (
    released === null &&
    !(await timed(deps, request, "branch", () => createBranch(git, request.branch, baseSha)))
  ) {
    return skip(
      deps,
      request,
      "collision",
      CLAIM_NOTICES.lostRace,
      `${request.story} was not claimed: another claim or git process created ${request.branch} at the same moment. Nothing was created or overwritten.`,
    );
  }
  const created: Created = {
    base,
    baseSha,
    // A reused branch starts at its kept tip.
    startSha: released === null ? baseSha : (local as string),
    released,
    hasRemote,
  };
  try {
    const now = deps.clock.now();
    deps.office.immediate(() => {
      insertClaim(deps.office, {
        runId: request.runId,
        key: request.key,
        story: request.story,
        branch: request.branch,
        base,
        baseSha,
        startSha: created.startSha,
        claimSha: null,
        reused: released !== null,
        claimedAt: now,
      });
      if (released !== null) markReclaimed(deps.office, released, now, request.runId);
    });
  } catch (error) {
    await rollback(deps, git, request, created, false);
    throw error;
  }
  return { ok: true, created, made: [created.startSha] };
}

/** The collision skip of a branch the claim may not create or reuse, or null. */
function collision(
  deps: ClaimDeps,
  request: ClaimRequest<ClaimSetupDone>,
  found: BranchFacts,
): ClaimSkip | null {
  const text = collisionText(deps, request, found);
  return text === null ? null : skip(deps, request, "collision", CLAIM_NOTICES.collision, text);
}

/** What the branch check reads: the story's released branch, the local ref and the remote heads. */
interface BranchFacts {
  readonly released: ReleasedBranch | null;
  readonly local: string | null;
  readonly remoteHeads: string;
}

/** The story and branch the branch check is about. */
export type BranchRequest = Pick<ClaimRequest, "key" | "story" | "branch">;

/**
 * The refusal text of a branch the claim may not create or reuse (a branch that exists locally or
 * on the remote and is not this story's released branch, or a released branch missing locally), or
 * null. Read-only: the claim stores its skip and notice, the dry run only reads (DIPO-609).
 */
function collisionText(
  deps: Pick<ClaimDeps, "office" | "git">,
  request: BranchRequest,
  found: BranchFacts,
): string | null {
  const { released, local, remoteHeads } = found;
  const { remote } = deps.git.settings;
  if (released === null && (local !== null || remoteHeads !== "")) {
    const where = [local === null ? null : "locally", remoteHeads === "" ? null : `on ${remote}`]
      .filter((part) => part !== null)
      .join(" and ");
    const others = keysTrackingBranch(deps.office, request.branch).filter(
      (key) => key !== request.key,
    );
    const why =
      others.length > 0
        ? `it is tracked for another story (${others.join(", ")})`
        : failedClaimOf(deps.office, request.key, request.branch) !== null
          ? "it is left over from an earlier failed claim of this story that dipo could not roll back"
          : "dipo did not create it";
    return `${request.story} was not claimed: the branch ${request.branch} already exists ${where} and ${why}. dipo never deletes it; remove or rename it by hand if it is stale.`;
  }
  if (released !== null && local === null) {
    return `${request.story} was not claimed: its released branch ${request.branch} is missing locally. Restore it (for example \`git branch ${request.branch} ${remote}/${request.branch}\`) or forget the release.`;
  }
  return null;
}

/**
 * The dry run's branch check (DIPO-609): the refusal text the claim would give for the story's
 * branch, or null. Reads the local ref, the remote heads (`git ls-remote`, which throws when the
 * remote does not answer) and the claim records in the office's git queue; fetches, stores and
 * creates nothing.
 */
export function checkBranch(
  deps: Pick<ClaimDeps, "office" | "git">,
  request: BranchRequest,
): Promise<string | null> {
  assertBranchOf(request);
  const { remote } = deps.git.settings;
  return deps.git.run(async (git) => {
    const hasRemote = await remoteConfigured(git, remote);
    const released = releasedBranchFor(deps.office, request.key, request.branch);
    const local = await revParse(git, `refs/heads/${request.branch}`);
    const remoteHeads = hasRemote ? await lsRemote(git, remote, request.branch) : "";
    return collisionText(deps, request, { released, local, remoteHeads });
  });
}

/**
 * Queue item C, after setup: re-checks that the claim is still live, then makes the claim commit
 * and pushes. A claim released meanwhile (by whatever released it) is undone without touching its
 * row; a failed claim commit rolls the claim back. Each undo also releases what setup holds.
 */
async function finishClaim<S extends ClaimSetupDone>(
  deps: ClaimDeps,
  git: GitSession,
  request: ClaimRequest<S>,
  started: Started,
  setup: S | null,
): Promise<ClaimOutcome<S>> {
  const { created } = started;
  const made = [...started.made];
  const live = findClaim(deps.office, request.runId);
  if (live === null || live.releasedAt !== null) {
    // Released meanwhile: that release keeps its row, its release and the branch.
    setup?.release();
    return skip(
      deps,
      request,
      "notRunnable",
      CLAIM_NOTICES.releasedDuringSetup,
      `${request.story} was not claimed: its claim was released while setup ran.`,
    );
  }

  try {
    // The claim commit, or the tip when the status was already In Progress; recorded either way,
    // so a live claim without `claim_sha` is one whose setup never finished.
    const claimSha = await timed(
      deps,
      request,
      "claim-commit",
      async () => (await claimCommit(deps, git, request)) ?? (await branchTip(git, request.branch)),
    );
    made.push(claimSha);
    deps.office.immediate(() => updateClaim(deps.office, request.runId, { claimSha }));
  } catch (error) {
    await rollback(deps, git, request, created, true, made);
    setup?.release();
    throw error;
  }

  const pushed = created.hasRemote
    ? await timed(deps, request, "push", () => push(deps, git, request))
    : false;
  return { ok: true, claim: claimOf(deps, request), pushed, setup };
}

/**
 * Sets the story's status to In Progress in one story lane edit of the store (`editOnBranch`), which
 * commits only its task file on the branch as `<ID>: status In Progress`. Returns the commit, or null when the status was already In Progress.
 */
async function claimCommit(
  deps: ClaimDeps,
  git: GitSession,
  request: ClaimRequest,
): Promise<string | null> {
  const { commit } = await deps.stories.editOnBranch(
    deps.git,
    git,
    request,
    `${request.story}: status ${CLAIM_STATUS}`,
    async (story) => {
      const before = await story.view();
      if (before.status === CLAIM_STATUS) return;
      await story.setStatus(CLAIM_STATUS);
      const back = await story.view();
      if (back.status !== CLAIM_STATUS) {
        throw new GitError(
          "claim.statusNotWritten",
          `The Backlog CLI left ${request.story} at ${back.status}, not ${CLAIM_STATUS}.`,
        );
      }
    },
  );
  return commit;
}

/** Pushes the story branch without force; a failure is a notice, the claim stands. */
async function push(deps: ClaimDeps, git: GitSession, request: ClaimRequest): Promise<boolean> {
  const result = await pushBranch(git, deps.git.settings.remote, request.branch);
  if (result.pushed) {
    const at = deps.clock.now();
    deps.office.immediate(() => updateClaim(deps.office, request.runId, { pushedAt: at }));
    return true;
  }
  const { error } = result;
  // No remote configured (removed since the claim checked): nothing to push, nothing to say.
  if (error === null) return false;
  writeWith(deps, () => [
    notice(
      "warn",
      CLAIM_NOTICES.pushFailed,
      `${request.story} is claimed, but ${error}; the claim is durable only locally until a later push succeeds.`,
      request.key,
    ),
  ]);
  return false;
}

/** What the notice writer needs from the claim's dependencies. */
export type NoticeDeps = Pick<ClaimDeps, "officeId" | "office" | "clock" | "onChanged">;

/** What a rollback needs from the claim's dependencies. */
export type RollbackDeps = Pick<ClaimDeps, "officeId" | "office" | "git" | "clock" | "onChanged">;

/** The story, branch and run a rollback undoes. */
type ClaimIdentity = Pick<ClaimRequest, "key" | "story" | "branch" | "runId">;

/** What the claim created: the branch start and a reused release. */
type CreatedBranch = Pick<Created, "startSha" | "released">;

/**
 * Undoes a claim that failed after its branch was created or taken: a new branch is deleted when
 * its tip is one of the commits this claim made, a reused branch must be back at its start; else
 * the ref is left and a `claim.leftover` notice goes on the office. The claim record ends with
 * `reason` and a reused release opens again. A claim released by something else meanwhile (its row
 * has `released_at`) keeps its row, its release and its branch: that release owns them. Each step
 * is best effort, so the original error is what the caller sees. Runs inside a git queue item.
 */
async function rollback(
  deps: RollbackDeps,
  git: GitSession,
  request: ClaimIdentity,
  created: CreatedBranch,
  recorded: boolean,
  made: readonly string[] = [created.startSha],
  reason: (typeof FAILED_CLAIM_REASONS)[number] = "claim-failed",
): Promise<void> {
  const { released } = created;
  const current = recorded ? findClaim(deps.office, request.runId) : null;
  if (current !== null && current.releasedAt !== null) return;
  const leftBecause = await restoreBranch(git, request.branch, created, made);
  if (leftBecause !== null) {
    const text = `The claim of ${request.story} failed and dipo could not roll back the branch ${request.branch}: ${leftBecause}. It is left as it is; check it and remove or reset it by hand.`;
    writeWith(deps, () => [notice("warn", CLAIM_NOTICES.leftover, text, request.key)]);
  }
  if (!recorded) return;
  const at = deps.clock.now();
  deps.office.immediate(() => {
    // Guarded: a release written since the read above wins and keeps its row and release.
    const ended = deps.office.run(
      `update claims set released_at = $at, release_reason = $reason
       where office_id = $office_id and run_id = $run and released_at is null`,
      { at, run: request.runId, reason },
    );
    // A run recorded for this claim ends with it, dropped (DIPO-74, 0020).
    if (ended.changes > 0) endRunMarked(deps.office, request.runId, at, "dropped");
    if (ended.changes > 0 && released !== null) markReclaimed(deps.office, released, null, null);
  });
}

/**
 * Deletes a new branch, or moves a reused one back to its start, when its tip is a commit of
 * `made`. Returns why the branch is left as it is, or null.
 */
async function restoreBranch(
  git: GitSession,
  branch: string,
  created: CreatedBranch,
  made: readonly string[],
): Promise<string | null> {
  const tip = await revParse(git, `refs/heads/${branch}`).catch(() => null);
  if (created.released !== null) {
    if (tip === created.startSha) return null;
    if (tip === null || !made.includes(tip)) {
      return `its tip ${tip ?? "(unreadable)"} is not a commit this claim made`;
    }
    // A reused branch goes back to where it was released.
    const moved = await moveBranch(git, branch, created.startSha, tip).catch(() => false);
    return moved ? null : `moving it back from ${tip} to ${created.startSha} failed`;
  }
  if (tip === null) return null;
  if (!made.includes(tip)) return `its tip ${tip} is not a commit this claim made`;
  const result = await deleteBranch(git, branch, tip).catch(() => null);
  return result?.code === 0
    ? null
    : `deleting it at ${tip} failed (${result?.stderr.trim() || "no result"})`;
}

/** What the rollback of an interrupted setup needs: a rollback's, plus the story store. */
export type InterruptedSetupDeps = RollbackDeps & Pick<ClaimDeps, "stories">;

/**
 * Rolls back a live claim whose setup never finished (no recorded claim commit), for example
 * because the daemon stopped during setup or between the claim commit and its record: a new branch
 * is deleted, and a reused one moved back to its start, while its tip is its start or this
 * claim's own claim commit (`isOwnClaimCommit`); a reused branch's release opens again, the row
 * ends as `setup-failed`, and a `claim.setupInterrupted` notice goes on the office. Any other tip
 * is left with a `claim.leftover` notice. Touches only this claim's branch and row. Runs as its
 * own git queue item.
 */
export async function rollBackInterruptedSetup(
  deps: InterruptedSetupDeps,
  claim: ClaimRecord,
): Promise<void> {
  await deps.git.run(async (git) => {
    const released = claim.reused ? releaseReclaimedBy(deps.office, claim.runId) : null;
    const tip = await revParse(git, `refs/heads/${claim.branch}`).catch(() => null);
    const made =
      tip !== null && (await isOwnClaimCommit(deps.stories, git, claim, tip))
        ? [claim.startSha, tip]
        : [claim.startSha];
    await rollback(
      deps,
      git,
      claim,
      { startSha: claim.startSha, released },
      true,
      made,
      "setup-failed",
    );
  });
  writeWith(deps, () => [
    notice(
      "warn",
      CLAIM_NOTICES.setupInterrupted,
      `${claim.story} was claimed but its setup did not finish (the daemon stopped during setup); dipo rolled the claim back and the story stays Ready.`,
      claim.key,
    ),
  ]);
}

/**
 * True when `tip` is dipo's own claim commit of `claim.story`: its one parent is the claim's
 * start, it modifies only the story's task file, and that change sets the status to In Progress.
 * A git step that fails or times out is a no, so the branch is left for the maintainer.
 */
async function isOwnClaimCommit(
  stories: Pick<StoryStore, "isStoryFile" | "statusIn">,
  git: GitSession,
  claim: Pick<ClaimRecord, "story" | "startSha">,
  tip: string,
): Promise<boolean> {
  try {
    const parents = await git.step(git.repository, ["rev-list", "--parents", "-n", "1", tip]);
    if (parents.code !== 0) return false;
    const [, ...parentShas] = parents.stdout.trim().split(" ");
    if (parentShas.length !== 1 || parentShas[0] !== claim.startSha) return false;
    const diff = await git.step(git.repository, [
      "diff-tree",
      "-r",
      "-z",
      "--no-renames",
      "--name-status",
      claim.startSha,
      tip,
    ]);
    if (diff.code !== 0) return false;
    const fields = diff.stdout.split("\0").filter((field) => field !== "");
    const [kind, file] = fields;
    if (fields.length !== 2 || kind !== "M" || file === undefined) return false;
    if (!stories.isStoryFile(file, claim.story)) return false;
    const statusAt = async (commit: string): Promise<string | null> => {
      const shown = await git.step(git.repository, ["cat-file", "blob", `${commit}:${file}`]);
      return shown.code === 0 ? stories.statusIn(shown.stdout) : null;
    };
    const before = await statusAt(claim.startSha);
    const after = await statusAt(tip);
    return before !== CLAIM_STATUS && after === CLAIM_STATUS;
  } catch {
    return false;
  }
}

/**
 * Releases a live claim whose worker did not start after the claim commit (DIPO-74): the branch,
 * which may already be pushed with the claim commit, stays and is recorded as released for the
 * story (0010), so the next claim reuses it; the claim and its run end with `reason`.
 */
export function releaseUnstarted(deps: RollbackDeps, claim: ClaimRecord, reason: string): void {
  const at = deps.clock.now();
  deps.office.immediate(() =>
    releaseClaim(deps.office, claim.runId, { at, reason, ending: "dropped", keepBranch: true }),
  );
}

// ---- helpers ---------------------------------------------------------------------------------

function assertBranchOf(request: BranchRequest): void {
  if (!request.branch.startsWith(`${request.story}/`)) {
    throw new GitError(
      "claim.branchMismatch",
      `The branch ${request.branch} is not a branch of ${request.story}; a story's frozen branch starts with \`${request.story}/\`.`,
      false,
      { story: request.story, branch: request.branch },
    );
  }
}

async function remoteConfigured(git: GitSession, remote: string): Promise<boolean> {
  const result = await git.step(git.repository, ["config", "--get", `remote.${remote}.url`]);
  return result.code === 0 && result.stdout.trim() !== "";
}

async function revParse(git: GitSession, ref: string): Promise<string | null> {
  const result = await git.step(git.repository, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${ref}^{commit}`,
  ]);
  return result.code === 0 ? result.stdout.trim() : null;
}

/** `git ls-remote --heads <remote> refs/heads/<branch>`; empty when the remote has no such head. */
async function lsRemote(git: GitSession, remote: string, branch: string): Promise<string> {
  const result = await git
    .step(git.repository, ["ls-remote", "--heads", remote, `refs/heads/${branch}`], {
      config: FETCH_CONFIG,
      timeoutMs: EXTERNAL_STEP_TIMEOUT_MS,
    })
    .catch((error: unknown): GitResult => {
      if (isTimedOut(error)) return { code: null, stdout: "", stderr: error.message };
      throw error;
    });
  if (result.code !== 0) {
    throw new GitError(
      "git.fetchFailed",
      `\`git ls-remote --heads ${remote} ${branch}\` failed (${result.stderr.trim() || `exit ${result.code}`}); the claim waits until the remote answers.`,
      true,
      { remote, branch },
    );
  }
  return result.stdout.trim();
}

export function notice(
  level: "info" | "warn" | "error",
  code: string,
  text: string,
  key: StoryKey,
): { type: string; key: StoryKey; delta: { level: string; code: string; text: string } } {
  return { type: "engine.notice", key, delta: { level, code, text } };
}

/** Runs `fn` in one transaction and appends the entries it returns. */
export function writeWith(deps: NoticeDeps, fn: () => readonly NewEntry[] | void): void {
  const at = deps.clock.now();
  const appended = deps.office.immediate(() => {
    const entries = fn() ?? [];
    appendEntries(deps.office, entries, { at });
    return entries.length;
  });
  if (appended > 0) deps.onChanged?.(deps.officeId);
}

/** Puts a skip notice on the office and returns the skip. */
function skip(
  deps: ClaimDeps,
  request: ClaimRequest,
  reason: SkipReason,
  code: string,
  text: string,
  log?: string,
): ClaimSkip {
  writeWith(deps, () => [notice("warn", code, text, request.key)]);
  return log === undefined
    ? { ok: false, reason, notice: text, code }
    : { ok: false, reason, notice: text, code, log };
}
