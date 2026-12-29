// One story's page (spec 6.5, 0030): `story.page`, which `dipo story <id> --json` prints and the Mac
// app draws. Every value comes from what the engine records: the story's rows, its runs and their
// steps, caps, grants and usage, its review verdicts, parks, questions, steers and fix rounds, and
// its one diagnosis (`diagnosis.ts`, through the why digest). The story's own text (Story line,
// description, criteria) is read from its task file by the caller and passed in; without it those
// fields are null and the criteria carry only their numbers. A value dipo does not record is null.

import {
  type AppAction,
  type AppTone,
  cleanText,
  type Diagnosis,
  type StoryKey,
  type StoryPage,
  type StoryView,
} from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import { parseFeedback } from "../records/feedback-intents";
import { resolveStoryRef } from "../records/story-keys";
import type { RunFacts } from "./diagnosis";
import { runFactsOf } from "./diagnosis-facts";
import { fixRoundsOf, storyEvents } from "./history";
import { storyView } from "./story";
import { whyOf, type WhySources } from "./why";

/** The story's own text as its task file holds it. */
export interface StoryText {
  readonly storyLine: string | null;
  readonly description: string;
  readonly criteria: readonly { readonly n: number; readonly text: string }[];
}

/** The most history events a page lists; the newest stay. */
export const PAGE_HISTORY_MAX = 60;
/** The live lines a page shows of the active run's worker output. */
export const PAGE_LIVE_LINES = 8;

const STORY_PREFIX = "Story:";

/**
 * Pure: the text of a task's description as the page shows it: the Story line apart, and the
 * description without it and without dipo's field block.
 */
export function storyTextOf(
  description: string,
  criteria: readonly { readonly index: number; readonly text: string }[],
): StoryText {
  const lines = description.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  let storyLine: string | null = null;
  let inBlock = false;
  for (const line of lines) {
    if (!inBlock && line.trim() === "```dipo") {
      inBlock = true;
      continue;
    }
    if (inBlock) {
      if (line.trim() === "```") inBlock = false;
      continue;
    }
    if (line.startsWith(STORY_PREFIX)) {
      const text = line.slice(STORY_PREFIX.length).trim();
      if (storyLine === null && text !== "") storyLine = text;
      continue;
    }
    kept.push(line);
  }
  return {
    storyLine,
    description: kept.join("\n").trim(),
    criteria: criteria.map((item) => ({ n: item.index, text: item.text.trim() })),
  };
}

interface StoryRow {
  first_seen_at: number;
  ready_at: number | null;
  merged_at: number | null;
  milestone: string | null;
  role: string | null;
  criteria_numbers: string | null;
}

interface RunRow {
  run_id: string;
  started_at: number;
  criteria_reported: string | null;
  criteria_ci: string | null;
}

const numbers = (json: string | null): number[] =>
  json === null
    ? []
    : (JSON.parse(json) as unknown[]).filter((n): n is number => typeof n === "number");

/** The `now` line's tone for each diagnosis state. */
const STATE_TONES: Readonly<Record<Diagnosis["state"], AppTone>> = {
  stopped: "bad",
  "not-starting": "dim",
  waiting: "warn",
  running: "plain",
  done: "ok",
};

/** The latest review verdict of `key` with its criteria results. */
function latestVerdict(office: OfficeHandle, key: StoryKey) {
  const row = office.get<{ round: number; verdict: string; criteria: string; decided_at: number }>(
    `select round, verdict, criteria, decided_at from review_verdicts
      where office_id = $office_id and key = $key order by decided_at desc, rowid desc limit 1`,
    { key },
  );
  if (row === null) return null;
  return {
    round: row.round,
    verdict: row.verdict,
    at: row.decided_at,
    criteria: JSON.parse(row.criteria) as { n: number; status: string; evidence: string }[],
  };
}

type Verdict = ReturnType<typeof latestVerdict>;

/** What proves criterion `n`: the latest review's result, CI, the worker's word, or nothing. */
function proofOf(
  n: number,
  verdict: Verdict,
  run: RunRow | null,
): StoryPage["criteria"][number]["proof"] {
  const reviewed = verdict?.criteria.find((result) => result.n === n);
  if (verdict !== null && reviewed !== undefined) {
    const where = `Review round ${verdict.round}`;
    if (reviewed.status === "met")
      return { kind: "review", text: `${where}: ${reviewed.evidence}`, tone: "ok" };
    if (reviewed.status === "maintainer") {
      return { kind: "review", text: `${where}: only you can check it`, tone: "warn" };
    }
    return { kind: "review", text: `${where}: not met: ${reviewed.evidence}`, tone: "bad" };
  }
  if (run !== null && numbers(run.criteria_ci).includes(n)) {
    return {
      kind: "ci",
      text: "The worker marks it as shown by CI on the story PR",
      tone: "plain",
    };
  }
  if (run !== null && numbers(run.criteria_reported).includes(n)) {
    return { kind: "worker", text: "The worker says it is met; nothing checked it", tone: "warn" };
  }
  return { kind: "none", text: "Nothing proves it yet", tone: "dim" };
}

