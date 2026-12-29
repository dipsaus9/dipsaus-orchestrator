// The feature modules of the engine. Each exports a `FeatureModule` whose
// `register(registry)` adds its commands and reads; a story that adds one lists its module here,
// in its own line, and never edits `commands/` or `reads/`.

import type { PlanningView } from "@dipsaus-orchestrator/contract";

import { backlogFeature } from "./backlog";
import { failedHoldDeskItems } from "./backlog/lane/desk";
import { snapshotLane } from "./backlog/lane/progress";
import { readMilestoneDefs } from "./backlog/milestone-files";
import { backlogPrDeskItems } from "./backlog/pr/desk";
import type { BacklogCli } from "./backlog/runner";
import { backlogStoryStore } from "./backlog/store";
import { buildRegistry, type FeatureModule, type Registry } from "./commands/registry";
import { systemSpawn } from "./platform/process";
import { describeFeature } from "./reads/describe";
import { statsFeature } from "./retention/stats";
import type { StoryStore } from "./story-store/store";
import { DESK_SOURCES, type DeskSources } from "./overview/desk";
import type { OfficeHandle } from "./db/office";
import { type AppSources, appFeature } from "./overview/app-feature";
import { type BranchDiffSource, viewsFeatureWith } from "./overview/feature";
import { liveEntries } from "./backlog/lane/journal";
import type { OfficeConfig } from "./config";
import type { Logger } from "./log/logger";
import { storyPageFeature, type StoryTextSource } from "./overview/story-page";

export interface EngineFeatureOptions {
  /**
   * How the Backlog CLI starts: the daemon passes the absolute `backlog` it resolved on its
   * `PATH` at start (DIPO-74), so every office uses the same binary.
   */
  readonly backlog: BacklogCli;
  /** The story store the desk reads parks through (0010). */
  readonly stories: StoryStore;
  /** The desk's sources beyond the engine's own: the daemon's office starts paused (0020). */
  readonly desk?: Partial<DeskSources>;
  /** The office's open planning session, for `office.snapshot` (DIPO-449). */
  readonly planning?: (office: OfficeHandle) => PlanningView | null;
  /** Where `story.diff` reads a branch's diff (DIPO-462); none: it answers that it cannot. */
  readonly branchDiff?: BranchDiffSource;
  /** What the app's reads take beyond the desk (0030): the slots, the roster and the memory. */
  readonly app?: Omit<AppSources, "desk" | "milestones">;
  /** Where `story.page` reads a story's own text (0030); none: the page has no text. */
  readonly storyText?: StoryTextSource;
  /** Where `story.page` logs a failed read of a story's text. */
  readonly storyTextLogger?: Pick<Logger, "warn">;
  /** The office's configuration in force, for the run slots `story.why` reads (0030). */
  readonly config?: (office: OfficeHandle) => OfficeConfig | undefined;
}

/** The engine's own feature modules, with the daemon's tools. */
export function engineFeatures(options: EngineFeatureOptions): readonly FeatureModule[] {
  // The desk's sources: the backlog PRs whose check failed (0010), and the parks whose hold failed
  // to write (DIPO-401); `office.desk` and the app's reads read the same.
  const desk = {
    prItems: backlogPrDeskItems,
    handItems: [...DESK_SOURCES.handItems, failedHoldDeskItems],
    stories: options.stories,
    ...options.desk,
  };
  return [
    describeFeature,
    backlogFeature(options.backlog),
    // `office.stats` (DIPO-65). The retention load step needs the office manager, so the daemon
    // lists `Retention.feature` next to it.
    statsFeature,
    // `office.snapshot`, `story.detail` and `work.outputRange` (DIPO-52); the
    // desk shows the backlog PRs whose check failed (0010), and the parks whose hold failed to
    // write (DIPO-401).
    viewsFeatureWith(
      desk,
      options.planning,
      options.branchDiff,
      // The planning lane's work in progress (DIPO-481).
      snapshotLane,
      // The milestones the Queue's plan view groups by (DIPO-532).
      readMilestoneDefs,
    ),
    // The reads of the Mac app through the CLI's --json (0030).
    appFeature({
      ...options.app,
      desk: { ...DESK_SOURCES, ...desk },
      milestones: readMilestoneDefs,
    }),
    // `story.page` and `story.why`, the Mac app's story reads (0030).
    storyPageFeature({
      desk: { ...DESK_SOURCES, ...desk },
      journal: liveEntries,
      ...(options.config === undefined ? {} : { config: options.config }),
      ...(options.storyText === undefined ? {} : { text: options.storyText }),
      ...(options.storyTextLogger === undefined ? {} : { logger: options.storyTextLogger }),
    }),
  ];
}

/** The feature modules with `backlog` looked up on `PATH`, for tests and tools without a daemon. */
export const FEATURES: readonly FeatureModule[] = engineFeatures({
  backlog: { spawn: systemSpawn },
  stories: backlogStoryStore({ spawn: systemSpawn }),
});

/** The engine's registry; throws at startup when two modules register the same name. */
export function engineRegistry(features: readonly FeatureModule[] = FEATURES): Registry {
  return buildRegistry(features);
}
