// The planning lane of one office as the StoryStore seam offers it (0010, `PlanningLane`): each
// change the engine asks for becomes a journaled operation of its kind with its target state, and
// the reads answer from the journal. `story.park` and `story.drop` (DIPO-160), `work.resume` of a
// hold, `work.discard` (DIPO-161), the pickup check's move to Refined (DIPO-48), an accepted
// idea (DIPO-166, DIPO-454) and the stories a planning session files and edits (DIPO-450) reach the lane
// only through it.

import { progressEntriesWithBackground } from "./progress";
import type { LaneFlush, StoryKey } from "@dipsaus-orchestrator/contract";

import { appendEntries } from "../../changelog/log";
import type { OfficeHandle } from "../../db/office";

import {
  DISCARD_KIND,
  DONE_KIND,
  DROP_KIND,
  EDIT_KIND,
  FILE_KIND,
  FileTarget,
  HOLD_KIND,
  OPEN_STATES,
  PROPOSE_KIND,
  READY_KIND,
  REFINE_KIND,
  RefineTarget,
  RESUME_KIND,
  REVISE_KIND,
  ReviseTarget,
  MEMORY_KIND,
  ROLE_ADD_KIND,
  ROLE_EDIT_KIND,
  ROLE_REMOVE_KIND,
  type PlannedChange,
  type ChatFiling,
  type PlannedFiling,
  type PlannedOutcome,
  type PlanningLane,
} from "../../story-store/planning";

import {
  allEntries,
  failedHold,
  findEntry,
  type JournalEntry,
  type LaneOp,
  updateEntry,
} from "./journal";
import { ALREADY_ON_BRANCH, type FlushReport, LaneFlushError, type OfficeLane } from "./lane";
import { proposeTarget } from "./propose";

/** The Backlog.md statuses a hold applies from; `To Do` is what office init migrates to Refined. */
export const PARKABLE_STATUSES = ["Refined", "Ready", "To Do"];

/** The statuses a discard applies from; never from Done. */
export const DISCARDABLE_STATUSES = [
  "In Progress",
  "In Review",
  "Parked",
  "Ready",
  "Refined",
  "To Do",
];

/** The subject of a filing's commit, `backlog: file a new story` (DIPO-450). */
export const NEW_STORY = "a new story";

/** The status a failed pickup check moves a story from, and to. */
const READY_STATUS = "Ready";
const REFINED_STATUS = "Refined";

/** The operation of a discard: status Refined, the park record removed, never over Done. */
export function discardOp(key: StoryKey, story: string): LaneOp & { readonly key: StoryKey } {
  return {
    kind: DISCARD_KIND,
    key,
    subject: story,
    target: { from: DISCARDABLE_STATUSES, status: "Refined", unset: ["park"] },
    releasesClaim: true,
  };
}

/**
 * The operation that sets a story Ready (DIPO-451): only while it is Refined. The caller stored
 * the passing gate decision first.
 */
export function readyOp(key: StoryKey, story: string): LaneOp & { readonly key: StoryKey } {
  return {
    kind: READY_KIND,
    key,
    subject: story,
    target: { from: [REFINED_STATUS], status: READY_STATUS },
  };
}

/**
 * The operation that sets a story Done whose own PR merged while it was parked (DIPO-468): only
 * while it is Parked, with its park record removed. The backlog PR check accepts it only when the
 * one Done check answers merged for the story (`backlog/pr/merged.ts`).
 */
export function doneOp(key: StoryKey, story: string): LaneOp & { readonly key: StoryKey } {
  return {
    kind: DONE_KIND,
    key,
    subject: story,
    target: { from: ["Parked"], status: "Done", unset: ["park"] },
  };
}

/**
 * The `done` operation of the story `key` the lane dropped while its current open branch was
 * open, or undefined (DIPO-468). A branch cut before the story PR merged does not hold the story as
 * Parked, so a `done` appended to it is dropped; journaling it again on every Done poll would drop
 * it again, with a notice each time. Until that branch is merged or closed, `setDone` answers with
 * the dropped operation instead; once no branch is open, the next one starts from the base.
 */
function heldDone(office: OfficeHandle, key: StoryKey): PlannedChange | undefined {
  const entries = allEntries(office);
  const onBranch = entries.filter(
    (entry) => OPEN_STATES.includes(entry.state) && entry.branch !== null,
  );
  if (onBranch.length === 0) return undefined;
  const since = Math.min(...onBranch.map((entry) => entry.createdAt));
  return entries.findLast(
    (entry) =>
      entry.key === key &&
      entry.kind === DONE_KIND &&
      entry.state === "dropped" &&
      (entry.closedAt ?? entry.updatedAt) >= since,
  );
}

/** The branches with a backlog PR recorded on an open operation. */
function branchesWithPr(office: OfficeHandle): Set<string> {
  const branches = new Set<string>();
  for (const entry of allEntries(office)) {
    if (OPEN_STATES.includes(entry.state) && entry.branch !== null && entry.prRef !== null) {
      branches.add(entry.branch);
    }
  }
  return branches;
}

