// The start of a confirmed fix (0026, 0010, DIPO-598). The fix card's Yes journals the `file`
// operation with `start: { origin: "chat", thread }`. Once that operation is `merged` and the story
// reads Ready on the base, dipo starts the story through the same start as `dipo run <ID>`, in a
// request of its own with origin `chat` (`WorkRun.startFix`).
//
// - Waiting. A confirmed fix whose story reads Ready and that has no row in `fix_starts` waits as a
//   resume does (`run-state/places.ts`): when every slot is taken it keeps waiting, starts first
//   after the maintainer's resumes and before next up's offers, and next up never offers it
//   (`records/fix-waits.ts`). The story's origin is `fix` from its filing's landing on (`sweepFixes`).
// - Cancelling. A park or drop before the start cancels it (`sweepFixes`); nothing else does.
// - Refusing. A start the pickup check refuses is not tried again: the row says `refused`, the
//   story stays Ready, and the thread's next message carries one `[dipo]` line that names why
//   (`pendingFixStartLines`). A refusal that passes by itself (a full slot, a base not yet read) is
//   not a refusal: the fix waits.
// - Following. `fixStartOf` reads where a fix stands for the thread's line: waiting, started,
//   merged or parked, refused or cancelled.

import {
  type Clock,
  type IdSource,
  type Lifecycle,
  type OfficeId,
  type PlanningFixStart,
  type RequestId,
  StoryId,
  StoryKey,
} from "@dipsaus-orchestrator/contract";

import { appendEntries, type NewEntry } from "../changelog/log";
import type { CommandContext } from "../commands/registry";
import type { OfficeHandle } from "../db/office";
import { waitingFixKeys } from "../records/fix-waits";
import { addPlanningEntry } from "../records/planning-record";
import { mergedStoryKeys } from "../records/story-prs";
import { type PlaceStart, START_KINDS } from "../run-state/places";
import type { ChatFiling, PlanningLane } from "../story-store/planning";
import { storyView } from "../views/story";

import type { Candidate } from "./work-run";

/** The notice code of a fix started by itself. */
export const FIX_STARTED_NOTICE = "run.fixStarted";

/** A filing the chat journaled with a start, with its story once the base shows it. */
export interface ChatFix extends ChatFiling {
  readonly story: Candidate | null;
}

interface FixRow {
  state: "started" | "refused" | "cancelled";
  why: string | null;
}

/** The story a thread's proposal filed, as its record names it; null while the base does not show it. */
function storyOfProposal(office: OfficeHandle, thread: string, proposal: number): Candidate | null {
  const row = office.get<{ subject: string }>(
    `select subject from planning_records
      where office_id = $office_id and session_id = $thread and kind = 'story' and text = 'filed'
        and proposal = $proposal and subject is not null`,
    { thread, proposal },
  );
  if (row === null) return null;
  // A dropped story is removed from the index but still the one the filing filed.
  const found = office.get<{ key: string; story_id: string }>(
    `select key, story_id from stories where office_id = $office_id and story_id = $story
      order by removed_at is null desc, first_seen_at desc limit 1`,
    { story: row.subject },
  );
  return found === null
    ? null
    : { story: StoryId.parse(found.story_id), key: StoryKey.parse(found.key) };
}

function rowOf(office: OfficeHandle, key: string): FixRow | null {
  return office.get<FixRow>(
    "select state, why from fix_starts where office_id = $office_id and story_key = $key",
    { key },
  );
}

function originOf(office: OfficeHandle, key: string): string | null {
  return (
    office.get<{ origin: string | null }>(
      "select origin from stories where office_id = $office_id and key = $key",
      { key },
    )?.origin ?? null
  );
}

/** The chat's confirmed fixes, each with its story once the base shows it. */
export function chatFixes(office: OfficeHandle, filings: readonly ChatFiling[]): ChatFix[] {
  return filings.map((filing) => ({
    ...filing,
    story: storyOfProposal(office, filing.thread, filing.proposal),
  }));
}

