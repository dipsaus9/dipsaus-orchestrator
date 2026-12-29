// The reads the Mac app reaches through the CLI's `--json` (0030, cli-json.md): `office.attention`
// (the desk with its lanes and asks), `office.pulse`, `office.board`, `office.briefing`,
// `office.insights` and `office.plan`. Each reads the office's rows in the read's transaction and
// the same desk the `office.desk` read builds, with the same sources, so the two never disagree.

import {
  type AppDeskItem,
  type MemoryView,
  officeAttention,
  officeBoard,
  officeBriefing,
  officeInsights,
  officePlan,
  officePulse,
  type RoleView,
} from "@dipsaus-orchestrator/contract";

import type { FeatureModule, ReadContext } from "../commands/registry";
import type { OfficeHandle } from "../db/office";

import { asksOf, forYouOf, laterOf, loadingAsk } from "./asks";
import { boardOf } from "./board";
import { briefingOf } from "./briefing";
import { desk, type DeskSources, implementedIn } from "./desk";
import { INSIGHTS_DAYS, insightsOf } from "./insights";
import type { MilestoneSource } from "./milestones";
import { planOf } from "./plan";
import { pulseOf } from "./pulse";

/** What the app's reads take beyond the office's rows. */
export interface AppSources {
  /** The desk's sources, the same `office.desk` reads. */
  readonly desk: DeskSources;
  /** The office's `caps.parallelRuns`; null without a valid configuration. */
  readonly slots?: (office: OfficeHandle) => number | null;
  /** The roles of the office's roster (`office.roles`). */
  readonly roles?: (office: OfficeHandle) => readonly RoleView[];
  /** The office's memory at a time (`office.memory`); null without one. */
  readonly memory?: (office: OfficeHandle, now: number) => MemoryView | null;
  /** The office's estimated cost of the UTC day from the usage meter; null without one (DIPO-311). */
  readonly spendToday?: (office: OfficeHandle) => number | null;
  /** Where the milestone files are read (`office.milestones`). */
  readonly milestones?: MilestoneSource;
}

function officeOf(ctx: ReadContext, read: string): OfficeHandle {
  if (ctx.office === undefined) throw new Error(`${read} runs with its office`);
  return ctx.office;
}

/** The desk's items as asks, at `now`. */
function asks(
  ctx: ReadContext,
  office: OfficeHandle,
  sources: AppSources,
  now: number,
): AppDeskItem[] {
  const items = desk(office, implementedIn(ctx.registry), sources.desk, now);
  return asksOf(office, items, { nextUp: sources.desk.nextUp?.(office) ?? [] });
}

export function appFeature(sources: AppSources): FeatureModule {
  return {
    name: "overview",
    register(registry) {
      registry.addRead({
        definition: officeAttention,
        handle: (ctx) => {
          const office = officeOf(ctx, "office.attention");
          const now = ctx.clock.now();
          const items = asks(ctx, office, sources, now);
          return { at: now, forYou: forYouOf(items), later: laterOf(items), items };
        },
        // While the office loads, the desk's LOADING item, as `office.desk` answers (DIPO-380).
        whileLoading: (_office, nowMs) => ({
          at: nowMs,
          forYou: 0,
          later: { count: 0, kinds: {} },
          items: [loadingAsk(nowMs)],
        }),
      });
      registry.addRead({
        definition: officePulse,
        handle: (ctx) => {
          const office = officeOf(ctx, "office.pulse");
          const now = ctx.clock.now();
          return pulseOf(office, asks(ctx, office, sources, now), {
            paused: sources.desk.startsPaused?.(office) ?? null,
            slots: sources.slots?.(office) ?? null,
            spendToday: sources.spendToday?.(office) ?? null,
            now,
          });
        },
        // While the office loads nothing is counted yet; the line says so.
        whileLoading: (office, nowMs) => ({
          at: nowMs,
          office,
          forYou: 0,
          running: 0,
          held: null,
          paused: null,
          spendToday: null,
          calm: "the office is loading",
          later: { count: 0, text: "" },
        }),
      });
      registry.addRead({
        definition: officeBoard,
        handle: (ctx) => {
          const office = officeOf(ctx, "office.board");
          const now = ctx.clock.now();
          return boardOf(office, {
            asks: asks(ctx, office, sources, now),
            nextUp: sources.desk.nextUp?.(office) ?? [],
            paused: sources.desk.startsPaused?.(office) ?? null,
            slots: sources.slots?.(office) ?? null,
            now,
          });
        },
      });
      registry.addRead({
        definition: officeBriefing,
        handle: (ctx, args) => {
          const office = officeOf(ctx, "office.briefing");
          const now = ctx.clock.now();
          return briefingOf(office, asks(ctx, office, sources, now), args.since, now);
        },
      });
      registry.addRead({
        definition: officeInsights,
        handle: (ctx, args) =>
          insightsOf(officeOf(ctx, "office.insights"), args.days ?? INSIGHTS_DAYS, ctx.clock.now()),
      });
      registry.addRead({
        definition: officePlan,
        handle: (ctx) => {
          const office = officeOf(ctx, "office.plan");
          const now = ctx.clock.now();
          const path = office.get<{ path: string }>(
            "select path from offices where office_id = $office_id",
          )?.path;
          return planOf(office, {
            defs:
              path === undefined || sources.milestones === undefined
                ? []
                : sources.milestones(path),
            roles: sources.roles?.(office) ?? [],
            memory: sources.memory?.(office, now) ?? null,
            now,
          });
        },
      });
    },
  };
}
