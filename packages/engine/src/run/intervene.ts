// The maintainer's hand on a running worker (0020, 0008, DIPO-163): `work.steer`, on the waiting
// command path, through the one feedback path (`feedback.ts`, source `steer`, keyed by its
// request).
//
// - `work.steer { story, text }`: a worker with a live session gets one next-priority user message
//   wrapped in `feedback/steer.md`; the reply says `next-turn`. The session reads it in its running
//   turn, or right after it, and run control marks it read; if the session ends first (a park, an
//   exit), the first message of the run's next developer session carries it (`feedback.ts`,
//   DIPO-412). A parked story, a run between two sessions, and a run whose decision is under way
//   (verify and commit of a done report, a claimed end; DIPO-412) hold the steer once, and the
//   first message of the next session carries it; the reply says `on-resume`. A story whose live (or next) session is its reviewer answers
//   `story.notSteerable`: the reviewer gets no maintainer text (0002). A story with no run and no
//   park answers `story.notRunning`.
//
// A re-run is target-state: a steer finds its stored intent by its request.

import { workSteer } from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import { CommandError } from "../commands/errors";
import type { AsyncCommandContext, CommandOutcome, FeatureModule } from "../commands/registry";
import type { OfficeHandle } from "../db/office";
import steerTemplate from "../prompts/feedback/steer.md" with { type: "text" };
import { renderTemplate } from "../prompts/templates";

import { type RunControlDeps, STORY_NOT_RUNNING } from "./control-types";
import { findSteer, sendFeedback } from "./feedback";
import type { ParkStore } from "../records/park-state";
import { openPark } from "./park";
import { placeOfRun } from "../run-state/places";
import { activeRuns, type StoredRun } from "../records/run-records";

/** `work.steer` on a story it cannot reach (0020). */
export const STORY_NOT_STEERABLE = "story.notSteerable";

type SteerArgs = z.output<typeof workSteer.args>;
type SteerResult = z.input<typeof workSteer.result>;

/** A maintainer steer as the worker reads it (`feedback/steer.md`). */
export function steerText(text: string): string {
  return renderTemplate(steerTemplate, { text });
}

type Deps = Pick<
  RunControlDeps,
  "clock" | "offices" | "steering" | "encode" | "warn" | "onChanged" | "stories"
>;

export class Interventions {
  readonly #deps: Deps;
  readonly #deciding: (run: string) => boolean;

  /**
   * `deciding` is true for a run whose decision is under way (DIPO-412): its done report is being
   * verified and committed, or its end was claimed. Its idle session would start a turn with a
   * steer that edits the tree meanwhile, so the steer waits for the next session.
   */
  constructor(deps: Deps, deciding: (run: string) => boolean = () => false) {
    this.#deps = deps;
    this.#deciding = deciding;
  }

  /** The command `work.steer`. */
  get feature(): FeatureModule {
    return {
      name: "run",
      register: (registry) => {
        registry.addAsyncOfficeCommand({
          definition: workSteer,
          handle: (ctx, args) => this.steer(ctx, args),
        });
      },
    };
  }

  /** `work.steer`: see the file comment. */
  async steer(ctx: AsyncCommandContext, args: SteerArgs): Promise<CommandOutcome<SteerResult>> {
    const handle = ctx.office;
    const identity = ctx.stories.get(args.story);
    if (identity === undefined) throw new Error(`${args.story} was not resolved`);
    // A retry after a crash finds the steer it stored; nothing is stored or sent twice.
    const stored = findSteer(handle, ctx.requestId);
    if (stored !== null) {
      return {
        result: {
          run: stored.runId as SteerResult["run"],
          delivered: stored.held ? "on-resume" : "next-turn",
        },
        changed: false,
      };
    }
    const refused = steerPrecheck(handle, this.#deps.stories, identity, true);
    if (refused !== null) throw refused;
    const run = activeStoryRun(handle, identity.key);
    if (run === undefined) {
      // A parked story: the steer waits on the run that parked.
      const parkedRun = openPark(this.#deps.stories, handle, identity.key)?.runId;
      if (parkedRun == null) throw new Error("the steer precheck let a story with no run through");
      this.#hold(ctx, parkedRun, args.text);
      return { result: { run: parkedRun as SteerResult["run"], delivered: "on-resume" } };
    }
    if (standsStill(handle, run) || this.#deciding(run.runId)) {
      this.#hold(ctx, run.runId, args.text);
      return { result: { run: run.runId, delivered: "on-resume" } };
    }
    const error = await sendFeedback(
      handle,
      run.runId,
      { source: "steer", key: ctx.requestId, text: steerText(args.text) },
      { sender: this.#deps },
    ).done;
    if (error !== null) {
      throw new CommandError(
        STORY_NOT_STEERABLE,
        `dipo could not send the steer to ${identity.story}'s worker (${error}).`,
        { story: identity.story },
      );
    }
    return { result: { run: run.runId, delivered: "next-turn" } };
  }

  /** Stores a steer that waits for the next session's first message, once per request. */
  #hold(ctx: AsyncCommandContext, runId: string, text: string): void {
    ctx.commit(() => {
      if (findSteer(ctx.office, ctx.requestId) !== null) return;
      sendFeedback(
        ctx.office,
        runId,
        { source: "steer", key: ctx.requestId, text: steerText(text) },
        { at: ctx.now },
      );
    });
  }
}

/**
 * The precheck of `work.steer` (0026): the refusal the command gives for the story, else null. The
 * command and a chat card call it. A story with no run is refused; with `parked` (the command's)
 * a parked story with the run that parked it is let through, its steer held for the resume, and
 * a card is not offered one, since only a resume card resumes a parked story. The reviewer gets no
 * maintainer text (0002).
 */
export function steerPrecheck(
  office: OfficeHandle,
  stories: ParkStore,
  identity: { readonly key: string; readonly story: string },
  parked: boolean,
): CommandError | null {
  const { key, story } = identity;
  const run = activeStoryRun(office, key);
  if (run === undefined) {
    const park = openPark(stories, office, key);
    if (parked && park?.runId != null) return null;
    return new CommandError(
      STORY_NOT_RUNNING,
      park === null
        ? `${story} has no worker to steer and is not parked.`
        : `${story} is parked, not running; a steer reaches only a running story (a resume card resumes a parked story with a note).`,
      { story },
    );
  }
  if (placeOfRun(office, run) === "reviewer") {
    return new CommandError(
      STORY_NOT_STEERABLE,
      `${story}'s live session is its reviewer, which takes no maintainer text.`,
      { story },
    );
  }
  return null;
}

/** True when a steer to the story's run waits for the next session's first message (0008). */
export function steerHeld(office: OfficeHandle, key: string): boolean {
  const run = activeStoryRun(office, key);
  return run !== undefined && standsStill(office, run);
}

/** The story's active run, if any. */
export function activeStoryRun(office: OfficeHandle, key: string): StoredRun | undefined {
  return activeRuns(office).find((run) => run.kind === "story" && run.key === key);
}

/** True when the run's newest agent still runs. */
export function hasLiveSession(office: OfficeHandle, runId: string): boolean {
  const agent = office.get<{ ended_at: number | null }>(
    `select ended_at from agents where office_id = $office_id and run_id = $run
      order by started_at desc, rowid desc limit 1`,
    { run: runId },
  );
  return agent !== null && agent.ended_at === null;
}

/**
 * True when the run has no session to send to now: it waits for its place, or its worker exited
 * and the next session has not started.
 */
function standsStill(office: OfficeHandle, run: StoredRun): boolean {
  return run.waiting != null || !hasLiveSession(office, run.runId);
}
