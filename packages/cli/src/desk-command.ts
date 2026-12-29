// `dipo desk [--office <id>] [--json]` (0020, DIPO-158): reads `office.desk` for the office
// from `--office` or the current directory and prints what waits on the maintainer in plain text: a
// count line, then one line per item in the engine's order with an indented line holding the
// command to type, and the stories the maintainer parked listed apart at the end, "Parked by you".
// A proposed story (DIPO-454) also prints its card in full under its command line: what was found
// with its evidence and source story, the Story line, what is proposed, why and what it serves.
// `--json` prints the items of `office.attention`: the same items in the same order, each with its lane, its ask
// and the app's fields (0030, cli-json.md). An empty desk prints `Nothing waits on you.`. The order, the
// details and the command lines all come from the engine; this file only lays them out. Read only:
// it never starts the daemon, and never offers to open a folder that is not an office.

import { basename } from "node:path";

import { usageParts } from "@dipsaus-orchestrator/client";
import {
  type DeskItem,
  NEXT_UP_AUTO_START_LINE,
  officeAttention,
  officeDesk,
  proposedStoryLines,
} from "@dipsaus-orchestrator/contract";

import { engineFailure, usage } from "./daemon-commands";
import { type OfficeCommandDeps, parseOptions, withOffice } from "./office-commands";

export const EMPTY_DESK = "Nothing waits on you.";

/** The kind of a desk item for a story the maintainer parked, listed apart (0020). */
const BY_YOU = "PARKED BY YOU";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long an item has waited: `6m`, `9h`, `2d`. */
export function age(sinceMs: number, nowMs: number): string {
  const waited = Math.max(0, nowMs - sinceMs);
  if (waited < HOUR) return `${Math.floor(waited / MINUTE)}m`;
  if (waited < DAY) return `${Math.floor(waited / HOUR)}h`;
  return `${Math.floor(waited / DAY)}d`;
}

/** What to type for an item: its command lines joined, else what to do by hand. */
function commandLine(item: DeskItem): string {
  const lines = [
    ...item.actions.map((action) => action.cli),
    ...(item.fullHand === undefined ? [] : [item.fullHand.split("\n").join(" ")]),
  ];
  return lines.length === 0 ? "(no command in this dipo yet)" : lines.join(" | ");
}

/**
 * The desk as plain-text lines; `label` names the office on the count line, which ends with
 * `usageText`, today's and this month's tokens (DIPO-311).
 */
export function formatDesk(
  label: string,
  items: readonly DeskItem[],
  nowMs: number,
  usageText: readonly string[] = [],
): string[] {
  if (items.length === 0) return [EMPTY_DESK];
  const byYou = items.filter((item) => item.kind === BY_YOU);
  const open = items.filter((item) => item.kind !== BY_YOU);
  const lines = [
    [`${label} · desk ${open.length} · parked by you ${byYou.length}`, ...usageText].join(" · "),
  ];
  const kindWidth = Math.max(0, ...open.map((item) => item.kind.length));
  const storyWidth = Math.max(0, ...open.map((item) => (item.story ?? "").length));
  const byYouHead = `Parked by you (${byYou.length})`;
  const byYouStoryWidth = Math.max(0, ...byYou.map((item) => (item.story ?? "").length));
  let headed = false;
  for (const item of open) {
    // The next-up group's head, while the office starts those stories by itself (0010).
    if (item.autoStart !== undefined && !headed) {
      headed = true;
      lines.push(NEXT_UP_AUTO_START_LINE);
    }
    const since = age(Date.parse(item.since), nowMs);
    const story = (item.story ?? "").padEnd(storyWidth);
    const reason = item.reason === undefined ? "" : `${item.reason} · `;
    lines.push(`${item.kind.padEnd(kindWidth)} ${story}  ${reason}${item.detail}  ${since}`);
    lines.push(`${" ".repeat(kindWidth + 1)}${commandLine(item)}`);
    // The whole text under the item when the row form cut or folded it (DIPO-483).
    if (item.fullDetail !== item.detail) {
      for (const line of item.fullDetail.split("\n")) {
        lines.push(`${" ".repeat(kindWidth + 1)}${line}`.trimEnd());
      }
    }
    if (item.idea !== undefined) {
      for (const line of proposedStoryLines(item.idea.story)) {
        lines.push(`${" ".repeat(kindWidth + 3)}${line}`);
      }
    }
  }
  // The stories parked by the maintainer, listed apart at the end (0020).
  byYou.forEach((item, at) => {
    const head = at === 0 ? byYouHead : "";
    const note = item.fullDetail === "" ? "" : `${JSON.stringify(item.fullDetail)}   `;
    const story = (item.story ?? "").padEnd(byYouStoryWidth);
    lines.push(`${head.padEnd(byYouHead.length)}  ${story} ${note}${commandLine(item)}`.trimEnd());
  });
  return lines;
}

interface DeskOptions {
  readonly json: boolean;
  readonly rest: readonly string[];
}

function splitJson(args: readonly string[]): DeskOptions {
  return {
    json: args.includes("--json"),
    rest: args.filter((arg) => arg !== "--json"),
  };
}

export async function deskCommand(
  args: readonly string[],
  deps: OfficeCommandDeps,
): Promise<number> {
  const { json, rest } = splitJson(args);
  const options = parseOptions(rest, false);
  if (typeof options === "string") return usage(deps, `desk: ${options}`);
  return withOffice(
    deps,
    options.office,
    async (session, office, main) => {
      if (json) {
        const attention = await session.read(officeAttention, { office });
        if (!attention.ok) {
          return attention.error.code === "office.unknown"
            ? "unknown"
            : engineFailure(deps, attention.error);
        }
        deps.writeLine(JSON.stringify(attention.result.items));
        return 0;
      }
      const outcome = await session.read(officeDesk, { office });
      if (!outcome.ok) {
        return outcome.error.code === "office.unknown"
          ? "unknown"
          : engineFailure(deps, outcome.error);
      }
      const label = main === undefined ? office : basename(main);
      const now = deps.clock.now();
      const summary = session.hello?.offices.find((entry) => entry.office === office);
      for (const line of formatDesk(label, outcome.result, now, usageParts(summary, now))) {
        deps.writeLine(line);
      }
      return 0;
    },
    undefined,
    undefined,
    "running",
    // Read only: a folder that is not an office is named, never offered to open.
    false,
  );
}
