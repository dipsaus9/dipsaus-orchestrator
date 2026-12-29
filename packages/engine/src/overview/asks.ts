// The desk's asks and lanes (spec 6.2 and 6.3, cli-json.md): each `office.desk` item, in the desk's
// order, gains its lane, the ask and why in one line each, rows of facts, the action a rule
// recommends and the app's fields on each action. Code builds all of it from the item and stored
// facts; nothing asks a model. One count of what waits on the maintainer, `forYou`, is defined
// here: the items of the blocks and ready lanes.
//
// Lanes: blocks holds what stops a lane, a slot or a finished story (a paused office, a question, a
// merge gate, a park, a hand action); ready holds what is ready to judge or start (a merge gate
// that waits on the maintainer's test, a story offered for a free slot, Refined stories that pass
// the gate); later holds the rest (proposals, ideas, decision notes, the maintainer's own parks).
// A recommendation is made only by a rule here, and never for a gate that waits for the maintainer
// to read decision wording or a protected path.

import {
  type AppDeskAction,
  type AppDeskItem,
  type AppRecommended,
  type AppRow,
  DESK_LOADING_KIND,
  type DeskItem,
  type DeskLane,
  type DeskLater,
  type OfficeId,
  type PulseLater,
} from "@dipsaus-orchestrator/contract";

import type { OfficeHandle } from "../db/office";
import { mergeGate } from "../run-state/gates";
import { openQuestions } from "../run-state/questions";

import { appAction, uniqueKeys } from "./app-actions";
import { deskLine, loadingDeskItem, type NextUpDeskItem } from "./desk";
import { deskItemKey } from "./desk-notify";

/** The kinds of the ready lane; a MERGE that waits on a test joins them. */
const READY_KINDS = new Set(["NEXT UP", "READY TO SET"]);

/** The kinds of the later lane; LOADING is no ask and also lands here. */
const LATER_KINDS = new Set([
  "PROPOSED STORY",
  "DECISION NOTE",
  "IDEA",
  "MERGED WHILE PARKED",
  "PARKED BY YOU",
  "UPDATE DIPO",
  "NOTICE",
  DESK_LOADING_KIND,
]);

/** The later lane's kinds as the folded line counts them. */
const LATER_WORDS: Readonly<Record<string, string>> = {
  "PROPOSED STORY": "proposals",
  IDEA: "ideas",
  "DECISION NOTE": "notes",
  "PARKED BY YOU": "parked by you",
  "MERGED WHILE PARKED": "merged while parked",
  "UPDATE DIPO": "updates",
};

/** The merge-gate wait kinds whose gate exists so the maintainer reads something (0002). */
const READING_WAITS = new Set(["adrChange", "releasePath", "maintainerCriteria", "foreignHead"]);

/** The plain words of a park reason. */
const REASON_WORDS: Readonly<Record<string, string>> = {
  "ambiguous-spec": "the worker needs an answer",
  "budget-exceeded": "it ran out of budget",
  "verify-failing": "verify or CI stayed red",
  conflict: "a merge conflict it could not resolve",
  "review-blocked": "the reviewer blocked it three times",
  "scope-violation": "a part broke the scope rules",
  "worker-failed": "the worker or its box failed",
  "by-maintainer": "you parked it",
};

/** What the asks read beyond the desk items: the offers for free slots, for their shared files. */
export interface AskFacts {
  readonly nextUp: readonly NextUpDeskItem[];
}

function hasTest(item: DeskItem): boolean {
  return item.actions.some(
    (action) => action.command === "test.start" || action.command === "test.record",
  );
}

/** The lane of a desk item. */
export function laneOf(item: DeskItem): DeskLane {
  if (item.kind === "MERGE" && hasTest(item)) return "ready";
  if (READY_KINDS.has(item.kind)) return "ready";
  if (LATER_KINDS.has(item.kind)) return "later";
  if (item.kind === "PROFILE" && item.stops === undefined) return "later";
  return "blocks";
}

function laneTextOf(item: DeskItem, lane: DeskLane): string {
  if (lane === "later") return "when you have a moment";
  if (lane === "ready") {
    if (item.kind === "NEXT UP") return "a slot is free";
    if (item.kind === "READY TO SET") return "ready to set";
    return "ready to judge";
  }
  if (item.kind === "QUESTION" || item.question !== undefined) return "a worker waits";
  if (item.kind === "STARTS PAUSED") return "holds up every start";
  return "holds up work";
}

/** The wait kinds stored on the item's merge gate (`mergeGate`); empty without them. */
function gateWaits(office: OfficeHandle, item: DeskItem): readonly string[] {
  if (item.gate === undefined) return [];
  return mergeGate(office, item.gate)?.waits ?? [];
}

