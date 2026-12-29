// The facts of one story that both the diagnosis (`diagnosis.ts`) and the why digest's lines
// (`why.ts`) read, gathered once, so the two can never disagree (0001, one mechanism): the story's
// parks, the run the stop belongs to with its numbers against its caps, its open questions and
// unclaimed hosts, its Ready gate decision, its chain, the backlog blocks and the lane, the claims,
// the desk's items, holds and offers, the run slots, a chat fix's start and its PR's checks.
//
// The environment facts of a stop belong to that stop only: a setup failure, a lost host and an
// unclaimed host count when they fall between the previous park's resume and this park (the
// session that stopped), never from an earlier session the maintainer already resumed. A source
// that is absent or throws is named in `failed`, and its facts are empty or null, which no rule
// matches on and the digest prints as unknown.

import type { DeskAction, DeskItem, StoryKey, StoryView } from "@dipsaus-orchestrator/contract";
import type { RunId } from "@dipsaus-orchestrator/contract";

import { overlappingPaths } from "../box/collisions";
import type { OfficeHandle } from "../db/office";
import { backlogCheckBlocked, openPrs } from "../records/backlog-pr-reads";
import { runCaps, runTotals } from "../records/caps";
import { capsStartedAt, findRun, runRoundCounts } from "../records/run-records";
import { storyFilesOf } from "../records/verify-records";
import { failureLine } from "./backlog-prs";
import type { DiagnosisFacts, ParkFact, RunFacts } from "./diagnosis";
import { activeStoryViews } from "./story";
import { activeWorkViews } from "./work";
import type { WhySources } from "./why";

const MINUTE_MS = 60_000;