function criteriaOf(
  text: StoryText | null,
  story: StoryRow,
  verdict: Verdict,
  run: RunRow | null,
): StoryPage["criteria"] {
  const listed =
    text !== null
      ? text.criteria.map((item) => ({ n: item.n, text: item.text as string | null }))
      : numbers(story.criteria_numbers).map((n) => ({ n, text: null }));
  return listed
    .filter((item) => item.n > 0)
    .map((item) => ({ ...item, proof: proofOf(item.n, verdict, run) }));
}

/** Pure: how the review rounds went, from their verdicts in order; null before the first. */
export function reviewNote(verdicts: readonly string[]): string | null {
  if (verdicts.length === 0) return null;
  const blocked = verdicts.filter((verdict) => verdict === "blocked").length;
  if (verdicts.at(-1) === "approved") {
    return blocked === 0 ? "approved" : `${blocked} blocked, then approved`;
  }
  return `${blocked} blocked`;
}

/** Pure: where CI stands for the story, from its PR's checks and the failed attempts. */
export function ciNote(lifecycle: string, checks: string | null, failed: number): string | null {
  const attempts = `${failed} failed attempt${failed === 1 ? "" : "s"}`;
  if (checks === "passed") return failed === 0 ? "passed" : `passed after ${attempts}`;
  if (checks === "failed") return "failing";
  if (checks === "pending") return failed === 0 ? "runs now" : `runs again after ${attempts}`;
  if (lifecycle === "Done") return null;
  return lifecycle === "In Review" ? "not stored yet" : "runs after review";
}

function roundsOf(
  office: OfficeHandle,
  key: StoryKey,
  view: StoryView,
  run: RunFacts | null,
): StoryPage["rounds"] {
  if (run === null) return null;
  const rounds = fixRoundsOf(office, key, run.id);
  const sources: Record<string, number> = { verify: 0, ci: 0, review: 0, conflict: 0 };
  for (const round of rounds) sources[round.source] = (sources[round.source] ?? 0) + 1;
  const count = rounds.length;
  return {
    loops: { used: run.loops, cap: run.loopCap },
    reviewRounds: {
      used: run.reviewRounds,
      cap: run.reviewRoundCap,
      failed: run.reviewRoundsFailed,
      note: reviewNote(
        office
          .all<{ verdict: string }>(
            `select verdict from review_verdicts where office_id = $office_id and run_id = $run
              order by decided_at, rowid`,
            { run: run.id },
          )
          .map((row) => row.verdict),
      ),
    },
    fixRounds: { count, sources },
    ciAttempts: {
      used: run.ciAttempts,
      cap: run.ciCap,
      note: ciNote(view.lifecycle, view.pr?.checks?.state ?? null, run.ciAttempts),
    },
    budget: {
      share: run.tokenLimit > 0 ? run.tokens / run.tokenLimit : 0,
      tokens: run.tokens,
      tokenLimit: run.tokenLimit,
      minutes: run.minutes,
      minuteCap: run.minuteCap,
      turns: run.turns,
      turnCap: run.turnCap,
    },
  };
}

/**
 * Pure: a steer's delivery as dipo records it: pending, sent, read by the worker, or sent with the
 * next session's first message (`resumed`). One that failed, or that its run ended with unread
 * (`unread`), was never delivered: null.
 */
export function steerState(
  state: string,
  outcome: string | null,
): "pending" | "sent" | "read" | null {
  if (state === "pending") return "pending";
  if (state === "sent") return "sent";
  if (state !== "resolved") return null;
  if (outcome === "read") return "read";
  return outcome === "resumed" ? "sent" : null;
}

/** The maintainer's steers of the story's runs, oldest first, with their delivery. */
function steersOf(office: OfficeHandle, key: StoryKey): StoryPage["steers"] {
  const rows = office.all<{
    detail: string;
    state: string;
    outcome: string | null;
    created_at: number;
  }>(
    `select i.detail, i.state, i.outcome, i.created_at from run_intents i
       join runs r on r.office_id = i.office_id and r.run_id = i.run_id
      where i.office_id = $office_id and r.key = $key and i.kind = 'steer'
      order by i.created_at, i.intent_id`,
    { key },
  );
  return rows.flatMap((row) => {
    const parsed = parseFeedback(row.detail);
    if (parsed === null || parsed.source !== "steer") return [];
    const state = steerState(row.state, row.outcome);
    return [{ at: row.created_at, text: parsed.text, state } as const];
  });
}