/** The backlog PR recorded on an open operation of `branch`, or null. */
function prOf(office: OfficeHandle, branch: string): string | null {
  return (
    allEntries(office).find(
      (entry) =>
        entry.branch === branch && OPEN_STATES.includes(entry.state) && entry.prRef !== null,
    )?.prRef ?? null
  );
}

/** What a flush left of `entry` when it is not on a branch: merged, closed or still unapplied. */
function offBranch(lane: OfficeLane, report: FlushReport, entry: JournalEntry): LaneFlush | null {
  switch (entry.state) {
    case "merged":
      return { state: "merged" };
    case "dropped":
    case "failed":
    case "withdrawn":
      return { state: "closed", reason: entry.notice ?? `it was ${entry.state}` };
    case "pending":
    case "applied":
      return {
        state: "waiting",
        ...(report.branch === null ? {} : { branch: report.branch }),
        reason: lane.stall()?.reason ?? "the flush did not apply it",
      };
    default:
      return null;
  }
}

/**
 * Read from the journal: what the flush `report` did with `change`, given the branches that had a
 * backlog PR before it (DIPO-401); null when the journal no longer has it.
 */
function flushOf(
  lane: OfficeLane,
  report: FlushReport,
  before: ReadonlySet<string>,
  change: PlannedChange,
): LaneFlush | null {
  const office = lane.office;
  if (report.held === true) {
    const branch = report.branch ?? "";
    return { state: "held", branch, reason: lane.heldReason(branch) };
  }
  const entry = findEntry(office, change.opId);
  if (entry === null) return null;
  const left = offBranch(lane, report, entry);
  if (left !== null) return left;
  const branch = entry.branch ?? report.branch;
  if (branch === null) return null;
  const waiting = report.waiting;
  if (waiting !== null && waiting.branch === branch && entry.state !== "pushed") {
    return { state: "waiting", branch, reason: waiting.detail };
  }
  const pr = prOf(office, branch);
  if (pr === null) return { state: "pushed", branch };
  return { state: before.has(branch) ? "updated" : "opened", branch, pr };
}

/** The kinds that run the Ready gate when they apply (DIPO-495). */
const GATED_KINDS: readonly string[] = [FILE_KIND, REFINE_KIND, REVISE_KIND];

/** How far a journaled change got, as `PlanningLane.outcomeOf` says it (DIPO-450). */
function outcomeOfEntry(entry: JournalEntry): PlannedOutcome {
  const { state, notice } = entry;
  const merged = state === "merged";
  if (state === "pending" || state === "applied") return { outcome: "waiting", notice, merged };
  if (state === "committed" || state === "pushed" || state === "merged") {
    // A filing's, refinement's or revision's notice at its commit is the Ready gate's answer.
    const gated = notice !== null && GATED_KINDS.includes(entry.kind);
    return { outcome: "applied", notice, merged, ...(gated ? { gate: notice } : {}) };
  }
  // Dropped because the open branch holds its target state already: what it asks for holds.
  if (state === "dropped" && notice?.startsWith(ALREADY_ON_BRANCH) === true) {
    return { outcome: "applied", notice, merged };
  }
  return { outcome: "closed", notice, merged };
}

/** The journaled filings, refinements and revisions of the proposal `proposal` of `run` (DIPO-480). */
function filingsOf(office: OfficeHandle, run: string, proposal: number): PlannedFiling[] {
  const filings: PlannedFiling[] = [];
  for (const entry of allEntries(office)) {
    const schema =
      entry.kind === FILE_KIND
        ? FileTarget
        : entry.kind === REFINE_KIND
          ? RefineTarget
          : entry.kind === REVISE_KIND
            ? ReviseTarget
            : null;
    if (schema === null) continue;
    const target = schema.safeParse(entry.target);
    if (!target.success || target.data.run !== run || target.data.proposal !== proposal) continue;
    filings.push({
      kind: entry.kind,
      target: target.data,
      ...outcomeOfEntry(entry),
    } as PlannedFiling);
  }
  return filings;
}

/** The filings of the office journaled with a chat start (0026), oldest first. */
function chatFilingsOf(office: OfficeHandle): ChatFiling[] {
  return allEntries(office).flatMap((entry): ChatFiling[] => {
    if (entry.kind !== FILE_KIND) return [];
    const target = FileTarget.safeParse(entry.target);
    if (!target.success || target.data.start === undefined) return [];
    const { run, proposal, start } = target.data;
    return [
      {
        opId: entry.opId,
        run,
        proposal,
        thread: start.thread,
        merged: entry.state === "merged",
        closed: outcomeOfEntry(entry).outcome === "closed",
        notice: entry.notice,
      },
    ];
  });
}