function lifecycleOf(office: OfficeHandle, key: StoryKey): Lifecycle | null {
  return storyView(office, key)?.lifecycle ?? null;
}

/** The lifecycles a story is in once something other than the fix's own start took it up. */
const TAKEN: readonly Lifecycle[] = ["In Progress", "In Review"];
const GONE: readonly Lifecycle[] = ["Parked", "Removed", "Done"];

/** The places' view of the waiting fixes: a start with no run, for the story. */
export function fixPlaceStarts(office: OfficeHandle): PlaceStart[] {
  return waitingFixKeys(office).map((fix) => ({
    kind: START_KINDS.chatFix,
    runId: null,
    since: fix.since,
    story: String(fix.story),
  }));
}

function settle(
  office: OfficeHandle,
  fix: { readonly opId: number; readonly key: StoryKey },
  decision: FixRow & { readonly at: number },
): void {
  office.run(
    `insert into fix_starts (office_id, op_id, story_key, state, why, decided_at)
     values ($office_id, $op, $key, $state, $why, $now)
     on conflict (office_id, op_id) do nothing`,
    { op: fix.opId, key: fix.key, state: decision.state, why: decision.why, now: decision.at },
  );
}

/** The gate's message in a filing's notice, without the story's id. */
function gateMessageOf(filing: ChatFiling, story: string): string {
  const notice = filing.notice ?? "";
  const prefix = `${story} is Refined: `;
  return notice.startsWith(prefix) ? notice.slice(prefix.length) : "it reads Refined";
}

/**
 * Marks each landed fix's story with the origin `fix`, so the retro says "chat fix" (0026). Then
 * settles the fixes a park or a drop cancelled before their start, the ones the maintainer started
 * by hand, and a filing that landed Refined (the gate's message is why it was not started). Runs in
 * its own transaction; returns how many it changed.
 */
export function sweepFixes(
  office: OfficeHandle,
  filings: readonly ChatFiling[],
  now: number,
): number {
  const landed = chatFixes(office, filings).filter((fix) => fix.merged && fix.story !== null);
  if (landed.length === 0) return 0;
  const open = landed.filter((fix) => fix.story !== null && rowOf(office, fix.story.key) === null);
  const unmarked = landed.filter(
    (fix) => fix.story !== null && originOf(office, fix.story.key) !== "fix",
  );
  if (open.length === 0 && unmarked.length === 0) return 0;
  return office.immediate(() => {
    let changed = 0;
    for (const { story } of unmarked) {
      if (story === null) continue;
      office.run("update stories set origin = 'fix' where office_id = $office_id and key = $key", {
        key: story.key,
      });
      changed += 1;
    }
    for (const fix of open) {
      const { story } = fix;
      if (story === null) continue;
      const lifecycle = lifecycleOf(office, story.key);
      if (lifecycle === "Refined") {
        const why = gateMessageOf(fix, String(story.story));
        settle(office, { opId: fix.opId, key: story.key }, { state: "refused", why, at: now });
      } else if (lifecycle !== null && GONE.includes(lifecycle)) {
        const why = `the story was ${lifecycle.toLowerCase()}`;
        settle(office, { opId: fix.opId, key: story.key }, { state: "cancelled", why, at: now });
      } else if (lifecycle !== null && TAKEN.includes(lifecycle)) {
        const by = { state: "started", why: "started by hand", at: now } as const;
        settle(office, { opId: fix.opId, key: story.key }, by);
      } else {
        continue;
      }
      changed += 1;
    }
    return changed;
  });
}

/**
 * Where the fix filed by `thread`'s proposal stands, for the thread's line; `filing` is how far the
 * lane got with it (`PlanningLane.outcomeOf`).
 */
