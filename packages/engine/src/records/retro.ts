// The retro view's numbers (0022, DIPO-453): why stories parked, how many rounds and loops they
// took, what they cost, how long they took from Ready to merged, where they came from, how much of
// it was rework and what the audit and the maintainer turned away. Every number is counted here
// from the state database; no model is asked (0001). The same lines go to the TUI and to a planning
// session's first message, which may explain them and never computes them.
//
// Rework (the maintainer's rule, 2026-11-05): a merged story is rework when more than half of the
// files it changed were changed by another story merged in the 14 days before it.

import type { officeRetro, RetroColumn, RetroPeriod } from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import type { OfficeHandle } from "../db/office";

export const REWORK_DAYS = 14;
const DAY_MS = 86_400_000;

type Retro = z.input<typeof officeRetro.result>;
type Group = Retro["groups"][number];
type Row = Retro["byTier"][number];

/** Which runs and stories a retro counts: those of the last days of the period, or all of them. */
export interface RetroOptions {
  readonly period: RetroPeriod;
  readonly now: number;
}

const PERIOD_DAYS: Readonly<Record<RetroPeriod, number | null>> = { "7d": 7, "30d": 30, all: null };

/** The first millisecond the period counts; 0 for all time and when no period is given. */
function sinceOf(options: RetroOptions | undefined): number {
  const days = options === undefined ? null : PERIOD_DAYS[options.period];
  return options === undefined || days === null ? 0 : options.now - days * DAY_MS;
}

/** Parks the table's top list shows; the others count as one rest. */
export const RETRO_PARKS_SHOWN = 4;

/** A row is high in a column when its value is this many times the median of the table's rows. */
export const HIGH_FACTOR = 2;

/** The tiers in their order; any other tier follows, then `none`. */
const TIER_ORDER = ["S", "M", "L"];

/** The origins a story keeps, then `unknown` for the ones from before dipo kept it. */
export const RETRO_ORIGINS = [
  "planned",
  "proposal",
  "finding",
  "quick",
  "aside",
  "unknown",
] as const;

const ORIGIN_WORDS: Readonly<Record<(typeof RETRO_ORIGINS)[number], string>> = {
  planned: "planned",
  proposal: "worker proposal",
  finding: "reviewer advisory",
  quick: "quick idea",
  aside: "session aside",
  unknown: "unknown",
};

interface OutcomeRow {
  story_key: string;
  tier: string | null;
  park_reasons: string;
  loops: number;
  review_rounds: number;
  review_rounds_failed: number;
  ci_attempts: number;
  conflict_handoffs: number;
  cost_micros: number | null;
  story_type: string | null;
  ready_at: number | null;
  merged_at: number | null;
}