/** Tokens and cost per role over every run of the story. */
function costOf(office: OfficeHandle, key: StoryKey): StoryPage["cost"] {
  return office
    .all<{ role: string; tokens: number; micros: number | null; priced: number }>(
      `select coalesce(a.role, t.role) as role,
              sum(t.input + t.output + t.cache_create) as tokens,
              sum(t.cost_micros) as micros, count(t.cost_micros) as priced
         from usage_totals t
         join runs r on r.office_id = t.office_id and r.run_id = t.run_id
         left join agents a on a.office_id = t.office_id and a.agent_id = t.agent_id
        where t.office_id = $office_id and r.key = $key
        group by coalesce(a.role, t.role) order by tokens desc`,
      { key },
    )
    .map((row) => ({
      role: row.role,
      usd: row.priced === 0 || row.micros === null ? null : row.micros / 1_000_000,
      tokens: row.tokens,
    }));
}

/** The last lines of the active run's worker output. */
function liveOf(office: OfficeHandle, run: RunFacts | null): StoryPage["live"] {
  if (run === null || !run.active) return [];
  const chunks = office.all<{ text: string; at: number }>(
    `select text, at from output_chunks where office_id = $office_id and run_id = $run
       and source = 'worker' order by from_offset desc limit 4`,
    { run: run.id },
  );
  const lines = chunks.toReversed().flatMap((chunk) =>
    cleanText(chunk.text)
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((text) => ({ at: chunk.at, text })),
  );
  return lines.slice(-PAGE_LIVE_LINES);
}

type Step = StoryPage["timeline"][number];

/** What the timeline's states are read from. */
interface TimelineFacts {
  readonly lifecycle: string;
  readonly stopped: boolean;
  readonly rule: string | null;
  readonly phase: string | null;
  readonly checks: string | null;
  readonly ciAt: number | null;
  readonly verdict: Verdict;
  readonly ran: boolean;
}

const isDone = (t: TimelineFacts): boolean => t.lifecycle === "Done";
const reviewed = (t: TimelineFacts): boolean => t.lifecycle === "In Review" || isDone(t);

function readyState(t: TimelineFacts, readyAt: number | null): Step["state"] {
  if (readyAt !== null || !["Draft", "Refined"].includes(t.lifecycle)) return "done";
  if (t.rule === "gate-failing") return "failed";
  return t.lifecycle === "Refined" ? "now" : "todo";
}

function buildState(t: TimelineFacts): Step["state"] {
  if (t.phase === "setup" || t.phase === "build") return "now";
  if (reviewed(t) || t.verdict !== null) return "done";
  return t.stopped && t.ran ? "failed" : "todo";
}

function reviewState(t: TimelineFacts): Step["state"] {
  if (t.verdict?.verdict === "approved") return "done";
  if (t.phase === "review") return "now";
  if (t.verdict?.verdict === "blocked") return t.stopped ? "failed" : "now";
  return isDone(t) ? "done" : "todo";
}

function ciState(t: TimelineFacts): Step["state"] {
  if (t.checks === "passed" || isDone(t)) return "done";
  if (t.checks === "failed") return "failed";
  return t.checks === "pending" || (t.ciAt !== null && reviewed(t)) ? "now" : "todo";
}

function mergeState(t: TimelineFacts): Step["state"] {
  if (isDone(t)) return "done";
  return t.rule === "merge-gate" ? "now" : "todo";
}

/** The latest CI step of `run`, or null. */
function ciAtOf(office: OfficeHandle, run: RunFacts | null): number | null {
  if (run === null) return null;
  return (
    office.get<{ at: number | null }>(
      "select max(at) as at from run_steps where office_id = $office_id and run_id = $run and kind = 'ci'",
      { run: run.id },
    )?.at ?? null
  );
}

