// Insights (spec 6.10, `office.insights`): over the last days, where each merged story's time went,
// how many review rounds the stories that reached review took, why runs stopped, and findings code
// builds from those numbers. The stage times come from the run steps: ready from the story set Ready to its first
// run, build from the run's start to its first review phase, review from there to the first CI
// watch (or the merge phase when no CI ran), CI from there to the merge phase, and merge from there
// to the merge. A stage dipo recorded no start or end for is null. The park reasons are counted as
// the Retro counts them (`records/retro.ts`); no model is asked.

import type { officeInsights, StageMs, StoryId } from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import type { OfficeHandle } from "../db/office";
import { retro } from "../records/retro";

type Insights = z.input<typeof officeInsights.result>;

export const INSIGHTS_DAYS = 30;
const DAY_MS = 86_400_000;
/** The stories the slowest-stage finding looks at. */
const RECENT = 5;

const STAGES = ["ready", "build", "review", "ci", "merge"] as const;

/** `to - from`, or null when either is unknown or the span runs backwards. */
function span(from: number | null | undefined, to: number | null | undefined): number | null {
  if (from === null || from === undefined || to === null || to === undefined || to < from)
    return null;
  return to - from;
}

/** The first step of a story's runs that matches `where`. */
function stepSql(where: string): string {
  return `select min(s.at) as at from run_steps s
       join runs r on r.office_id = s.office_id and r.run_id = s.run_id
      where s.office_id = $office_id and r.key = $key and r.kind = 'story' and ${where}`;
}

/** The stage times of one merged story from its runs' steps. */
function stagesOf(
  office: OfficeHandle,
  story: { key: string; ready_at: number | null; merged_at: number },
): StageMs {
  const first = (sql: string) =>
    office.get<{ at: number | null }>(sql, { key: story.key })?.at ?? null;
  const started = first(
    "select min(started_at) as at from runs where office_id = $office_id and key = $key and kind = 'story'",
  );
  const review = first(stepSql("s.kind = 'phase' and s.value = 'review'"));
  const ci = first(stepSql("s.kind = 'ci'"));
  const merge = first(stepSql("s.kind = 'phase' and s.value = 'merge'"));
  return {
    ready: span(story.ready_at, started),
    build: span(started, review),
    review: span(review, ci ?? merge),
    ci: span(ci, merge),
    merge: span(merge, story.merged_at),
  };
}

const roundsLabel = (n: number): string => `${n} review ${n === 1 ? "round" : "rounds"}`;

/** The findings code makes from the stage times and the park counts. */
function findingsOf(
  stages: readonly { story: string; ms: StageMs }[],
  patterns: readonly { name: string; count: number }[],
): { text: string }[] {
  const findings: { text: string }[] = [];
  const recent = stages.slice(-RECENT);
  const slowest = new Map<string, number>();
  for (const entry of recent) {
    let worst: string | null = null;
    let most = -1;
    for (const stage of STAGES) {
      const ms = entry.ms[stage];
      if (ms !== null && ms > most) {
        most = ms;
        worst = stage;
      }
    }
    if (worst !== null) slowest.set(worst, (slowest.get(worst) ?? 0) + 1);
  }
  const top = [...slowest].toSorted((a, b) => b[1] - a[1])[0];
  if (top !== undefined && recent.length > 0) {
    const name = top[0] === "ci" ? "CI" : top[0].slice(0, 1).toUpperCase() + top[0].slice(1);
    findings.push({
      text: `${name} was the slowest stage for ${top[1]} of the last ${recent.length} merged ${recent.length === 1 ? "story" : "stories"}.`,
    });
  }
  const park = patterns[0];
  if (park !== undefined) {
    findings.push({
      text: `The most common stop was ${park.name}: ${park.count} ${park.count === 1 ? "time" : "times"}.`,
    });
  }
  return findings;
}

/** The office's insights over the last `days` days, at `now`. */
export function insightsOf(office: OfficeHandle, days: number, now: number): Insights {
  const since = now - days * DAY_MS;
  const stories = office.all<{
    key: string;
    story_id: string;
    ready_at: number | null;
    merged_at: number;
  }>(
    `select key, story_id, ready_at, merged_at from stories
      where office_id = $office_id and merged_at is not null and merged_at >= $since
      order by merged_at, story_id`,
    { since },
  );
  const stages = stories.map((story) => ({
    story: story.story_id as StoryId,
    ms: stagesOf(office, story),
  }));
  const perStory = office.all<{ rounds: number }>(
    `select sum(review_rounds) as rounds from run_outcomes
      where office_id = $office_id and ended_at >= $since and story_id is not null
      group by story_id having sum(review_rounds) > 0`,
    { since },
  );
  const histogram = new Map<number, number>();
  for (const row of perStory) histogram.set(row.rounds, (histogram.get(row.rounds) ?? 0) + 1);
  const rounds = [...histogram]
    .toSorted((a, b) => a[0] - b[0])
    .map(([n, count]) => ({ label: roundsLabel(n), count }));
  const parks = new Map<string, number>();
  for (const group of retro(office, { period: "30d", now, days }).groups) {
    for (const [reason, count] of Object.entries(group.parks)) {
      parks.set(reason, (parks.get(reason) ?? 0) + count);
    }
  }
  const patterns = [...parks]
    .toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));
  return { at: now, days, stages, rounds, patterns, findings: findingsOf(stages, patterns) };
}