function parkReasons(json: string): string[] {
  try {
    const value = JSON.parse(json) as unknown;
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Per tier and type: the outcome rows of every run that ended, summed by story group. */
function groups(office: OfficeHandle, since: number): Group[] {
  const rows = office.all<OutcomeRow>(
    `select o.story_key, o.tier, o.park_reasons, o.loops, o.review_rounds, o.review_rounds_failed,
            o.ci_attempts, o.conflict_handoffs, o.cost_micros,
            s.story_type, s.ready_at, s.merged_at
       from run_outcomes o
       join stories s on s.office_id = o.office_id and s.key = o.story_key
      where o.office_id = $office_id and o.ended_at >= $since
      order by o.ended_at, o.run_id`,
    { since },
  );
  // A story counts in the group of its latest outcome.
  const groupOf = new Map<string, string>();
  for (const row of rows) {
    groupOf.set(row.story_key, JSON.stringify([row.tier ?? "none", row.story_type ?? "unknown"]));
  }
  const built = new Map<string, Group & { spans: number[] }>();
  const seen = new Set<string>();
  for (const row of rows) {
    const id = groupOf.get(row.story_key) as string;
    let group = built.get(id);
    if (group === undefined) {
      const [tier, type] = JSON.parse(id) as [string, string];
      group = {
        tier,
        type,
        stories: 0,
        merged: 0,
        parks: {},
        loops: 0,
        reviewRounds: 0,
        reviewRoundsFailed: 0,
        ciAttempts: 0,
        conflictHandoffs: 0,
        costMicros: null,
        timed: 0,
        readyToMergedMinutes: null,
        spans: [],
      };
      built.set(id, group);
    }
    for (const reason of parkReasons(row.park_reasons)) {
      group.parks[reason] = (group.parks[reason] ?? 0) + 1;
    }
    group.loops += row.loops;
    group.reviewRounds += row.review_rounds;
    group.reviewRoundsFailed += row.review_rounds_failed;
    group.ciAttempts += row.ci_attempts;
    group.conflictHandoffs += row.conflict_handoffs;
    if (row.cost_micros !== null) group.costMicros = (group.costMicros ?? 0) + row.cost_micros;
    if (!seen.has(row.story_key)) {
      seen.add(row.story_key);
      group.stories += 1;
      if (row.merged_at !== null) {
        group.merged += 1;
        if (row.ready_at !== null && row.merged_at >= row.ready_at) {
          group.spans.push((row.merged_at - row.ready_at) / 60_000);
        }
      }
    }
  }
  return [...built.values()]
    .toSorted((a, b) => a.tier.localeCompare(b.tier) || a.type.localeCompare(b.type))
    .map(({ spans, ...group }) => ({
      ...group,
      timed: spans.length,
      readyToMergedMinutes:
        spans.length === 0
          ? null
          : Math.round((spans.reduce((a, b) => a + b, 0) / spans.length) * 10) / 10,
    }));
}

/** What a story that ran in the period came to, summed over its runs of the period. */
interface StoryFacts {
  key: string;
  story: string;
  tier: string;
  type: string;
  reasons: Set<string>;
  loops: number;
  rounds: number;
  cost: number | null;
  readyAt: number | null;
  mergedAt: number | null;
}

/** The number a story id ends in (`DIPO-452` is 452), or null. */
function storyNumber(id: string): number | null {
  const found = /(\d+)$/.exec(id);
  return found === null ? null : Number(found[1]);
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** The stories with a run that ended in the period; a story's tier and type are those of its latest run. */
function storyFacts(office: OfficeHandle, since: number): StoryFacts[] {
  const rows = office.all<OutcomeRow & { story_id: string }>(
    `select o.story_key, o.tier, o.park_reasons, o.loops, o.review_rounds, o.cost_micros,
            s.story_id, s.story_type, s.ready_at, s.merged_at
       from run_outcomes o
       join stories s on s.office_id = o.office_id and s.key = o.story_key
      where o.office_id = $office_id and o.ended_at >= $since
      order by o.ended_at, o.run_id`,
    { since },
  );
  const built = new Map<string, StoryFacts>();
  for (const row of rows) {
    const facts = built.get(row.story_key) ?? {
      key: row.story_key,
      story: row.story_id,
      tier: "none",
      type: "unknown",
      reasons: new Set<string>(),
      loops: 0,
      rounds: 0,
      cost: null,
      readyAt: row.ready_at,
      mergedAt: row.merged_at,
    };
    facts.tier = row.tier ?? "none";
    facts.type = row.story_type ?? "unknown";
    for (const reason of parkReasons(row.park_reasons)) facts.reasons.add(reason);
    facts.loops += row.loops;
    facts.rounds += row.review_rounds;
    if (row.cost_micros !== null) facts.cost = (facts.cost ?? 0) + row.cost_micros;
    built.set(row.story_key, facts);
  }
  return [...built.values()];
}

/** Minutes from Ready to merged of a story merged in the period, or null. */
function readyToMerged(facts: StoryFacts, since: number): number | null {
  const { readyAt, mergedAt } = facts;
  if (readyAt === null || mergedAt === null || mergedAt < since || mergedAt < readyAt) return null;
  return (mergedAt - readyAt) / 60_000;
}

const COLUMN_VALUE: Readonly<Record<RetroColumn, (row: Raw) => number | null>> = {
  rounds: (row) => row.rounds,
  loops: (row) => row.loops,
  readyToMerged: (row) => row.minutes,
};

/** A table row with the values before they are rounded, which `high` is judged on. */
interface Raw {
  name: string;
  stories: StoryFacts[];
  cost: number | null;
  rounds: number | null;
  loops: number | null;
  minutes: number | null;
}

/** The columns of each row that are `HIGH_FACTOR` times the median of the table's rows or more. */
function highColumns(rows: readonly Raw[]): RetroColumn[][] {
  const columns = Object.keys(COLUMN_VALUE) as RetroColumn[];
  const medians = new Map(
    columns.map((column) => [
      column,
      median(rows.flatMap((row) => COLUMN_VALUE[column](row) ?? [])),
    ]),
  );
  return rows.map((row) =>
    columns.filter((column) => {
      const value = COLUMN_VALUE[column](row);
      const middle = medians.get(column) ?? null;
      return value !== null && middle !== null && middle > 0 && value >= HIGH_FACTOR * middle;
    }),
  );
}

/** The rows of BY TIER (`by` tier) or BY TYPE, in the order of the tiers or by name. */
function tableRows(facts: readonly StoryFacts[], by: "tier" | "type", since: number): Row[] {
  const groupsBy = new Map<string, StoryFacts[]>();
  for (const story of facts) groupsBy.set(story[by], [...(groupsBy.get(story[by]) ?? []), story]);
  const rank = (name: string): number =>
    by === "type"
      ? name === "unknown"
        ? 1
        : 0
      : TIER_ORDER.includes(name)
        ? TIER_ORDER.indexOf(name)
        : name === "none"
          ? TIER_ORDER.length + 1
          : TIER_ORDER.length;
  const raws: Raw[] = [...groupsBy.entries()]
    .toSorted(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([name, stories]) => {
      const costs = stories.flatMap((story) => story.cost ?? []);
      return {
        name,
        stories,
        cost: costs.length === 0 ? null : costs.reduce((a, b) => a + b, 0) / stories.length,
        rounds: stories.reduce((sum, story) => sum + story.rounds, 0) / stories.length,
        loops: stories.reduce((sum, story) => sum + story.loops, 0) / stories.length,
        minutes: median(stories.flatMap((story) => readyToMerged(story, since) ?? [])),
      };
    });
  const high = highColumns(raws);
  return raws.map((raw, i) => ({
    name: raw.name,
    stories: raw.stories.length,
    costPerStoryMicros: raw.cost === null ? null : Math.round(raw.cost),
    rounds: raw.rounds === null ? null : round1(raw.rounds),
    loops: raw.loops === null ? null : round1(raw.loops),
    readyToMergedMinutes: raw.minutes === null ? null : round1(raw.minutes),
    high: high[i] as RetroColumn[],
    behind: raw.stories
      .toSorted((a, b) => (storyNumber(a.story) ?? 0) - (storyNumber(b.story) ?? 0))
      .map((story) => ({ story: story.story, key: story.key })),
  }));
}

/** The park reasons of the period by how many stories each parked, the top few and the rest. */
function parkCounts(facts: readonly StoryFacts[]): Pick<Retro, "parks" | "parkRest"> {
  const byReason = new Map<string, Set<string>>();
  for (const story of facts) {
    for (const reason of story.reasons) {
      byReason.set(reason, (byReason.get(reason) ?? new Set()).add(story.key));
    }
  }
  const sorted = [...byReason.entries()].toSorted(
    ([a, x], [b, y]) => y.size - x.size || a.localeCompare(b),
  );
  const rest = sorted.slice(RETRO_PARKS_SHOWN);
  return {
    parks: sorted
      .slice(0, RETRO_PARKS_SHOWN)
      .map(([reason, stories]) => ({ reason, count: stories.size })),
    parkRest: { reasons: rest.length, stories: new Set(rest.flatMap(([, s]) => [...s])).size },
  };
}

/** The three headline numbers: stories merged in the period, what the period's runs cost, the median time. */
function headline(office: OfficeHandle, since: number): Retro["headline"] {
  const merged = office.all<{ ready_at: number | null; merged_at: number }>(
    `select ready_at, merged_at from stories
      where office_id = $office_id and merged_at is not null and merged_at >= $since`,
    { since },
  );
  const cost =
    office.get<{ total: number | null }>(
      `select sum(cost_micros) as total from run_outcomes
      where office_id = $office_id and ended_at >= $since`,
      { since },
    )?.total ?? null;
  const minutes = merged.flatMap((row) =>
    row.ready_at === null || row.merged_at < row.ready_at
      ? []
      : (row.merged_at - row.ready_at) / 60_000,
  );
  const middle = median(minutes);
  return {
    merged: merged.length,
    costMicros: cost,
    perStoryMicros: cost === null || merged.length === 0 ? null : Math.round(cost / merged.length),
    medianReadyToMergedMinutes: middle === null ? null : round1(middle),
  };
}

/** The number of the first story whose origin was kept: the `unknown` ones come before it. */
function unknownBefore(office: OfficeHandle): number | null {
  const numbers = office
    .all<{ story_id: string }>(
      `select story_id from stories
        where office_id = $office_id and removed_at is null and origin is not null`,
    )
    .flatMap((row) => storyNumber(row.story_id) ?? []);
  return numbers.length === 0 ? null : Math.min(...numbers);
}

function origins(office: OfficeHandle, since: number): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(RETRO_ORIGINS.map((o) => [o, 0]));
  const rows = office.all<{ origin: string | null; n: number }>(
    `select origin, count(*) as n from stories
      where office_id = $office_id and removed_at is null and first_seen_at >= $since
      group by origin`,
    { since },
  );
  for (const row of rows) {
    const origin = row.origin ?? "unknown";
    counts[origin] = (counts[origin] ?? 0) + row.n;
  }
  return counts;
}

/**
 * The rework share by the 14-day file rule: of the merged stories with their files kept, those
 * with more than half of their files changed by a story merged in the `REWORK_DAYS` before them.
 */
export function reworkShare(office: OfficeHandle): Retro["rework"] {
  const files = new Map<string, string[]>();
  for (const row of office.all<{ key: string; path: string }>(
    `select key, path from story_files where office_id = $office_id order by key, path`,
  )) {
    const list = files.get(row.key) ?? [];
    list.push(row.path);
    files.set(row.key, list);
  }
  const mergedAt = new Map(
    office
      .all<{ key: string; merged_at: number }>(
        `select key, merged_at from stories where office_id = $office_id and merged_at is not null`,
      )
      .map((row) => [row.key, row.merged_at]),
  );
  let merged = 0;
  let rework = 0;
  for (const [story, at] of mergedAt) {
    const own = files.get(story) ?? [];
    if (own.length === 0) continue;
    merged += 1;
    const before = new Set<string>();
    for (const [key, other] of mergedAt) {
      if (key === story || other >= at || other < at - REWORK_DAYS * DAY_MS) continue;
      for (const path of files.get(key) ?? []) before.add(path);
    }
    const shared = own.filter((path) => before.has(path)).length;
    if (shared * 2 > own.length) rework += 1;
  }
  return { merged, rework };
}

/** The group a rejection reason belongs to: code's two reasons keep their kind, not their ids. */
export function rejectionReason(by: string, reason: string): string {
  if (by !== "code") return reason;
  if (reason.startsWith("its title is that of ")) {
    return "its title is that of a story the office already has";
  }
  if (reason.startsWith("it is the same as idea ")) {
    return "it is the same as an idea held already";
  }
  return reason;
}

function rejections(office: OfficeHandle): Retro["rejected"] {
  const counts = new Map<string, { by: "code" | "audit"; reason: string; count: number }>();
  for (const row of office.all<{ decided_by: "code" | "audit"; reason: string }>(
    `select decided_by, reason from ideas
      where office_id = $office_id and state = 'rejected' order by decided_at, idea_id`,
  )) {
    const reason = rejectionReason(row.decided_by, row.reason);
    const id = `${row.decided_by}:${reason}`;
    const entry = counts.get(id) ?? { by: row.decided_by, reason, count: 0 };
    entry.count += 1;
    counts.set(id, entry);
  }
  return [...counts.values()].toSorted(
    (a, b) => b.count - a.count || a.by.localeCompare(b.by) || a.reason.localeCompare(b.reason),
  );
}

const dollars = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;

function duration(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

/** Pure: the retro as lines, the same for the TUI and for a planning session. */
export function retroLines(
  parts: Pick<Retro, "groups" | "origins" | "rework" | "rejected" | "dismissed"> & {
    period?: Retro["period"] | undefined;
    headline?: Retro["headline"] | undefined;
  },
): string[] {
  const lines: string[] = [];
  if (parts.period !== undefined) {
    lines.push(parts.period === "all" ? "Period: all time" : `Period: the last ${parts.period}`);
  }
  if (parts.headline !== undefined) {
    const { merged, costMicros, perStoryMicros, medianReadyToMergedMinutes } = parts.headline;
    lines.push(
      `${merged} merged, ${costMicros === null ? "cost not reported" : `${dollars(costMicros)} spent`}${perStoryMicros === null ? "" : ` (${dollars(perStoryMicros)} per merged story)`}, median Ready to merged ${medianReadyToMergedMinutes === null ? "no data" : duration(medianReadyToMergedMinutes)}`,
    );
  }
  if (parts.groups.length === 0) lines.push("No story run has ended yet.");
  for (const group of parts.groups) {
    lines.push(
      `Tier ${group.tier}, type ${group.type}: ${group.stories} ${group.stories === 1 ? "story" : "stories"}, ${group.merged} merged`,
    );
    const parks = Object.entries(group.parks).toSorted(
      ([a, x], [b, y]) => y - x || a.localeCompare(b),
    );
    lines.push(
      `  parks: ${parks.length === 0 ? "none" : parks.map(([reason, n]) => `${reason} ${n}`).join(", ")}`,
    );
    lines.push(
      `  fix rounds: review ${group.reviewRoundsFailed} failed of ${group.reviewRounds}, CI ${group.ciAttempts}, conflict hand-offs ${group.conflictHandoffs}; loops ${group.loops}`,
    );
    lines.push(
      `  cost: ${group.costMicros === null ? "not reported" : dollars(group.costMicros)}; Ready to merged: ${group.readyToMergedMinutes === null ? "no data" : `${duration(group.readyToMergedMinutes)} on average over ${group.timed}`}`,
    );
  }
  lines.push(
    `Where stories came from: ${RETRO_ORIGINS.map((origin) => `${ORIGIN_WORDS[origin]} ${parts.origins[origin] ?? 0}`).join(", ")}`,
  );
  const { merged, rework } = parts.rework;
  lines.push(
    merged === 0
      ? `Rework: no merged story has its files kept yet (the rule: most of its files changed by a story merged in the ${REWORK_DAYS} days before)`
      : `Rework: ${rework} of ${merged} merged stories (${Math.round((rework / merged) * 100)}%) changed mostly files another story changed in the ${REWORK_DAYS} days before`,
  );
  const total = parts.rejected.reduce((sum, r) => sum + r.count, 0);
  lines.push(`Ideas rejected: ${total}`);
  for (const r of parts.rejected) lines.push(`  ${r.count} x ${r.reason} (${r.by})`);
  lines.push(`Proposed stories you dismissed: ${parts.dismissed}`);
  return lines;
}

/** The retro of `office` over the period of `options` (all time without), as `office.retro` returns it. */
export function retro(office: OfficeHandle, options?: RetroOptions): Retro {
  return office.deferred(() => {
    const since = sinceOf(options);
    const facts = storyFacts(office, since);
    const parts = {
      period: options?.period ?? "all",
      headline: headline(office, since),
      byTier: tableRows(facts, "tier", since),
      byType: tableRows(facts, "type", since),
      ...parkCounts(facts),
      unknownBefore: unknownBefore(office),
      groups: groups(office, since),
      origins: origins(office, since),
      rework: reworkShare(office),
      rejected: rejections(office),
      dismissed:
        office.get<{ n: number }>(
          `select count(*) as n from ideas where office_id = $office_id and answer = 'dismissed'`,
        )?.n ?? 0,
    };
    return {
      office: office.officeId,
      ...parts,
      lines: retroLines(
        options === undefined ? { ...parts, period: undefined, headline: undefined } : parts,
      ),
    };
  });
}

/** How many of a role's latest ended story runs the roles session's first message counts. */
export const ROLE_RUNS_RECENT = 30;

/** What a role's recent runs came to (DIPO-475). */
export interface RoleRunCounts {
  readonly role: string;
  readonly runs: number;
  /** How the runs ended (0020), by ending. */
  readonly endings: Readonly<Record<string, number>>;
  readonly parks: Readonly<Record<string, number>>;
  readonly reviewRounds: number;
  readonly reviewRoundsFailed: number;
  readonly ciAttempts: number;
  readonly costMicros: number | null;
}

/**
 * Per role: the counts of its latest `ROLE_RUNS_RECENT` ended story runs, from the runs joined to
 * their outcome rows by the run's role; a run with no role counts as `developer`. Roles with no
 * run are absent; the order is by role name.
 */
export function roleRunCounts(office: OfficeHandle): RoleRunCounts[] {
  const rows = office.all<{
    role: string;
    outcome: string;
    park_reasons: string;
    review_rounds: number;
    review_rounds_failed: number;
    ci_attempts: number;
    cost_micros: number | null;
  }>(
    `select coalesce(nullif(r.role, ''), 'developer') as role, o.outcome, o.park_reasons,
            o.review_rounds, o.review_rounds_failed, o.ci_attempts, o.cost_micros
       from runs r
       join run_outcomes o on o.office_id = r.office_id and o.run_id = r.run_id
      where r.office_id = $office_id and r.kind = 'story'
      order by o.ended_at desc, o.run_id desc`,
  );
  type Built = { -readonly [K in keyof RoleRunCounts]: RoleRunCounts[K] } & {
    endings: Record<string, number>;
    parks: Record<string, number>;
  };
  const built = new Map<string, Built>();
  for (const row of rows) {
    let entry = built.get(row.role);
    if (entry === undefined) {
      entry = {
        role: row.role,
        runs: 0,
        endings: {},
        parks: {},
        reviewRounds: 0,
        reviewRoundsFailed: 0,
        ciAttempts: 0,
        costMicros: null,
      };
      built.set(row.role, entry);
    }
    if (entry.runs >= ROLE_RUNS_RECENT) continue;
    entry.runs += 1;
    entry.endings[row.outcome] = (entry.endings[row.outcome] ?? 0) + 1;
    for (const reason of parkReasons(row.park_reasons)) {
      entry.parks[reason] = (entry.parks[reason] ?? 0) + 1;
    }
    entry.reviewRounds += row.review_rounds;
    entry.reviewRoundsFailed += row.review_rounds_failed;
    entry.ciAttempts += row.ci_attempts;
    if (row.cost_micros !== null) entry.costMicros = (entry.costMicros ?? 0) + row.cost_micros;
  }
  return [...built.values()].toSorted((a, b) => a.role.localeCompare(b.role));
}

const counted = (counts: Readonly<Record<string, number>>): string => {
  const entries = Object.entries(counts).toSorted(([a, x], [b, y]) => y - x || a.localeCompare(b));
  return entries.length === 0 ? "none" : entries.map(([word, n]) => `${word} ${n}`).join(", ");
};

/** Pure: one role's recent runs as lines, the text the roles session's first message holds. */
export function roleRunLines(counts: RoleRunCounts | undefined): string[] {
  if (counts === undefined) return ["No story run has ended yet."];
  return [
    `${counts.runs} recent ${counts.runs === 1 ? "run" : "runs"}; ended: ${counted(counts.endings)}`,
    `parks: ${counted(counts.parks)}`,
    `review rounds failed ${counts.reviewRoundsFailed} of ${counts.reviewRounds}, CI attempts ${counts.ciAttempts}`,
    `cost: ${counts.costMicros === null ? "not reported" : dollars(counts.costMicros)}`,
  ];
}
