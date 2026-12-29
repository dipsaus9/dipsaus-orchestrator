// The history of one story as the chat's `history` tool reads it (0025, DIPO-586): its runs and how
// each ended, the starts that stopped in setup and the runs without the package cache with their
// reasons (DIPO-631), its parks and resumes with their notes, its Ready gate decisions with their rule
// results and the hash they were for, and its review rounds, in time order. Derived from the
// office's rows whenever it is read; it selects only the fields it lists, and no table that holds a
// credential.

import type { StoryKey } from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import { resolveStoryRef } from "../records/story-keys";
import { originLines } from "./origin";

/** The most events a history lists; the newest stay. */
export const HISTORY_EVENTS_MAX = 60;
/** The most characters of one note or detail a history line holds. */
const TEXT_MAX = 240;

const iso = (ms: number): string => new Date(ms).toISOString();

/** Pure: `text` on one line and at most `TEXT_MAX` characters. */
const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > TEXT_MAX ? `${flat.slice(0, TEXT_MAX)}...` : flat;
};

/**
 * One event of the history: when it happened, its text without the time, and who did it: `dipo`,
 * `you` (the maintainer), a role name, or `outside` (spec 6.5).
 */
export interface StoryEvent {
  readonly at: number;
  readonly text: string;
  readonly actor: string;
}

type Event = StoryEvent;

/** The story's history as lines, oldest first, or null when the office has no such story. */
export interface StoryHistory {
  readonly story: string;
  readonly total: number;
  readonly lines: readonly string[];
}

function runEvents(office: OfficeHandle, key: StoryKey): Event[] {
  const rows = office.all<{
    run_id: string;
    role: string;
    model: string;
    started_at: number;
    ended_at: number | null;
    end_kind: string | null;
  }>(
    `select run_id, role, model, started_at, ended_at, end_kind from runs
      where office_id = $office_id and kind = 'story' and key = $key`,
    { key },
  );
  return rows.flatMap((row) => [
    {
      at: row.started_at,
      text: `run ${row.run_id} started (role ${row.role}, ${row.model})`,
      actor: "dipo",
    },
    ...(row.ended_at === null
      ? []
      : [
          {
            at: row.ended_at,
            text: `run ${row.run_id} ended: ${row.end_kind ?? "no end kind"}`,
            actor: "dipo",
          },
        ]),
  ]);
}

/** The `engine.notice` codes the history shows: a start that stopped in setup, a run without the cache. */
const SETUP_NOTICES: Readonly<Record<string, string>> = {
  "setup.failed": "start stopped in setup",
  "run.packageCacheSkipped": "run without the package cache",
};
/** The most characters of one setup notice, which holds the install's last output lines. */
const NOTICE_MAX = 1500;

/** Pure: `text` cut at `NOTICE_MAX`, its lines kept and indented under the event. */
const noticeText = (text: string): string => {
  const trimmed = text.trim();
  const cut = trimmed.length > NOTICE_MAX ? `${trimmed.slice(0, NOTICE_MAX)}...` : trimmed;
  return cut.replace(/\n/g, "\n    ");
};

/** The notices of `key` that say why a start stopped or ran without the package cache. */
function setupEvents(office: OfficeHandle, key: StoryKey): Event[] {
  const rows = office.all<{ at: number; delta: string }>(
    `select at, delta from change_log
      where office_id = $office_id and key = $key and type = 'engine.notice'
        and json_extract(delta, '$.code') in ('setup.failed', 'run.packageCacheSkipped')`,
    { key },
  );
  return rows.flatMap((row) => {
    const delta = JSON.parse(row.delta) as { code?: string; text?: string };
    const what = SETUP_NOTICES[delta.code ?? ""];
    if (what === undefined) return [];
    return [{ at: row.at, text: `${what}: ${noticeText(delta.text ?? "")}`, actor: "dipo" }];
  });
}

/** Who resolved a park: the maintainer, or dipo by its own rule (a lift, a merge, reconcile). */
function resolverOf(how: string | null, onLift: number): string {
  if (how === "resume") return onLift === 1 ? "dipo" : "you";
  return how === "amend" || how === "drop" || how === "discard" || how === "override"
    ? "you"
    : "dipo";
}

function parkEvents(office: OfficeHandle, key: StoryKey): Event[] {
  const rows = office.all<{
    park_id: number;
    run_id: string | null;
    reason: string;
    detail: string;
    at: number;
    resolved_at: number | null;
    resolved_how: string | null;
    resolved_note: string | null;
    resume_on_lift: number;
  }>(
    `select park_id, run_id, reason, detail, at, resolved_at, resolved_how, resolved_note,
            resume_on_lift
       from parks where office_id = $office_id and key = $key`,
    { key },
  );
  return rows.flatMap((row) => [
    {
      at: row.at,
      actor: row.reason === "by-maintainer" ? "you" : "dipo",
      text: `parked (${row.reason})${row.run_id === null ? "" : ` in run ${row.run_id}`}: ${oneLine(row.detail)}`,
    },
    ...(row.resolved_at === null
      ? []
      : [
          {
            at: row.resolved_at,
            actor: resolverOf(row.resolved_how, row.resume_on_lift),
            text: `park of ${iso(row.at)} resolved by ${row.resolved_how ?? "unknown"}${row.resolved_note === null ? "" : `: ${oneLine(row.resolved_note)}`}`,
          },
        ]),
  ]);
}

/** One rule of a stored Ready gate decision (`gate_decisions.rule_results`). */
interface StoredRuleResult {
  readonly rule: string;
  readonly passed: boolean;
  readonly messages?: readonly string[];
}

