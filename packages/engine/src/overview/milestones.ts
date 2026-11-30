// `office.milestones` (DIPO-532): what the Queue shows, counted and ordered here so a client groups
// nothing. `now` lists the stories that can start (Ready with every dependency Done, the engine's
// `ready` column) in next-up order: the earliest milestone first, then the story number. `plan`
// lists every milestone in the backlog's order with its counts, its open stories in chain order
// (the pieces of the dependency chain, then the stories that wait on nothing and nothing waits
// on), the chain pieces they are in, the first story to act on and the story the rest wait on.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type ChainRow,
  type Milestone,
  officeMilestones,
  StoryId,
  type StoryView,
} from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import type { FeatureRegistry, ReadContext } from "../commands/registry";
import type { OfficeHandle } from "../db/office";
import { milestoneNumber } from "../run/next-up";
import { activeStoryViews } from "../views/story";

import { chainOf, firstGateFailure } from "./chain";

type Result = z.output<typeof officeMilestones.result>;

/** One milestone file of the backlog: `backlog/milestones/m-5 - m5-conversation.md`. */
export interface MilestoneDef {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

/** What the index keeps of a story besides its view. */
export interface StoryFact {
  readonly milestone?: string;
  readonly type?: string;
}

/** The id, title and description of a milestone file; null when it has no id. */
export function parseMilestoneFile(text: string): MilestoneDef | null {
  const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const field = (name: string): string | undefined => {
    const found = new RegExp(`^${name}: *(.*)$`, "m").exec(head)?.[1]?.trim();
    return found === undefined ? undefined : found.replace(/^(["'])(.*)\1$/, "$2");
  };
  const id = field("id");
  if (id === undefined || id === "") return null;
  const body = /^## Description\n+([\s\S]*?)(?=\n## |(?![\s\S]))/m.exec(text)?.[1]?.trim() ?? "";
  return { id, title: field("title") ?? id, description: body.replace(/\s+/g, " ") };
}

/** The milestones of the backlog folder of `repository`, in the backlog's order (by number). */
export function readMilestoneDefs(repository: string): MilestoneDef[] {
  const dir = join(repository, "backlog", "milestones");
  let files: string[];
  try {
    files = readdirSync(dir).filter((file) => file.endsWith(".md"));
  } catch {
    return [];
  }
  const defs = files.flatMap((file) => {
    const def = parseMilestoneFile(readFileSync(join(dir, file), "utf8"));
    return def === null ? [] : [def];
  });
  return defs.toSorted(
    (a, b) =>
      (milestoneNumber(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (milestoneNumber(b.id) ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id),
  );
}

function numberOf(id: string): number {
  const found = /(\d+)$/.exec(id);
  return found === null ? Number.MAX_SAFE_INTEGER : Number(found[1]);
}

const byStoryNumber = (a: StoryView, b: StoryView): number =>
  numberOf(a.story) - numberOf(b.story) || a.story.localeCompare(b.story);

/** Whether a story is one a milestone counts: not a draft and not removed. */
const counted = (view: StoryView): boolean => view.column !== "draft" && view.column !== "removed";

function lowerFirst(text: string): string {
  return text.slice(0, 1).toLowerCase() + text.slice(1);
}

/** `a spike: decide ADR 0024`: the story's type and title; the title alone without a type. */
function nextText(view: StoryView, type: string | undefined): string {
  if (type === undefined || type === "") return view.title;
  return `${/^[aeiou]/i.test(type) ? "an" : "a"} ${type}: ${lowerFirst(view.title)}`;
}

/** Why the story the rest wait on is not moving, in words that follow `DIPO-522's`. */
function blockerWhy(view: StoryView): string {
  if (view.column === "desk") return "park";
  return firstGateFailure(view) ?? "gate";
}

/** The open stories of one milestone in chain order, and the chain pieces they are in. */
function chainOrder(
  open: readonly StoryView[],
  rows: readonly ChainRow[],
): { ordered: StoryView[]; chain: ChainRow[] } {
  const byId = new Map(open.map((view) => [String(view.story), view]));
  const chain = rows.filter((row) => row.levels.flat().some((id) => byId.has(String(id))));
  const ordered: StoryView[] = [];
  const seen = new Set<string>();
  for (const row of chain) {
    for (const id of row.levels.flat()) {
      const view = byId.get(String(id));
      if (view === undefined || seen.has(String(id))) continue;
      seen.add(String(id));
      ordered.push(view);
    }
  }
  ordered.push(...open.filter((view) => !seen.has(String(view.story))).toSorted(byStoryNumber));
  return { ordered, chain };
}

function milestoneOf(
  head: { id?: string; title: string; description: string },
  members: readonly StoryView[],
  rows: readonly ChainRow[],
  facts: ReadonlyMap<string, StoryFact>,
): Milestone {
  const open = members.filter((view) => view.column !== "done");
  const { ordered, chain } = chainOrder(open, rows);
  const column = (name: string) => open.filter((view) => view.column === name).length;
  const unknowns = open.filter(
    (view) =>
      view.column === "refined" &&
      (view.gateFailures ?? []).some((failure) => failure.rule === "R15"),
  ).length;
  const waiting = column("waiting");
  const ready = column("ready");
  const next = ordered.find((view) => view.column !== "waiting");
  const blocker =
    ready === 0 && waiting > 0 && next !== undefined && ["desk", "refined"].includes(next.column)
      ? { story: next.story, why: blockerWhy(next) }
      : undefined;
  return {
    ...(head.id === undefined ? {} : { id: head.id }),
    title: head.title,
    description: head.description,
    done: members.length - open.length,
    total: members.length,
    ready,
    notYet: { unknowns, waiting, other: open.length - ready - waiting - unknowns },
    open: ordered.map((view) => ({ story: view.story, key: view.key })),
    chain,
    ...(next === undefined
      ? {}
      : { next: { story: next.story, text: nextText(next, facts.get(String(next.key))?.type) } }),
    ...(blocker === undefined ? {} : { blocker }),
  };
}

/** The read's answer from the story views, what the index keeps of each story and the milestone files. */
export function milestonesOf(
  views: readonly StoryView[],
  facts: ReadonlyMap<string, StoryFact>,
  defs: readonly MilestoneDef[],
): Result {
  const stories = views.filter(counted);
  const rows = chainOf(views).rows;
  const defOf = (view: StoryView): MilestoneDef | undefined => {
    const name = facts.get(String(view.key))?.milestone?.toLowerCase();
    if (name === undefined || name === "") return undefined;
    return defs.find((def) => def.id.toLowerCase() === name || def.title.toLowerCase() === name);
  };
  const milestones: Milestone[] = defs.map((def) =>
    milestoneOf(
      def,
      stories.filter((view) => defOf(view) === def),
      rows,
      facts,
    ),
  );
  const loose = stories.filter((view) => defOf(view) === undefined);
  if (loose.length > 0) {
    milestones.push(milestoneOf({ title: "NO MILESTONE", description: "" }, loose, rows, facts));
  }
  const rank = (view: StoryView): number => {
    const def = defOf(view);
    return def === undefined ? Number.MAX_SAFE_INTEGER : defs.indexOf(def);
  };
  const canStart = stories
    .filter((view) => view.column === "ready")
    .toSorted((a, b) => rank(a) - rank(b) || byStoryNumber(a, b));
  const notReady = stories.filter((view) => ["refined", "desk"].includes(view.column)).length;
  return {
    now: {
      canStart: canStart.map((view) => ({ story: StoryId.parse(view.story), key: view.key })),
      waiting: stories.filter((view) => view.column === "waiting").length,
      notReady,
    },
    milestones,
  };
}

interface FactRow {
  key: string;
  milestone: string | null;
  story_type: string | null;
}

/** What the index keeps of each story of the office: its milestone and its type. */
function storyFacts(office: OfficeHandle): Map<string, StoryFact> {
  const rows = office.all<FactRow>(
    `select key, milestone, story_type from stories where office_id = $office_id`,
  );
  return new Map(
    rows.map((row) => [
      row.key,
      {
        ...(row.milestone === null ? {} : { milestone: row.milestone }),
        ...(row.story_type === null ? {} : { type: row.story_type }),
      },
    ]),
  );
}

/** Registers `office.milestones`; `overview/feature.ts` calls it. */
export function registerMilestones(registry: FeatureRegistry): void {
  registry.addRead({
    definition: officeMilestones,
    handle: (ctx: ReadContext) => {
      const office = ctx.office;
      if (office === undefined) throw new Error("office.milestones runs with its office");
      const path = office.get<{ path: string }>(
        "select path from offices where office_id = $office_id",
      )?.path;
      return milestonesOf(
        activeStoryViews(office),
        storyFacts(office),
        path === undefined ? [] : readMilestoneDefs(path),
      );
    },
  });
}