/** True for a gate that exists so the maintainer reads something: no action is recommended or primary. */
function readingGate(item: DeskItem, waits: readonly string[]): boolean {
  return item.hand !== undefined || waits.some((wait) => READING_WAITS.has(wait));
}

function questionText(office: OfficeHandle, item: DeskItem): string | null {
  if (item.question === undefined) return null;
  return openQuestions(office).find((q) => q.questionId === item.question)?.text ?? null;
}

const name = (item: DeskItem): string => item.story ?? "the office";

type Ask = { ask: string; why: string };

/** The ask of a park: the worker's question when it asked one, else resume or throw away. */
function parkedAsk(office: OfficeHandle, item: DeskItem): Ask {
  const story = name(item);
  const reason = item.reason === undefined ? null : (REASON_WORDS[item.reason] ?? item.reason);
  const question = questionText(office, item);
  if (question !== null) {
    return {
      ask: question,
      why: `${story} stopped${reason === null ? "" : ` because ${reason}`}; the worker asked this.`,
    };
  }
  const stopped = `${story} stopped${reason === null ? "." : `: ${reason}.`}`;
  const resumes = item.actions.some((action) => action.command === "work.resume");
  return {
    ask: resumes
      ? `${stopped} Resume it?`
      : `${stopped} It cannot resume: discard it at a terminal with dipo discard ${story}.`,
    why: item.detail,
  };
}

/** The ask of a merge gate: the decision wording, a hand merge, a hand test, or the merge. */
function mergeAsk(item: DeskItem, waits: readonly string[]): Ask {
  const story = name(item);
  if (waits.includes("adrChange")) {
    return {
      ask: `Approve the wording of the decision records ${story} changes?`,
      why: "It changes decision records, so their wording is yours to read.",
    };
  }
  if (item.hand !== undefined) return { ask: `Merge ${story} by hand on GitHub?`, why: item.hand };
  if (hasTest(item)) {
    return {
      ask: `Hand test ${story}?`,
      why: "The story is flagged test before merge, so its merge waits for your test.",
    };
  }
  return { ask: `Approve the merge of ${story}?`, why: item.detail };
}

/** The ask and why of an item, each one line. */
function askOf(
  office: OfficeHandle,
  item: DeskItem,
  waits: readonly string[],
): { ask: string; why: string } {
  const story = name(item);
  switch (item.kind) {
    case "QUESTION":
      return {
        ask: item.fullDetail,
        why: "A worker waits on your answer; its run goes on once you answer.",
      };
    case "PARKED":
      return parkedAsk(office, item);
    case "MERGE":
      return mergeAsk(item, waits);
    case "STARTS PAUSED":
      return { ask: "No new story starts. Lift the pause?", why: item.detail };
    case "NEXT UP":
      return { ask: `Start ${story} next?`, why: item.detail };
    case "READY TO SET":
      return { ask: "Set the Refined stories that pass the gate Ready?", why: item.detail };
    case "PROPOSED STORY":
      return {
        ask: `File "${item.idea?.title ?? ""}" as a draft?`,
        why: item.idea?.story.why ?? item.detail,
      };
    case "DECISION NOTE":
      return { ask: "Add this decision note by hand?", why: item.hand ?? item.detail };
    case "PARKED BY YOU":
      return {
        ask: `Resume ${story}? You parked it.`,
        why: item.fullDetail === "" ? "You parked it with no note." : item.fullDetail,
      };
    default:
      return { ask: item.detail, why: item.hand ?? "" };
  }
}

function rowsOf(item: DeskItem): AppRow[] {
  const rows: AppRow[] = [];
  if (item.pr !== undefined) {
    const { checks, change } = item.pr;
    const parts = [`#${item.pr.number} ${item.pr.state}`];
    if (checks !== undefined) parts.push(`checks ${checks.state} (${checks.required} required)`);
    if (change !== undefined) {
      parts.push(`${change.files} files, +${change.additions} -${change.deletions}`);
    }
    const tone =
      checks === undefined
        ? "plain"
        : checks.state === "passed"
          ? "ok"
          : checks.state === "failed"
            ? "bad"
            : "warn";
    rows.push({ label: "PR", text: parts.join(" · "), tone });
  }
  if (item.kind === "MERGE" || item.kind === "PARKED") {
    rows.push({ label: "Detail", text: deskLine(item.fullDetail), tone: "plain" });
  }
  if (item.blocks.length > 0) {
    rows.push({ label: "Blocks", text: item.blocks.join(", "), tone: "warn" });
  }
  if (item.refined !== undefined && item.refined.length > 0) {
    rows.push({
      label: "Waits to be Ready",
      text: item.refined.map((entry) => entry.story).join(", "),
      tone: "dim",
    });
  }
  if (item.hand !== undefined) rows.push({ label: "By hand", text: item.hand, tone: "warn" });
  return rows;
}

