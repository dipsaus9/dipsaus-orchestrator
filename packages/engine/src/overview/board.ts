// The board (spec 6.4, `office.board`): today's Floor and Queue in one answer. In flight are the
// stories that hold a run slot or a park, with a cell per stage and what each waits on; ready are
// the Ready stories in next-up order (`nextUpOrder`, as `office.milestones` orders them), `next`
// exactly for the stories the NEXT UP offers name, with the offer's reason, and the stories that
// wait on a dependency; not ready are the Refined stories with the first Ready gate rule they fail.
// Every value comes from the story and work views, the desk's asks and the offers; nothing here
// re-derives what those decide.

import {
  type AppAction,
  type AppCell,
  type AppDeskItem,
  type BoardInFlight,
  type BoardNotReady,
  type BoardReady,
  type BoardWho,
  type officeBoard,
  type StoryView,
  type WorkView,
} from "@dipsaus-orchestrator/contract";
import type { z } from "zod";

import type { OfficeHandle } from "../db/office";
import type { StartsPausedState } from "../run/starts-paused";
import { whyNext } from "../run/next-up";
import { activeStoryViews } from "../views/story";
import { activeWorkViews } from "../views/work";

import { appAction } from "./app-actions";
import { type NextUpDeskItem, sharedText } from "./desk";
import { milestonesOf, storyFacts } from "./milestones";
import { pausedOf } from "./pulse";
import { runningStoryCount } from "./summary";

type Board = z.input<typeof officeBoard.result>;

/** What the board reads beyond the office's rows. */
export interface BoardInput {
  readonly asks: readonly AppDeskItem[];
  readonly nextUp: readonly NextUpDeskItem[];
  readonly paused: StartsPausedState | null;
  readonly slots: number | null;
  readonly now: number;
}

const IN_FLIGHT_ORDER = ["running", "review", "desk"];

const percent = (share: number): string => `${Math.round(share * 100)}%`;

function healthTone(work: WorkView): "plain" | "warn" | "bad" {
  if (work.health === "busy") return "plain";
  return work.health === "quiet" ? "warn" : "bad";
}

/** The build cell: the setup, the loop and budget share, a stop, or done once past it. */
function buildCell(view: StoryView, work: WorkView | undefined): AppCell {
  if (view.parked !== undefined) return { text: `stopped: ${view.parked.reason}`, tone: "bad" };
  if (work === undefined) return view.column === "review" ? { text: "done", tone: "ok" } : null;
  if (work.phase === "setup") return { text: "setup", tone: healthTone(work) };
  if (work.phase === "build") {
    const { loop, loopCap } = work.progress;
    return {
      text: `loop ${loop} of ${loopCap} · ${percent(work.usage.budgetShare)} of budget${work.health === "busy" ? "" : ` · ${work.health}`}`,
      tone: healthTone(work),
    };
  }
  return { text: "done", tone: "ok" };
}

function reviewCell(view: StoryView, work: WorkView | undefined): AppCell {
  const round = work?.progress.reviewRound ?? 0;
  if (round === 0) return null;
  const cap = work?.progress.reviewRoundCap;
  const failed = work?.progress.reviewRoundsFailed ?? 0;
  const text = `round ${round}${cap === undefined ? "" : ` of ${cap}`}${failed > 0 ? ` · ${failed} failed` : ""}`;
  return {
    text,
    tone: work?.phase === "review" ? "plain" : view.column === "review" ? "ok" : "plain",
  };
}

function ciCell(view: StoryView): AppCell {
  const checks = view.pr?.checks;
  if (checks === undefined) return null;
  if (checks.state === "passed")
    return { text: `${checks.required} of ${checks.required} passed`, tone: "ok" };
  if (checks.state === "failed") return { text: "failed", tone: "bad" };
  return { text: "running", tone: "plain" };
}

function storyAsks(asks: readonly AppDeskItem[], story: string): AppDeskItem[] {
  return asks.filter((ask) => ask.story === story && ask.lane !== "later");
}

function mergeCell(asks: readonly AppDeskItem[], work: WorkView | undefined): AppCell {
  const gate = asks.find((ask) => ask.kind === "MERGE");
  if (gate !== undefined) return { text: gate.lane === "ready" ? "test" : "gate", tone: "warn" };
  if (work?.phase === "merge") return { text: "merging", tone: "plain" };
  return null;
}

