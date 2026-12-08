// `dipo ideas [--state held|passed|rejected|watching] [--office <id>] [--json]` (0022, DIPO-452): reads
// `office.ideas` for the office from `--office` or the current directory and prints its ideas in
// plain text: a count line, then each idea with its state, id, origin, source story and title, and
// under it what decided it: a passed idea's proposed user story (what was found with its evidence,
// the Story line, the proposal, why, and the milestone or tech debt), a rejected idea's reason and
// who gave it, or what a held idea waits for; a watching idea (0028) shows its evidence, its
// sightings with their age, and when it is due for a story. `--json` prints the read's result. Read only: it
// never starts the daemon, and never offers to open a folder that is not an office.

import { basename } from "node:path";

import {
  IDEA_STATES,
  type IdeaState,
  type IdeaView,
  officeIdeas,
  proposedStoryLines,
} from "@dipsaus-orchestrator/contract";

import { engineFailure, usage } from "./daemon-commands";
import { type OfficeCommandDeps, parseOptions, withOffice } from "./office-commands";

export const NO_IDEAS = "No ideas are held.";

const INDENT = "    ";
const short = (id: string) => id.slice(0, 12);

const DAY_MS = 86_400_000;

/** How long ago, in whole days: "today", "1 day ago", "N days ago". */
function ageOf(at: string, now: number): string {
  const days = Math.max(0, Math.floor((now - Date.parse(at)) / DAY_MS));
  return days === 0 ? "today" : `${days} ${days === 1 ? "day" : "days"} ago`;
}

/** A watching item (0028): its evidence, its sightings with their age, and whether it is due. */
function watchingLines(idea: IdeaView, now: number): string[] {
  const sightings = idea.sightings ?? [];
  const first = sightings[0];
  const last = sightings.at(-1);
  const times = sightings.length === 1 ? "once" : `${sightings.length} times`;
  return [
    `Evidence: ${idea.text}`,
    first === undefined || last === undefined
      ? "Not seen yet."
      : `Seen ${times}, first ${ageOf(first, now)}, last ${ageOf(last, now)}.`,
    ...(idea.due === true
      ? ["Due for a story: dipo watchlist file sends it through the audit."]
      : []),
  ];
}

/** What a held idea waits for: its run's end, or its next audit after one missed it. */
function heldLines(idea: IdeaView): string[] {
  if (idea.attempts === 0) {
    return [
      idea.run === undefined || idea.story === undefined
        ? "Waits for its audit."
        : `Waits for its audit once the run of ${idea.story} is merged or parked.`,
    ];
  }
  const times = idea.attempts === 1 ? "once" : `${idea.attempts} times`;
  return [
    `Audited ${times} without a decision; audited again at the next trigger.`,
    ...(idea.lastProblem === undefined ? [] : [`Last problem: ${idea.lastProblem}`]),
  ];
}

/** What the maintainer did with a passed idea: on the desk still, accepted as a draft, or dismissed. */
function answerLine(idea: IdeaView): string {
  switch (idea.answer) {
    case "accepted":
      return `Accepted by you${idea.draft === undefined ? "" : ` as ${idea.draft}`}.`;
    case "dismissed":
      return "Dismissed by you.";
    default:
      return "On your desk as a proposed story.";
  }
}

/** A passed idea's proposed user story, one part per line, and the maintainer's answer. */
function passedLines(idea: IdeaView): string[] {
  const proposal = idea.proposal;
  if (proposal === undefined) return [];
  return [...proposedStoryLines(proposal), answerLine(idea)];
}

/** The lines under an idea's head line. */
function detailLines(idea: IdeaView, now: number): string[] {
  switch (idea.state) {
    case "watching":
      return watchingLines(idea, now);
    case "passed":
      return passedLines(idea);
    case "rejected":
      // A rejected aside or quick idea dismissed from the desk's IDEAS says so (DIPO-538).
      return [
        `Rejected by ${idea.decidedBy === "code" ? "code" : "the audit"}: ${idea.reason ?? ""}`,
        ...(idea.answer === "dismissed" ? ["Dismissed by you."] : []),
      ];
    default:
      return heldLines(idea);
  }
}

/** The ideas as plain-text lines; `label` names the office on the count line. */
export function formatIdeas(
  label: string,
  ideas: readonly IdeaView[],
  now: number = Date.now(),
): string[] {
  if (ideas.length === 0) return [NO_IDEAS];
  const count = (state: IdeaState) => ideas.filter((idea) => idea.state === state).length;
  const lines = [
    `${label} · ideas ${ideas.length} · held ${count("held")} · passed ${count("passed")} · rejected ${count("rejected")}${count("watching") === 0 ? "" : ` · watching ${count("watching")}`}`,
  ];
  const stateWidth = Math.max(...ideas.map((idea) => idea.state.length));
  for (const idea of ideas) {
    const source = idea.story ?? "-";
    lines.push(
      `${idea.state.toUpperCase().padEnd(stateWidth)} ${short(idea.id)} ${idea.origin} ${source}  ${idea.title}`,
    );
    for (const line of detailLines(idea, now)) lines.push(`${INDENT}${line}`);
  }
  return lines;
}

interface IdeasOptions {
  readonly json: boolean;
  readonly state: IdeaState | undefined;
  readonly rest: readonly string[];
}

function splitOptions(args: readonly string[]): IdeasOptions | string {
  let state: IdeaState | undefined;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--state") {
      const value = args[i + 1] ?? "";
      if (!(IDEA_STATES as readonly string[]).includes(value)) {
        return `--state needs one of ${IDEA_STATES.join(", ")}`;
      }
      state = value as IdeaState;
      i += 1;
    } else if (arg !== "--json") {
      rest.push(arg);
    }
  }
  return { json: args.includes("--json"), state, rest };
}

export async function ideasCommand(
  args: readonly string[],
  deps: OfficeCommandDeps,
): Promise<number> {
  const split = splitOptions(args);
  if (typeof split === "string") return usage(deps, `ideas: ${split}`);
  const options = parseOptions(split.rest, false);
  if (typeof options === "string") return usage(deps, `ideas: ${options}`);
  return withOffice(
    deps,
    options.office,
    async (session, office, main) => {
      const outcome = await session.read(officeIdeas, {
        office,
        ...(split.state === undefined ? {} : { state: split.state }),
      });
      if (!outcome.ok) {
        return outcome.error.code === "office.unknown"
          ? "unknown"
          : engineFailure(deps, outcome.error);
      }
      if (split.json) {
        deps.writeLine(JSON.stringify(outcome.result));
        return 0;
      }
      const label = main === undefined ? office : basename(main);
      for (const line of formatIdeas(label, outcome.result, deps.clock.now())) deps.writeLine(line);
      return 0;
    },
    undefined,
    undefined,
    "running",
    // Read only: a folder that is not an office is named, never offered to open.
    false,
  );
}
