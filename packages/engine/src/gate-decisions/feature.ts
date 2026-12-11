// The Ready gate against an office (DIPO-71, 0012). It reads the story, the active tasks
// and the milestones through the StoryStore on the office's `_base` worktree, as one item in the
// office git queue so no fetch moves `_base` meanwhile, and evaluates them with `evaluateGate`.
//
// - `recordGateDecision(office, key, mode)` stores every evaluation it makes, in one transaction;
//   the pickup re-check inside `work.run` (DIPO-48) calls it in `pickup` mode.
// - `recordLaneDecision` is the same evaluation and store, run by the planning lane on its `_backlog`
//   worktree for a story the maintainer confirmed in a planning session (DIPO-495).
// - The read `story.gate` evaluates a Ready story in `pickup` mode and any other story in `ready`
//   mode (DIPO-511, 0012), and stores nothing (M0 breakdown decision D3).
// - `checkGate` evaluates in any mode and stores nothing; `work.preview` (DIPO-74) uses it.
//
// The daemon registers the read after `EngineGit.feature`; the read needs the office's git.

import {
  type Clock,
  type IdSource,
  type OfficeId,
  type StoryId,
  type StoryKey,
  storyGate,
} from "@dipsaus-orchestrator/contract";

import { CommandError } from "../commands/errors";
import type { FeatureModule } from "../commands/registry";
import type { OfficeConfig } from "../config";
import type { OfficeHandle } from "../db/office";
import type { GitSession, OfficeGit } from "../git/office";
import type { Logger } from "../log/logger";
import type { IndexResult } from "../stories/index-stories";
import { findStoryByKey } from "../records/story-keys";
import { StoryStoreError } from "../story-store/errors";
import type { StoryStore } from "../story-store/store";
import { evaluateGate, ruleCount } from "../gate/evaluate";
import { gateText, storyLines } from "../gate/rules";
import {
  GATE_RULE_NAMES,
  type GateConfig,
  type GateFailure,
  type GateInput,
  type GateMode,
  type GateResult,
  type GateRole,
  type GateTask,
} from "../gate/types";

import { baseSha, cachedGateTasks } from "./cache";
import { type GateDecisionRecord, storeGateDecision } from "./decisions";
import { gateContentHash, rosterHash } from "../gate/hash";
import { readGateInput, StoryNotFoundError } from "./read";
import { BaseTreeCache, listTreeFiles } from "./tree";

export interface GateStoreDeps {
  /** The office's git once the git load step attached it. */
  readonly git: { forOffice(office: OfficeId): OfficeGit | undefined };
  readonly stories: StoryStore;
  /** The loaded offices: their handles and the configuration in force. */
  readonly offices: {
    get(office: OfficeId): OfficeHandle | undefined;
    config(office: OfficeId): OfficeConfig | undefined;
    /** The roster of the role files on the office's base (DIPO-471). */
    roster(office: OfficeId): readonly GateRole[];
  };
  readonly clock: Clock;
  readonly ids: IdSource;
  /** Where the read reports the duration of each part (DEBUG, DIPO-494). */
  readonly logger?: Logger;
  /** The stories index; the pass that brings a stale mirror up to date goes through it (DIPO-201). */
  readonly index: {
    indexInSession(office: OfficeId, session: GitSession, basePath: string): Promise<IndexResult>;
  };
}

/** The `_base` checkout a gate reads: its path and the base branch it is at. */
export interface BaseCheckout {
  readonly path: string;
  readonly base: string;
  /**
   * True for the planning lane's `_backlog` worktree (DIPO-495): its tasks may differ from the
   * base's, so they are read from its files, never from the mirror.
   */
  readonly ownTasks?: boolean;
}

/** A stored decision with the story it was taken for and the gate's result. */
export type StoredGateDecision = GateDecisionRecord & {
  readonly story: StoryId;
  readonly result: GateResult;
};

/** One evaluation of a story's gate on `_base`, with the content hash it applies to. */
export interface GateEvaluation {
  readonly story: StoryId;
  readonly result: GateResult;
  readonly contentHash: string;
  /** The hash of the roster the evaluation read (DIPO-516). */
  readonly rosterHash: string;
  /** The story's declared scope (its References), for the Queue's preview (DIPO-460). */
  readonly touches: readonly string[];
  /** The text after `Story:` of the story's first Story line, trimmed; absent when it has none or it is empty (DIPO-616). */
  readonly storyLine?: string;
}

/**
 * The gate of `story` on `input`, in `mode`; without a mode a Ready story is checked as the pickup
 * check sees it, any other in ready mode.
 */
export function evaluationOf(story: StoryId, input: GateInput, mode?: GateMode): GateEvaluation {
  const resolved = mode ?? (input.story.status === "Ready" ? "pickup" : "ready");
  const roster = input.roster ?? [];
  const storyLine = storyLines(input.story.description)[0]?.trim() ?? "";
  return {
    story,
    result: evaluateGate({ ...input, roster }, resolved),
    contentHash: gateContentHash(input.story),
    rosterHash: rosterHash(roster),
    touches: input.story.references,
    ...(storyLine === "" ? {} : { storyLine }),
  };
}

