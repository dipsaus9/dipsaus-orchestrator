// The story reads of the Mac app (0030): `story.page`, one story's page (`views/story-page.ts`),
// and `story.why`, its one diagnosis (`views/diagnosis.ts`, through the why digest the chat's `why`
// tool prints). Both read the same sources the digest reads: the desk, the office's summary for the
// run slots, the lane's journal, the chat's fix starts and the background board. `story.page`
// waits on the story's own text, read from its task file on the office's base by `text`; a read
// that fails leaves that text null and logs its reason once per story and content hash. The text
// is kept per story and content hash, so a page polled every few seconds reads the task file only
// when it changed.

import {
  type OfficeId,
  type StoryId,
  type StoryKey,
  storyPage,
  storyWhy,
} from "@dipsaus-orchestrator/contract";

import type { FeatureModule, ReadContext, Registry } from "../commands/registry";
import type { OfficeConfig } from "../config";
import type { OfficeHandle } from "../db/office";
import type { OfficeGit } from "../git/office";
import type { Logger } from "../log/logger";
import type { StoryStore } from "../story-store/store";
import { fixWhyOf } from "../records/fix-waits";
import type { LiveJournalEntry } from "../records/backlog-pr-reads";
import { desk, type DeskSources, implementedIn } from "./desk";
import { deriveOfficeSummary, summarySettings } from "./summary";
import { backgroundItems } from "../views/background";
import { type StoryText, storyPageOf, storyTextOf } from "../views/story-page";
import { whyOf, type WhySources } from "../views/why";

/**
 * Reads a task's or a draft's own text; `kind` is the mirror's, so a draft is read as a draft.
 * Throws, or returns null, when it cannot.
 */
export type StoryTextSource = (
  office: OfficeHandle,
  story: StoryId,
  kind: "task" | "draft",
) => Promise<StoryText | null>;

/**
 * The story's own text as the office's `_base` holds it (0030), read in the office's git queue as
 * the Ready gate reads it. Throws what the base or the Backlog CLI threw, such as
 * `git.worktreeChanged` for a `_base` whose `.git` no longer names its worktree entry.
 */
export function baseStoryText(deps: {
  readonly gitOf: (office: OfficeId) => OfficeGit | undefined;
  readonly stories: Pick<StoryStore, "view">;
}): StoryTextSource {
  return async (handle, id, kind) => {
    const git = deps.gitOf(handle.officeId as OfficeId);
    if (git === undefined) throw new Error(`office ${handle.officeId} has no git attached`);
    const base = await git.ensureBaseWorktree();
    const view = await git.run(() => deps.stories.view(base.path, id, kind));
    return storyTextOf(view.description, view.acceptanceCriteria);
  };
}

export interface StoryPageOptions {
  readonly desk: DeskSources;
  /** The office's configuration in force, for the run slots; absent: the slots are unknown. */
  readonly config?: (office: OfficeHandle) => OfficeConfig | undefined;
  /** The lane's journal entries of a story, read inside `backlog/` (0010). */
  readonly journal?: (office: OfficeHandle, key?: StoryKey) => readonly LiveJournalEntry[];
  readonly text?: StoryTextSource;
  /** Where a failed read of a story's text is logged, once per story and content hash. */
  readonly logger?: Pick<Logger, "warn">;
}

function officeOf(ctx: ReadContext): OfficeHandle {
  if (ctx.office === undefined) throw new Error("a story read runs with its office");
  return ctx.office;
}

/** The digest's sources for `office` at `now`. */
export function whySourcesOf(
  office: OfficeHandle,
  registry: Registry,
  options: StoryPageOptions,
  now: number,
): WhySources {
  const config = options.config?.(office);
  return {
    now,
    desk: () => desk(office, implementedIn(registry), options.desk, now),
    summary: () =>
      deriveOfficeSummary(
        { office: office.officeId, name: "", path: "" },
        office,
        summarySettings(config),
      ),
    background: () => backgroundItems(office, now, null),
    fixStart: (key) => fixWhyOf(office, key),
    ...(options.journal === undefined
      ? {}
      : { journal: (key: StoryKey) => options.journal?.(office, key) ?? [] }),
  };
}

/** How long a failed read of a story's text is kept before the next poll reads again. */
export const FAILED_TEXT_RETRY_MS = 60_000;

/** The story's text, kept per office, key and content hash. */
class TextCache {
  /** By office and key: the content hash read, its text (null when the read failed) and when. */
  readonly #kept = new Map<
    string,
    { readonly hash: string; readonly text: StoryText | null; readonly at: number }
  >();
  /** By office and key: the content hash whose failed read was logged. */
  readonly #logged = new Map<string, string | null>();

  constructor(readonly logger: Pick<Logger, "warn"> | undefined) {}

  async get(
    office: OfficeHandle,
    key: StoryKey,
    story: StoryId,
    read: StoryTextSource,
    now: number,
  ) {
    const row = office.get<{ content_hash: string; kind: string }>(
      "select content_hash, kind from backlog_mirror where office_id = $office_id and key = $key",
      { key },
    );
    const id = `${office.officeId} ${key}`;
    const kept = this.#kept.get(id);
    // A failed read is kept for a minute, so a story the CLI cannot read is not read on every poll.
    if (
      row !== null &&
      kept?.hash === row.content_hash &&
      (kept.text !== null || now - kept.at < FAILED_TEXT_RETRY_MS)
    ) {
      return kept.text;
    }
    let text: StoryText | null;
    const kind = row?.kind === "draft" ? "draft" : "task";
    try {
      text = await read(office, story, kind);
    } catch (error) {
      text = null;
      const hash = row?.content_hash ?? null;
      if (this.#logged.get(id) !== hash) {
        this.#logged.set(id, hash);
        this.logger?.warn("reading a story's text failed; its page shows no text", {
          office: office.officeId,
          story,
          kind,
          hash,
          code: errorCode(error),
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (text !== null) this.#logged.delete(id);
    if (row !== null) this.#kept.set(id, { hash: row.content_hash, text, at: now });
    return text;
  }
}

/** The `code` of an engine error, such as a `GitError`'s; null for another error. */
function errorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) return null;
  return typeof error.code === "string" ? error.code : null;
}

/** The feature module that adds `story.page` and `story.why`. */
export function storyPageFeature(options: StoryPageOptions): FeatureModule {
  const texts = new TextCache(options.logger);
  return {
    name: "overview",
    register: (registry) => {
      registry.addRead({
        definition: storyWhy,
        handle: (ctx, args) => {
          const office = officeOf(ctx);
          const identity = ctx.stories.get(args.story);
          if (identity === undefined) throw new Error("story.why runs with its story resolved");
          const now = ctx.clock.now();
          const why = whyOf(
            office,
            identity.story,
            whySourcesOf(office, ctx.registry, options, now),
          );
          if (why?.diagnosis == null) throw new Error(`no diagnosis of ${identity.story}`);
          return why.diagnosis;
        },
      });
      registry.addAsyncRead({
        definition: storyPage,
        handle: async (ctx, args) => {
          const office = officeOf(ctx);
          const identity = ctx.stories.get(args.story);
          if (identity === undefined) throw new Error("story.page runs with its story resolved");
          const text =
            options.text === undefined
              ? null
              : await texts.get(
                  office,
                  identity.key,
                  identity.story,
                  options.text,
                  ctx.clock.now(),
                );
          const now = ctx.clock.now();
          const page = storyPageOf(
            office,
            identity.story,
            whySourcesOf(office, ctx.registry, options, now),
            text,
          );
          if (page === null) throw new Error(`no page of ${identity.story}`);
          return page;
        },
      });
    },
  };
}
