// The briefing (spec 6.11, `office.briefing`): what happened in the office after a time the client
// passes (it keeps when the maintainer last looked, 0009), from stored facts, so it survives
// restarts: the stories merged and who merged them, the stops with their cause and how each ended,
// what dipo did by its own rules, the spend (`office.digest`'s), and the asks that wait, grouped,
// with the order a fixed rule suggests. Nothing here asks a model.

import type { AppDeskItem, officeBriefing, StoryId } from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import type { OfficeHandle } from "../db/office";
import { activeStoryViews } from "../views/story";

import { deskLine } from "./desk";
import { digest } from "./digest";

type Briefing = z.input<typeof officeBriefing.result>;
type Group = Briefing["groups"][number];

/** How a park ended, in words; null while it is open. */
function resolvedWords(how: string | null, byRule: boolean): string | null {
  switch (how) {
    case null:
      return null;
    case "resume":
      return byRule ? "resumed by rule when the pause lifted" : "resumed";
    case "override":
      return "approved over the review";
    case "done-elsewhere":
      return "done on the base";
    case "reconcile":
      return "closed by a rescan";
    default:
      return `${how === "drop" ? "dropped" : how === "discard" ? "discarded" : how}`;
  }
}

/** The group of an ask: its title and kind, the rank the suggested order gives it. */
function groupOf(ask: AppDeskItem): { title: string; kind: string; rank: number } {
  if (ask.lane === "later") return { title: "When you have a moment", kind: "LATER", rank: 9 };
  if (ask.kind === "STARTS PAUSED") return { title: "Starts paused", kind: ask.kind, rank: 0 };
  if (ask.kind === "MERGE" && ask.lane === "ready")
    return { title: "Hand tests", kind: "TEST", rank: 4 };
  if (ask.kind === "MERGE") return { title: "Merge gates", kind: "MERGE", rank: 1 };
  if (ask.kind === "QUESTION" || ask.question !== undefined) {
    return { title: "Answers", kind: "ANSWER", rank: 2 };
  }
  if (ask.kind === "PARKED") return { title: "Stopped stories", kind: "PARKED", rank: 3 };
  if (ask.kind === "NEXT UP") return { title: "Next up", kind: ask.kind, rank: 5 };
  return { title: ask.kind.slice(0, 1) + ask.kind.slice(1).toLowerCase(), kind: ask.kind, rank: 6 };
}

/** Why the first group of the suggested order comes first. */
const ORDER_REASONS: Readonly<Record<string, string>> = {
  "STARTS PAUSED": "nothing starts while starts are paused, so the pause comes first",
  MERGE: "a merge gate frees a finished story and its slot, so the gates come first",
  ANSWER: "a worker waits on each answer, so the answers come first",
  PARKED: "each stopped story holds its box, so the stops come first",
  TEST: "the hand tests free finished stories, so they come first",
  "NEXT UP": "a slot is free, so the next story comes first",
  LATER: "nothing holds up work; these wait for a moment",
};

/** The asks grouped, with the suggested order: what frees the most work first. */
export function groupAsks(
  asks: readonly AppDeskItem[],
): Pick<Briefing, "groups" | "order" | "orderReason"> {
  const built: (Group & { rank: number })[] = [];
  for (const ask of asks) {
    const { title, kind, rank } = groupOf(ask);
    let group = built.find((candidate) => candidate.kind === kind && candidate.title === title);
    if (group === undefined) {
      group = { title, detail: "", count: 0, kind, rank };
      built.push(group);
    }
    group.count += 1;
    const label = ask.story ?? ask.kind.toLowerCase();
    if (!group.detail.split(", ").includes(label)) {
      group.detail = group.detail === "" ? label : `${group.detail}, ${label}`;
    }
  }
  const order = built
    .map((group, index) => ({ index, rank: group.rank }))
    .toSorted((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.index);
  const first = order[0] === undefined ? undefined : built[order[0]];
  return {
    groups: built.map(({ rank: _rank, ...group }) => group),
    order,
    orderReason:
      first === undefined
        ? "nothing waits on you"
        : (ORDER_REASONS[first.kind] ?? "in the desk's order"),
  };
}

/** The office's briefing since `since` (ms), at `now`. */
export function briefingOf(
  office: OfficeHandle,
  asks: readonly AppDeskItem[],
  since: number,
  now: number,
): Briefing {
  const titles = new Map(activeStoryViews(office).map((view) => [String(view.key), view.title]));
  const merged = office
    .all<{ key: string; story_id: string; by: string | null }>(
      `select s.key, s.story_id,
         (select d.decided_by from gate_decisions d
            join gates g on g.office_id = d.office_id and g.gate_id = d.gate_id
           where g.office_id = s.office_id and g.key = s.key and g.kind = 'merge'
           order by d.decided_at desc limit 1) as by
         from stories s
        where s.office_id = $office_id and s.merged_at > $since
        order by s.merged_at, s.story_id`,
      { since },
    )
    .map((row) => ({
      story: row.story_id as StoryId,
      title: titles.get(row.key) ?? "",
      by: row.by === "maintainer" ? ("you" as const) : ("rule" as const),
    }));
  const parks = office.all<{
    story_id: string;
    reason: string;
    detail: string;
    resolved_how: string | null;
    resume_on_lift: number;
  }>(
    `select story_id, reason, detail, resolved_how, resume_on_lift from parks
      where office_id = $office_id and at > $since and reason != 'by-maintainer'
      order by at, park_id`,
    { since },
  );
  const stopped = parks.map((park) => ({
    story: park.story_id as StoryId,
    cause: deskLine(`${park.reason}: ${park.detail}`),
    resolved: resolvedWords(park.resolved_how, park.resume_on_lift === 1),
  }));
  const reruns =
    office.get<{ n: number }>(
      `select count(*) as n from run_steps where office_id = $office_id and kind = 'ci-rerun'
         and at > $since`,
      { since },
    )?.n ?? 0;
  const byRule: string[] = [];
  const ruleMerges = merged.filter((entry) => entry.by === "rule").length;
  if (ruleMerges > 0)
    byRule.push(`Merged ${ruleMerges} ${ruleMerges === 1 ? "story" : "stories"} by rule`);
  const resumed = parks.filter(
    (park) => park.resolved_how === "resume" && park.resume_on_lift === 1,
  ).length;
  if (resumed > 0) {
    byRule.push(`Resumed ${resumed} ${resumed === 1 ? "story" : "stories"} when the pause lifted`);
  }
  if (reruns > 0)
    byRule.push(`Reran host-failed CI jobs ${reruns} ${reruns === 1 ? "time" : "times"}`);
  return {
    at: now,
    since,
    merged,
    stopped,
    byRule,
    spent: digest(office, since).spent ?? null,
    ...groupAsks(asks),
  };
}
