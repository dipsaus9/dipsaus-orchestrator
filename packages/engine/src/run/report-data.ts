// The worker report as data (0008, 0014, 0020): code checks and stores what a report carries
// beyond its criteria, and never changes the story for it.
//
// - Test-plan entries (DIPO-254). A done report must give every automated entry of the story's
//   test plan the status done; an automated entry that is not done, or has no entry in the report,
//   refuses the done (`testPlanGaps`). Manual entries never block, and a story without a test plan
//   (or a spike) is not checked.
// - Decision notes. Each note's file must exist at the story branch and hold a section with that
//   heading (`noteMiss`); a note that passes is stored in `decision_notes`, one that misses is sent
//   back once and then left out.
// - Proposals' Story lines (0012 R05, 0020). A proposal whose Story line fails the Ready gate's
//   shape leaves the report at once (`splitProposals`), so it is never stored or shown as the
//   worker's. A done report sends such lines back once per run, through the report gate; a line
//   that still fails, or one in a report with no turn left for it (a blocked report, a done turn at
//   a cap), is dropped with a notice that carries the proposal's words
//   (`droppedProposalNotices`). The rest of the report goes on: a proposal never parks a story.
// - Storage: every done report's test-plan entries and deviations (`done_reports`), the proposals
//   of every report held as ideas of the run (`ideas`, DIPO-452, DIPO-454) and the send-once marks (`report_sendbacks`). Storing changes nothing about the story's status, the
//   run's end or the commit.

import { createHash } from "node:crypto";

import {
  cleanText,
  type RunId,
  type StoryKey,
  type TestPlan,
} from "@dipsaus-orchestrator/contract";

import type { NewEntry } from "../changelog/log";
import { proposalIdeaText } from "../db/idea-ids";
import type { OfficeHandle } from "../db/office";
import { checkStoryLine } from "../gate/rules";
import { holdIdea } from "../records/ideas";
import { tellBackground } from "../views/background";
import type {
  WorkerDecisionNote,
  WorkerDeviation,
  WorkerProposal,
  WorkerReport,
  WorkerReportCriterion,
  WorkerTestPlanEntry,
} from "../workers/types";

// ---- test-plan entries ---------------------------------------------------------------------------

/** An automated test-plan entry a done report does not show as done. */
export interface TestPlanGap {
  /** Its number in the story's test plan, from 1 in field block order. */
  readonly n: number;
  readonly check: string;
  /** What the report said: not done, manual, or nothing at all. */
  readonly reported: "not-done" | "manual" | "missing";
}

/**
 * Pure: the automated entries of `plan` that `reported` does not mark done, in plan order. Empty
 * for a story without a test plan, a plan that does not apply, or a spike. Manual entries never
 * count, whatever the report says of them, and a ci entry (only CI on the story PR can show it,
 * DIPO-552) is no gap: the merge waits for the required checks (0002).
 */
export function testPlanGaps(
  plan: TestPlan | undefined,
  reported: readonly WorkerTestPlanEntry[] | undefined,
  type?: string,
): TestPlanGap[] {
  if (type?.toLowerCase() === "spike") return [];
  const entries = plan?.entries ?? [];
  const byNumber = new Map<number, WorkerTestPlanEntry>();
  for (const entry of reported ?? []) if (!byNumber.has(entry.n)) byNumber.set(entry.n, entry);
  const gaps: TestPlanGap[] = [];
  for (const [index, entry] of entries.entries()) {
    if (entry.kind !== "automated") continue;
    const n = index + 1;
    const status = byNumber.get(n)?.status;
    if (status === "done" || status === "ci") continue;
    gaps.push({ n, check: entry.check.trim(), reported: status ?? "missing" });
  }
  return gaps;
}

// ---- decision notes ------------------------------------------------------------------------------

/** Why a decision note cannot be placed: its file is missing, or no section has that heading. */
export type NoteMiss = "file" | "section";

const normal = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
/** A heading's leading number, as `7.` or `7`, which a note may leave out. */
const unnumbered = (text: string): string => text.replace(/^\d+(\.\d+)*\.?\s+/, "");