/** A failure or warning as `story.gate` sends it: with its rule's name and its text (DIPO-616). */
function ruleResult({ rule, message }: GateFailure) {
  return { rule, message, name: GATE_RULE_NAMES[rule], text: gateText(rule, message) };
}

/** The result of the read `story.gate` for one evaluation of the story `key`. */
export function storyGateResult(key: StoryKey, evaluation: GateEvaluation) {
  const { result, touches, storyLine } = evaluation;
  return {
    story: evaluation.story,
    key,
    passed: result.passed,
    failures: result.failures.map(ruleResult),
    rules: ruleCount(result.mode),
    ...(touches.length === 0 ? {} : { touches: [...touches] }),
    ...(result.warnings === undefined ? {} : { warnings: result.warnings.map(ruleResult) }),
    ...(result.waitingOn === undefined ? {} : { waitingOn: [...result.waitingOn] }),
    ...(storyLine === undefined ? {} : { storyLine }),
  };
}

/** The first line of a CLI error, without the command line the runner prefixes. */
function reasonOf(error: Error): string {
  const line = error.message.split("\n")[0] ?? "";
  return line.replace(/^`[^`]*` /, "");
}

/** A contract error for a failed read of the gate's inputs; other throws pass through. */
function gateReadError(office: OfficeId, story: StoryId, base: string, error: unknown): unknown {
  if (error instanceof StoryNotFoundError) {
    return new CommandError(
      "story.unknown",
      `${story} is not on the office's base branch ${base}; the Ready gate reads the story as it is there, so push or merge it first.`,
      { story },
    );
  }
  if (error instanceof StoryStoreError) {
    return new CommandError(
      "backlog.unreadable",
      `The Ready gate cannot run: the Backlog CLI could not read ${story} on the office's base branch ${base} (${reasonOf(error)}).`,
      { office, story },
    );
  }
  return error;
}

/** The office configuration keys the gate reads. */
export function gateConfigOf(config: OfficeConfig): GateConfig {
  return { story: config.story, prompt: { contractMax: config.prompt.contractMax } };
}

export class GateStore {
  readonly #deps: GateStoreDeps;
  /** The base tree's file paths per office, for the base commit last listed (R29, DIPO-251). */
  readonly #trees = new BaseTreeCache();

  constructor(deps: GateStoreDeps) {
    this.#deps = deps;
  }

  /**
   * Evaluates the gate of `story` (a Backlog.md id) on the office's `_base` without storing it: in
   * `pickup` mode when the story is Ready, as the pickup check sees it (DIPO-511), and in `ready`
   * mode otherwise. A pickup-mode decision is only stored through `recordGateDecision`.
   */
  checkStory(office: OfficeId, story: StoryId): Promise<GateEvaluation> {
    return this.#evaluate(office, story);
  }

  /**
   * Evaluates the gate of `story` on `_base` in `mode` without storing it: `work.preview`
   * (DIPO-74) asks the pickup gate this way, so the dry run stores no decision.
   */
  async checkGate(office: OfficeId, story: StoryId, mode: GateMode): Promise<GateResult> {
    return (await this.#evaluate(office, story, mode)).result;
  }

  /**
   * Throws `story.unknown` when the story is not on `_base`; `office.refused` with `details.step`
   * `git.version` (the load step that attaches it) when the office's git is not attached;
   * `config.invalid` when the office has no valid configuration; and `backlog.unreadable` when the
   * story store cannot read the story or the backlog.
   */
  async #evaluate(
    office: OfficeId,
    story: StoryId,
    mode?: GateMode,
    at?: BaseCheckout,
    held?: GitSession,
  ): Promise<GateEvaluation> {
    const git = this.#deps.git.forOffice(office);
    if (git === undefined) {
      throw new CommandError(
        "office.refused",
        `The Ready gate cannot run: office ${office} has no git attached yet, so its base branch cannot be read. Run \`dipo office open\` in the repository again.`,
        { office, step: "git.version" },
      );
    }
    const config = this.#deps.offices.config(office);
    if (config === undefined) {
      throw new CommandError(
        "config.invalid",
        `The Ready gate cannot run: office ${office} has no valid configuration yet. Fix .dipo/office.yaml and run \`dipo office reload-config\`.`,
        { office },
      );
    }
    const base = at ?? (await git.ensureBaseWorktree());
    const read = async (session: GitSession | undefined = held) => {
      const others =
        at?.ownTasks === true ? undefined : await this.#otherTasks(office, git, base.path, session);
      const files = await this.#baseFiles(office, git, base.path, session);
      return readGateInput(
        this.#deps.stories,
        base.path,
        story,
        gateConfigOf(config),
        others,
        files,
        this.#deps.logger === undefined
          ? undefined
          : { now: () => this.#deps.clock.now(), debug: (m, f) => this.#deps.logger?.debug(m, f) },
      );
    };
    let input;
    try {
      // Inside the caller's queue item the `_base` worktree is already where the item put it.
      input = at === undefined ? await git.run(read) : await read();
    } catch (error) {
      throw gateReadError(office, story, base.base, error);
    }
    return evaluationOf(story, { ...input, roster: this.#deps.offices.roster(office) }, mode);
  }

  /**
   * The active tasks as the mirror holds them for the commit `_base` is at (DIPO-180), or
   * undefined when the caller must read them through the CLI. When the mirror was read at another
   * commit, the index pass runs first (the caller's `session`, inside its queue item) so a decision
   * never uses task data older than its base. Without a session no pass can run, and a stale
   * mirror is not used.
   */
  async #otherTasks(
    office: OfficeId,
    git: OfficeGit,
    basePath: string,
    session: GitSession | undefined,
  ): Promise<GateTask[] | undefined> {
    const handle = this.#deps.offices.get(office);
    const sha = baseSha(git, basePath);
    if (handle === undefined || sha === null) return undefined;
    const fresh = cachedGateTasks(handle, sha);
    if (fresh !== null || session === undefined) return fresh ?? undefined;
    const pass = await this.#deps.index.indexInSession(office, session, basePath);
    return pass.sha === sha ? (cachedGateTasks(handle, sha) ?? undefined) : undefined;
  }

  /**
   * The file paths of the tree at the commit `_base` is at (R29, DIPO-251), listed from git's
   * objects once per base commit (`BaseTreeCache`). Undefined when that commit cannot be told, or
   * when no session is held and the commit was not listed before; R29 then knows no base file.
   */
  async #baseFiles(
    office: OfficeId,
    git: OfficeGit,
    basePath: string,
    session: GitSession | undefined,
  ): Promise<readonly string[] | undefined> {
    const sha = baseSha(git, basePath);
    if (sha === null) return undefined;
    return this.#trees.filesAt(
      office,
      sha,
      session === undefined ? undefined : (commit) => listTreeFiles(session, commit),
    );
  }

