// `dipo watchlist add "<title>" --evidence "<file:line> <text>"`, `dipo watchlist seen|drop|file
// <id>` (0028, DIPO-600), in the office of `--office` or of the current directory. The watch list
// holds gaps you chose not to file yet, at most 20:
//
// - `add` lists a gap with its evidence line and its first sighting.
// - `seen` adds today's sighting; from the third the item is due for a story, which dipo only
//   says and never files.
// - `drop` removes the item.
// - `file` sends it through dipo's audit like any idea; if it passes, it reaches your desk as a
//   proposed story, and the item keeps the story it became.
//
// An item is named by the id `dipo ideas --state watching` prints, or by its first 8 or more
// characters. None asks for confirmation. `dipo watch` follows a story's run and is another command.

import {
  type EngineError,
  IDEA_CAPS,
  IdeaRef,
  watchlistAdd,
  watchlistDrop,
  watchlistFile,
  watchlistSeen,
  WatchEvidence,
} from "@dipsaus-orchestrator/contract";

import { engineFailure, usage } from "./daemon-commands";
import { type OfficeCommandDeps, parseOptions, withOffice } from "./office-commands";

const short = (id: string) => id.slice(0, 12);

const ACTIONS = ["add", "seen", "drop", "file"] as const;

interface Split {
  readonly words: string[];
  readonly rest: string[];
  readonly evidence: string | undefined;
}

/** The words and options of a command line: `--evidence` and `--office` take a value. */
function split(args: readonly string[]): Split {
  const words: string[] = [];
  const rest: string[] = [];
  let evidence: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (arg === "--evidence") {
      evidence = args[i + 1] ?? "";
      i += 1;
    } else if (arg === "--office") {
      rest.push(arg, ...(i + 1 < args.length ? [args[i + 1] ?? ""] : []));
      i += 1;
    } else if (arg.startsWith("-")) {
      rest.push(arg);
    } else {
      words.push(arg);
    }
  }
  return { words, rest, evidence };
}

const seenText = (sightings: number, due: boolean) =>
  `seen ${sightings} ${sightings === 1 ? "time" : "times"}${due ? "; due for a story, `dipo watchlist file` sends it through the audit" : ""}`;

/** An engine refusal as the exit code; `"unknown"` lets `withOffice` say the office is unknown. */
function failed(deps: OfficeCommandDeps, error: EngineError) {
  return error.code === "office.unknown" ? ("unknown" as const) : engineFailure(deps, error);
}

export async function watchlistCommand(
  args: readonly string[],
  deps: OfficeCommandDeps,
): Promise<number> {
  const { words, rest, evidence } = split(args);
  const [action, first, ...extra] = words;
  if (action === undefined || !(ACTIONS as readonly string[]).includes(action)) {
    return usage(deps, "watchlist needs add, seen, drop or file");
  }
  const options = parseOptions(rest, false);
  if (typeof options === "string") return usage(deps, `watchlist ${action}: ${options}`);
  if (action === "add") {
    if (first === undefined || first.trim() === "") {
      return usage(
        deps,
        'watchlist add needs the gap\'s title in quotes and --evidence "<file:line> <text>"',
      );
    }
    if (extra.length > 0) return usage(deps, "watchlist add takes one title; give it in quotes");
    if (Array.from(first.trim()).length > IDEA_CAPS.title) {
      return usage(deps, `watchlist add: the title is longer than ${IDEA_CAPS.title} characters`);
    }
    const checked = WatchEvidence.safeParse(evidence);
    if (!checked.success) {
      return usage(
        deps,
        `watchlist add needs --evidence "<file:line> <text>", one line that starts with the file and its line (at most ${IDEA_CAPS.watchEvidence} characters)`,
      );
    }
    const title = first.trim();
    return withOffice(deps, options.office, async (session, office) => {
      const outcome = await session.command(
        watchlistAdd,
        { title, evidence: checked.data },
        { office },
      );
      if (!outcome.ok) {
        return outcome.error.code === "office.unknown"
          ? "unknown"
          : engineFailure(deps, outcome.error);
      }
      deps.writeLine(
        `listed ${short(outcome.result.idea)} on the watch list, ${seenText(outcome.result.sightings, outcome.result.due)}`,
      );
      return 0;
    });
  }
  if (evidence !== undefined) return usage(deps, `watchlist ${action} takes no --evidence`);
  if (first === undefined) return usage(deps, `watchlist ${action} needs an item id`);
  if (extra.length > 0) return usage(deps, `watchlist ${action} takes one item id`);
  const ref = IdeaRef.safeParse(first.toLowerCase());
  if (!ref.success) {
    return usage(
      deps,
      `watchlist: ${JSON.stringify(first)} is not an item id (dipo ideas --state watching prints it; 8 or more of its characters will do)`,
    );
  }
  const idea = ref.data;
  return withOffice(deps, options.office, async (session, office) => {
    if (action === "seen") {
      const outcome = await session.command(watchlistSeen, { idea }, { office });
      if (!outcome.ok) return failed(deps, outcome.error);
      const { idea: id, sightings, due } = outcome.result;
      deps.writeLine(`watch item ${short(id)} ${seenText(sightings, due)}`);
    } else if (action === "drop") {
      const outcome = await session.command(watchlistDrop, { idea }, { office });
      if (!outcome.ok) return failed(deps, outcome.error);
      deps.writeLine(`dropped watch item ${short(outcome.result.idea)}`);
    } else {
      const outcome = await session.command(watchlistFile, { idea }, { office });
      if (!outcome.ok) return failed(deps, outcome.error);
      deps.writeLine(
        `watch item ${short(outcome.result.idea)} is held for dipo's audit; if it passes, it reaches your desk as a proposed story (dipo ideas shows it meanwhile)`,
      );
    }
    return 0;
  });
}