/** Pure: a time as the diagnosis says it, to the minute in UTC. */
export function minuteText(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim().slice(0, 300);

/** `fn()`, or `fallback` when it throws. */
function tryRead<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

interface ParkRow {
  park_id: number;
  run_id: string | null;
  reason: string;
  detail: string;
  at: number;
  resolved_at: number | null;
  resolved_how: string | null;
  resolved_note: string | null;
}

/** Every park of `key`, oldest first, with how each was resolved. */
function parksOf(office: OfficeHandle, key: StoryKey): ParkRow[] {
  return office.all<ParkRow>(
    `select park_id, run_id, reason, detail, at, resolved_at, resolved_how, resolved_note from parks
      where office_id = $office_id and key = $key order by at, park_id`,
    { key },
  );
}

/** The latest story run of `key`, or null. */
function latestRun(office: OfficeHandle, key: StoryKey): string | null {
  return (
    office.get<{ run_id: string }>(
      `select run_id from runs where office_id = $office_id and kind = 'story' and key = $key
        order by started_at desc, rowid desc limit 1`,
      { key },
    )?.run_id ?? null
  );
}

/** Infinity is no cap: null. */
const capOf = (cap: number): number | null => (Number.isFinite(cap) ? cap : null);

/**
 * The session a fact must fall in to count for the stop: from the previous park's resume (or the
 * run's start) to this park; for a run without an open park, the open session (`to` null).
 */
export interface Session {
  readonly from: number;
  readonly to: number | null;
}

/** The first line of the newest setup failure of `key` in `session`, or null. */
function setupFailureOf(office: OfficeHandle, key: StoryKey, session: Session): string | null {
  const row = office.get<{ delta: string }>(
    `select delta from change_log
      where office_id = $office_id and key = $key and type = 'engine.notice'
        and json_extract(delta, '$.code') = 'setup.failed' and at >= $from and at <= $to
      order by seq desc limit 1`,
    { key, from: session.from, to: session.to ?? Number.MAX_SAFE_INTEGER },
  );
  if (row === null) return null;
  const text = (JSON.parse(row.delta) as { text?: string }).text ?? "";
  const first = oneLine(text.split("\n")[0] ?? "");
  return first === "" ? "the setup step failed" : first;
}

/** True when the run's host was lost in `session`: an uncleared signal, or for a stop, one inside its session. */
function hostLostIn(office: OfficeHandle, runId: string, session: Session): boolean {
  return (
    office.get<{ one: number }>(
      `select 1 as one from run_signals
        where office_id = $office_id and run_id = $run and signal = 'host-lost'
          and (($to is null and cleared_at is null)
               or ($to is not null and since >= $from and since <= $to))
        limit 1`,
      { run: runId, from: session.from, to: session.to },
    ) !== null
  );
}

/** The numbers of run `runId` of `key` now, its environment facts within `session`. */
export function runFactsOf(
  office: OfficeHandle,
  key: StoryKey,
  runId: string,
  now: number,
  session: Session = { from: 0, to: null },
): RunFacts | null {
  const run = findRun(office, runId as RunId);
  if (run === null) return null;
  const work = activeWorkViews(office).find((candidate) => candidate.work.run === runId);
  const caps = runCaps(office, run);
  const rounds = runRoundCounts(office, runId);
  const firstHost = office.get<{ at: number | null }>(
    "select min(started_at) as at from worker_hosts where office_id = $office_id and run_id = $run",
    { run: runId },
  )?.at;
  const totals = runTotals(office, run.runId, capsStartedAt(run, firstHost), run.endedAt ?? now);
  const count = (sql: string, params: Record<string, unknown> = {}): number =>
    office.get<{ n: number }>(sql, { run: runId, ...params })?.n ?? 0;
  const mirror = office.get<{ met: number | null; total: number | null }>(
    `select criteria_met as met, criteria_total as total from backlog_mirror
      where office_id = $office_id and key = $key`,
    { key },
  );
  return {
    id: runId,
    active: work !== undefined,
    phase: work?.phase ?? null,
    health: work?.health ?? null,
    endKind: run.ending,
    endedAt: run.endedAt,
    loops: rounds.loops,
    loopCap: caps.loopCap,
    reviewRounds: rounds.reviewRounds,
    reviewRoundsFailed: rounds.reviewRoundsFailed,
    reviewRoundCap: caps.reviewRoundCap,
    ciAttempts: rounds.ciAttempts,
    ciCap: caps.ciCap,
    tokens: totals.budgetTokens,
    tokenLimit: caps.budgetTokens,
    turns: totals.turns,
    turnCap: capOf(caps.maxTurns),
    minutes: Math.floor(totals.elapsedMs / MINUTE_MS),
    minuteCap: capOf(caps.maxMinutes),
    questions: count(
      "select count(*) as n from questions where office_id = $office_id and run_id = $run",
    ),
    criteriaMet: work?.progress.criteriaMet ?? mirror?.met ?? 0,
    criteriaTotal: work?.progress.criteriaTotal ?? mirror?.total ?? 0,
    setupFailed: setupFailureOf(office, key, session),
    hostPending:
      work === undefined &&
      count(
        `select count(*) as n from worker_hosts where office_id = $office_id and run_id = $run
          and pending = 1 and started_at >= $from and started_at <= $to`,
        { from: session.from, to: session.to ?? Number.MAX_SAFE_INTEGER },
      ) > 0,
    hostLost: hostLostIn(office, runId, session),
    repeatFailures: count(
      "select count(*) as n from feedback_items where office_id = $office_id and run_id = $run and repeat = 1",
    ),
  };
}

/** The latest Ready gate decision of `key`, with its failed rules and whether the story changed since. */
function gateOf(office: OfficeHandle, key: StoryKey): DiagnosisFacts["gate"] {
  const row = office.get<{
    kind: string;
    decision: string;
    rule_results: string;
    content_hash: string | null;
    decided_at: number;
    current: string | null;
  }>(
    `select g.kind, d.decision, d.rule_results, d.content_hash, d.decided_at,
            (select m.gate_hash from backlog_mirror m
              where m.office_id = d.office_id and m.key = $key) as current
       from gate_decisions d
       join gates g on g.office_id = d.office_id and g.gate_id = d.gate_id
      where d.office_id = $office_id and g.key = $key and g.kind in ('ready', 'pickup')
      order by d.decided_at desc, d.rowid desc limit 1`,
    { key },
  );
  if (row === null) return null;
  const results = JSON.parse(row.rule_results) as {
    rule: string;
    passed: boolean;
    messages?: string[];
  }[];
  return {
    kind: row.kind,
    passed: row.decision === "approved",
    failures: results
      .filter((result) => !result.passed)
      .flatMap((result) =>
        (result.messages ?? [""]).map((message) => `${result.rule}: ${oneLine(message)}`.trim()),
      ),
    hash: row.content_hash,
    stale: row.content_hash !== null && row.current !== null && row.current !== row.content_hash,
    at: row.decided_at,
  };
}

/** The open gate of `key` that waits for the maintainer, with its kind and summary. */
function waitingGateOf(office: OfficeHandle, key: StoryKey): DiagnosisFacts["mergeGate"] {
  return office.get<{ kind: string; summary: string }>(
    `select g.kind, g.summary from gates g
      where g.office_id = $office_id and g.key = $key and g.waiting_on = 'maintainer'
        and not exists (select 1 from gate_decisions d
                         where d.office_id = g.office_id and d.gate_id = g.gate_id)
      order by g.opened_at desc limit 1`,
    { key },
  );
}

/** What was tried: each resume of an earlier park, with its note. */
function triedOf(parks: readonly ParkRow[]): string[] {
  return parks.flatMap((park) =>
    park.resolved_at === null || park.resolved_how !== "resume"
      ? []
      : [
          `Resumed at ${minuteText(park.resolved_at)}${park.resolved_note === null ? "" : ` with the note: ${oneLine(park.resolved_note)}`}`,
        ],
  );
}

/** The session of the open park: from the resume before it (or the run's start) to the park. */
export function stopSession(
  parks: readonly { at: number; resolved_at: number | null }[],
  open: { at: number } | undefined,
  runStart: number,
): Session {
  if (open === undefined) {
    // An open run's session starts at the last resume: a failure resumed past is not this run's now.
    const resumed = parks.map((park) => park.resolved_at ?? 0);
    return { from: Math.max(runStart, ...resumed), to: null };
  }
  const before = parks
    .filter((park) => park !== open && park.resolved_at !== null && park.resolved_at <= open.at)
    .map((park) => park.resolved_at ?? 0);
  return { from: Math.max(runStart, ...before), to: open.at };
}

/** The open PR's stored checks on the background board, as one line. */
function storyPrOf(
  view: StoryView,
  sources: WhySources,
  failed: string[],
): DiagnosisFacts["storyPr"] {
  if (view.pr?.state !== "open") return null;
  const number = view.pr.number;
  let items;
  try {
    items = sources.background?.();
  } catch {
    failed.push("the story PR's checks");
    return null;
  }
  const item = items?.find((candidate) => candidate.ref === `PR #${number}`);
  if (item === undefined) {
    return { number, line: `#${number} open; its checks are not stored`, at: null };
  }
  const checks = [...(item.detail?.checks ?? [])].toSorted(
    (a, b) => Number(b.state === "failed") - Number(a.state === "failed"),
  );
  const named =
    checks.length === 0 ? "" : `; checks: ${checks.map((c) => `${c.name} ${c.state}`).join(", ")}`;
  return {
    number,
    line: `#${number} ${item.state}${item.ci === undefined ? "" : `, CI ${item.ci}`}${named}`,
    at: Date.parse(item.since),
  };
}

/** True when an earlier `work.run` decided to start the story and its claim and box are under way. */
function startingOf(office: OfficeHandle, key: StoryKey): boolean {
  return (
    office.get<{ one: number }>(
      `select 1 as one from run_starts s where s.office_id = $office_id and s.key = $key
        and not exists (select 1 from runs r where r.office_id = s.office_id and r.run_id = s.run_id)
        limit 1`,
      { key },
    ) !== null
  );
}

function deskOf(sources: WhySources, failed: string[]): readonly DeskItem[] | null {
  try {
    if (sources.desk === undefined) throw new Error("no desk");
    return sources.desk();
  } catch {
    failed.push("the desk");
    return null;
  }
}

function laneOf(key: StoryKey, sources: WhySources, failed: string[]): DiagnosisFacts["laneWaits"] {
  try {
    if (sources.journal === undefined) throw new Error("no journal");
    return sources.journal(key).map((entry) => ({
      text: `op ${entry.opId} ${entry.kind} is ${entry.state}${entry.prRef === null ? "" : ` on ${entry.prRef}`}${entry.notice === null ? "" : `: ${oneLine(entry.notice)}`}`,
      at: entry.updatedAt,
    }));
  } catch {
    failed.push("the lane journal");
    return [];
  }
}

function slotsOf(sources: WhySources, failed: string[]): DiagnosisFacts["slots"] {
  try {
    const summary = sources.summary?.();
    if (summary === undefined) throw new Error("no summary");
    return { used: summary.running, total: summary.slots ?? null };
  } catch {
    failed.push("the run slots");
    return null;
  }
}

function collisionsOf(
  office: OfficeHandle,
  key: StoryKey,
  view: StoryView,
): DiagnosisFacts["collisions"] {
  if (view.work !== undefined || view.lifecycle === "Done") return [];
  const mine = tryRead(() => storyFilesOf(office, key), []);
  if (mine.length === 0) return [];
  return tryRead(() => activeWorkViews(office), [])
    .filter((work) => work.work.story !== view.story)
    .flatMap((work) => {
      const paths = overlappingPaths(mine, storyFilesOf(office, work.work.key));
      return paths.length === 0 ? [] : [{ story: work.work.story, paths }];
    });
}

/** The run the stop belongs to (the open park's own run, else the latest) and its session. */
function runOfStop(
  office: OfficeHandle,
  key: StoryKey,
  parks: readonly ParkRow[],
  open: ParkRow | undefined,
): { runId: string | null; session: Session } {
  const runId = open?.run_id ?? latestRun(office, key);
  const runStart =
    runId === null
      ? 0
      : (office.get<{ at: number }>(
          "select started_at as at from runs where office_id = $office_id and run_id = $run",
          { run: runId },
        )?.at ?? 0);
  return { runId, session: stopSession(parks, open, runStart) };
}

/** The dependencies the backlog mirror holds for `key` (the chain). */
function waitingOnOf(office: OfficeHandle, key: StoryKey): string[] {
  const stored = office.get<{ waiting_on: string | null }>(
    "select waiting_on from backlog_mirror where office_id = $office_id and key = $key",
    { key },
  )?.waiting_on;
  return stored === undefined || stored === null ? [] : (JSON.parse(stored) as string[]);
}

/** The run's worker hosts that no daemon claimed. */
function pendingHostsOf(
  office: OfficeHandle,
  runId: string | null,
): DiagnosisFacts["pendingHosts"] {
  if (runId === null) return [];
  return office.all<{ agent_id: string; started_at: number }>(
    `select agent_id, started_at from worker_hosts
      where office_id = $office_id and run_id = $run and pending = 1`,
    { run: runId },
  );
}

/** The facts of the story `view` (key `key`) now, from the office and `sources`. */
export function diagnosisFactsOf(
  office: OfficeHandle,
  key: StoryKey,
  view: StoryView,
  sources: WhySources,
): DiagnosisFacts {
  const now = sources.now;
  const failed: string[] = [];
  const desk = deskOf(sources, failed);
  const parks = parksOf(office, key);
  const toFact = (park: ParkRow): ParkFact => ({
    reason: park.reason,
    detail: oneLine(park.detail),
    at: park.at,
    resolvedAt: park.resolved_at,
  });
  const open = parks.findLast((park) => park.resolved_at === null);
  const { runId, session } = runOfStop(office, key, parks, open);
  const run =
    runId === null ? null : tryRead(() => runFactsOf(office, key, runId, now, session), null);
  const questions =
    runId === null
      ? []
      : office.all<{ question_id: string; text: string; asked_at: number }>(
          `select question_id, text, asked_at from questions
            where office_id = $office_id and run_id = $run and closed_at is null order by asked_at`,
          { run: runId },
        );
  const newest = questions.at(-1);
  const views = tryRead(() => activeStoryViews(office), []);
  const lifecycleOf = (id: string): string =>
    views.find((candidate) => candidate.story === id)?.lifecycle ?? "not in the office";
  const block = tryRead(() => backlogCheckBlocked(office, key), null);
  const paused = desk?.find((item) => item.kind === "STARTS PAUSED");
  const nextUp = desk?.find((item) => item.kind === "NEXT UP" && item.story === view.story);
  return {
    office: office.officeId,
    story: view.story,
    lifecycle: view.lifecycle,
    tier: view.tier ?? null,
    column: view.column,
    now,
    park: open === undefined ? null : toFact(open),
    parks: parks.map(toFact),
    run,
    openQuestion:
      newest === undefined ? null : { id: newest.question_id, text: oneLine(newest.text) },
    questionsOpen: questions.map((q) => ({ text: oneLine(q.text), at: q.asked_at })),
    pendingHosts: pendingHostsOf(office, runId),
    desk:
      desk === null
        ? null
        : desk
            .filter((item) => item.story === view.story || item.blocks.includes(view.story))
            .map((item) => ({
              kind: item.kind,
              story: item.story ?? null,
              detail: oneLine(item.detail),
            })),
    gate: tryRead(() => gateOf(office, key), null),
    waitingOn: waitingOnOf(office, key).map((story) => ({ story, lifecycle: lifecycleOf(story) })),
    prBlock:
      block === null
        ? null
        : `${block.prs.map((pr) => `PR #${pr}`).join(", ")}: ${block.failures.map(failureLine).join("; ") || "no failure recorded"}`,
    openPrFailures: tryRead(
      () =>
        openPrs(office)
          .filter((pr) => pr.check === "failed" && pr.touched.includes(key))
          .map((pr) => ({
            number: pr.number,
            text: pr.failures.map(failureLine).join("; ") || "no failure recorded",
            at: pr.checkedAt ?? now,
          })),
      [],
    ),
    laneWaits: laneOf(key, sources, failed),
    collisions: collisionsOf(office, key, view),
    startsPaused:
      paused === undefined
        ? null
        : { detail: oneLine(paused.detail), actions: paused.actions as readonly DeskAction[] },
    nextUp: nextUp === undefined ? null : oneLine(nextUp.detail),
    slots: slotsOf(sources, failed),
    starting: tryRead(() => startingOf(office, key), false),
    fixStart: tryRead(() => sources.fixStart?.(key) ?? null, null),
    mergeGate: tryRead(() => waitingGateOf(office, key), null),
    pr:
      view.pr === undefined || view.pr.state !== "open"
        ? null
        : { number: view.pr.number, checks: view.pr.checks?.state ?? null },
    storyPr: storyPrOf(view, sources, failed),
    tried: triedOf(parks),
    failed,
  };
}