/** Withdraws a journaled change, and the lane's progress says so (DIPO-481). */
function withdrawEntry(lane: OfficeLane, opId: number): void {
  const { office, clock } = lane;
  office.immediate(() => {
    updateEntry(office, opId, { state: "withdrawn" }, clock.now());
    appendEntries(office, progressEntriesWithBackground(office, clock.now()), { at: clock.now() });
  });
}

/** The office's `PlanningLane` on its `OfficeLane`. */
export function planningLane(lane: OfficeLane): PlanningLane {
  const open = (key: StoryKey, kind: string): JournalEntry | undefined =>
    allEntries(lane.office).find(
      (entry) => entry.key === key && entry.kind === kind && OPEN_STATES.includes(entry.state),
    );
  /** The open entry of the same kind for the story, else a new one (a re-run reuses it). */
  const once = async (op: LaneOp & { readonly key: StoryKey }): Promise<PlannedChange> =>
    open(op.key, op.kind) ?? lane.journal(op);
  return {
    hold: ({ key, story }, park) =>
      once({
        kind: HOLD_KIND,
        key,
        subject: story,
        target: {
          from: PARKABLE_STATUSES,
          status: "Parked",
          fields: { park: { reason: "by-maintainer", from: park.from, note: park.note } },
        },
      }),
    resume: ({ key, story }, to) =>
      once({
        kind: RESUME_KIND,
        key,
        subject: story,
        target: { from: ["Parked"], status: to, unset: ["park"] },
      }),
    drop: ({ key, story }, kind) =>
      once({ kind: DROP_KIND, key, subject: story, target: { kind }, releasesClaim: true }),
    discard: ({ key, story }) => once(discardOp(key, story)),
    setReady: ({ key, story }) => once(readyOp(key, story)),
    setDone: async ({ key, story }) => heldDone(lane.office, key) ?? once(doneOp(key, story)),
    toRefined: ({ key, story }) =>
      lane.journal({
        kind: EDIT_KIND,
        key,
        subject: story,
        target: { from: [READY_STATUS], status: REFINED_STATUS },
      }),
    fileDraft: (subject, draft) =>
      lane.journal({
        kind: PROPOSE_KIND,
        subject,
        target: proposeTarget(draft),
      }),
    // A new story has no id until the lane created it, so its commit names it as a new story.
    fileStory: (target) => lane.journal({ kind: FILE_KIND, subject: NEW_STORY, target }),
    reviseStory: ({ key, story }, target) =>
      lane.journal({ kind: REVISE_KIND, key, subject: story, target }),
    refineDraft: ({ key, story }, target) =>
      lane.journal({ kind: REFINE_KIND, key, subject: story, target }),
    addRole: (target) => lane.journal({ kind: ROLE_ADD_KIND, subject: target.name, target }),
    editRole: (target) => lane.journal({ kind: ROLE_EDIT_KIND, subject: target.name, target }),
    removeRole: (target) => lane.journal({ kind: ROLE_REMOVE_KIND, subject: target.name, target }),
    changeMemory: (target) => lane.journal({ kind: MEMORY_KIND, subject: target.action, target }),
    outcomeOf(change) {
      const entry = findEntry(lane.office, change.opId);
      return entry === null ? undefined : outcomeOfEntry(entry);
    },
    filingsOf: (run, proposal) => filingsOf(lane.office, run, proposal),
    chatFilings: () => chatFilingsOf(lane.office),
    failedHold(key) {
      const failed = failedHold(lane.office, key);
      if (failed === null) return undefined;
      const from = failed.from === "Ready" || failed.from === "Refined" ? failed.from : null;
      return { opId: failed.opId, from };
    },
    withdraw: (change) => withdrawEntry(lane, change.opId),
    async flush(change) {
      const before = branchesWithPr(lane.office);
      let report: FlushReport;
      try {
        report = await lane.flush();
      } catch (error) {
        // A failed flush put its own notice on the office and leaves the operations journaled.
        if (!(error instanceof LaneFlushError)) throw error;
        return { state: "failed", reason: error.message };
      }
      return change === undefined ? null : flushOf(lane, report, before, change);
    },
    isOpen: (key, kind) => open(key, kind) !== undefined,
    dropping: () =>
      new Set(
        allEntries(lane.office)
          .filter((entry) => entry.kind === DROP_KIND && OPEN_STATES.includes(entry.state))
          .flatMap((entry) => (entry.key === null ? [] : [entry.key])),
      ),
    draftOf(idea) {
      const entry = allEntries(lane.office).find(
        (candidate) =>
          candidate.kind === PROPOSE_KIND &&
          (OPEN_STATES.includes(candidate.state) || candidate.state === "merged") &&
          (candidate.target as { idea?: unknown } | null)?.idea === idea,
      );
      return entry === undefined
        ? undefined
        : { opId: entry.opId, open: OPEN_STATES.includes(entry.state) };
    },
  };
}