export function fixStartOf(
  office: OfficeHandle,
  thread: string,
  proposal: number,
  filing: { readonly closed: boolean; readonly notice: string | null },
): PlanningFixStart {
  const story = storyOfProposal(office, thread, proposal);
  const row = story === null ? null : rowOf(office, story.key);
  if (story === null || row === null) {
    return filing.closed
      ? { state: "cancelled", why: filing.notice ?? "its filing was closed" }
      : { state: "waiting" };
  }
  if (row.state !== "started") {
    return { state: row.state, ...(row.why === null ? {} : { why: row.why }) };
  }
  const lifecycle = lifecycleOf(office, story.key);
  if (lifecycle === "Done" || mergedStoryKeys(office).includes(story.key)) {
    return { state: "merged" };
  }
  return { state: lifecycle === "Parked" ? "parked" : "started" };
}

export interface FixStartsDeps {
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly requestId: () => RequestId;
  /** The office's planning lane, whose journal holds the filings; read when needed. */
  readonly lane: (office: OfficeId) => PlanningLane | undefined;
  readonly onChanged?: (office: OfficeId) => void;
  readonly warn?: (message: string, fields: Readonly<Record<string, unknown>>) => void;
}

export type WorkStarter = (
  ctx: CommandContext,
  candidate: Candidate,
  as: PlaceStart,
) => { readonly started: true } | { readonly refused: string } | { readonly later: string };

/** What the places need of the confirmed fixes: sweep, list and start (`PlacesDeps.chatFixes`). */
export class FixStarts {
  readonly #deps: FixStartsDeps;
  #starter: WorkStarter | undefined;

  constructor(deps: FixStartsDeps) {
    this.#deps = deps;
  }

  /** Gives the start of `work.run` (`WorkRun.startFix`), which is built after the places. */
  bind(starter: WorkStarter): void {
    this.#starter = starter;
  }

  #filings(office: OfficeHandle): readonly ChatFiling[] {
    return this.#deps.lane(office.officeId)?.chatFilings() ?? [];
  }

  sweep = (office: OfficeHandle): void => {
    if (sweepFixes(office, this.#filings(office), this.#deps.clock.now()) > 0) {
      this.#deps.onChanged?.(office.officeId);
    }
  };

  waiting = (office: OfficeHandle): readonly PlaceStart[] => fixPlaceStarts(office);

  /**
   * Starts the waiting fix of `start`'s story as `dipo run <ID>` would, in one synchronous step with
   * origin `chat`; true when it started. A refusal of the pickup check settles it and tells the
   * thread why.
   */
  start = (office: OfficeHandle, start: PlaceStart): boolean => {
    const deps = this.#deps;
    const starter = this.#starter;
    const waiting = waitingFixKeys(office).find((each) => String(each.story) === start.story);
    const fix = chatFixes(office, this.#filings(office)).find(
      (each) => each.story?.key === waiting?.key,
    );
    if (starter === undefined || fix?.story == null) return false;
    const { story } = fix;
    const now = deps.clock.now();
    const outcome = office.immediate(() => {
      const entries: NewEntry[] = [];
      const id = deps.requestId();
      const ctx: CommandContext = {
        office,
        clock: deps.clock,
        ids: deps.ids,
        requestId: id,
        origin: "chat",
        now,
        stories: new Map([[story.key, story]]),
        emit: (entry) => {
          entries.push(entry);
        },
      };
      const result = starter(ctx, story, start);
      if ("started" in result) {
        settle(
          office,
          { opId: fix.opId, key: story.key },
          { state: "started", why: null, at: now },
        );
        entries.push({
          type: "engine.notice",
          key: story.key,
          delta: {
            level: "info",
            code: FIX_STARTED_NOTICE,
            text: `started the fix ${story.story} the chat proposed, now its filing landed`,
          },
        });
      } else if ("refused" in result) {
        const refused = { state: "refused", why: result.refused, at: now } as const;
        settle(office, { opId: fix.opId, key: story.key }, refused);
        addPlanningEntry(office, fix.thread, {
          kind: "fix-start",
          subject: String(story.story),
          text: result.refused,
          at: now,
        });
      }
      appendEntries(office, entries, { at: now, causedBy: id });
      return result;
    });
    if (!("later" in outcome)) deps.onChanged?.(office.officeId);
    return "started" in outcome;
  };
}