/** The action a rule recommends for an item, or null; never on a gate that waits for reading. */
function recommendedOf(item: DeskItem, waits: readonly string[], facts: AskFacts): AppRecommended {
  if (item.kind === "MERGE") {
    if (readingGate(item, waits)) return null;
    if (hasTest(item) || item.pr?.checks?.state !== "passed") return null;
    if (waits.length > 0 && waits.every((wait) => wait === "autoMergeOff")) {
      return {
        key: "A",
        rule: "review approved and the required checks passed; only merge.autoMerge off holds it",
      };
    }
    return null;
  }
  if (item.kind === "NEXT UP") {
    const offer = facts.nextUp.find((candidate) => candidate.story === item.story);
    if (offer !== undefined && offer.shared.length === 0 && offer.failed === undefined) {
      return { key: "S", rule: "it shares no files with the running stories" };
    }
  }
  return null;
}

/**
 * The item's actions with the app's fields, each key once: the recommended one is primary, else the
 * first; none is primary on a gate that exists so the maintainer reads something.
 */
function actionsOf(
  item: DeskItem,
  office: OfficeId,
  recommended: AppRecommended,
  reading: boolean,
): AppDeskAction[] {
  const built = uniqueKeys(
    item.actions.flatMap((action) => {
      const app = appAction(action.command, action.cli, office);
      return app === null ? [] : [{ ...action, ...app }];
    }),
  );
  const primary = built.findIndex((action) => action.key === recommended?.key);
  const at = reading ? -1 : primary === -1 ? 0 : primary;
  return built.map((action, index) => ({ ...action, primary: index === at }));
}

/** One desk item with its lane, ask, rows, recommendation and app actions. */
export function askItem(office: OfficeHandle, item: DeskItem, facts: AskFacts): AppDeskItem {
  const lane = laneOf(item);
  const waits = item.kind === "MERGE" ? gateWaits(office, item) : [];
  const { ask, why } = askOf(office, item, waits);
  const recommended = recommendedOf(item, waits, facts);
  return {
    ...item,
    actions: actionsOf(
      item,
      office.officeId,
      recommended,
      item.kind === "MERGE" && readingGate(item, waits),
    ),
    itemKey: deskItemKey(item),
    lane,
    laneText: laneTextOf(item, lane),
    sinceMs: Math.max(0, Date.parse(item.since)),
    ask: deskLine(ask),
    why: deskLine(why),
    rows: rowsOf(item),
    options: [],
    recommended,
  };
}

/** The LOADING item as an ask, while the office loads and no database can be read (DIPO-380). */
export function loadingAsk(nowMs: number): AppDeskItem {
  const item = loadingDeskItem(nowMs);
  return {
    ...item,
    fullDetail: item.detail,
    actions: [],
    itemKey: deskItemKey(item),
    lane: "later",
    laneText: "the office is loading",
    sinceMs: nowMs,
    ask: "The office is loading; its desk follows when the load ends.",
    why: "",
    rows: [],
    options: [],
    recommended: null,
  };
}

/** The later lane folded: its items counted by kind of thing. */
export function laterOf(items: readonly AppDeskItem[]): DeskLater {
  const later = items.filter((item) => item.lane === "later" && item.kind !== DESK_LOADING_KIND);
  const kinds: Record<string, number> = {};
  for (const item of later) {
    const word = LATER_WORDS[item.kind] ?? item.kind.toLowerCase();
    kinds[word] = (kinds[word] ?? 0) + 1;
  }
  return { count: later.length, kinds };
}

/** The later lane in one line: "4 when you have a moment · proposals 2 · notes 2"; "" for none. */
export function laterLine(later: DeskLater): PulseLater {
  if (later.count === 0) return { count: 0, text: "" };
  const kinds = Object.entries(later.kinds).map(([kind, n]) => `${kind} ${n}`);
  return {
    count: later.count,
    text: [`${later.count} when you have a moment`, ...kinds].join(" · "),
  };
}

/**
 * The one count of what waits on the maintainer: the items of the blocks and ready lanes. It is the
 * app's count (0030); `OfficeSummary.waitingOnMaintainer` stays for the TUI until the TUI is
 * retired, and the two agree on the gates, questions and parks they both count.
 */
export function forYouOf(items: readonly AppDeskItem[]): number {
  return items.filter((item) => item.lane !== "later").length;
}

/** Every desk item as an ask, in the desk's order. */
export function asksOf(
  office: OfficeHandle,
  items: readonly DeskItem[],
  facts: AskFacts,
): AppDeskItem[] {
  return items.map((item) => askItem(office, item, facts));
}
