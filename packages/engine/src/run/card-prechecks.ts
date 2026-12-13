// The prechecks a chat card is held to (0026, DIPO-595, DIPO-604): the checks `work.resume`, `work.run`,
// `gate.approve`, `gate.reject`, `daemon.update` and `daemon.resumeStarts` make before they act, taken out of their handlers and read here against the office's state when a card's
// answer is read. The handlers call the same functions, so a card never offers a command that its
// own handler would refuse. Nothing is written or sent.

import { CommandError } from "../commands/errors";
import type { OfficeHandle } from "../db/office";
import { gatePrecheck } from "../run-state/gate-precheck";
import { resolveStoryRef } from "../records/story-keys";
import { openMaintainerMergeGate } from "../run-state/gates";
import type { SelfUpdate } from "../update/self-update";
import type { OfficeId, StoryId, StoryKey } from "@dipsaus-orchestrator/contract";
import { answerPrecheck } from "../run-state/answer-precheck";
import { openQuestionViews } from "../run-state/questions";
import type { PlanningLane } from "../story-store/planning";
import { storyView } from "../views/story";
import { ideaPrecheck, notePrecheck } from "./idea-answers";
import type { NextUp } from "./next-up";
import { steerHeld, steerPrecheck } from "./intervene";
import { discardPrecheck } from "./discard";
import { dropPrecheck, parkPrecheck, readyPrecheck, type StoryPlanningDeps } from "./planning";
import { openPark } from "./park";

import type { CardCheck, CardPrechecks } from "./chat-cards";
import type { Resumption } from "./resumption";
import { resumeStartsPrecheck, type StartsPaused } from "./starts-paused";
import type { WorkRun } from "./work-run";

/** What the card prechecks read: the resumption and the run command, which are built after the chat. */
export interface CardPrecheckSources {
  readonly resumption: () => Resumption | undefined;
  readonly workRun: () => WorkRun | undefined;
  /** The update service, built with the features; null when this daemon cannot update. */
  readonly update: () => Pick<SelfUpdate, "precheck"> | null | undefined;
  readonly startsPaused: () => Pick<StartsPaused, "state"> | undefined;
  /** The lifecycle's `database.unavailable`, or null. */
  readonly unavailable: () => { code: string; message: string; details?: unknown } | null;
  /** The story store the steer, answer, park and ready prechecks read. */
  readonly stories: StoryPlanningDeps["stories"];
  /** The office's planning lane: a failed hold and an open edit are read from it. */
  readonly lane: (office: OfficeId) => PlanningLane | undefined;
  /** The next-up offers, built with the commands. */
  readonly nextUp: () => Pick<NextUp, "precheck"> | undefined;
}

/** How many characters of a head a card shows and binds. */
const HEAD_SHOWN = 12;

/** A precheck's refusal as a card's, else `ok` with what it adds. */
function verdict(
  refused: CommandError | null,
  ok: Omit<CardCheck & { ok: true }, "ok">,
): CardCheck {
  return refused === null ? { ok: true, ...ok } : { ok: false, refusal: refused.message };
}

/** The prechecks of the steer, answer, park, ready, next, idea and note commands (DIPO-605). */
function stateChecks(
  office: OfficeHandle,
  sources: CardPrecheckSources,
): Omit<
  CardPrechecks,
  "resume" | "run" | "drop" | "discard" | "approve" | "reject" | "update" | "resumeStarts"
> {
  /** A story the office does not know is refused as the executor refuses the command. */
  const known = (
    story: string,
    check: (found: { key: StoryKey; story: StoryId }) => CardCheck,
  ): CardCheck => {
    const found = resolveStoryRef(office, story);
    return found.ok
      ? check({ key: found.key, story: found.story })
      : { ok: false, refusal: found.error.message };
  };
  return {
    steer: (story): CardCheck =>
      known(story, (found) =>
        verdict(steerPrecheck(office, sources.stories, found, false), {
          target: found.story,
          consequence: steerHeld(office, found.key)
            ? "arrives with the next session's first message, as it runs between two sessions"
            : "arrives at its next turn",
        }),
      ),
    answer: (question): CardCheck => {
      const refused = answerPrecheck(office, sources.stories, question);
      const asked = openQuestionViews(office).find((view) => view.question === question);
      return verdict(refused, {
        target: asked?.work.story ?? question,
        consequence: "answers it and resumes the story",
      });
    },
    park: (story): CardCheck =>
      known(story, (found) =>
        verdict(parkPrecheck(office, sources.stories, sources.lane(office.officeId), found), {
          target: found.story,
          consequence:
            openPark(sources.stories, office, found.key) !== null
              ? "is parked already; nothing changes"
              : "parks it, and stops its worker",
        }),
      ),
    ready: (story): CardCheck => {
      const refused = readyPrecheck(office, sources.stories, sources.lane(office.officeId), story);
      if (refused !== null) return { ok: false, refusal: refused.message };
      return known(story, (found) => {
        const view = storyView(office, found.key);
        const stored =
          view?.gatePasses === true
            ? "its stored gate decision passes"
            : view?.gateMessages?.[0] !== undefined
              ? `its stored gate decision fails: ${view.gateMessages[0]}`
              : "the gate decides";
        return {
          ok: true,
          target: found.story,
          consequence: `goes through the Ready gate; ${stored}`,
        };
      });
    },
    next: (answer, story): CardCheck => {
      const nextUp = sources.nextUp();
      if (nextUp === undefined) throw new Error("this office has no next up");
      return known(story, (found) =>
        verdict(nextUp.precheck(office.officeId, found, story), {
          target: found.story,
          consequence:
            answer === "confirm" ? "starts it" : "declines it until its task file changes",
        }),
      );
    },
    idea: (answer, idea): CardCheck =>
      verdict(ideaPrecheck(office, answer, idea), {
        consequence:
          answer === "accept" ? "files it as a Backlog draft" : "dismisses it and files nothing",
      }),
    note: (note): CardCheck =>
      verdict(notePrecheck(office, note), { consequence: "closes the note" }),
  };
}

