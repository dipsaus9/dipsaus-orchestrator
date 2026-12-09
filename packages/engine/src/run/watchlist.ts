// The watch list's commands (0028, DIPO-600): `watchlist.add`, `watchlist.seen`, `watchlist.drop`
// and `watchlist.file`, over the `watching` ideas of `records/ideas.ts`.
//
// - `add` lists a gap with its evidence line and its first sighting, and the newest open thread as
//   the thread that noted it; a 21st item is refused (`watch.full`) naming the limit and the two
//   ways out, and the same item twice is refused (`watch.exists`).
// - `seen` adds a sighting; from the third the item is `due` for a story, which code only marks.
// - `drop` removes the item. `file` moves it to `held`, so the audit takes it like any idea and its
//   proposed story reaches the maintainer's confirm (0022).
//
// Each runs as the maintainer's own command, from the CLI or from a chat card's Yes (0026).

import {
  watchlistAdd,
  watchlistDrop,
  watchlistFile,
  watchlistSeen,
  WATCH_DUE_SIGHTINGS,
  WATCH_LIMIT,
  type OfficeId,
} from "@dipsaus-orchestrator/contract";

import { CommandError } from "../commands/errors";
import type { CommandContext, FeatureRegistry } from "../commands/registry";
import { addWatch, dropWatch, fileWatch, seeWatch } from "../records/ideas";
import { openThreads } from "../records/planning-record";
import { tellBackground } from "../views/background";
import { resolveIdea } from "./idea-answers";

export const WATCH_FULL = "watch.full";
export const WATCH_EXISTS = "watch.exists";
export const WATCH_NOT_WATCHING = "watch.notWatching";

/** Whether `count` sightings make an item due for a story. */
export const watchDue = (count: number): boolean => count >= WATCH_DUE_SIGHTINGS;

/** The watching item `ref` names; throws `idea.unknown`, `idea.ambiguous` or `watch.notWatching`. */
function watching(ctx: CommandContext, ref: string) {
  const idea = resolveIdea(ctx.office, ref);
  if (idea.state !== "watching") {
    throw new CommandError(
      WATCH_NOT_WATCHING,
      `The idea ${idea.id.slice(0, 12)} is not on the watch list (it is ${idea.state}).`,
      { idea: idea.id, state: idea.state },
    );
  }
  return idea;
}

/** Registers the four commands; `poke` takes the audit of an office whose item was filed. */
export function registerWatchlist(
  registry: FeatureRegistry,
  poke: (office: OfficeId) => void,
): void {
  registry.addOfficeCommand({
    definition: watchlistAdd,
    handle: (ctx, args) => {
      const added = addWatch(ctx.office, {
        title: args.title,
        evidence: args.evidence,
        thread: openThreads(ctx.office)[0]?.session ?? null,
        at: ctx.now,
      });
      if (added.added)
        return { result: { idea: added.id, sightings: 1, due: false }, changed: true };
      switch (added.why) {
        case "full":
          throw new CommandError(
            WATCH_FULL,
            `The watch list holds ${WATCH_LIMIT} items, the most it keeps. Drop one with \`dipo watchlist drop <id>\` or file one with \`dipo watchlist file <id>\`, then add this.`,
            { limit: WATCH_LIMIT },
          );
        case "exists":
          throw new CommandError(
            WATCH_EXISTS,
            `This gap is kept already as idea ${added.id.slice(0, 12)}; \`dipo watchlist seen ${added.id.slice(0, 12)}\` adds a sighting.`,
            { idea: added.id },
          );
        case "empty":
          throw new CommandError(
            "watch.empty",
            "The title or the evidence has no text once cleaned; write what the gap is and where it was seen.",
          );
      }
    },
  });
  registry.addOfficeCommand({
    definition: watchlistSeen,
    handle: (ctx, args) => {
      const idea = watching(ctx, args.idea);
      const sightings = seeWatch(ctx.office, idea.id, ctx.now) as number;
      return { result: { idea: idea.id, sightings, due: watchDue(sightings) }, changed: true };
    },
  });
  registry.addOfficeCommand({
    definition: watchlistDrop,
    handle: (ctx, args) => {
      const idea = watching(ctx, args.idea);
      dropWatch(ctx.office, idea.id);
      return { result: { idea: idea.id, dropped: true as const }, changed: true };
    },
  });
  registry.addOfficeCommand({
    definition: watchlistFile,
    handle: (ctx, args) => {
      const idea = watching(ctx, args.idea);
      fileWatch(ctx.office, idea.id, ctx.now);
      tellBackground(ctx.office, ctx.now);
      poke(ctx.office.officeId as OfficeId);
      return { result: { idea: idea.id, state: "held" as const }, changed: true };
    },
  });
}