  /**
   * Evaluates the gate of the story `key` in `mode` and stores the decision with every rule
   * result and the content hash, in one transaction. Every evaluation is stored, pass or fail.
   *
   * With `checkout`, the caller runs inside the office's git queue item (the pickup re-check inside the
   * claim, DIPO-48) and names the `_base` checkout to read; no queue item of its own is started.
   * `session` is that item's git session, so a stale mirror is brought up to date in one pass.
   */
  async recordGateDecision(
    office: OfficeId,
    key: StoryKey,
    mode: GateMode,
    checkout?: BaseCheckout,
    session?: GitSession,
  ): Promise<StoredGateDecision> {
    const handle = this.#handle(office);
    const identity = findStoryByKey(handle, key);
    if (identity === null) {
      throw new CommandError("story.unknown", `No story has the key ${key}.`, { story: key });
    }
    return this.#record(office, { story: identity.story, key }, mode, checkout, session);
  }

  /**
   * The planning lane's Ready gate (DIPO-495): the same evaluation and store as
   * `recordGateDecision`, in `ready` mode, of the story `story` as the lane's `_backlog` worktree
   * `cwd` holds it, inside the lane's queue item. The other tasks are read from that worktree's
   * files. The decision goes under `key`, or under no key for a story the base does not hold
   * yet, which the index hands to the key it makes for the story (`adoptLaneDecisions`).
   */
  recordLaneDecision(
    office: OfficeId,
    story: StoryId,
    key: StoryKey | null,
    cwd: string,
  ): Promise<StoredGateDecision> {
    return this.#record(office, { story, key }, "ready", {
      path: cwd,
      base: "the planning lane's backlog branch",
      ownTasks: true,
    });
  }

  /** Evaluates the gate of `story` and stores the decision under `key`, in one transaction. */
  async #record(
    office: OfficeId,
    { story, key }: { readonly story: StoryId; readonly key: StoryKey | null },
    mode: GateMode,
    checkout?: BaseCheckout,
    session?: GitSession,
  ): Promise<StoredGateDecision> {
    const handle = this.#handle(office);
    const evaluation = await this.#evaluate(office, story, mode, checkout, session);
    const at = this.#deps.clock.now();
    const stored = handle.immediate(() =>
      storeGateDecision(handle, this.#deps.ids, {
        key,
        result: evaluation.result,
        contentHash: evaluation.contentHash,
        rosterHash: evaluation.rosterHash,
        at,
      }),
    );
    return { ...stored, story: evaluation.story, result: evaluation.result };
  }

  /** The feature module that adds the read `story.gate`. */
  get feature(): FeatureModule {
    return {
      name: "gate-decisions",
      register: (registry) => {
        registry.addAsyncRead({
          definition: storyGate,
          handle: async (ctx, args) => {
            const identity = ctx.stories.get(args.story);
            if (ctx.office === undefined || identity === undefined) {
              throw new Error("story.gate runs with its office and its story resolved");
            }
            const evaluation = await this.checkStory(ctx.office.officeId, identity.story);
            return storyGateResult(identity.key, evaluation);
          },
        });
      },
    };
  }

  #handle(office: OfficeId): OfficeHandle {
    const handle = this.#deps.offices.get(office);
    if (handle === undefined) throw new Error(`Office ${office} has not loaded.`);
    return handle;
  }
}