/** The prechecks of the drop and discard cards: state only, the prompt asks for the typed id. */
function dropChecks(
  office: OfficeHandle,
  sources: CardPrecheckSources,
): Pick<CardPrechecks, "drop" | "discard"> {
  /** A story the office does not know is refused as the executor refuses the command. */
  const withStory = (
    story: string,
    check: (found: { key: StoryKey; story: StoryId }) => CardCheck,
  ): CardCheck => {
    const found = resolveStoryRef(office, story);
    return found.ok
      ? check({ key: found.key, story: found.story })
      : { ok: false, refusal: found.error.message };
  };
  return {
    drop: (story): CardCheck =>
      withStory(story, (found) => {
        const refused = dropPrecheck(office, sources.lane(office.officeId), found);
        if (refused === "removed" || refused === "written") {
          return {
            ok: false,
            refusal:
              refused === "removed"
                ? `${found.story} is dropped already`
                : `${found.story} is being dropped already`,
          };
        }
        return verdict(refused, {
          target: found.story,
          consequence: "drops it, after the typed id",
        });
      }),
    discard: (story): CardCheck =>
      withStory(story, (found) => {
        const refused = discardPrecheck(office, found, true);
        if (refused === "nothing") {
          return { ok: false, refusal: `${found.story} has no claim and no leftovers to discard` };
        }
        return verdict(refused, {
          target: found.story,
          consequence: "discards its work, after the typed id",
        });
      }),
  };
}

/** The prechecks of `office`, each as one read of its state. */
export function cardPrechecks(office: OfficeHandle, sources: CardPrecheckSources): CardPrechecks {
  const identity = (story: string) => {
    const found = resolveStoryRef(office, story);
    if (!found.ok) throw new Error(found.error.message);
    return { key: found.key, story: found.story };
  };
  /** The story's merge gate that waits for the maintainer, held to the decision's precheck. */
  const gateCheck = (
    story: string,
    input: { decision: "approve" | "reject"; note?: string },
  ): CardCheck => {
    const { key, story: id } = identity(story);
    const gate = openMaintainerMergeGate(office, key);
    if (gate === null)
      return { ok: false, refusal: `no merge gate of ${id} waits for the maintainer` };
    const checked = gatePrecheck(office, gate.gate, input);
    if (checked instanceof CommandError) return { ok: false, refusal: checked.message };
    if (gate.head === "") return { ok: false, refusal: `the gate ${gate.gate} has no head` };
    const head = gate.head.slice(0, HEAD_SHOWN);
    const verb = input.decision === "approve" ? "approves" : "rejects";
    return {
      ok: true,
      args: { gate: gate.gate, head },
      consequence: `${verb} ${id} at ${head.slice(0, 8)}, gate ${gate.gate}`,
    };
  };
  return {
    ...stateChecks(office, sources),
    ...dropChecks(office, sources),
    resume: (story, args): CardCheck => {
      const resumption = sources.resumption();
      if (resumption === undefined) throw new Error("this office has no resume");
      const checked = resumption.precheck(office, identity(story), {
        story: identity(story).story,
        ...args,
      });
      if (checked instanceof CommandError) return { ok: false, refusal: checked.message };
      return checked.caps === null ? { ok: true } : { ok: true, caps: checked.caps };
    },
    approve: (story, args) => gateCheck(story, { decision: "approve", ...args }),
    reject: (story, args) => gateCheck(story, { decision: "reject", ...args }),
    update: (): CardCheck => {
      const update = sources.update();
      if (update === undefined || update === null) throw new Error("this daemon cannot update");
      const refused = update.precheck(office.officeId as OfficeId);
      return refused === null
        ? { ok: true, args: { office: office.officeId }, consequence: "updates and restarts dipo" }
        : { ok: false, refusal: refused.message };
    },
    resumeStarts: (): CardCheck => {
      const paused = sources.startsPaused();
      if (paused === undefined) throw new Error("this office has no starts paused");
      const refused = resumeStartsPrecheck({
        unavailable: sources.unavailable(),
        paused: paused.state(office.officeId as OfficeId),
      });
      return refused === null
        ? { ok: true, consequence: "lifts the starts paused in every office" }
        : { ok: false, refusal: refused.message };
    },
    run: (story): CardCheck => {
      const workRun = sources.workRun();
      if (workRun === undefined) throw new Error("this office has no run");
      const refusal = workRun.precheck(office, identity(story));
      return refusal === null ? { ok: true } : { ok: false, refusal };
    },
  };
}