/** What a row in flight waits on: you first, then the reviewer, CI, or nothing. */
function waitingOn(
  view: StoryView,
  work: WorkView | undefined,
  asks: readonly AppDeskItem[],
): BoardInFlight["waitingOn"] {
  const ask = asks[0];
  if (ask !== undefined) {
    const what =
      ask.kind === "MERGE"
        ? ask.lane === "ready"
          ? "hand test"
          : "the merge gate"
        : ask.question !== undefined || ask.kind === "QUESTION"
          ? "a question"
          : ask.kind === "PARKED"
            ? `stopped (${ask.reason ?? "parked"})`
            : ask.kind.toLowerCase();
    return { who: "you", text: `you: ${what}`, tone: "warn" };
  }
  if (view.parked?.reason === "by-maintainer")
    return { who: "you", text: "you parked it", tone: "dim" };
  const who: BoardWho =
    work?.phase === "review" ? "reviewer" : view.pr?.checks?.state === "pending" ? "ci" : "nothing";
  if (who === "reviewer") return { who, text: "the reviewer", tone: "plain" };
  if (who === "ci") return { who, text: "CI is running", tone: "plain" };
  if (work !== undefined && work.health !== "busy") {
    return { who, text: `the worker is ${work.health}`, tone: healthTone(work) };
  }
  return { who, text: "moving", tone: "dim" };
}

function inFlightOf(
  views: readonly StoryView[],
  work: readonly WorkView[],
  asks: readonly AppDeskItem[],
): BoardInFlight[] {
  const byRun = new Map(work.map((view) => [String(view.work.run), view]));
  return views
    .filter((view) => IN_FLIGHT_ORDER.includes(view.column))
    .toSorted(
      (a, b) =>
        IN_FLIGHT_ORDER.indexOf(a.column) - IN_FLIGHT_ORDER.indexOf(b.column) ||
        a.story.localeCompare(b.story, "en", { numeric: true }),
    )
    .map((view) => {
      const run = view.work === undefined ? undefined : byRun.get(String(view.work.run));
      const own = storyAsks(asks, view.story);
      return {
        story: view.story,
        title: view.title,
        cells: {
          build: buildCell(view, run),
          review: reviewCell(view, run),
          ci: ciCell(view),
          merge: mergeCell(own, run),
        },
        waitingOn: waitingOn(view, run, own),
      };
    });
}

function action(
  command: "work.run" | "story.ready",
  cli: string,
  office: OfficeHandle,
  primary: boolean,
): AppAction[] {
  const built = appAction(command, cli, office.officeId, primary);
  return built === null ? [] : [built];
}

/** The office's board at `input.now`. */
export function boardOf(office: OfficeHandle, input: BoardInput): Board {
  const views = activeStoryViews(office);
  const facts = storyFacts(office);
  const used = runningStoryCount(office);
  const free = input.paused === null && (input.slots === null || used < input.slots);
  const byKey = new Map(views.map((view) => [String(view.key), view]));
  const canStart = milestonesOf(views, facts, []).now.canStart;
  const ready: BoardReady[] = canStart.flatMap((entry, at) => {
    const view = byKey.get(String(entry.key));
    if (view === undefined) return [];
    const offer = input.nextUp.find((candidate) => candidate.story === view.story);
    const fact = facts.get(String(view.key)) ?? {};
    const why =
      offer === undefined
        ? whyNext(
            {
              ...(fact.milestone === undefined ? {} : { milestone: fact.milestone }),
              ...(fact.priority === undefined ? {} : { priority: fact.priority }),
            },
            at === 0,
          )
        : `${offer.why} · ${sharedText(offer.shared)}`;
    // Next is exactly what next up offers for a free slot (0010): a declined, held, starting or
    // fixing story is never next, even when it comes first in the order.
    const next = offer !== undefined;
    const wait = next
      ? ""
      : input.paused !== null
        ? "; starts are paused"
        : free
          ? "; not offered for the free slot"
          : "; waits for a free slot";
    return [
      {
        story: view.story,
        title: view.title,
        state: next ? "next" : "ready",
        reason: `${why}${wait}`,
        after: null,
        actions: action("work.run", `dipo run ${view.story}`, office, next),
      },
    ];
  });
  for (const view of views.filter((candidate) => candidate.column === "waiting")) {
    const after = view.waitingOn ?? [];
    ready.push({
      story: view.story,
      title: view.title,
      state: "waits",
      reason: after.length === 0 ? "waits on a dependency" : `waits on ${after.join(", ")}`,
      after: [...after],
      actions: [],
    });
  }
  const notReady: BoardNotReady[] = views
    .filter((view) => view.column === "refined")
    .map((view) => {
      const failure = view.gateFailures?.[0];
      if (failure !== undefined) {
        return {
          story: view.story,
          title: view.title,
          state: "gate" as const,
          reason: `Ready gate rule ${failure.rule} fails: ${failure.text}`,
          actions: [],
        };
      }
      const passes = view.gatePasses === true;
      return {
        story: view.story,
        title: view.title,
        state: "refined" as const,
        reason: passes
          ? "it passes the Ready gate; set it Ready"
          : (view.gateMessages?.[0] ??
            `no Ready gate decision yet; dipo gate ${view.story} checks it`),
        actions: passes ? action("story.ready", `dipo ready ${view.story}`, office, true) : [],
      };
    });
  return {
    at: input.now,
    slots: {
      used,
      total: input.slots,
      free: input.slots === null ? null : Math.max(0, input.slots - used),
    },
    held: null,
    paused: pausedOf(input.paused),
    inFlight: inFlightOf(views, activeWorkViews(office), input.asks),
    ready,
    notReady,
  };
}