/** Pure: the section headings of a Markdown text, without their `#` marks. */
export function sectionHeadings(text: string): string[] {
  const headings: string[] = [];
  let fence = false;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match?.[1] !== undefined) headings.push(match[1]);
  }
  return headings;
}

/**
 * Pure: whether `section` names a heading of `text`: equal after whitespace and case are
 * normalised and leading `#` marks dropped, with or without the heading's leading number.
 */
export function hasSection(text: string, section: string): boolean {
  const wanted = normal(section.replace(/^\s*#+\s*/, ""));
  if (wanted === "") return false;
  return sectionHeadings(text).some((heading) => {
    const shown = normal(heading);
    return shown === wanted || unnumbered(shown) === unnumbered(wanted);
  });
}

/** Pure: why a note misses, given its file's text (null when the file is missing), or null. */
export function noteMiss(note: WorkerDecisionNote, fileText: string | null): NoteMiss | null {
  if (fileText === null) return "file";
  return hasSection(fileText, note.section) ? null : "section";
}

/**
 * Pure: the text under each heading that `section` names, up to the next heading of the same or a
 * higher level (fenced lines are never headings).
 */
export function sectionBodies(text: string, section: string): string[] {
  const wanted = normal(section.replace(/^\s*#+\s*/, ""));
  if (wanted === "") return [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const headings: { line: number; level: number; matches: boolean }[] = [];
  let fence = false;
  lines.forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) return;
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match?.[1] === undefined || match[2] === undefined) return;
    const shown = normal(match[2]);
    const matches = shown === wanted || unnumbered(shown) === unnumbered(wanted);
    headings.push({ line: index, level: match[1].length, matches });
  });
  return headings.flatMap((heading, index) => {
    if (!heading.matches) return [];
    const next = headings.slice(index + 1).find((later) => later.level <= heading.level);
    return [lines.slice(heading.line + 1, next?.line ?? lines.length).join("\n")];
  });
}

/**
 * Pure: whether the decision record's text (null when the file is missing) already holds the
 * note's exact text under the section it names (DIPO-404): such a note is answered by the record.
 */
export function noteHeld(note: WorkerDecisionNote, fileText: string | null): boolean {
  if (fileText === null) return false;
  return sectionBodies(fileText, note.section).some((body) => body.includes(note.text));
}

/** The send-once signature of a note that missed: its file and section. */
export function noteSignature(note: WorkerDecisionNote): string {
  return hashOf([note.file, normal(note.section)]);
}

// ---- storage -------------------------------------------------------------------------------------

function hashOf(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\0")).digest("hex");
}

/** A done report's stored data: its test-plan entries and deviations. */
export interface StoredDoneReport {
  /** The done report's number in the run, from 1. */
  readonly report: number;
  readonly testPlan: readonly WorkerTestPlanEntry[];
  readonly deviations: readonly WorkerDeviation[];
  /** The report's criteria with their status and evidence; empty for a report stored before them. */
  readonly criteria: readonly WorkerReportCriterion[];
  readonly at: number;
}

/** Stores one done report's test-plan entries and deviations; returns its number in the run. */
export function storeDoneReport(
  office: OfficeHandle,
  runId: RunId,
  input: {
    readonly testPlan?: readonly WorkerTestPlanEntry[];
    readonly deviations?: readonly WorkerDeviation[];
    readonly criteria?: readonly WorkerReportCriterion[];
    readonly at: number;
  },
): number {
  const next =
    (office.get<{ n: number | null }>(
      "select max(report) as n from done_reports where office_id = $office_id and run_id = $run",
      { run: runId },
    )?.n ?? 0) + 1;
  office.run(
    `insert into done_reports (office_id, run_id, report, test_plan, deviations, criteria, at)
     values ($office_id, $run, $report, $plan, $deviations, $criteria, $at)`,
    {
      run: runId,
      report: next,
      plan: JSON.stringify(input.testPlan ?? []),
      deviations: JSON.stringify(input.deviations ?? []),
      criteria: JSON.stringify(input.criteria ?? []),
      at: input.at,
    },
  );
  return next;
}

function criteriaOf(stored: string | null): WorkerReportCriterion[] {
  return stored === null ? [] : (JSON.parse(stored) as WorkerReportCriterion[]);
}

/** Every done report of the run, oldest first. */
export function doneReports(office: OfficeHandle, runId: RunId): StoredDoneReport[] {
  return office
    .all<{
      report: number;
      test_plan: string;
      deviations: string;
      criteria: string | null;
      at: number;
    }>(
      `select report, test_plan, deviations, criteria, at from done_reports
        where office_id = $office_id and run_id = $run order by report`,
      { run: runId },
    )
    .map((row) => ({
      report: row.report,
      testPlan: JSON.parse(row.test_plan) as WorkerTestPlanEntry[],
      deviations: JSON.parse(row.deviations) as WorkerDeviation[],
      criteria: criteriaOf(row.criteria),
      at: row.at,
    }));
}

/** The run's newest done report, or null when it has none. */
export function latestDoneReport(office: OfficeHandle, runId: RunId): StoredDoneReport | null {
  const row = office.get<{
    report: number;
    test_plan: string;
    deviations: string;
    criteria: string | null;
    at: number;
  }>(
    `select report, test_plan, deviations, criteria, at from done_reports
      where office_id = $office_id and run_id = $run order by report desc limit 1`,
    { run: runId },
  );
  if (row === null) return null;
  return {
    report: row.report,
    testPlan: JSON.parse(row.test_plan) as WorkerTestPlanEntry[],
    deviations: JSON.parse(row.deviations) as WorkerDeviation[],
    criteria: criteriaOf(row.criteria),
    at: row.at,
  };
}

/** What dipo sends back to the worker at most once per run. */
export type SendBackKind = "decision-note" | "proposal";

/** True when `kind` with `signature` was already sent back in the run. */
export function sentBack(
  office: OfficeHandle,
  runId: RunId,
  kind: SendBackKind,
  signature: string,
): boolean {
  return (
    office.get(
      `select 1 as found from report_sendbacks where office_id = $office_id and run_id = $run
        and kind = $kind and signature = $signature`,
      { run: runId, kind, signature },
    ) !== null
  );
}

/** Records that `kind` with `signature` was sent back in the run. */
export function recordSendBack(
  office: OfficeHandle,
  runId: RunId,
  kind: SendBackKind,
  signature: string,
  at: number,
): void {
  office.run(
    `insert or ignore into report_sendbacks (office_id, run_id, kind, signature, at)
     values ($office_id, $run, $kind, $signature, $at)`,
    { run: runId, kind, signature, at },
  );
}

// ---- proposals ---------------------------------------------------------------------------------

/** A proposal whose Story line fails 0012 R05, with each problem as the gate words it. */
export interface RefusedProposal {
  readonly proposal: WorkerProposal;
  readonly problems: readonly string[];
}

/**
 * Pure: the report with only the proposals whose Story line passes 0012 R05 (`checkStoryLine`,
 * a spike's line in the spike's shape), and the ones that fail, in report order. A report with no
 * failing line comes back as it is.
 */
export function splitProposals(report: WorkerReport): {
  readonly report: WorkerReport;
  readonly refused: readonly RefusedProposal[];
} {
  const kept: WorkerProposal[] = [];
  const refused: RefusedProposal[] = [];
  for (const proposal of report.proposals ?? []) {
    const problems = checkStoryLine(proposal.story, proposal.kind === "spike");
    if (problems.length === 0) kept.push(proposal);
    else refused.push({ proposal, problems });
  }
  if (refused.length === 0) return { report, refused };
  const { proposals: _all, ...rest } = report;
  return { report: kept.length === 0 ? rest : { ...rest, proposals: kept }, refused };
}

/** The send-once mark of a run's proposal Story lines: one send-back per run, whichever proposal. */
export const PROPOSAL_LINE_SIGNATURE = "story-line";

/** The `engine.notice` code of a proposal dipo dropped for its Story line. */
export const PROPOSAL_DROPPED_NOTICE = "run.proposalDropped";

/** Why a refused proposal is dropped, as its notice says it. */
export type ProposalDropWhy = "still-fails" | "no-turn";

/** The longest proposal text a drop notice quotes, per field, in characters. */
const DROPPED_TEXT_MAX = { title: 120, story: 500, why: 1_000 } as const;

/**
 * The `engine.notice` of each dropped proposal, for the maintainer: why it was dropped, the
 * gate's problems, and the worker's title, Story line and why, cleaned, on one line and capped.
 */
export function droppedProposalNotices(
  run: { readonly runId: RunId; readonly key: StoryKey | null; readonly story: string },
  refused: readonly RefusedProposal[],
  why: ProposalDropWhy,
): NewEntry[] {
  const because =
    why === "still-fails"
      ? "its Story line still failed after dipo sent it back once"
      : "its Story line failed and the report left no turn to correct it";
  return refused.map(({ proposal, problems }) => ({
    type: "engine.notice",
    ...(run.key === null ? {} : { key: run.key }),
    run: run.runId,
    delta: {
      level: "warn",
      code: PROPOSAL_DROPPED_NOTICE,
      text: `${run.story}: dipo dropped a ${proposal.kind} proposal of the worker because ${because} (${problems.join("; ")}); the rest of the report went on. The worker's words: title "${oneLine(proposal.title, DROPPED_TEXT_MAX.title)}"; Story: ${oneLine(proposal.story, DROPPED_TEXT_MAX.story)}; why: ${oneLine(proposal.why, DROPPED_TEXT_MAX.why)}`,
    },
  }));
}

/** A worker's text as an event carries it: cleaned, on one line and capped at `max`. */
function oneLine(text: string, max: number): string {
  const chars = Array.from(cleanText(text).replace(/\s+/g, " ").trim());
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`;
}

/**
 * Holds a report's proposals as ideas of its run (0022, DIPO-452), audited once the run is merged
 * or parked; the same proposal of the same run is held once. A proposal reaches the desk only once
 * its audit passed, as a proposed user story (DIPO-454). Returns how many were held. Inside the
 * caller's transaction.
 */
export function storeProposals(
  office: OfficeHandle,
  input: {
    readonly key: StoryKey;
    readonly runId: RunId;
    readonly proposals: readonly WorkerProposal[];
    readonly at: number;
  },
): number {
  let held = 0;
  for (const proposal of input.proposals) {
    const id = holdIdea(office, {
      origin: "proposal",
      key: input.key,
      runId: input.runId,
      title: proposal.title,
      text: proposalIdeaText(proposal.story, proposal.why, proposal.paths ?? []),
      at: input.at,
    });
    if (id !== null) held += 1;
  }
  if (held > 0) tellBackground(office, input.at);
  return held;
}

/** The key of a stored decision note: its story, file, section and text. */
export function decisionNoteHash(key: StoryKey, note: WorkerDecisionNote): string {
  return hashOf([key, note.file, normal(note.section), note.text.trim()]);
}

/**
 * Stores checked decision notes for the maintainer, state open; the same note of the same story
 * again is not stored twice. dipo never writes them to the decision records.
 */
export function storeDecisionNotes(
  office: OfficeHandle,
  input: {
    readonly key: StoryKey;
    readonly runId: RunId;
    readonly notes: readonly WorkerDecisionNote[];
    readonly at: number;
  },
): number {
  let added = 0;
  for (const note of input.notes) {
    added += office.run(
      `insert into decision_notes (office_id, hash, story_key, run_id, file, section, text,
         created_at, updated_at)
       values ($office_id, $hash, $key, $run, $file, $section, $text, $at, $at)
       on conflict (office_id, hash) do nothing`,
      {
        hash: decisionNoteHash(input.key, note),
        key: input.key,
        run: input.runId,
        file: note.file,
        section: note.section,
        text: note.text,
        at: input.at,
      },
    ).changes;
  }
  return added;
}
