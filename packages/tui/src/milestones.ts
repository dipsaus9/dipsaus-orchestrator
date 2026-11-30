// The Queue's second read (DIPO-532): `office.milestones` sends what `now` and `plan` show, counted
// and ordered by the engine: the stories that can start, every milestone with its counts, its open
// stories in chain order and its chain. The TUI reads it and draws it: it groups and counts
// nothing (0001). An answer for another office is dropped.

import type { EngineError, Milestone, OfficeId, StoryView } from "@dipsaus-orchestrator/contract";
import { useEffect, useMemo, useState } from "react";

export interface Milestones {
  readonly now: {
    readonly canStart: readonly { readonly story: string; readonly key: string }[];
    readonly waiting: number;
    readonly notReady: number;
  };
  readonly milestones: readonly Milestone[];
  readonly done: number;
}

export type MilestonesOutcome =
  | { readonly ok: true; readonly result: Milestones }
  | { readonly ok: false; readonly error: EngineError };

/** `office.milestones` for `office`. */
export type ReadMilestones = (office: OfficeId) => Promise<MilestonesOutcome>;

/** What changes the answer: each story's place and what it waits on. */
function signature(stories: readonly StoryView[]): string {
  return stories
    .map(
      (story) =>
        `${story.key}:${story.column}:${(story.waitingOn ?? []).join(",")}:${story.gatePasses === true}`,
    )
    .join(";");
}

/**
 * The milestones of the open office, read when the Queue shows and after each change of the
 * stories' columns or dependencies; null until the first answer.
 */
export function useMilestones(options: {
  readonly readMilestones: ReadMilestones;
  readonly office: OfficeId | null;
  readonly stories: readonly StoryView[];
  readonly active: boolean;
}): Milestones | null {
  const { readMilestones, office, stories, active } = options;
  const [read, setRead] = useState<{ office: OfficeId; milestones: Milestones } | null>(null);
  const changes = useMemo(() => signature(stories), [stories]);
  useEffect(() => {
    if (!active || office === null) return;
    let current = true;
    void readMilestones(office).then((outcome) => {
      if (current && outcome.ok) setRead({ office, milestones: outcome.result });
    });
    return () => {
      current = false;
    };
  }, [readMilestones, office, changes, active]);
  return read !== null && read.office === office ? read.milestones : null;
}