function gateEvents(office: OfficeHandle, key: StoryKey): Event[] {
  const rows = office.all<{
    kind: string;
    decision: string;
    rule_results: string;
    content_hash: string | null;
    decided_at: number;
  }>(
    `select g.kind, d.decision, d.rule_results, d.content_hash, d.decided_at
       from gate_decisions d
       join gates g on g.office_id = d.office_id and g.gate_id = d.gate_id
      where d.office_id = $office_id and g.key = $key and g.kind in ('ready', 'pickup')`,
    { key },
  );
  return rows.map((row) => {
    const results = JSON.parse(row.rule_results) as StoredRuleResult[];
    const rules = results.map(
      (result) =>
        `${result.rule} ${result.passed ? "ok" : `fails${(result.messages ?? []).length === 0 ? "" : ` (${oneLine((result.messages ?? []).join("; "))})`}`}`,
    );
    return {
      at: row.decided_at,
      actor: "dipo",
      text: `Ready gate (${row.kind}) ${row.decision === "approved" ? "passed" : "failed"} for hash ${(row.content_hash ?? "none").slice(0, 12)}: ${rules.join(", ")}`,
    };
  });
}

function reviewEvents(office: OfficeHandle, key: StoryKey): Event[] {
  const rows = office.all<{
    run_id: string;
    round: number;
    model: string;
    commit_sha: string;
    verdict: string;
    override_note: string | null;
    decided_at: number;
  }>(
    `select run_id, round, model, commit_sha, verdict, override_note, decided_at
       from review_verdicts where office_id = $office_id and key = $key`,
    { key },
  );
  return rows.map((row) => ({
    at: row.decided_at,
    actor: "reviewer",
    text: `review round ${row.round} of run ${row.run_id} (${row.model}, commit ${row.commit_sha.slice(0, 7)}): ${row.verdict}${row.override_note === null ? "" : `; overridden: ${oneLine(row.override_note)}`}`,
  }));
}

/** Every event of the story `key`, oldest first: the history's one source (the chat and the story page). */
export function storyEvents(office: OfficeHandle, key: StoryKey): StoryEvent[] {
  return [
    ...runEvents(office, key),
    ...parkEvents(office, key),
    ...setupEvents(office, key),
    ...gateEvents(office, key),
    ...reviewEvents(office, key),
    ...questionEvents(office, key),
    ...fixRoundEvents(office, key),
  ].toSorted((a, b) => a.at - b.at || a.text.localeCompare(b.text));
}

/**
 * The history of `story`, in time order with the newest `HISTORY_EVENTS_MAX` events, or null when
 * the office has no such story. Text in it comes from workers and the maintainer: a reader quotes
 * it as data.
 */
export function storyHistory(office: OfficeHandle, story: string): StoryHistory | null {
  const resolved = resolveStoryRef(office, story);
  if (!resolved.ok) return null;
  const events = storyEvents(office, resolved.key);
  const left = events.length - HISTORY_EVENTS_MAX;
  return {
    story: resolved.story,
    total: events.length,
    lines: [
      ...originLines(office, resolved.key),
      ...(left > 0 ? [`[cut: ${left} older events]`] : []),
      ...events.slice(Math.max(0, left)).map((event) => `${iso(event.at)} ${event.text}`),
    ],
  };
}

/** The questions the story's workers asked, and the maintainer's answers. */
function questionEvents(office: OfficeHandle, key: StoryKey): Event[] {
  const rows = office.all<{
    role: string;
    text: string;
    asked_at: number;
    answer: string | null;
    answered_at: number | null;
    closed_how: string | null;
    closed_at: number | null;
  }>(
    `select r.role, q.text, q.asked_at, q.answer, q.answered_at, q.closed_how, q.closed_at
       from questions q join runs r on r.office_id = q.office_id and r.run_id = q.run_id
      where q.office_id = $office_id and r.key = $key`,
    { key },
  );
  return rows.flatMap((row) => [
    { at: row.asked_at, text: `asked: ${oneLine(row.text)}`, actor: row.role },
    ...(row.answered_at === null
      ? row.closed_at === null || row.closed_how === "answered"
        ? []
        : [
            {
              at: row.closed_at,
              text: `question closed (${row.closed_how ?? "unknown"})`,
              actor: "dipo",
            },
          ]
      : [{ at: row.answered_at, text: `answered: ${oneLine(row.answer ?? "")}`, actor: "you" }]),
  ]);
}

/** One fix round dipo sent the worker: one held message, by the source of its first finding (0002). */
export interface FixRound {
  readonly run: string;
  readonly source: string;
  readonly round: number;
  readonly at: number;
  readonly findings: number;
}

/**
 * The fix rounds of the story `key` (of its run `run` when given), oldest first. A round's source
 * is its first finding's (the lowest item id of its message), so the sources sum to the rounds.
 */
export function fixRoundsOf(office: OfficeHandle, key: StoryKey, run?: string): FixRound[] {
  // SQLite takes the bare columns from the row of the one min() aggregate: the first finding.
  return office.all<FixRound & { first: number }>(
    `select f.run_id as run, f.source, f.round, f.created_at as at, min(f.item_id) as first,
            count(*) as findings
       from feedback_items f join runs r on r.office_id = f.office_id and r.run_id = f.run_id
      where f.office_id = $office_id and r.key = $key and ($run is null or f.run_id = $run)
      group by f.run_id, f.intent_id
      order by at, first`,
    { key, run: run ?? null },
  );
}

function fixRoundEvents(office: OfficeHandle, key: StoryKey): Event[] {
  return fixRoundsOf(office, key).map((row) => ({
    at: row.at,
    text: `fix round ${row.round} sent (${row.source}, ${row.findings} finding${row.findings === 1 ? "" : "s"})`,
    actor: "dipo",
  }));
}