/** The story's whole life as steps: filed, ready, build, review, CI and merge. */
function timelineOf(
  office: OfficeHandle,
  page: { readonly view: StoryView; readonly story: StoryRow; readonly firstRun: RunRow | null },
  run: RunFacts | null,
  verdict: Verdict,
  diagnosis: Diagnosis | null,
): Step[] {
  const { view, story, firstRun } = page;
  const t: TimelineFacts = {
    lifecycle: view.lifecycle,
    stopped: diagnosis?.state === "stopped",
    rule: diagnosis?.rule ?? null,
    phase: run?.active === true ? run.phase : null,
    checks: view.pr?.checks?.state ?? null,
    ciAt: ciAtOf(office, run),
    verdict,
    ran: firstRun !== null,
  };
  const pr = view.pr === undefined ? null : `#${view.pr.number}`;
  return [
    { step: "filed", state: "done", at: story.first_seen_at, ref: null },
    { step: "ready", state: readyState(t, story.ready_at), at: story.ready_at, ref: null },
    { step: "build", state: buildState(t), at: firstRun?.started_at ?? null, ref: null },
    {
      step: "review",
      state: reviewState(t),
      at: verdict?.at ?? null,
      ref: verdict === null ? null : `round ${verdict.round}`,
    },
    { step: "ci", state: ciState(t), at: t.ciAt, ref: pr },
    { step: "merge", state: mergeState(t), at: story.merged_at, ref: pr },
  ];
}

/** The `now` line: the diagnosis's cause in the tone of its state. */
function nowOf(why: Diagnosis | null): StoryPage["now"] {
  return why === null
    ? { text: "unknown: the diagnosis failed", tone: "dim" }
    : { text: why.cause, tone: STATE_TONES[why.state] };
}

function prOf(view: StoryView): StoryPage["pr"] {
  return view.pr === undefined
    ? null
    : { number: view.pr.number, url: view.pr.url, state: view.pr.state };
}

/** The diagnosis the page carries: only while the story is stopped or not starting. */
function stoppedOrNotStarting(why: Diagnosis | null): Diagnosis | null {
  return why !== null && (why.state === "stopped" || why.state === "not-starting") ? why : null;
}

/** The page's actions: the diagnosis's, then a steer while a run is active, each key once. */
function actionsOf(
  office: OfficeHandle,
  story: string,
  why: Diagnosis | null,
  run: RunFacts | null,
): AppAction[] {
  const actions = [...(why?.actions ?? [])];
  if (run?.active === true && !actions.some((action) => action.key === "M")) {
    actions.push({
      key: "M",
      label: "Steer",
      primary: false,
      argv: ["steer", story, "--office", office.officeId],
      text: { position: "end" },
    });
  }
  return actions;
}

/**
 * The page of `story` at `sources.now`, or null when the office has no such story. `text` is the
 * story's own text, or null when it could not be read.
 */
export function storyPageOf(
  office: OfficeHandle,
  story: string,
  sources: WhySources,
  text: StoryText | null,
): StoryPage | null {
  const resolved = resolveStoryRef(office, story);
  if (!resolved.ok) return null;
  const { key } = resolved;
  const view = storyView(office, key);
  if (view === null) return null;
  const row = office.get<StoryRow>(
    `select s.first_seen_at, s.ready_at, s.merged_at, s.milestone, m.role, m.criteria_numbers
       from stories s left join backlog_mirror m on m.office_id = s.office_id and m.key = s.key
      where s.office_id = $office_id and s.key = $key`,
    { key },
  );
  if (row === null) return null;
  const runs = office.all<RunRow>(
    `select run_id, started_at, criteria_reported, criteria_ci from runs
      where office_id = $office_id and kind = 'story' and key = $key order by started_at, rowid`,
    { key },
  );
  const latest = runs.at(-1) ?? null;
  const run = latest === null ? null : runFactsOf(office, key, latest.run_id, sources.now);
  const why = whyOf(office, story, sources)?.diagnosis ?? null;
  const verdict = latestVerdict(office, key);
  const events = storyEvents(office, key);
  return {
    at: sources.now,
    story: view.story,
    title: view.title,
    tier: view.tier ?? null,
    milestone: row.milestone,
    role: row.role,
    lifecycle: view.lifecycle,
    storyLine: text?.storyLine ?? null,
    description: text === null ? null : text.description,
    now: nowOf(why),
    timeline: timelineOf(
      office,
      { view, story: row, firstRun: runs[0] ?? null },
      run,
      verdict,
      why,
    ),
    criteria: criteriaOf(text, row, verdict, latest),
    rounds: roundsOf(office, key, view, run),
    steers: steersOf(office, key),
    history: events.slice(-PAGE_HISTORY_MAX).map((event) => ({
      at: event.at,
      text: event.text,
      actor: event.actor,
    })),
    cost: costOf(office, key),
    live: liveOf(office, run),
    pr: prOf(view),
    diagnosis: stoppedOrNotStarting(why),
    actions: actionsOf(office, view.story, why, run),
  };
}
