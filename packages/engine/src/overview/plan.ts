// The plan (spec 6.9 and 6.22, `office.plan`): each milestone as `office.milestones` counts it, with
// its stories in flight (running, in review or parked), what is left, and the stories that wait
// with what they wait on; each role of the roster with how its recent story runs ended
// (`roleRunCounts`, as the roles session counts them); and the rules of `.dipo/memory.md` as the
// office's memory reads them.

import type { MemoryView, officePlan, RoleView, StoryView } from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import type { OfficeHandle } from "../db/office";
import { roleRunCounts } from "../records/retro";
import { activeStoryViews } from "../views/story";

import { type MilestoneDef, milestonesOf, storyFacts } from "./milestones";

type Plan = z.input<typeof officePlan.result>;

/** The most waiting stories one milestone names. */
export const BLOCKED_SHOWN = 5;

const IN_FLIGHT = new Set(["running", "review", "desk"]);

/** What waits in a milestone: the story the rest wait on first, then the waiting stories. */
function blockedByOf(
  open: readonly StoryView[],
  blocker: { story: string; why: string } | undefined,
): string[] {
  const lines = blocker === undefined ? [] : [`${blocker.story} holds up the rest: ${blocker.why}`];
  for (const view of open) {
    if (view.column !== "waiting") continue;
    const after = view.waitingOn ?? [];
    lines.push(`${view.story} waits on ${after.length === 0 ? "a dependency" : after.join(", ")}`);
  }
  return lines.slice(0, BLOCKED_SHOWN);
}

/** The office's plan at `now`. */
export function planOf(
  office: OfficeHandle,
  input: {
    readonly defs: readonly MilestoneDef[];
    readonly roles: readonly RoleView[];
    readonly memory: MemoryView | null;
    readonly now: number;
  },
): Plan {
  const views = activeStoryViews(office);
  const byKey = new Map(views.map((view) => [String(view.key), view]));
  const { milestones } = milestonesOf(views, storyFacts(office), input.defs);
  const counts = new Map(roleRunCounts(office).map((entry) => [entry.role, entry]));
  return {
    at: input.now,
    milestones: milestones.map((milestone) => {
      const open = milestone.open.flatMap((entry) => byKey.get(String(entry.key)) ?? []);
      const inFlight = open.filter((view) => IN_FLIGHT.has(view.column)).length;
      return {
        id: milestone.id ?? null,
        title: milestone.title,
        done: milestone.done,
        inFlight,
        left: Math.max(0, milestone.total - milestone.done - inFlight),
        blockedBy: blockedByOf(open, milestone.blocker),
      };
    }),
    roles: input.roles.map((role) => {
      const ran = counts.get(role.name);
      return {
        name: role.name,
        purpose: role.purpose,
        done: ran?.endings["done"] ?? 0,
        parked: ran?.endings["parked"] ?? 0,
      };
    }),
    rules: (input.memory?.rules ?? []).map((rule) => ({ text: rule.text })),
  };
}
